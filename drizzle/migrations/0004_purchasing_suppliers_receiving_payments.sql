create type public.purchase_request_status as enum ('draft', 'pending', 'approved', 'rejected', 'cancelled');
create type public.purchase_order_status as enum ('pending', 'approved', 'rejected', 'cancelled', 'completed');
create type public.stock_receipt_status as enum ('pending', 'posted', 'rejected', 'reversed');
create type public.supplier_payment_status as enum ('pending', 'approved', 'paid', 'rejected', 'cancelled', 'reversed');
create type public.purchase_tax_mode as enum ('none', 'included', 'added');
create type public.approval_purpose as enum ('purchase', 'payment');
create type public.item_condition as enum ('good', 'near_expiry', 'damaged', 'spoiled', 'wrong_item');

-- Invoice numbers are compared without spaces, dashes, letter case or leading zeros, so "INV-00123" equals "inv 123".
create function public.document_key(_text text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(regexp_replace(_text, '(^|[^0-9])0+([0-9])', '\1\2', 'g'), '[^A-Za-z0-9]', '', 'g'))
$$;

-- ---------------------------------------------------------------- tables

alter table public.restaurant_settings
  add column price_alert_pct numeric(5,2) not null default 10 check (price_alert_pct between 0 and 100),
  add column quantity_tolerance_pct numeric(5,2) not null default 5 check (quantity_tolerance_pct between 0 and 100),
  add column price_tolerance_pct numeric(5,2) not null default 2 check (price_tolerance_pct between 0 and 100);

-- How much each role may approve. No row: may not approve. Null amount: no limit. The owner needs no row.
create table public.approval_limits (
  restaurant_id uuid not null references public.restaurants(id),
  role public.app_role not null check (role <> 'owner'),
  purpose public.approval_purpose not null,
  max_amount numeric(14,2) check (max_amount > 0),
  primary key (restaurant_id, role, purpose)
);

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  needs_reference boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index payment_methods_name_key on public.payment_methods (restaurant_id, lower(btrim(name)));

create table public.suppliers (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id),
  code text not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  contact_person text check (char_length(contact_person) <= 80),
  phone text check (char_length(phone) <= 40),
  address text check (char_length(address) <= 200),
  -- Days until a bill is due. 0 is cash on delivery.
  payment_terms_days int not null default 0 check (payment_terms_days between 0 and 365),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, code)
);
create unique index suppliers_name_key on public.suppliers (restaurant_id, lower(btrim(name)));

create table public.supplier_ingredients (
  supplier_id uuid not null references public.suppliers(id),
  ingredient_id uuid not null references public.ingredients(id),
  primary key (supplier_id, ingredient_id)
);
create index supplier_ingredients_ingredient_idx on public.supplier_ingredients (ingredient_id);

create table public.purchase_requests (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('PR-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  supplier_id uuid references public.suppliers(id),
  reason text not null default '' check (char_length(reason) <= 500),
  required_date date,
  total numeric(14,2) not null default 0,
  status public.purchase_request_status not null default 'draft',
  requested_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500)
);
create index purchase_requests_branch_idx on public.purchase_requests (branch_id, number desc);
create index purchase_requests_supplier_idx on public.purchase_requests (supplier_id);
create index purchase_requests_requested_by_idx on public.purchase_requests (requested_by);
create index purchase_requests_reviewed_by_idx on public.purchase_requests (reviewed_by);

create table public.purchase_request_lines (
  request_id uuid not null references public.purchase_requests(id),
  ingredient_id uuid not null references public.ingredients(id),
  quantity numeric(16,4) not null check (quantity > 0),
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null check (unit_factor > 0),
  unit_price numeric(14,4) not null check (unit_price > 0),
  -- What the branch had when the request was sent, in the base unit. Null when a blind count hid it.
  stock_when_sent numeric(16,4),
  primary key (request_id, ingredient_id)
);
create index purchase_request_lines_ingredient_idx on public.purchase_request_lines (ingredient_id);

create table public.purchase_orders (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('PO-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  request_id uuid not null references public.purchase_requests(id),
  branch_id uuid not null references public.branches(id),
  supplier_id uuid not null references public.suppliers(id),
  expected_date date not null,
  payment_terms_days int not null check (payment_terms_days between 0 and 365),
  discount numeric(14,2) not null check (discount >= 0),
  tax_mode public.purchase_tax_mode not null,
  tax_rate_pct numeric(5,2) not null,
  subtotal numeric(14,2) not null check (subtotal > 0),
  tax numeric(14,2) not null check (tax >= 0),
  total numeric(14,2) not null check (total > 0),
  status public.purchase_order_status not null,
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  -- Who last changed it, so that person cannot approve the change.
  submitted_by uuid not null references public.employee_profiles(id),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  closed_by uuid references public.employee_profiles(id),
  closed_at timestamptz,
  close_reason text check (char_length(close_reason) <= 500),
  check (discount < subtotal)
);
create unique index purchase_orders_one_per_request on public.purchase_orders (request_id) where status <> 'cancelled';
create index purchase_orders_branch_idx on public.purchase_orders (branch_id, number desc);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index purchase_orders_created_by_idx on public.purchase_orders (created_by);
create index purchase_orders_submitted_by_idx on public.purchase_orders (submitted_by);
create index purchase_orders_reviewed_by_idx on public.purchase_orders (reviewed_by);
create index purchase_orders_closed_by_idx on public.purchase_orders (closed_by);

create table public.purchase_order_lines (
  order_id uuid not null references public.purchase_orders(id),
  ingredient_id uuid not null references public.ingredients(id),
  quantity numeric(16,4) not null check (quantity > 0),
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null check (unit_factor > 0),
  unit_price numeric(14,4) not null check (unit_price > 0),
  primary key (order_id, ingredient_id)
);
create index purchase_order_lines_ingredient_idx on public.purchase_order_lines (ingredient_id);

-- One delivery. Once posted it is also the supplier's bill: `total` is owed until payments cover it.
create table public.stock_receipts (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('RR-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  order_id uuid not null references public.purchase_orders(id),
  branch_id uuid not null references public.branches(id),
  supplier_id uuid not null references public.suppliers(id),
  document_type text not null check (document_type in ('invoice', 'delivery_receipt')),
  document_no text not null check (char_length(btrim(document_no)) between 1 and 40),
  document_key text not null generated always as (public.document_key(document_no)) stored check (document_key <> ''),
  document_date date not null,
  due_date date not null,
  discount numeric(14,2) not null check (discount >= 0),
  tax_mode public.purchase_tax_mode not null,
  tax_rate_pct numeric(5,2) not null,
  subtotal numeric(14,2) not null check (subtotal >= 0),
  tax numeric(14,2) not null check (tax >= 0),
  total numeric(14,2) not null check (total >= 0),
  -- The supplier will not deliver the rest.
  is_final boolean not null,
  document_path text unique,
  remarks text check (char_length(remarks) <= 500),
  -- Why someone has to approve it: [{"code": "price", "item": "Rice", "expected": 50, "actual": 60, "unit": "kg"}]
  issues jsonb not null default '[]',
  status public.stock_receipt_status not null default 'pending',
  received_by uuid not null references public.employee_profiles(id),
  received_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  reversed_by uuid references public.employee_profiles(id),
  reversed_at timestamptz,
  reversal_reason text check (char_length(reversal_reason) <= 500)
);
-- The same paper cannot be received or billed twice.
create unique index stock_receipts_document_key on public.stock_receipts (supplier_id, document_key)
  where status in ('pending', 'posted') and total > 0;
create index stock_receipts_order_idx on public.stock_receipts (order_id);
create index stock_receipts_branch_idx on public.stock_receipts (branch_id, received_at desc);
create index stock_receipts_supplier_idx on public.stock_receipts (supplier_id, received_at desc);
create index stock_receipts_received_by_idx on public.stock_receipts (received_by);
create index stock_receipts_reviewed_by_idx on public.stock_receipts (reviewed_by);
create index stock_receipts_reversed_by_idx on public.stock_receipts (reversed_by);

create table public.stock_receipt_lines (
  receipt_id uuid not null references public.stock_receipts(id),
  ingredient_id uuid not null references public.ingredients(id),
  -- Still undelivered when this delivery arrived.
  expected_quantity numeric(16,4) not null,
  delivered_quantity numeric(16,4) not null check (delivered_quantity > 0),
  rejected_quantity numeric(16,4) not null check (rejected_quantity >= 0),
  accepted_quantity numeric(16,4) not null generated always as (delivered_quantity - rejected_quantity) stored check (accepted_quantity >= 0),
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null check (unit_factor > 0),
  unit_price numeric(14,4) not null check (unit_price > 0),
  -- The same per unit after discount, plus tax the restaurant cannot claim back. This is what stock is valued at.
  order_net_cost numeric(18,6) not null,
  net_cost numeric(18,6) not null,
  storage_location_id uuid references public.storage_locations(id),
  expiry_date date,
  condition public.item_condition not null,
  remarks text check (char_length(remarks) <= 300),
  primary key (receipt_id, ingredient_id),
  check (accepted_quantity = 0 or storage_location_id is not null)
);
create index stock_receipt_lines_ingredient_idx on public.stock_receipt_lines (ingredient_id);
create index stock_receipt_lines_location_idx on public.stock_receipt_lines (storage_location_id);

create table public.supplier_payments (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('PV-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  supplier_id uuid not null references public.suppliers(id),
  method_id uuid not null references public.payment_methods(id),
  amount numeric(14,2) not null check (amount > 0),
  note text check (char_length(note) <= 500),
  status public.supplier_payment_status not null default 'pending',
  requested_by uuid not null references public.employee_profiles(id),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  paid_by uuid references public.employee_profiles(id),
  paid_on date,
  paid_at timestamptz,
  payment_reference text check (char_length(btrim(payment_reference)) between 1 and 60),
  reference_key text generated always as (nullif(public.document_key(payment_reference), '')) stored,
  proof_path text unique,
  reversed_by uuid references public.employee_profiles(id),
  reversed_at timestamptz,
  reversal_reason text check (char_length(reversal_reason) <= 500)
);
-- One bank or GCash reference pays once.
create unique index supplier_payments_reference_key on public.supplier_payments (method_id, reference_key) where status = 'paid';
create index supplier_payments_branch_idx on public.supplier_payments (branch_id, number desc);
create index supplier_payments_supplier_idx on public.supplier_payments (supplier_id);
create index supplier_payments_requested_by_idx on public.supplier_payments (requested_by);
create index supplier_payments_reviewed_by_idx on public.supplier_payments (reviewed_by);
create index supplier_payments_paid_by_idx on public.supplier_payments (paid_by);
create index supplier_payments_reversed_by_idx on public.supplier_payments (reversed_by);

create table public.supplier_payment_lines (
  payment_id uuid not null references public.supplier_payments(id),
  receipt_id uuid not null references public.stock_receipts(id),
  amount numeric(14,2) not null check (amount > 0),
  primary key (payment_id, receipt_id)
);
create index supplier_payment_lines_receipt_idx on public.supplier_payment_lines (receipt_id);

create index audit_logs_entity_id_idx on public.audit_logs (entity_id);

-- ---------------------------------------------------------------- closed tables

-- These tables hold prices and money, so nobody reads or writes them directly. Every screen goes through the
-- functions below, which check the person, the branch and the module, and leave prices out for people who may not see them.
do $$
declare _table text;
begin
  foreach _table in array array['approval_limits', 'payment_methods', 'suppliers', 'supplier_ingredients', 'purchase_requests',
    'purchase_request_lines', 'purchase_orders', 'purchase_order_lines', 'stock_receipts', 'stock_receipt_lines',
    'supplier_payments', 'supplier_payment_lines'] loop
    execute format('revoke all on public.%I from anon, authenticated, service_role', _table);
    execute format('grant select on public.%I to service_role', _table);
    execute format('alter table public.%I enable row level security', _table);
  end loop;
end $$;

-- ---------------------------------------------------------------- who may do what

create function public.require_purchase_permission(_permission text, _module text, _branch_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_do(_permission) or not public.can_use_module(_module)
    or _branch_id is null or _branch_id not in (select public.my_branch_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;

-- The owner may approve anything. Others only up to their role's limit, and never something they made themselves.
create function public.can_approve_amount(_branch_id uuid, _purpose public.approval_purpose, _amount numeric, _made_by uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select _branch_id in (select public.my_branch_ids()) and coalesce(public.my_role() = 'owner' or (
    not auth.uid() = any(_made_by)
    and exists (
      select 1 from public.approval_limits l join public.branches b on b.restaurant_id = l.restaurant_id
      where b.id = _branch_id and l.role = public.my_role() and l.purpose = _purpose and (l.max_amount is null or l.max_amount >= _amount))
  ), false)
$$;

create function public.require_approval(_branch_id uuid, _purpose public.approval_purpose, _amount numeric, _made_by uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.can_approve_amount(_branch_id, _purpose, _amount, _made_by) then return; end if;
  if _branch_id not in (select public.my_branch_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if auth.uid() = any(_made_by) then raise exception 'own_request' using errcode = '42501'; end if;
  if public.can_approve_amount(_branch_id, _purpose, 0, _made_by) then raise exception 'over_limit' using errcode = '42501'; end if;
  raise exception 'not_allowed' using errcode = '42501';
end $$;

create function public.require_reason(_reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if char_length(btrim(coalesce(_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  return btrim(_reason);
end $$;

-- ---------------------------------------------------------------- calculations

create function public.manila_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Manila')::date $$;

create function public.purchase_tax(_net numeric, _mode public.purchase_tax_mode, _rate numeric) returns numeric
language sql immutable set search_path = '' as $$
  select case _mode when 'added' then round(_net * _rate / 100, 2) when 'included' then round(_net * _rate / (100 + _rate), 2) else 0 end
$$;

-- What one peso of list price really costs: discounts lower it, and tax counts unless the restaurant can claim it back.
create function public.purchase_cost_factor(_branch_id uuid, _subtotal numeric, _tax numeric, _total numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when _subtotal = 0 then 1
    when s.tax_registration = 'vat' then (_total - _tax) / _subtotal else _total / _subtotal end
  from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id where b.id = _branch_id
$$;

-- Accepted so far. Deliveries waiting for approval count too, so two of them cannot fill the same order twice.
create function public.accepted_so_far(_order_id uuid, _ingredient_id uuid, _posted_only boolean default false) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(n.accepted_quantity), 0)
  from public.stock_receipts r join public.stock_receipt_lines n on n.receipt_id = r.id
  where r.order_id = _order_id and n.ingredient_id = _ingredient_id
    and (r.status = 'posted' or (r.status = 'pending' and not _posted_only))
$$;

create function public.receipt_payments(_receipt_id uuid, _paid boolean) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(n.amount), 0)
  from public.supplier_payment_lines n join public.supplier_payments p on p.id = n.payment_id
  where n.receipt_id = _receipt_id and case when _paid then p.status = 'paid' else p.status in ('pending', 'approved') end
$$;

-- Stock across the branch, or null while a blind count hides part of it from the caller.
create function public.visible_stock(_ingredient_id uuid, _branch_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when not exists (
      select 1 from public.storage_locations l where l.branch_id = _branch_id and l.id not in (select public.my_stock_location_ids()))
    then (select coalesce(sum(m.quantity), 0) from public.stock_movements m where m.ingredient_id = _ingredient_id and m.branch_id = _branch_id) end
$$;

-- Every accepted purchase, per base unit, beside what was paid before it. `usual` is the average of the 180 days before,
-- or the previous price when there was no purchase in that time.
create view public.purchase_prices with (security_invoker = on) as
  select r.id as receipt_id, r.branch_id, r.supplier_id, n.ingredient_id, r.received_at,
    n.net_cost / n.unit_factor as price, n.accepted_quantity * n.unit_factor as quantity,
    lag(n.net_cost / n.unit_factor) over earlier as previous,
    coalesce(
      sum(n.net_cost * n.accepted_quantity) over recent / nullif(sum(n.accepted_quantity * n.unit_factor) over recent, 0),
      lag(n.net_cost / n.unit_factor) over earlier) as usual
  from public.stock_receipts r join public.stock_receipt_lines n on n.receipt_id = r.id
  where r.status = 'posted' and n.accepted_quantity > 0
  window earlier as (partition by n.ingredient_id, r.branch_id order by r.received_at),
    recent as (partition by n.ingredient_id, r.branch_id order by r.received_at
      range between interval '180 days' preceding and interval '1 microsecond' preceding);
revoke all on public.purchase_prices from anon, authenticated, service_role;

-- ---------------------------------------------------------------- suppliers

create function public.supplier_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', s.code, 'name', s.name, 'contact_person', s.contact_person, 'phone', s.phone, 'address', s.address,
    'payment_terms_days', s.payment_terms_days,
    'products', (select coalesce(jsonb_agg(i.name order by i.name), '[]') from public.supplier_ingredients x
      join public.ingredients i on i.id = x.ingredient_id where x.supplier_id = s.id))
  from public.suppliers s where s.id = _id
$$;

-- Logs only what changed between two snapshots. Nothing changed: nothing is logged.
create function public.log_change(_entity text, _id uuid, _label text, _branch_ids uuid[], _before jsonb, _after jsonb, _extra jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare _old jsonb; _new jsonb;
begin
  if _before is null then
    perform public.log_stock_action('created', _entity, _id, _label, _branch_ids, null, _after || _extra);
    return;
  end if;
  select jsonb_object_agg(a.key, _before -> a.key), jsonb_object_agg(a.key, a.value) into _old, _new
    from jsonb_each(_after) a where _before -> a.key is distinct from a.value;
  if _new is not null then
    perform public.log_stock_action('updated', _entity, _id, _label, _branch_ids, _old, _new || _extra);
  end if;
end $$;

create function public.save_supplier(
  _id uuid, _restaurant_id uuid, _name text, _contact_person text, _phone text, _address text, _payment_terms_days int, _ingredient_ids uuid[]
) returns void
language plpgsql security definer set search_path = '' as $$
declare _current public.suppliers; _before jsonb;
begin
  select * into _current from public.suppliers where id = _id for update;
  _restaurant_id := coalesce(_current.restaurant_id, _restaurant_id);
  if not public.can_do('suppliers.manage') or not public.can_use_module('suppliers')
    or _restaurant_id is null or _restaurant_id not in (select public.my_restaurant_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(_ingredient_ids) as x(id) where not exists (
    select 1 from public.ingredients i where i.id = x.id and i.restaurant_id = _restaurant_id)) then
    raise exception 'not_found';
  end if;
  if _current.id is null then
    -- Suppliers are never deleted, so the next number is the count plus one.
    perform pg_advisory_xact_lock(hashtextextended('supplier-code:' || _restaurant_id, 0));
    insert into public.suppliers (id, restaurant_id, code, name, contact_person, phone, address, payment_terms_days)
      select _id, _restaurant_id, 'SUP-' || lpad((count(*) + 1)::text, greatest(4, length((count(*) + 1)::text)), '0'), btrim(_name),
        nullif(btrim(_contact_person), ''), nullif(btrim(_phone), ''), nullif(btrim(_address), ''), coalesce(_payment_terms_days, 0)
      from public.suppliers where restaurant_id = _restaurant_id;
  else
    _before := public.supplier_snapshot(_id);
    update public.suppliers set name = btrim(_name), contact_person = nullif(btrim(_contact_person), ''), phone = nullif(btrim(_phone), ''),
      address = nullif(btrim(_address), ''), payment_terms_days = coalesce(_payment_terms_days, 0), updated_at = now() where id = _id;
    delete from public.supplier_ingredients where supplier_id = _id and ingredient_id <> all(_ingredient_ids);
  end if;
  insert into public.supplier_ingredients (supplier_id, ingredient_id) select distinct _id, unnest(_ingredient_ids) on conflict do nothing;
  perform public.log_change('supplier', _id, btrim(_name), array(select id from public.branches where restaurant_id = _restaurant_id),
    _before, public.supplier_snapshot(_id));
end $$;

create function public.set_supplier_active(_id uuid, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _supplier public.suppliers;
begin
  select * into _supplier from public.suppliers where id = _id for update;
  if not public.can_do('suppliers.manage') or not public.can_use_module('suppliers')
    or _supplier.id is null or _supplier.restaurant_id not in (select public.my_restaurant_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _supplier.is_active = _is_active then return; end if;
  if not _is_active and exists (select 1 from public.purchase_orders where supplier_id = _id and status in ('pending', 'approved')) then
    raise exception 'supplier_in_use';
  end if;
  update public.suppliers set is_active = _is_active, updated_at = now() where id = _id;
  perform public.log_stock_action(case when _is_active then 'reactivated' else 'deactivated' end, 'supplier', _id, _supplier.name,
    array(select id from public.branches where restaurant_id = _supplier.restaurant_id),
    jsonb_build_object('is_active', not _is_active), jsonb_build_object('is_active', _is_active));
end $$;

create function public.require_active_supplier(_supplier_id uuid, _branch_id uuid) returns public.suppliers
language plpgsql security definer set search_path = '' as $$
declare _supplier public.suppliers;
begin
  select s.* into _supplier from public.suppliers s join public.branches b on b.restaurant_id = s.restaurant_id
    where s.id = _supplier_id and b.id = _branch_id and s.is_active for share of s;
  if not found then raise exception 'supplier_unavailable'; end if;
  return _supplier;
end $$;

-- ---------------------------------------------------------------- purchase requests

create function public.purchase_line_text(_name text, _quantity numeric, _unit public.stock_unit, _price numeric) returns text
language sql immutable set search_path = '' as $$
  select _name || ': ' || trim_scale(_quantity) || ' ' || _unit || ' at ₱' || to_char(_price, 'FM999,999,990.00')
$$;

-- Checks the lines of a request or an order. Input: [{"ingredient_id", "quantity", "unit", "price"}]
create function public.read_purchase_lines(_branch_id uuid, _lines jsonb)
returns table (item_id uuid, amount numeric, measure public.stock_unit, factor numeric, price numeric)
language plpgsql security definer set search_path = '' as $$
declare _line record; _item public.ingredients; _seen uuid[] := '{}';
begin
  for _line in select * from jsonb_to_recordset(_lines) as l(ingredient_id uuid, quantity numeric, unit public.stock_unit, price numeric) loop
    select i.* into _item from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
      where i.id = _line.ingredient_id and b.id = _branch_id for share of i;
    if not found then raise exception 'not_found'; end if;
    if _item.id = any(_seen) then raise exception 'item_repeated' using detail = _item.name; end if;
    _seen := _seen || _item.id;
    if not _item.is_active then raise exception 'ingredient_inactive' using detail = _item.name; end if;
    item_id := _item.id; amount := round(_line.quantity, 4); measure := _line.unit; price := round(_line.price, 4);
    factor := public.unit_factor(_item.id, _line.unit);
    if factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
    if coalesce(amount, 0) <= 0 then raise exception 'quantity_required' using detail = _item.name; end if;
    if coalesce(price, 0) <= 0 then raise exception 'price_required' using detail = _item.name; end if;
    return next;
  end loop;
end $$;

create function public.purchase_request_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'supplier', (select s.name from public.suppliers s where s.id = r.supplier_id), 'required_date', r.required_date, 'total', r.total,
    'requested_by', (select p.full_name from public.employee_profiles p where p.id = r.requested_by), 'reason', nullif(r.reason, ''),
    'items', (select jsonb_agg(public.purchase_line_text(i.name, l.quantity, l.unit, l.unit_price) order by i.name)
      from public.purchase_request_lines l join public.ingredients i on i.id = l.ingredient_id where l.request_id = r.id)))
  from public.purchase_requests r where r.id = _id
$$;

create function public.decide_purchase_request(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.purchase_requests;
begin
  update public.purchase_requests set status = case when _approve then 'approved' else 'rejected' end::public.purchase_request_status,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id returning * into _request;
  perform public.log_stock_action(_request.status::text, 'purchase_request', _id, _request.reference, array[_request.branch_id], null,
    public.purchase_request_snapshot(_id) || jsonb_strip_nulls(jsonb_build_object('review_note', _request.review_note)));
end $$;

-- Saves a draft, or sends it for approval. _id comes from the open form, so sending twice makes one request.
create function public.save_purchase_request(
  _id uuid, _branch_id uuid, _supplier_id uuid, _required_date date, _reason text, _lines jsonb, _submit boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _current public.purchase_requests;
begin
  perform public.require_purchase_permission('purchasing.request', 'purchasing', _branch_id);
  select * into _current from public.purchase_requests where id = _id for update;
  if _current.id is not null and (_current.requested_by <> auth.uid() or _current.branch_id not in (select public.my_branch_ids())) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _current.id is null or _current.status = 'draft' then
    if _supplier_id is not null then perform public.require_active_supplier(_supplier_id, _branch_id); end if;
    insert into public.purchase_requests (id, branch_id, supplier_id, reason, required_date, requested_by)
      values (_id, _branch_id, _supplier_id, btrim(coalesce(_reason, '')), _required_date, auth.uid())
      on conflict (id) do update set branch_id = excluded.branch_id, supplier_id = excluded.supplier_id, reason = excluded.reason,
        required_date = excluded.required_date;
    delete from public.purchase_request_lines where request_id = _id;
    insert into public.purchase_request_lines (request_id, ingredient_id, quantity, unit, unit_factor, unit_price)
      select _id, l.item_id, l.amount, l.measure, l.factor, l.price from public.read_purchase_lines(_branch_id, _lines) l;
    update public.purchase_requests set total = (
      select coalesce(sum(round(l.quantity * l.unit_price, 2)), 0) from public.purchase_request_lines l where l.request_id = _id) where id = _id;
    if _submit then
      if not exists (select 1 from public.purchase_request_lines where request_id = _id) then raise exception 'items_required'; end if;
      perform public.require_reason(_reason);
      if _required_date is null or _required_date < public.manila_today() then raise exception 'date_passed'; end if;
      update public.purchase_request_lines set stock_when_sent = public.visible_stock(ingredient_id, _branch_id) where request_id = _id;
      update public.purchase_requests set status = 'pending', submitted_at = now() where id = _id;
      perform public.log_stock_action('submitted', 'purchase_request', _id, (select reference from public.purchase_requests where id = _id),
        array[_branch_id], null, public.purchase_request_snapshot(_id));
      if public.my_role() = 'owner' then perform public.decide_purchase_request(_id, true, null); end if;
    end if;
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.purchase_requests where id = _id);
end $$;

create function public.review_purchase_request(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.purchase_requests;
begin
  select * into _request from public.purchase_requests where id = _id for update;
  perform public.require_approval(_request.branch_id, 'purchase', _request.total, array[_request.requested_by]);
  if _request.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not _approve then perform public.require_reason(_note); end if;
  perform public.decide_purchase_request(_id, _approve, _note);
end $$;

create function public.cancel_purchase_request(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.purchase_requests;
begin
  select * into _request from public.purchase_requests where id = _id for update;
  perform public.require_purchase_permission('purchasing.request', 'purchasing', _request.branch_id);
  if _request.requested_by <> auth.uid()
    and not public.can_approve_amount(_request.branch_id, 'purchase', _request.total, array[_request.requested_by]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _request.status not in ('draft', 'pending', 'approved') then raise exception 'already_reviewed'; end if;
  if exists (select 1 from public.purchase_orders where request_id = _id and status <> 'cancelled') then raise exception 'has_order'; end if;
  if _request.status <> 'draft' then perform public.require_reason(_reason); end if;
  update public.purchase_requests set status = 'cancelled' where id = _id;
  perform public.log_stock_action('cancelled', 'purchase_request', _id, _request.reference, array[_request.branch_id],
    jsonb_build_object('status', _request.status), jsonb_strip_nulls(jsonb_build_object('status', 'cancelled', 'reason', nullif(btrim(_reason), ''))));
end $$;

-- ---------------------------------------------------------------- purchase orders

create function public.purchase_order_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'supplier', (select s.name from public.suppliers s where s.id = o.supplier_id), 'expected_date', o.expected_date,
    'payment_terms_days', o.payment_terms_days, 'discount', o.discount, 'tax_mode', o.tax_mode, 'tax', o.tax, 'total', o.total,
    'items', (select jsonb_agg(public.purchase_line_text(i.name, l.quantity, l.unit, l.unit_price) order by i.name)
      from public.purchase_order_lines l join public.ingredients i on i.id = l.ingredient_id where l.order_id = o.id))
  from public.purchase_orders o where o.id = _id
$$;

create function public.decide_purchase_order(_id uuid, _approve boolean, _by uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.purchase_orders;
begin
  update public.purchase_orders set status = case when _approve then 'approved' else 'rejected' end::public.purchase_order_status,
    reviewed_by = _by, reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id returning * into _order;
  -- The person placing an order that matches its request did not approve it, so the log does not say so.
  perform public.log_stock_action(case when _by <> auth.uid() then 'matched' else _order.status::text end, 'purchase_order', _id, _order.reference,
    array[_order.branch_id], null, jsonb_strip_nulls(jsonb_build_object('total', _order.total, 'review_note', _order.review_note,
      'approved_by', case when _by <> auth.uid() then (select full_name from public.employee_profiles where id = _by) end)));
end $$;

-- Creates the order for an approved request, or changes one that has no delivery yet.
-- An order that stays within its approved request needs no second approval. Any other order, and any later change to
-- supplier, items, prices, discount, tax or terms, waits for approval again.
create function public.save_purchase_order(
  _id uuid, _request_id uuid, _supplier_id uuid, _expected_date date, _payment_terms_days int, _discount numeric,
  _tax_mode public.purchase_tax_mode, _lines jsonb, _reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _current public.purchase_orders; _request public.purchase_requests; _before jsonb; _after jsonb;
  _rate numeric; _subtotal numeric; _tax numeric; _covered boolean; _reference text; _checked jsonb;
begin
  select * into _current from public.purchase_orders where id = _id for update;
  _request_id := coalesce(_current.request_id, _request_id);
  select * into _request from public.purchase_requests where id = _request_id for update;
  perform public.require_purchase_permission('purchasing.order', 'purchasing', _request.branch_id);
  if _request.status <> 'approved' then raise exception 'request_not_approved'; end if;

  if _current.id is null then
    if exists (select 1 from public.purchase_orders where request_id = _request_id and status <> 'cancelled') then
      raise exception 'has_order' using errcode = '23505';
    end if;
  else
    -- The same form sent twice: the order is already there.
    if _reason is null and _current.created_by = auth.uid() then
      return jsonb_build_object('reference', _current.reference, 'status', _current.status);
    end if;
    if _current.status not in ('pending', 'approved', 'rejected') then raise exception 'order_not_open'; end if;
    if exists (select 1 from public.stock_receipts where order_id = _id and status in ('pending', 'posted')) then raise exception 'has_deliveries'; end if;
    perform public.require_reason(_reason);
    _before := public.purchase_order_snapshot(_id);
  end if;
  perform public.require_active_supplier(_supplier_id, _request.branch_id);
  if _expected_date is null or _expected_date < public.manila_today() then raise exception 'date_passed'; end if;

  select jsonb_agg(to_jsonb(l)), sum(round(l.amount * l.price, 2)) into _checked, _subtotal from public.read_purchase_lines(_request.branch_id, _lines) l;
  if _checked is null then raise exception 'items_required'; end if;
  if exists (select 1 from jsonb_array_elements(_checked) l where not exists (
    select 1 from public.purchase_request_lines r where r.request_id = _request_id and r.ingredient_id = (l ->> 'item_id')::uuid)) then
    raise exception 'not_requested';
  end if;

  _discount := round(coalesce(_discount, 0), 2);
  if _discount < 0 or _discount >= _subtotal then raise exception 'discount_too_high'; end if;
  select s.vat_rate_pct into _rate from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id where b.id = _request.branch_id;
  _tax := public.purchase_tax(_subtotal - _discount, _tax_mode, _rate);

  insert into public.purchase_orders (id, request_id, branch_id, supplier_id, expected_date, payment_terms_days, discount, tax_mode, tax_rate_pct,
      subtotal, tax, total, status, created_by, submitted_by)
    values (_id, _request_id, _request.branch_id, _supplier_id, _expected_date, _payment_terms_days, _discount, _tax_mode, _rate,
      _subtotal, _tax, _subtotal - _discount + case when _tax_mode = 'added' then _tax else 0 end, 'pending', auth.uid(), auth.uid())
    on conflict (id) do update set supplier_id = excluded.supplier_id, expected_date = excluded.expected_date,
      payment_terms_days = excluded.payment_terms_days, discount = excluded.discount, tax_mode = excluded.tax_mode, tax_rate_pct = excluded.tax_rate_pct,
      subtotal = excluded.subtotal, tax = excluded.tax, total = excluded.total;
  delete from public.purchase_order_lines where order_id = _id;
  insert into public.purchase_order_lines (order_id, ingredient_id, quantity, unit, unit_factor, unit_price)
    select _id, l.item_id, l.amount, l.measure, l.factor, l.price
    from jsonb_to_recordset(_checked) as l(item_id uuid, amount numeric, measure public.stock_unit, factor numeric, price numeric);

  _after := public.purchase_order_snapshot(_id);
  select reference into _reference from public.purchase_orders where id = _id;
  perform public.log_change('purchase_order', _id, _reference, array[_request.branch_id], _before, _after,
    jsonb_strip_nulls(jsonb_build_object('reason', nullif(btrim(_reason), ''), 'request', case when _before is null then _request.reference end)));

  if _before is null then
    select _supplier_id is not distinct from _request.supplier_id and o.total <= _request.total and not exists (
        select 1 from public.purchase_order_lines l join public.purchase_request_lines r on r.request_id = _request_id and r.ingredient_id = l.ingredient_id
        where l.order_id = _id and (l.quantity * l.unit_factor > r.quantity * r.unit_factor + 0.00005
          or l.unit_price / l.unit_factor > r.unit_price / r.unit_factor + 0.00005))
      into _covered from public.purchase_orders o where o.id = _id;
    if _covered then perform public.decide_purchase_order(_id, true, _request.reviewed_by, null);
    elsif public.my_role() = 'owner' then perform public.decide_purchase_order(_id, true, auth.uid(), null); end if;
  elsif _current.status = 'rejected' or _before - 'expected_date' <> _after - 'expected_date' then
    update public.purchase_orders set status = 'pending', submitted_by = auth.uid(), submitted_at = now(), reviewed_by = null, reviewed_at = null, review_note = null
      where id = _id;
    if public.my_role() = 'owner' then perform public.decide_purchase_order(_id, true, auth.uid(), null); end if;
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.purchase_orders where id = _id);
end $$;

create function public.purchase_order_makers(_order public.purchase_orders) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array[_order.submitted_by, _order.created_by, (select requested_by from public.purchase_requests where id = _order.request_id)]
$$;

create function public.review_purchase_order(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.purchase_orders;
begin
  select * into _order from public.purchase_orders where id = _id for update;
  perform public.require_approval(_order.branch_id, 'purchase', _order.total, public.purchase_order_makers(_order));
  if _order.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not _approve then perform public.require_reason(_note); end if;
  perform public.decide_purchase_order(_id, _approve, auth.uid(), _note);
end $$;

-- Cancels an order nothing was delivered for, or closes the undelivered rest of a partly delivered one.
create function public.close_purchase_order(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.purchase_orders; _status public.purchase_order_status;
begin
  select * into _order from public.purchase_orders where id = _id for update;
  perform public.require_purchase_permission('purchasing.order', 'purchasing', _order.branch_id);
  if _order.status not in ('pending', 'approved', 'rejected') then raise exception 'order_not_open'; end if;
  if exists (select 1 from public.stock_receipts where order_id = _id and status = 'pending') then raise exception 'has_deliveries'; end if;
  perform public.require_reason(_reason);
  _status := case when exists (select 1 from public.stock_receipts where order_id = _id and status = 'posted') then 'completed' else 'cancelled' end;
  update public.purchase_orders set status = _status, closed_by = auth.uid(), closed_at = now(), close_reason = btrim(_reason) where id = _id;
  perform public.log_stock_action(case when _status = 'completed' then 'closed' else 'cancelled' end, 'purchase_order', _id, _order.reference,
    array[_order.branch_id], jsonb_build_object('status', _order.status), jsonb_build_object('status', _status, 'reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- stock receiving

create function public.stock_receipt_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'order', o.reference, 'supplier', s.name, 'document_no', r.document_no, 'total', r.total, 'due_date', r.due_date,
    'received_by', (select p.full_name from public.employee_profiles p where p.id = r.received_by),
    'items', (select jsonb_agg(public.purchase_line_text(i.name, n.accepted_quantity, n.unit, n.unit_price)
        || case when n.rejected_quantity > 0 then ', rejected ' || trim_scale(n.rejected_quantity) || ' ' || n.unit else '' end order by i.name)
      from public.stock_receipt_lines n join public.ingredients i on i.id = n.ingredient_id where n.receipt_id = r.id),
    'issues', (select nullif(jsonb_agg(x ->> 'code'), '[]') from jsonb_array_elements(r.issues) x), 'reason', r.remarks))
  from public.stock_receipts r join public.purchase_orders o on o.id = r.order_id join public.suppliers s on s.id = r.supplier_id where r.id = _id
$$;

-- Adds the accepted quantities to stock at their real cost, through the same ledger as every other movement.
create function public.post_stock_receipt(_id uuid, _approved_by uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _receipt public.stock_receipts; _line record; _reason text;
begin
  select * into _receipt from public.stock_receipts where id = _id;
  select _receipt.reference || ', ' || o.reference || ', ' || s.name || ', document ' || _receipt.document_no into _reason
    from public.purchase_orders o join public.suppliers s on s.id = o.supplier_id where o.id = _receipt.order_id;
  for _line in select n.*, i.name from public.stock_receipt_lines n join public.ingredients i on i.id = n.ingredient_id
    where n.receipt_id = _id and n.accepted_quantity > 0 order by n.ingredient_id loop
    -- "2 sacks" must still mean what it meant when it was ordered.
    if _line.unit_factor is distinct from public.unit_factor(_line.ingredient_id, _line.unit) then
      raise exception 'conversion_changed' using detail = _line.name;
    end if;
    perform public.post_stock_movement('receipt:' || _id || ':' || _line.ingredient_id, 'receiving', _receipt.branch_id, _line.storage_location_id,
      _line.ingredient_id, _line.accepted_quantity, _line.unit, _line.net_cost, _reason, _receipt.received_by, _approved_by);
  end loop;
  update public.stock_receipts set status = 'posted', reviewed_by = _approved_by, reviewed_at = case when _approved_by is not null then now() end,
    review_note = nullif(btrim(_note), '') where id = _id;
  if _receipt.is_final or not exists (select 1 from public.purchase_order_lines l where l.order_id = _receipt.order_id
    and l.quantity > public.accepted_so_far(_receipt.order_id, l.ingredient_id, true)) then
    update public.purchase_orders set status = 'completed' where id = _receipt.order_id and status = 'approved';
  end if;
  perform public.log_stock_action('posted', 'stock_receipt', _id, _receipt.reference, array[_receipt.branch_id], null,
    public.stock_receipt_snapshot(_id) || jsonb_strip_nulls(jsonb_build_object('review_note', nullif(btrim(_note), ''))));
end $$;

create function public.document_uploaded(_path text, _branch_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select _path like _branch_id || '/%' and exists (select 1 from storage.objects o where o.bucket_id = 'purchase-documents' and o.name = _path)
$$;

-- _lines: [{"ingredient_id", "delivered", "rejected", "price", "storage_location_id", "expiry_date", "condition", "remarks"}]
-- _id comes from the open form: sending it twice returns the first result, so one delivery enters stock once.
create function public.record_stock_receipt(
  _id uuid, _order_id uuid, _document_type text, _document_no text, _document_date date, _discount numeric,
  _tax_mode public.purchase_tax_mode, _is_final boolean, _document_path text, _remarks text, _lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _order public.purchase_orders; _settings public.restaurant_settings; _line record; _ordered record;
  _subtotal numeric := 0; _tax numeric; _total numeric; _order_factor numeric; _factor numeric; _issues jsonb := '[]'; _accepted numeric;
begin
  select * into _order from public.purchase_orders where id = _order_id for update;
  perform public.require_purchase_permission('receiving.record', 'stock-receiving', _order.branch_id);
  if exists (select 1 from public.stock_receipts where id = _id and received_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_receipts where id = _id);
  end if;
  if _order.status <> 'approved' then raise exception 'order_not_open'; end if;
  if coalesce(public.document_key(_document_no), '') = '' then raise exception 'document_required'; end if;
  if _document_date is null or _document_date not between public.manila_today() - 365 and public.manila_today() then raise exception 'document_date'; end if;
  if _document_path is not null and not public.document_uploaded(_document_path, _order.branch_id) then raise exception 'document_missing'; end if;
  select s.* into _settings from public.restaurant_settings s join public.branches b on b.restaurant_id = s.restaurant_id where b.id = _order.branch_id;

  insert into public.stock_receipts (id, order_id, branch_id, supplier_id, document_type, document_no, document_date, due_date, discount, tax_mode,
      tax_rate_pct, subtotal, tax, total, is_final, document_path, remarks, received_by)
    values (_id, _order_id, _order.branch_id, _order.supplier_id, _document_type, btrim(_document_no), _document_date,
      _document_date + _order.payment_terms_days, 0, _tax_mode, _settings.vat_rate_pct, 0, 0, 0, coalesce(_is_final, false), _document_path,
      nullif(btrim(_remarks), ''), auth.uid());
  _order_factor := public.purchase_cost_factor(_order.branch_id, _order.subtotal, _order.tax, _order.total);

  for _line in select * from jsonb_to_recordset(_lines) as l(ingredient_id uuid, delivered numeric, rejected numeric, price numeric,
    storage_location_id uuid, expiry_date date, condition public.item_condition, remarks text) loop
    select o.*, i.name into _ordered from public.purchase_order_lines o join public.ingredients i on i.id = o.ingredient_id
      where o.order_id = _order_id and o.ingredient_id = _line.ingredient_id;
    if not found then raise exception 'not_ordered'; end if;
    _line.delivered := round(coalesce(_line.delivered, 0), 4);
    _line.rejected := round(coalesce(_line.rejected, 0), 4);
    if _line.delivered = 0 then continue; end if;
    _accepted := _line.delivered - _line.rejected;
    if _line.delivered < 0 or _line.rejected < 0 or _accepted < 0 then raise exception 'rejected_too_high' using detail = _ordered.name; end if;
    if coalesce(_line.price, 0) <= 0 then raise exception 'price_required' using detail = _ordered.name; end if;
    if _line.rejected > 0 and coalesce(_line.condition, 'good') = 'good' then raise exception 'condition_required' using detail = _ordered.name; end if;
    if _accepted > 0 and _line.expiry_date < public.manila_today() then raise exception 'expired' using detail = _ordered.name; end if;
    if _accepted > 0 and not exists (select 1 from public.storage_locations l
      where l.id = _line.storage_location_id and l.branch_id = _order.branch_id and l.is_active) then
      raise exception 'location_unavailable' using detail = _ordered.name;
    end if;
    insert into public.stock_receipt_lines (receipt_id, ingredient_id, expected_quantity, delivered_quantity, rejected_quantity, unit, unit_factor,
        unit_price, order_net_cost, net_cost, storage_location_id, expiry_date, condition, remarks)
      values (_id, _line.ingredient_id, greatest(_ordered.quantity - public.accepted_so_far(_order_id, _line.ingredient_id), 0), _line.delivered,
        _line.rejected, _ordered.unit, _ordered.unit_factor, round(_line.price, 4), round(_ordered.unit_price * _order_factor, 6), 0,
        case when _accepted > 0 then _line.storage_location_id end, _line.expiry_date, coalesce(_line.condition, 'good'), nullif(btrim(_line.remarks), ''));
    _subtotal := _subtotal + round(_accepted * round(_line.price, 4), 2);
    if _line.rejected > _line.delivered * _settings.quantity_tolerance_pct / 100 then
      _issues := _issues || jsonb_build_object('code', 'rejected', 'item', _ordered.name, 'expected', _line.delivered, 'actual', _line.rejected, 'unit', _ordered.unit);
    end if;
  end loop;
  if not exists (select 1 from public.stock_receipt_lines where receipt_id = _id) then raise exception 'items_required'; end if;

  -- Money: only what was accepted is owed.
  _discount := case when _subtotal > 0 then round(coalesce(_discount, 0), 2) else 0 end;
  if _discount < 0 or (_subtotal > 0 and _discount >= _subtotal) then raise exception 'discount_too_high'; end if;
  _tax := public.purchase_tax(_subtotal - _discount, _tax_mode, _settings.vat_rate_pct);
  _total := _subtotal - _discount + case when _tax_mode = 'added' then _tax else 0 end;
  _factor := public.purchase_cost_factor(_order.branch_id, _subtotal, _tax, _total);
  update public.stock_receipt_lines set net_cost = round(unit_price * _factor, 6) where receipt_id = _id;
  if _total > 0 and exists (select 1 from public.stock_receipts where supplier_id = _order.supplier_id
    and document_key = public.document_key(_document_no) and status in ('pending', 'posted') and total > 0) then
    raise exception 'duplicate_document' using errcode = '23505';
  end if;

  for _ordered in select l.*, i.name, i.base_unit, public.accepted_so_far(_order_id, l.ingredient_id) as accepted, n.net_cost, n.order_net_cost, n.accepted_quantity as received
    from public.purchase_order_lines l join public.ingredients i on i.id = l.ingredient_id
    left join public.stock_receipt_lines n on n.receipt_id = _id and n.ingredient_id = l.ingredient_id
    where l.order_id = _order_id order by i.name loop
    if _ordered.net_cost is not null and _ordered.accepted > _ordered.quantity * (1 + _settings.quantity_tolerance_pct / 100) then
      _issues := _issues || jsonb_build_object('code', 'over', 'item', _ordered.name, 'expected', _ordered.quantity, 'actual', _ordered.accepted, 'unit', _ordered.unit);
    elsif _is_final and _ordered.accepted < _ordered.quantity * (1 - _settings.quantity_tolerance_pct / 100) then
      _issues := _issues || jsonb_build_object('code', 'short', 'item', _ordered.name, 'expected', _ordered.quantity, 'actual', _ordered.accepted, 'unit', _ordered.unit);
    end if;
    if _ordered.received > 0 and abs(_ordered.net_cost - _ordered.order_net_cost) > _ordered.order_net_cost * _settings.price_tolerance_pct / 100 + 0.000001 then
      _issues := _issues || jsonb_build_object('code', 'price', 'item', _ordered.name, 'expected', _ordered.order_net_cost, 'actual', _ordered.net_cost, 'unit', _ordered.unit);
    end if;
  end loop;
  -- Ordering and receiving by one person is how missing deliveries stay hidden.
  if auth.uid() in (_order.created_by, _order.submitted_by) then _issues := _issues || jsonb_build_object('code', 'same_person'); end if;
  if _document_path is null then _issues := _issues || jsonb_build_object('code', 'no_photo'); end if;

  update public.stock_receipts set discount = _discount, subtotal = _subtotal, tax = _tax, total = _total, issues = _issues where id = _id;
  if public.my_role() = 'owner' then
    perform public.post_stock_receipt(_id, auth.uid(), null);
  elsif _issues = '[]' then
    perform public.post_stock_receipt(_id, null, null);
  else
    perform public.log_stock_action('submitted', 'stock_receipt', _id, (select reference from public.stock_receipts where id = _id),
      array[_order.branch_id], null, public.stock_receipt_snapshot(_id));
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_receipts where id = _id);
end $$;

create function public.review_stock_receipt(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _receipt public.stock_receipts;
begin
  -- The order is locked first everywhere, so two people can never wait for each other.
  perform 1 from public.purchase_orders where id = (select order_id from public.stock_receipts where id = _id) for update;
  select * into _receipt from public.stock_receipts where id = _id for update;
  perform public.require_approval(_receipt.branch_id, 'purchase', _receipt.total, array[_receipt.received_by]);
  if _receipt.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if _approve then
    perform public.post_stock_receipt(_id, auth.uid(), _note);
  else
    perform public.require_reason(_note);
    update public.stock_receipts set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(_note) where id = _id;
    perform public.log_stock_action('rejected', 'stock_receipt', _id, _receipt.reference, array[_receipt.branch_id], null,
      public.stock_receipt_snapshot(_id) || jsonb_build_object('review_note', btrim(_note)));
  end if;
end $$;

-- Takes the delivery back out of stock and cancels its bill. The original stays on record.
create function public.reverse_stock_receipt(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _receipt public.stock_receipts; _movement public.stock_movements;
begin
  perform 1 from public.purchase_orders where id = (select order_id from public.stock_receipts where id = _id) for update;
  select * into _receipt from public.stock_receipts where id = _id for update;
  perform public.require_approval(_receipt.branch_id, 'purchase', _receipt.total, array[_receipt.received_by]);
  if _receipt.status <> 'posted' then raise exception 'cannot_reverse'; end if;
  perform public.require_reason(_reason);
  if exists (select 1 from public.supplier_payment_lines n join public.supplier_payments p on p.id = n.payment_id
    where n.receipt_id = _id and p.status in ('pending', 'approved', 'paid')) then raise exception 'has_payments'; end if;
  for _movement in select m.* from public.stock_movements m
    where m.source_key in (select 'receipt:' || _id || ':' || n.ingredient_id from public.stock_receipt_lines n where n.receipt_id = _id) order by m.ingredient_id loop
    perform public.post_stock_movement('receipt-reversal:' || _id || ':' || _movement.ingredient_id, 'reversal', _movement.branch_id, _movement.storage_location_id,
      _movement.ingredient_id, null, _movement.unit, null, _receipt.reference || ' reversed: ' || left(btrim(_reason), 440), auth.uid(), auth.uid(), _movement.id);
  end loop;
  update public.stock_receipts set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = btrim(_reason) where id = _id;
  update public.purchase_orders set status = 'approved', closed_by = null, closed_at = null, close_reason = null
    where id = _receipt.order_id and status = 'completed';
  perform public.log_stock_action('reversed', 'stock_receipt', _id, _receipt.reference, array[_receipt.branch_id], null,
    public.stock_receipt_snapshot(_id) || jsonb_build_object('reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- supplier payments

create function public.supplier_payment_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'supplier', s.name, 'amount', p.amount, 'payment_method', m.name, 'payment_reference', p.payment_reference, 'paid_on', p.paid_on,
    'requested_by', (select e.full_name from public.employee_profiles e where e.id = p.requested_by), 'note', p.note,
    'bills', (select jsonb_agg(r.document_no || ' (' || r.reference || '): ₱' || to_char(n.amount, 'FM999,999,990.00') order by r.number)
      from public.supplier_payment_lines n join public.stock_receipts r on r.id = n.receipt_id where n.payment_id = p.id)))
  from public.supplier_payments p join public.suppliers s on s.id = p.supplier_id join public.payment_methods m on m.id = p.method_id where p.id = _id
$$;

create function public.decide_supplier_payment(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _payment public.supplier_payments;
begin
  update public.supplier_payments set status = case when _approve then 'approved' else 'rejected' end::public.supplier_payment_status,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id returning * into _payment;
  perform public.log_stock_action(_payment.status::text, 'supplier_payment', _id, _payment.reference, array[_payment.branch_id], null,
    public.supplier_payment_snapshot(_id) || jsonb_strip_nulls(jsonb_build_object('review_note', _payment.review_note)));
end $$;

-- _lines: [{"receipt_id", "amount"}]. Waiting and approved payments reserve their amount, so a bill cannot be paid twice.
create function public.request_supplier_payment(_id uuid, _branch_id uuid, _supplier_id uuid, _method_id uuid, _note text, _lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _line record; _bill public.stock_receipts; _amount numeric := 0;
begin
  perform public.require_purchase_permission('payments.record', 'suppliers', _branch_id);
  if exists (select 1 from public.supplier_payments where id = _id and requested_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.supplier_payments where id = _id);
  end if;
  perform 1 from public.payment_methods m join public.branches b on b.restaurant_id = m.restaurant_id where m.id = _method_id and b.id = _branch_id and m.is_active;
  if not found then raise exception 'method_unavailable'; end if;
  select coalesce(sum(l.amount), 0) into _amount from jsonb_to_recordset(_lines) as l(receipt_id uuid, amount numeric);
  if _amount <= 0 then raise exception 'amount_required'; end if;
  insert into public.supplier_payments (id, branch_id, supplier_id, method_id, amount, note, requested_by)
    values (_id, _branch_id, _supplier_id, _method_id, _amount, nullif(btrim(_note), ''), auth.uid());
  for _line in select * from jsonb_to_recordset(_lines) as l(receipt_id uuid, amount numeric) order by l.receipt_id loop
    select * into _bill from public.stock_receipts where id = _line.receipt_id and branch_id = _branch_id and supplier_id = _supplier_id and status = 'posted' for update;
    if not found then raise exception 'bill_unavailable'; end if;
    if _line.amount is null or _line.amount <= 0 or _line.amount <> round(_line.amount, 2) then raise exception 'amount_required'; end if;
    if _line.amount > _bill.total - public.receipt_payments(_bill.id, true) - public.receipt_payments(_bill.id, false) then
      raise exception 'over_balance' using detail = _bill.document_no;
    end if;
    insert into public.supplier_payment_lines (payment_id, receipt_id, amount) values (_id, _line.receipt_id, _line.amount);
  end loop;
  perform public.log_stock_action('submitted', 'supplier_payment', _id, (select reference from public.supplier_payments where id = _id),
    array[_branch_id], null, public.supplier_payment_snapshot(_id));
  if public.my_role() = 'owner' then perform public.decide_supplier_payment(_id, true, null); end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.supplier_payments where id = _id);
end $$;

create function public.review_supplier_payment(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _payment public.supplier_payments;
begin
  select * into _payment from public.supplier_payments where id = _id for update;
  perform public.require_approval(_payment.branch_id, 'payment', _payment.amount, array[_payment.requested_by]);
  if _payment.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not _approve then perform public.require_reason(_note); end if;
  perform public.decide_supplier_payment(_id, _approve, _note);
end $$;

create function public.cancel_supplier_payment(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _payment public.supplier_payments;
begin
  select * into _payment from public.supplier_payments where id = _id for update;
  perform public.require_purchase_permission('payments.record', 'suppliers', _payment.branch_id);
  if _payment.requested_by <> auth.uid() and not public.can_approve_amount(_payment.branch_id, 'payment', _payment.amount, array[_payment.requested_by]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _payment.status not in ('pending', 'approved') then raise exception 'already_reviewed'; end if;
  perform public.require_reason(_reason);
  update public.supplier_payments set status = 'cancelled' where id = _id;
  perform public.log_stock_action('cancelled', 'supplier_payment', _id, _payment.reference, array[_payment.branch_id],
    jsonb_build_object('status', _payment.status), jsonb_build_object('status', 'cancelled', 'reason', btrim(_reason)));
end $$;

-- After the money was handed over: when, its bank or GCash reference, and the photo of the proof.
create function public.complete_supplier_payment(_id uuid, _paid_on date, _payment_reference text, _proof_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare _payment public.supplier_payments; _needs_reference boolean;
begin
  select * into _payment from public.supplier_payments where id = _id for update;
  perform public.require_purchase_permission('payments.record', 'suppliers', _payment.branch_id);
  if _payment.status <> 'approved' then raise exception 'payment_not_approved'; end if;
  if _paid_on is null or _paid_on not between public.manila_today() - 365 and public.manila_today() then raise exception 'paid_date'; end if;
  select needs_reference into _needs_reference from public.payment_methods where id = _payment.method_id;
  if _needs_reference and coalesce(public.document_key(_payment_reference), '') = '' then raise exception 'reference_required'; end if;
  if _proof_path is not null and not public.document_uploaded(_proof_path, _payment.branch_id) then raise exception 'document_missing'; end if;
  if exists (select 1 from public.supplier_payments where method_id = _payment.method_id and status = 'paid'
    and reference_key = public.document_key(_payment_reference)) then raise exception 'duplicate_reference' using errcode = '23505'; end if;
  update public.supplier_payments set status = 'paid', paid_by = auth.uid(), paid_at = now(), paid_on = _paid_on,
    payment_reference = nullif(btrim(_payment_reference), ''), proof_path = _proof_path where id = _id;
  perform public.log_stock_action('paid', 'supplier_payment', _id, _payment.reference, array[_payment.branch_id], null, public.supplier_payment_snapshot(_id));
end $$;

create function public.reverse_supplier_payment(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _payment public.supplier_payments;
begin
  select * into _payment from public.supplier_payments where id = _id for update;
  perform public.require_approval(_payment.branch_id, 'payment', _payment.amount, array[_payment.requested_by, _payment.paid_by]);
  if _payment.status <> 'paid' then raise exception 'cannot_reverse'; end if;
  perform public.require_reason(_reason);
  update public.supplier_payments set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = btrim(_reason) where id = _id;
  perform public.log_stock_action('reversed', 'supplier_payment', _id, _payment.reference, array[_payment.branch_id], null,
    public.supplier_payment_snapshot(_id) || jsonb_build_object('reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- rules the owner sets

create function public.create_purchasing_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods (restaurant_id, name, needs_reference, created_at)
    select new.id, m.name, m.needs_reference, now() + m.position * interval '1 second'
    from (values ('Cash', false, 1), ('Bank transfer', true, 2), ('GCash', true, 3)) as m(name, needs_reference, position);
  insert into public.approval_limits (restaurant_id, role, purpose, max_amount) values (new.id, 'manager', 'purchase', 10000);
  return new;
end $$;

-- _limits: [{"role", "purpose", "max_amount"}]. A role that is left out may not approve; a null amount means no limit.
create function public.save_purchasing_rules(_restaurant_id uuid, _price_alert_pct numeric, _quantity_tolerance_pct numeric, _price_tolerance_pct numeric, _limits jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _before jsonb; _after jsonb; _describe text := $q$
  select coalesce(jsonb_agg(role || ', ' || purpose || ': ' || coalesce('₱' || to_char(max_amount, 'FM999,999,990.00'), 'no limit') order by purpose, role), '[]')
  from public.approval_limits where restaurant_id = $1 $q$;
begin
  if public.my_role() is distinct from 'owner' or not exists (select 1 from public.restaurants where id = _restaurant_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The settings trigger logs these three.
  update public.restaurant_settings set price_alert_pct = _price_alert_pct, quantity_tolerance_pct = _quantity_tolerance_pct,
    price_tolerance_pct = _price_tolerance_pct where restaurant_id = _restaurant_id;
  execute _describe into _before using _restaurant_id;
  delete from public.approval_limits where restaurant_id = _restaurant_id;
  insert into public.approval_limits (restaurant_id, role, purpose, max_amount)
    select _restaurant_id, l.role, l.purpose, l.max_amount from jsonb_to_recordset(_limits) as l(role public.app_role, purpose public.approval_purpose, max_amount numeric);
  execute _describe into _after using _restaurant_id;
  if _before <> _after then
    perform public.log_stock_action('updated', 'settings', _restaurant_id, (select name from public.restaurants where id = _restaurant_id),
      array(select id from public.branches where restaurant_id = _restaurant_id), jsonb_build_object('approval_limits', _before), jsonb_build_object('approval_limits', _after));
  end if;
end $$;

create function public.save_payment_method(_id uuid, _restaurant_id uuid, _name text, _needs_reference boolean, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _before public.payment_methods;
begin
  if public.my_role() is distinct from 'owner' then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into _before from public.payment_methods where id = _id for update;
  _restaurant_id := coalesce(_before.restaurant_id, _restaurant_id);
  insert into public.payment_methods (id, restaurant_id, name, needs_reference, is_active) values (_id, _restaurant_id, btrim(_name), _needs_reference, _is_active)
    on conflict (id) do update set name = excluded.name, needs_reference = excluded.needs_reference, is_active = excluded.is_active;
  perform public.log_change('payment_method', _id, btrim(_name), array(select id from public.branches where restaurant_id = _restaurant_id),
    case when _before.id is not null then jsonb_build_object('name', _before.name, 'needs_reference', _before.needs_reference, 'is_active', _before.is_active) end,
    jsonb_build_object('name', btrim(_name), 'needs_reference', _needs_reference, 'is_active', _is_active));
end $$;

create function public.list_purchasing_rules() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('restaurantId', s.restaurant_id, 'priceAlertPct', s.price_alert_pct,
    'quantityTolerancePct', s.quantity_tolerance_pct, 'priceTolerancePct', s.price_tolerance_pct,
    'limits', (select coalesce(jsonb_agg(jsonb_build_object('role', l.role, 'purpose', l.purpose, 'maxAmount', l.max_amount)), '[]')
      from public.approval_limits l where l.restaurant_id = s.restaurant_id),
    'methods', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'needsReference', m.needs_reference, 'isActive', m.is_active)
      order by m.created_at, m.name), '[]') from public.payment_methods m where m.restaurant_id = s.restaurant_id))), '[]')
  from public.restaurant_settings s
  where s.restaurant_id in (select public.my_restaurant_ids())
    and ((select public.can_use_module('settings')) or (select public.can_use_module('suppliers')) or (select public.can_use_module('stock-receiving')))
$$;

-- ---------------------------------------------------------------- what the screens read

create function public.list_suppliers() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'restaurantId', s.restaurant_id, 'code', s.code, 'name', s.name, 'contactPerson', s.contact_person, 'phone', s.phone,
    'address', s.address, 'paymentTermsDays', s.payment_terms_days, 'isActive', s.is_active,
    'products', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.name), '[]')
      from public.supplier_ingredients x join public.ingredients i on i.id = x.ingredient_id where x.supplier_id = s.id),
    'balance', case when (select public.can_do('purchasing.view_prices')) then coalesce(b.balance, 0) end,
    'overdue', case when (select public.can_do('purchasing.view_prices')) then coalesce(b.overdue, 0) end) order by s.name), '[]')
  from public.suppliers s
  left join lateral (
    select sum(r.total - public.receipt_payments(r.id, true)) as balance,
      sum(r.total - public.receipt_payments(r.id, true)) filter (where r.due_date < public.manila_today()) as overdue
    from public.stock_receipts r where r.supplier_id = s.id and r.status = 'posted' and r.branch_id in (select public.my_branch_ids())) b on true
  where s.restaurant_id in (select public.my_restaurant_ids())
    and ((select public.can_use_module('suppliers')) or (select public.can_use_module('purchasing')))
$$;

create function public.list_purchase_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.number desc), '[]') from (
    select r.id, r.number, r.reference, r.branch_id as "branchId", s.name as "supplier", r.status, r.required_date as "requiredDate",
      case when public.can_do('purchasing.view_prices') then r.total end as "total", p.full_name as "requestedBy", r.created_at as "createdAt",
      (select coalesce(jsonb_agg(i.name order by i.name), '[]') from public.purchase_request_lines l
        join public.ingredients i on i.id = l.ingredient_id where l.request_id = r.id) as "items",
      (select o.reference from public.purchase_orders o where o.request_id = r.id and o.status <> 'cancelled') as "orderReference"
    from public.purchase_requests r join public.employee_profiles p on p.id = r.requested_by left join public.suppliers s on s.id = r.supplier_id
    where (select public.can_use_module('purchasing')) and r.branch_id in (select public.my_branch_ids())
      and (r.status <> 'draft' or r.requested_by = auth.uid())
    order by r.number desc limit 300) x
$$;

-- Approvals, changes and cancellations of a document, from the audit log, without its amounts.
create function public.document_history(_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.occurred_at, 'by', a.actor_name, 'action', a.action, 'entity', a.entity,
    'label', a.entity_label, 'approvedBy', a.new_values ->> 'approved_by',
    'note', coalesce(a.new_values ->> 'review_note', case when a.action not in ('submitted', 'approved', 'posted') then a.new_values ->> 'reason' end)) order by a.id), '[]')
  from public.audit_logs a where a.entity_id = any(_ids)
$$;

create function public.last_purchase(_ingredient_id uuid, _branch_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('price', v.price, 'usual', coalesce(
      (select sum(h.price * h.quantity) / sum(h.quantity) from public.purchase_prices h
        where h.ingredient_id = _ingredient_id and h.branch_id = _branch_id and h.received_at >= now() - interval '180 days'), v.price))
  from public.purchase_prices v where v.ingredient_id = _ingredient_id and v.branch_id = _branch_id order by v.received_at desc limit 1
$$;

create function public.get_purchase_request(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'reference', r.reference, 'branchId', r.branch_id, 'supplierId', r.supplier_id, 'supplier', s.name, 'status', r.status,
    'reason', r.reason, 'requiredDate', r.required_date, 'total', case when public.can_do('purchasing.view_prices') then r.total end,
    'requestedBy', p.full_name, 'submittedAt', r.submitted_at, 'alertPct', t.price_alert_pct,
    'orderId', (select o.id from public.purchase_orders o where o.request_id = r.id and o.status <> 'cancelled'),
    'orderReference', (select o.reference from public.purchase_orders o where o.request_id = r.id and o.status <> 'cancelled'),
    'isMine', r.requested_by = auth.uid(),
    'canReview', r.status = 'pending' and public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.requested_by]),
    'canCancel', r.status in ('draft', 'pending', 'approved') and public.can_do('purchasing.request')
      and not exists (select 1 from public.purchase_orders o where o.request_id = r.id and o.status <> 'cancelled')
      and (r.requested_by = auth.uid() or public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.requested_by])),
    'canOrder', r.status = 'approved' and public.can_do('purchasing.order')
      and not exists (select 1 from public.purchase_orders o where o.request_id = r.id and o.status <> 'cancelled'),
    'history', public.document_history(array[r.id]),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('ingredientId', i.id, 'code', i.code, 'name', i.name, 'baseUnit', i.base_unit,
        'quantity', l.quantity, 'unit', l.unit, 'unitFactor', l.unit_factor,
        'unitPrice', case when public.can_do('purchasing.view_prices') then l.unit_price end,
        'stock', case when r.status in ('draft', 'pending') then public.visible_stock(i.id, r.branch_id) else l.stock_when_sent end,
        'lastPurchase', case when public.can_do('purchasing.view_prices') then public.last_purchase(i.id, r.branch_id) end) order by i.name), '[]')
      from public.purchase_request_lines l join public.ingredients i on i.id = l.ingredient_id where l.request_id = r.id))
  from public.purchase_requests r join public.employee_profiles p on p.id = r.requested_by
  join public.branches b on b.id = r.branch_id join public.restaurant_settings t on t.restaurant_id = b.restaurant_id
  left join public.suppliers s on s.id = r.supplier_id
  where r.id = _id and public.can_use_module('purchasing') and r.branch_id in (select public.my_branch_ids())
    and (r.status <> 'draft' or r.requested_by = auth.uid())
$$;

-- People who only receive see approved orders, without prices.
create function public.list_purchase_orders() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.number desc), '[]') from (
    select o.id, o.number, o.reference, o.branch_id as "branchId", s.name as "supplier", o.status, o.expected_date as "expectedDate",
      o.created_at as "createdAt", case when public.can_do('purchasing.view_prices') then o.total end as "total",
      (select jsonb_agg(i.name order by i.name) from public.purchase_order_lines l join public.ingredients i on i.id = l.ingredient_id where l.order_id = o.id) as "items",
      exists (select 1 from public.stock_receipts r where r.order_id = o.id and r.status = 'posted') as "hasDeliveries",
      exists (select 1 from public.stock_receipts r where r.order_id = o.id and r.status = 'pending') as "deliveryWaiting"
    from public.purchase_orders o join public.suppliers s on s.id = o.supplier_id
    where o.branch_id in (select public.my_branch_ids())
      and ((select public.can_use_module('purchasing')) or ((select public.can_use_module('stock-receiving')) and o.status in ('approved', 'completed')))
    order by o.status = 'approved' desc, o.number desc limit 300) x
$$;

create function public.get_purchase_order(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'reference', o.reference, 'branchId', o.branch_id, 'supplierId', o.supplier_id, 'supplier', s.name, 'status', o.status,
    'requestId', o.request_id, 'requestReference', q.reference, 'expectedDate', o.expected_date, 'paymentTermsDays', o.payment_terms_days,
    'taxMode', o.tax_mode, 'taxRatePct', o.tax_rate_pct,
    'amounts', case when public.can_do('purchasing.view_prices') then jsonb_build_object('subtotal', o.subtotal, 'discount', o.discount, 'tax', o.tax, 'total', o.total) end,
    'createdBy', p.full_name, 'createdAt', o.created_at, 'closeReason', o.close_reason,
    'alertPct', t.price_alert_pct, 'quantityTolerancePct', t.quantity_tolerance_pct, 'priceTolerancePct', t.price_tolerance_pct,
    'canReview', o.status = 'pending' and public.can_approve_amount(o.branch_id, 'purchase', o.total, public.purchase_order_makers(o)),
    'canEdit', o.status in ('pending', 'approved', 'rejected') and public.can_do('purchasing.order') and public.can_use_module('purchasing')
      and not exists (select 1 from public.stock_receipts r where r.order_id = o.id and r.status in ('pending', 'posted')),
    'canClose', o.status in ('pending', 'approved', 'rejected') and public.can_do('purchasing.order') and public.can_use_module('purchasing')
      and not exists (select 1 from public.stock_receipts r where r.order_id = o.id and r.status = 'pending'),
    'canReceive', o.status = 'approved' and public.can_do('receiving.record') and public.can_use_module('stock-receiving'),
    'orderedByMe', auth.uid() in (o.created_by, o.submitted_by),
    'history', public.document_history(array[o.request_id, o.id]),
    'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'reference', r.reference, 'documentNo', r.document_no, 'status', r.status,
        'receivedAt', r.received_at) order by r.number), '[]') from public.stock_receipts r where r.order_id = o.id),
    'lines', (select jsonb_agg(jsonb_build_object('ingredientId', i.id, 'code', i.code, 'name', i.name, 'baseUnit', i.base_unit,
        'quantity', l.quantity, 'unit', l.unit, 'unitFactor', l.unit_factor,
        'unitPrice', case when public.can_do('purchasing.view_prices') then l.unit_price end,
        'accepted', public.accepted_so_far(o.id, i.id, true), 'outstanding', greatest(l.quantity - public.accepted_so_far(o.id, i.id), 0),
        'storageLocationId', b.storage_location_id,
        'requested', case when public.can_do('purchasing.view_prices') then jsonb_build_object('quantity', n.quantity, 'unit', n.unit, 'unitPrice', n.unit_price) end,
        'lastPurchase', case when public.can_do('purchasing.view_prices') then public.last_purchase(i.id, o.branch_id) end) order by i.name)
      from public.purchase_order_lines l join public.ingredients i on i.id = l.ingredient_id
      left join public.purchase_request_lines n on n.request_id = o.request_id and n.ingredient_id = l.ingredient_id
      left join public.ingredient_branches b on b.ingredient_id = l.ingredient_id and b.branch_id = o.branch_id where l.order_id = o.id))
  from public.purchase_orders o join public.suppliers s on s.id = o.supplier_id join public.purchase_requests q on q.id = o.request_id
  join public.employee_profiles p on p.id = o.created_by join public.branches c on c.id = o.branch_id
  join public.restaurant_settings t on t.restaurant_id = c.restaurant_id
  where o.id = _id and o.branch_id in (select public.my_branch_ids())
    and (public.can_use_module('purchasing') or (public.can_use_module('stock-receiving') and o.status in ('approved', 'completed')))
$$;

-- The price of an issue is hidden from people who may not see prices; that there is one is not.
create function public.visible_issues(_issues jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.can_do('purchasing.view_prices') then _issues else
    (select coalesce(jsonb_agg(case when x ->> 'code' = 'price' then x - array['expected', 'actual', 'unit'] else x end), '[]') from jsonb_array_elements(_issues) x) end
$$;

create function public.list_stock_receipts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.number desc), '[]') from (
    select r.id, r.number, r.reference, r.branch_id as "branchId", s.name as "supplier", o.reference as "orderReference", r.document_no as "documentNo",
      r.status, r.received_at as "receivedAt", p.full_name as "receivedBy", public.visible_issues(r.issues) as "issues",
      case when public.can_do('purchasing.view_prices') then r.total end as "total"
    from public.stock_receipts r join public.suppliers s on s.id = r.supplier_id join public.purchase_orders o on o.id = r.order_id
    join public.employee_profiles p on p.id = r.received_by
    where (select public.can_use_module('stock-receiving')) and r.branch_id in (select public.my_branch_ids())
    order by r.number desc limit 300) x
$$;

create function public.get_stock_receipt(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'reference', r.reference, 'branchId', r.branch_id, 'supplierId', r.supplier_id, 'supplier', s.name, 'orderId', r.order_id,
    'orderReference', o.reference, 'documentType', r.document_type, 'documentNo', r.document_no, 'documentDate', r.document_date, 'dueDate', r.due_date,
    'isFinal', r.is_final, 'documentPath', case when public.can_do('purchasing.view_prices') or r.received_by = auth.uid() then r.document_path end,
    'hasDocument', r.document_path is not null, 'remarks', r.remarks, 'issues', public.visible_issues(r.issues), 'status', r.status,
    'receivedBy', p.full_name, 'receivedAt', r.received_at, 'reviewedBy', v.full_name, 'reviewedAt', r.reviewed_at, 'reviewNote', r.review_note,
    'reversedBy', w.full_name, 'reversedAt', r.reversed_at, 'reversalReason', r.reversal_reason, 'taxMode', r.tax_mode,
    'amounts', case when public.can_do('purchasing.view_prices') then jsonb_build_object('subtotal', r.subtotal, 'discount', r.discount, 'tax', r.tax, 'total', r.total,
      'paid', public.receipt_payments(r.id, true)) end,
    'canReview', r.status = 'pending' and public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.received_by]),
    'canReverse', r.status = 'posted' and public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.received_by])
      and public.receipt_payments(r.id, true) + public.receipt_payments(r.id, false) = 0,
    'lines', (select jsonb_agg(jsonb_build_object('ingredientId', i.id, 'name', i.name, 'baseUnit', i.base_unit, 'expected', n.expected_quantity,
        'delivered', n.delivered_quantity, 'rejected', n.rejected_quantity, 'accepted', n.accepted_quantity, 'unit', n.unit, 'unitFactor', n.unit_factor,
        'prices', case when public.can_do('purchasing.view_prices') then jsonb_build_object('unitPrice', n.unit_price, 'netCost', n.net_cost, 'orderNetCost', n.order_net_cost) end,
        'location', l.name, 'expiryDate', n.expiry_date, 'condition', n.condition, 'remarks', n.remarks,
        'movement', (select m.reference from public.stock_movements m where m.source_key = 'receipt:' || r.id || ':' || i.id)) order by i.name)
      from public.stock_receipt_lines n join public.ingredients i on i.id = n.ingredient_id
      left join public.storage_locations l on l.id = n.storage_location_id where n.receipt_id = r.id))
  from public.stock_receipts r join public.suppliers s on s.id = r.supplier_id join public.purchase_orders o on o.id = r.order_id
  join public.employee_profiles p on p.id = r.received_by left join public.employee_profiles v on v.id = r.reviewed_by
  left join public.employee_profiles w on w.id = r.reversed_by
  where r.id = _id and r.branch_id in (select public.my_branch_ids()) and public.can_use_module('stock-receiving')
$$;

-- Unpaid bills first, then the 300 newest. With a supplier, that supplier's whole list.
create function public.list_supplier_bills(_supplier_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x."dueDate", x.number), '[]') from (
    select b.*, b.total - b.paid as "outstanding", b.total - b.paid - b.waiting as "payable",
      b.total > b.paid and b."dueDate" < public.manila_today() as "overdue" from (
      select r.id, r.number, r.reference, r.document_no as "documentNo", r.document_date as "documentDate", r.due_date as "dueDate", r.received_at as "receivedAt",
        r.branch_id as "branchId", r.supplier_id as "supplierId", s.name as "supplier", o.reference as "orderReference", r.total,
        public.receipt_payments(r.id, true) as paid, public.receipt_payments(r.id, false) as waiting
      from public.stock_receipts r join public.suppliers s on s.id = r.supplier_id join public.purchase_orders o on o.id = r.order_id
      where r.status = 'posted' and r.total > 0 and r.branch_id in (select public.my_branch_ids()) and (_supplier_id is null or r.supplier_id = _supplier_id)
        and (select public.can_use_module('suppliers')) and (select public.can_do('purchasing.view_prices'))) b
    order by b.total > b.paid desc, b.number desc limit case when _supplier_id is null then 300 end) x
$$;

create function public.list_supplier_payments() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.number desc), '[]') from (
    select p.id, p.number, p.reference, p.branch_id as "branchId", p.supplier_id as "supplierId", s.name as "supplier", m.name as "method",
      m.needs_reference as "needsReference", p.amount, p.note, p.status,
      q.full_name as "requestedBy", p.requested_at as "requestedAt", v.full_name as "reviewedBy", p.reviewed_at as "reviewedAt", p.review_note as "reviewNote",
      y.full_name as "paidBy", p.paid_on as "paidOn", p.payment_reference as "paymentReference", p.proof_path as "proofPath",
      w.full_name as "reversedBy", p.reversed_at as "reversedAt", p.reversal_reason as "reversalReason",
      (select jsonb_agg(jsonb_build_object('receiptId', r.id, 'documentNo', r.document_no, 'amount', n.amount) order by r.number)
        from public.supplier_payment_lines n join public.stock_receipts r on r.id = n.receipt_id where n.payment_id = p.id) as "bills",
      p.status = 'pending' and public.can_approve_amount(p.branch_id, 'payment', p.amount, array[p.requested_by]) as "canReview",
      p.status in ('pending', 'approved') and public.can_do('payments.record')
        and (p.requested_by = auth.uid() or public.can_approve_amount(p.branch_id, 'payment', p.amount, array[p.requested_by])) as "canCancel",
      p.status = 'approved' and public.can_do('payments.record') as "canComplete",
      p.status = 'paid' and public.can_approve_amount(p.branch_id, 'payment', p.amount, array[p.requested_by, p.paid_by]) as "canReverse"
    from public.supplier_payments p join public.suppliers s on s.id = p.supplier_id join public.payment_methods m on m.id = p.method_id
    join public.employee_profiles q on q.id = p.requested_by left join public.employee_profiles v on v.id = p.reviewed_by
    left join public.employee_profiles y on y.id = p.paid_by left join public.employee_profiles w on w.id = p.reversed_by
    where (select public.can_use_module('suppliers')) and (select public.can_do('purchasing.view_prices')) and p.branch_id in (select public.my_branch_ids())
    order by p.status in ('pending', 'approved') desc, p.number desc limit 300) x
$$;

-- One row per ingredient that was ever bought, per base unit, with each supplier beside it.
create function public.list_purchase_prices() returns jsonb
language sql stable security definer set search_path = '' as $$
  with bought as materialized (
    select v.*, row_number() over (partition by v.ingredient_id, v.branch_id order by v.received_at desc) as age,
      row_number() over (partition by v.ingredient_id, v.branch_id, v.supplier_id order by v.received_at desc) as supplier_age
    from public.purchase_prices v
    where v.branch_id in (select public.my_branch_ids()) and (select public.can_do('purchasing.view_prices'))
      and ((select public.can_use_module('purchasing')) or (select public.can_use_module('suppliers')))
  )
  select coalesce(jsonb_agg(jsonb_build_object('ingredientId', i.id, 'code', i.code, 'name', i.name, 'unit', i.base_unit, 'branchId', l.branch_id,
    'latest', l.price, 'latestAt', l.received_at, 'previous', l.previous, 'usual', l.usual, 'average', a.average, 'lowest', a.lowest,
    'alert', coalesce(l.usual > 0 and l.price > l.usual * (1 + t.price_alert_pct / 100), false),
    'suppliers', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'latest', x.latest, 'latestAt', x.latest_at, 'average', x.average, 'lowest', x.lowest) order by x.latest)
      from (select b.supplier_id, max(b.price) filter (where b.supplier_age = 1) as latest, max(b.received_at) as latest_at,
          sum(b.price * b.quantity) / sum(b.quantity) as average, min(b.price) as lowest
        from bought b where b.ingredient_id = l.ingredient_id and b.branch_id = l.branch_id group by b.supplier_id) x
      join public.suppliers s on s.id = x.supplier_id),
    'history', (select jsonb_agg(jsonb_build_object('receiptId', h.receipt_id, 'at', h.received_at, 'supplier', s.name, 'price', h.price, 'quantity', h.quantity) order by h.received_at desc)
      from bought h join public.suppliers s on s.id = h.supplier_id where h.ingredient_id = l.ingredient_id and h.branch_id = l.branch_id and h.age <= 24)
    ) order by i.name), '[]')
  from bought l join public.ingredients i on i.id = l.ingredient_id
  join public.restaurant_settings t on t.restaurant_id = i.restaurant_id
  join lateral (select sum(b.price * b.quantity) / sum(b.quantity) as average, min(b.price) as lowest
    from bought b where b.ingredient_id = l.ingredient_id and b.branch_id = l.branch_id) a on true
  where l.age = 1
$$;

create function public.pending_purchase_documents() returns table (
  kind text, id uuid, reference text, branch_id uuid, title text, amount numeric, made_by uuid, made_at timestamptz, reviewable boolean)
language sql stable security definer set search_path = '' as $$
  select 'request', r.id, r.reference, r.branch_id, coalesce(s.name, 'No supplier chosen'), r.total, r.requested_by, r.submitted_at,
      public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.requested_by])
    from public.purchase_requests r left join public.suppliers s on s.id = r.supplier_id where r.status = 'pending'
  union all
  select 'order', o.id, o.reference, o.branch_id, s.name, o.total, o.submitted_by, o.submitted_at,
      public.can_approve_amount(o.branch_id, 'purchase', o.total, public.purchase_order_makers(o))
    from public.purchase_orders o join public.suppliers s on s.id = o.supplier_id where o.status = 'pending'
  union all
  select 'delivery', r.id, r.reference, r.branch_id, s.name, r.total, r.received_by, r.received_at,
      public.can_approve_amount(r.branch_id, 'purchase', r.total, array[r.received_by])
    from public.stock_receipts r join public.suppliers s on s.id = r.supplier_id where r.status = 'pending'
  union all
  select 'payment', p.id, p.reference, p.branch_id, s.name, p.amount, p.requested_by, p.requested_at,
      public.can_approve_amount(p.branch_id, 'payment', p.amount, array[p.requested_by])
    from public.supplier_payments p join public.suppliers s on s.id = p.supplier_id where p.status = 'pending'
$$;

create function public.list_purchase_approvals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'id', d.id, 'reference', d.reference, 'branchId', d.branch_id, 'title', d.title,
    'amount', case when (select public.can_do('purchasing.view_prices')) then d.amount end, 'madeBy', p.full_name, 'madeAt', d.made_at, 'canReview', d.reviewable) order by d.made_at), '[]')
  from public.pending_purchase_documents() d join public.employee_profiles p on p.id = d.made_by
  where (select public.can_use_module('purchasing')) and d.branch_id in (select public.my_branch_ids())
$$;

create function public.count_pending_purchase_approvals() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.pending_purchase_documents() d where d.reviewable and public.can_use_module('purchasing')
$$;

create function public.purchasing_overview(_branch_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with scope as materialized (
    select b.id, s.price_alert_pct from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id
    where b.id in (select public.my_branch_ids()) and (_branch_id is null or b.id = _branch_id)
      and (select public.can_use_module('purchasing')) and (select public.can_do('purchasing.view_prices'))
  ), receipts as materialized (
    select r.*, (r.received_at at time zone 'Asia/Manila')::date as day, public.receipt_payments(r.id, true) as paid
    from public.stock_receipts r where r.branch_id in (select id from scope)
  ), bills as (select * from receipts where status = 'posted' and total > paid)
  select jsonb_build_object(
    'today', (select coalesce(sum(total), 0) from receipts where status = 'posted' and day = public.manila_today()),
    'month', (select coalesce(sum(total), 0) from receipts where status = 'posted' and day >= date_trunc('month', public.manila_today())::date),
    'pendingApprovals', (select count(*) from public.pending_purchase_documents() d where d.branch_id in (select id from scope)),
    'openOrders', (select count(*) from public.purchase_orders where status = 'approved' and branch_id in (select id from scope)),
    'lateOrders', (select count(*) from public.purchase_orders where status = 'approved' and expected_date < public.manila_today() and branch_id in (select id from scope)),
    'owed', (select coalesce(sum(total - paid), 0) from bills),
    'overdue', (select coalesce(sum(total - paid), 0) from bills where due_date < public.manila_today()),
    'overdueBills', (select count(*) from bills where due_date < public.manila_today()),
    'priceIncreases', (select coalesce(jsonb_agg(jsonb_build_object('receiptId', x.receipt_id, 'ingredient', i.name, 'unit', i.base_unit, 'supplier', s.name,
        'price', x.price, 'usual', x.usual, 'at', x.received_at) order by x.received_at desc), '[]') from (
        select v.* from public.purchase_prices v join scope c on c.id = v.branch_id
        where v.received_at >= now() - interval '30 days' and v.usual > 0 and v.price > v.usual * (1 + c.price_alert_pct / 100)
        order by v.received_at desc limit 10) x
      join public.ingredients i on i.id = x.ingredient_id join public.suppliers s on s.id = x.supplier_id),
    'discrepancies', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'supplier', s.name, 'at', x.received_at, 'status', x.status, 'issues', x.issues) order by x.received_at desc), '[]') from (
        select * from receipts where received_at >= now() - interval '30 days' and issues <> '[]' order by received_at desc limit 10) x
      join public.suppliers s on s.id = x.supplier_id),
    'topSuppliers', (select coalesce(jsonb_agg(jsonb_build_object('id', x.supplier_id, 'name', s.name, 'total', x.total) order by x.total desc), '[]') from (
        select supplier_id, sum(total) as total from receipts where status = 'posted' and received_at >= now() - interval '90 days' and total > 0
        group by supplier_id order by 2 desc limit 5) x
      join public.suppliers s on s.id = x.supplier_id))
$$;

-- ---------------------------------------------------------------- existing inventory rules that now meet purchasing

-- A delivery is reversed as a whole from Stock Receiving. Reversing one of its stock entries alone would leave its bill behind.
create function public.protect_receipt_movements() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reverses_id is not null and exists (select 1 from public.stock_movements where id = new.reverses_id and source_key like 'receipt:%') then
    raise exception 'reverse_delivery';
  end if;
  return new;
end $$;
create trigger stock_requests_protect_receipts before insert on public.stock_requests for each row execute function public.protect_receipt_movements();

create function public.protect_purchased_units() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.purchase_request_lines where ingredient_id = new.id) then raise exception 'base_unit_locked'; end if;
  return new;
end $$;
create trigger ingredients_protect_purchased_units before update on public.ingredients for each row
  when (old.base_unit is distinct from new.base_unit) execute function public.protect_purchased_units();

-- ---------------------------------------------------------------- nothing posted is ever changed or deleted

-- Posted deliveries and paid payments can only become reversed, and reversed ones never change again.
create function public.protect_posted_record() returns trigger
language plpgsql set search_path = '' as $$
declare _open text[] := array['status', 'reversed_by', 'reversed_at', 'reversal_reason'];
begin
  if old.status::text = 'reversed' or (old.status::text in ('posted', 'paid')
    and (new.status::text <> 'reversed' or to_jsonb(new) - _open is distinct from to_jsonb(old) - _open)) then
    raise exception 'ledger_is_permanent' using errcode = '42501';
  end if;
  return null;
end $$;
create trigger stock_receipts_permanent after update on public.stock_receipts for each row execute function public.protect_posted_record();
create trigger supplier_payments_permanent after update on public.supplier_payments for each row execute function public.protect_posted_record();
create trigger supplier_payment_lines_permanent before update on public.supplier_payment_lines for each row execute function public.forbid_ledger_change();

do $$
declare _table text;
begin
  foreach _table in array array['purchase_requests', 'purchase_orders', 'stock_receipts', 'stock_receipt_lines', 'supplier_payments', 'supplier_payment_lines', 'suppliers'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function public.forbid_ledger_change()', _table || '_no_delete', _table);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.forbid_ledger_change()', _table || '_no_truncate', _table);
  end loop;
end $$;

-- ---------------------------------------------------------------- photos of invoices, delivery receipts and proofs of payment

-- Kept under <branch id>/<file>. There is no update or delete policy, so a photo cannot be swapped later.
create policy "Add purchase documents of assigned branches" on storage.objects for insert to authenticated
  with check (bucket_id = 'purchase-documents' and (storage.foldername(name))[1] in (select b::text from public.my_branch_ids() b)
    and ((select public.can_do('receiving.record')) or (select public.can_do('payments.record'))));
create policy "Read purchase documents of assigned branches" on storage.objects for select to authenticated
  using (bucket_id = 'purchase-documents' and (storage.foldername(name))[1] in (select b::text from public.my_branch_ids() b)
    and (owner_id = (select auth.uid())::text or (select public.can_do('purchasing.view_prices'))));

-- ---------------------------------------------------------------- who may call what

do $$
declare
  _function record;
  _callable text[] := array['save_supplier', 'set_supplier_active', 'save_purchase_request', 'review_purchase_request', 'cancel_purchase_request',
    'save_purchase_order', 'review_purchase_order', 'close_purchase_order', 'record_stock_receipt', 'review_stock_receipt', 'reverse_stock_receipt',
    'request_supplier_payment', 'review_supplier_payment', 'cancel_supplier_payment', 'complete_supplier_payment', 'reverse_supplier_payment',
    'save_purchasing_rules', 'save_payment_method', 'list_purchasing_rules', 'list_suppliers', 'list_purchase_requests', 'get_purchase_request',
    'list_purchase_orders', 'get_purchase_order', 'list_stock_receipts', 'get_stock_receipt', 'list_supplier_bills', 'list_supplier_payments',
    'list_purchase_prices', 'list_purchase_approvals', 'count_pending_purchase_approvals', 'purchasing_overview'];
  _internal text[] := array['document_key', 'require_purchase_permission', 'can_approve_amount', 'require_approval', 'require_reason', 'manila_today',
    'purchase_tax', 'purchase_cost_factor', 'accepted_so_far', 'receipt_payments', 'visible_stock', 'supplier_snapshot', 'log_change',
    'require_active_supplier', 'purchase_line_text', 'read_purchase_lines', 'purchase_request_snapshot', 'decide_purchase_request',
    'purchase_order_snapshot', 'decide_purchase_order', 'purchase_order_makers', 'stock_receipt_snapshot', 'post_stock_receipt', 'document_uploaded',
    'supplier_payment_snapshot', 'decide_supplier_payment', 'create_purchasing_rules', 'document_history', 'last_purchase', 'visible_issues',
    'pending_purchase_documents', 'protect_receipt_movements', 'protect_purchased_units', 'protect_posted_record'];
begin
  for _function in
    select p.oid::regprocedure as signature, p.proname::text as name from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname::text = any(_callable || _internal)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', _function.signature);
    if _function.name = any(_callable) then
      execute format('grant execute on function %s to authenticated', _function.signature);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- starting rows

insert into public.role_permissions (role, permission)
select unnest(string_to_array(p.roles, ','))::public.app_role, p.permission from (values
  ('suppliers.manage', 'owner,administrator,manager,purchasing'),
  ('purchasing.view_prices', 'owner,administrator,manager,purchasing'),
  ('purchasing.request', 'owner,administrator,manager,purchasing'),
  ('purchasing.order', 'owner,administrator,manager,purchasing'),
  ('receiving.record', 'owner,administrator,manager,inventory'),
  ('payments.record', 'owner,administrator,manager')
) as p(permission, roles);

insert into public.payment_methods (restaurant_id, name, needs_reference, created_at)
select r.id, m.name, m.needs_reference, now() + m.position * interval '1 second'
from public.restaurants r cross join (values ('Cash', false, 1), ('Bank transfer', true, 2), ('GCash', true, 3)) as m(name, needs_reference, position);
insert into public.approval_limits (restaurant_id, role, purpose, max_amount) select id, 'manager', 'purchase', 10000 from public.restaurants;

create trigger restaurants_purchasing_rules after insert on public.restaurants for each row execute function public.create_purchasing_rules();
