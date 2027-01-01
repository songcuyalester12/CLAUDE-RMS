create type public.stock_unit as enum ('kg', 'g', 'L', 'mL', 'pcs', 'pack', 'box', 'sack');
create type public.ingredient_category as enum
  ('meat', 'seafood', 'vegetables', 'rice', 'dry_goods', 'spices', 'dairy_eggs', 'beverages', 'packaging', 'cleaning', 'other');
create type public.stock_movement_type as enum
  ('opening_balance', 'adjustment', 'count_adjustment', 'receiving', 'transfer_in', 'transfer_out', 'consumption', 'wastage', 'cost_change', 'reversal');
create type public.stock_request_kind as enum ('opening_balance', 'adjustment', 'reversal');
create type public.review_status as enum ('pending', 'approved', 'rejected');
create type public.stock_count_status as enum ('draft', 'submitted', 'approved', 'rejected', 'cancelled');

-- 1000 between kg and g or L and mL, 1 for the same unit, null when the ingredient has to say.
create function public.metric_factor(_base public.stock_unit, _unit public.stock_unit) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when _base = _unit then 1
    when (_base = 'g' and _unit = 'kg') or (_base = 'mL' and _unit = 'L') then 1000
    when (_base = 'kg' and _unit = 'g') or (_base = 'L' and _unit = 'mL') then 0.001
  end
$$;

-- ---------------------------------------------------------------- tables

-- What each role may do inside a module. Which modules a role opens stays in role_modules.
create table public.role_permissions (
  role public.app_role not null,
  permission text not null,
  primary key (role, permission)
);

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, branch_id)
);
create unique index storage_locations_branch_name_key on public.storage_locations (branch_id, lower(btrim(name)));

create table public.ingredients (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id),
  code text not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  category public.ingredient_category not null,
  base_unit public.stock_unit not null,
  purchase_unit public.stock_unit not null,
  -- How many base units one purchase unit holds: 25 when a sack of rice is 25 kg.
  units_per_purchase numeric(14,6) not null check (units_per_purchase > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, code),
  constraint ingredients_metric_conversion check (
    units_per_purchase = coalesce(public.metric_factor(base_unit, purchase_unit), units_per_purchase))
);
create unique index ingredients_restaurant_name_key on public.ingredients (restaurant_id, lower(btrim(name)));

-- Settings of an ingredient in one branch. Its row is also the lock that queues postings for that ingredient.
create table public.ingredient_branches (
  ingredient_id uuid not null references public.ingredients(id),
  branch_id uuid not null references public.branches(id),
  minimum_stock numeric(16,4) not null default 0 check (minimum_stock >= 0),
  storage_location_id uuid,
  primary key (ingredient_id, branch_id),
  foreign key (storage_location_id, branch_id) references public.storage_locations (id, branch_id)
);
create index ingredient_branches_branch_id_idx on public.ingredient_branches (branch_id);
create index ingredient_branches_location_idx on public.ingredient_branches (storage_location_id, branch_id);

-- The ledger. Balances and average costs are always sums of these rows; no balance is stored anywhere.
create table public.stock_movements (
  id bigint generated always as identity primary key,
  reference text not null generated always as ('SM-' || lpad(id::text, greatest(6, length(id::text)), '0')) stored unique,
  -- What caused the posting, such as "count:<id>:<ingredient>". Unique, so nothing can be posted twice.
  source_key text not null unique,
  type public.stock_movement_type not null,
  -- For a reversal, the type it cancels, so it lands in the same column of the stock report.
  counts_as public.stock_movement_type not null check (counts_as <> 'reversal'),
  branch_id uuid not null references public.branches(id),
  storage_location_id uuid,
  ingredient_id uuid not null references public.ingredients(id),
  entered_quantity numeric(16,4) not null,
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null check (unit_factor > 0),
  -- Signed, in the ingredient's base unit.
  quantity numeric(16,4) not null,
  -- Confidential: per base unit, and the signed peso effect.
  unit_cost numeric(18,6) not null check (unit_cost >= 0),
  value numeric(18,4) not null,
  occurred_at timestamptz not null default clock_timestamp(),
  responsible_id uuid not null references public.employee_profiles(id),
  approved_by uuid references public.employee_profiles(id),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  reverses_id bigint unique references public.stock_movements(id),
  foreign key (storage_location_id, branch_id) references public.storage_locations (id, branch_id),
  check ((type = 'cost_change') = (quantity = 0)),
  check (type = 'cost_change' or storage_location_id is not null),
  check ((type = 'reversal') = (reverses_id is not null)),
  check (type not in ('opening_balance', 'receiving', 'transfer_in') or quantity > 0),
  check (type not in ('transfer_out', 'consumption', 'wastage') or quantity < 0)
);
create index stock_movements_branch_idx on public.stock_movements (branch_id, ingredient_id, storage_location_id)
  include (quantity, value, counts_as, occurred_at);
create index stock_movements_branch_newest_idx on public.stock_movements (branch_id, id desc);
create index stock_movements_ingredient_idx on public.stock_movements (ingredient_id, id desc);
create index stock_movements_location_idx on public.stock_movements (storage_location_id, branch_id);
create index stock_movements_responsible_idx on public.stock_movements (responsible_id);
create index stock_movements_approved_by_idx on public.stock_movements (approved_by);

create table public.stock_requests (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('SR-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  kind public.stock_request_kind not null,
  branch_id uuid not null references public.branches(id),
  storage_location_id uuid not null,
  ingredient_id uuid not null references public.ingredients(id),
  quantity numeric(16,4) not null check (quantity <> 0),
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null,
  -- Confidential: cost of one `unit`.
  unit_cost numeric(18,6) check (unit_cost > 0),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  reverses_id bigint references public.stock_movements(id),
  status public.review_status not null default 'pending',
  requested_by uuid not null references public.employee_profiles(id),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  foreign key (storage_location_id, branch_id) references public.storage_locations (id, branch_id),
  check ((kind = 'reversal') = (reverses_id is not null)),
  check ((status = 'pending') = (reviewed_by is null))
);
create index stock_requests_branch_idx on public.stock_requests (branch_id, requested_at desc);
create index stock_requests_location_idx on public.stock_requests (storage_location_id, branch_id);
create index stock_requests_ingredient_idx on public.stock_requests (ingredient_id);
create index stock_requests_requested_by_idx on public.stock_requests (requested_by);
create index stock_requests_reviewed_by_idx on public.stock_requests (reviewed_by);
create index stock_requests_reverses_idx on public.stock_requests (reverses_id);
create unique index stock_requests_one_pending_reversal on public.stock_requests (reverses_id) where status = 'pending';
create unique index stock_requests_one_pending_opening on public.stock_requests (ingredient_id, storage_location_id)
  where status = 'pending' and kind = 'opening_balance';

create table public.stock_counts (
  id uuid primary key,
  number bigint generated always as identity unique,
  reference text not null generated always as ('SC-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  storage_location_id uuid not null,
  count_date date not null,
  is_blind boolean not null,
  status public.stock_count_status not null default 'draft',
  counted_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  unique (id, branch_id),
  foreign key (storage_location_id, branch_id) references public.storage_locations (id, branch_id)
);
create index stock_counts_branch_idx on public.stock_counts (branch_id, created_at desc);
create index stock_counts_location_idx on public.stock_counts (storage_location_id, branch_id);
create index stock_counts_counted_by_idx on public.stock_counts (counted_by);
create index stock_counts_reviewed_by_idx on public.stock_counts (reviewed_by);
create unique index stock_counts_one_open on public.stock_counts (storage_location_id) where status in ('draft', 'submitted');

create table public.stock_count_lines (
  count_id uuid not null,
  ingredient_id uuid not null references public.ingredients(id),
  branch_id uuid not null,
  entered_quantity numeric(16,4) check (entered_quantity >= 0),
  unit public.stock_unit not null,
  -- In the base unit. Null means not counted, which never changes stock.
  counted_quantity numeric(16,4),
  -- Confidential in a blind count: what the ledger said at the moment this line was entered.
  expected_quantity numeric(16,4),
  counted_at timestamptz,
  explanation text check (char_length(explanation) <= 500),
  primary key (count_id, ingredient_id),
  foreign key (count_id, branch_id) references public.stock_counts (id, branch_id),
  check ((entered_quantity is null) = (counted_quantity is null)),
  check ((counted_quantity is null) = (expected_quantity is null))
);
create index stock_count_lines_ingredient_idx on public.stock_count_lines (ingredient_id);

-- ---------------------------------------------------------------- permissions

create function public.can_do(_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_permissions p where p.role = public.my_role() and p.permission = _permission
  )
$$;

-- Nobody approves their own request, except the owner.
create function public.can_approve_for(_person_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_do('inventory.approve') and (_person_id <> auth.uid() or public.my_role() = 'owner')
$$;

-- Storage locations whose stock the caller may see. While a blind count is open, only people who can
-- approve it still see that location's stock and movements.
create function public.my_stock_location_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select l.id
  from public.storage_locations l
  where l.branch_id in (select public.my_branch_ids())
    and (select public.can_use_module('inventory'))
    and ((select public.can_do('inventory.approve')) or not exists (
      select 1 from public.stock_counts c
      where c.storage_location_id = l.id and c.is_blind and c.status in ('draft', 'submitted')))
$$;

create function public.require_stock_permission(_permission text, _branch_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_do(_permission) or not public.can_use_module('inventory')
    or _branch_id is null or _branch_id not in (select public.my_branch_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------- grants and row level security

revoke all on public.role_permissions, public.storage_locations, public.ingredients, public.ingredient_branches,
  public.stock_movements, public.stock_requests, public.stock_counts, public.stock_count_lines
  from anon, authenticated, service_role;
grant select on public.role_permissions, public.storage_locations, public.ingredients, public.ingredient_branches,
  public.stock_movements, public.stock_requests, public.stock_counts, public.stock_count_lines to service_role;
grant select on public.role_permissions, public.storage_locations, public.ingredients, public.ingredient_branches,
  public.stock_counts to authenticated;
-- Costs and expected stock are left out: they are only returned by functions that check who is asking.
grant select (id, reference, type, counts_as, branch_id, storage_location_id, ingredient_id, entered_quantity, unit,
  unit_factor, quantity, occurred_at, responsible_id, approved_by, reason, reverses_id) on public.stock_movements to authenticated;
grant select (id, reference, kind, branch_id, storage_location_id, ingredient_id, quantity, unit, unit_factor, reason,
  reverses_id, status, requested_by, requested_at, reviewed_by, reviewed_at, review_note) on public.stock_requests to authenticated;
grant select (count_id, ingredient_id, branch_id, entered_quantity, unit, counted_quantity, counted_at, explanation)
  on public.stock_count_lines to authenticated;

alter table public.role_permissions enable row level security;
alter table public.storage_locations enable row level security;
alter table public.ingredients enable row level security;
alter table public.ingredient_branches enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_requests enable row level security;
alter table public.stock_counts enable row level security;
alter table public.stock_count_lines enable row level security;

create policy "Employees read role permissions" on public.role_permissions for select to authenticated
  using ((select public.my_role()) is not null);
create policy "Read storage locations of assigned branches" on public.storage_locations for select to authenticated
  using (branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory')));
create policy "Read ingredients of assigned restaurants" on public.ingredients for select to authenticated
  using (restaurant_id in (select public.my_restaurant_ids()) and (select public.can_use_module('inventory')));
create policy "Read ingredient settings of assigned branches" on public.ingredient_branches for select to authenticated
  using (branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory')));
create policy "Read movements of visible locations" on public.stock_movements for select to authenticated
  using (
    branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory'))
    and (storage_location_id in (select public.my_stock_location_ids())
      or (type = 'cost_change' and (select public.can_do('inventory.view_costs'))))
  );
create policy "Read own or reviewable stock requests" on public.stock_requests for select to authenticated
  using (
    branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory'))
    and (requested_by = (select auth.uid()) or (select public.can_do('inventory.view_costs')))
  );
create policy "Read counts of assigned branches" on public.stock_counts for select to authenticated
  using (branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory')));
create policy "Read count lines of assigned branches" on public.stock_count_lines for select to authenticated
  using (branch_id in (select public.my_branch_ids()) and (select public.can_use_module('inventory')));

-- ---------------------------------------------------------------- calculations

create function public.unit_factor(_ingredient_id uuid, _unit public.stock_unit) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(public.metric_factor(i.base_unit, _unit), case when i.purchase_unit = _unit then i.units_per_purchase end)
  from public.ingredients i where i.id = _ingredient_id
$$;

create function public.stock_on_hand(_ingredient_id uuid, _location_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m.quantity), 0) from public.stock_movements m
  where m.ingredient_id = _ingredient_id and m.storage_location_id = _location_id
$$;

-- Weighted average per base unit across the branch; the last known cost once stock runs out; null when never known.
create function public.average_cost(_ingredient_id uuid, _branch_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when sum(m.quantity) > 0 then sum(m.value) / sum(m.quantity)
    else (select l.unit_cost from public.stock_movements l
      where l.ingredient_id = _ingredient_id and l.branch_id = _branch_id order by l.id desc limit 1) end
  from public.stock_movements m where m.ingredient_id = _ingredient_id and m.branch_id = _branch_id
$$;

-- ---------------------------------------------------------------- posting

create function public.log_stock_action(_action text, _entity text, _entity_id uuid, _label text, _branch_ids uuid[], _old jsonb, _new jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_audit_log(
    auth.uid(), _action, _entity, _entity_id, _label,
    (select b.restaurant_id from public.branches b where b.id = _branch_ids[1]),
    _branch_ids, array_to_string(public.branch_labels(_branch_ids), '; '), _old, _new);
end $$;

-- The only way a row enters the ledger. Later modules (receiving, transfers, recipes, wastage) call it with their own
-- source key. _quantity is signed and _unit_cost is the cost of one _unit; without a cost the current average is used.
create function public.post_stock_movement(
  _source_key text, _type public.stock_movement_type, _branch_id uuid, _location_id uuid, _ingredient_id uuid,
  _quantity numeric, _unit public.stock_unit, _unit_cost numeric, _reason text,
  _responsible_id uuid, _approved_by uuid, _reverses_id bigint default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  _item public.ingredients;
  _original public.stock_movements;
  _counts_as public.stock_movement_type := _type;
  _factor numeric; _base numeric; _here numeric; _on_hand numeric; _total numeric; _average numeric; _value numeric; _id bigint;
begin
  select i.* into _item from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
    where i.id = _ingredient_id and b.id = _branch_id for share of i;
  if not found then raise exception 'not_found'; end if;
  if not _item.is_active then raise exception 'ingredient_inactive' using detail = _item.name; end if;
  if _type <> 'cost_change' then
    perform 1 from public.storage_locations l where l.id = _location_id and l.branch_id = _branch_id and l.is_active for share;
    if not found then raise exception 'location_unavailable'; end if;
  end if;

  -- One posting at a time per ingredient and branch, so two people cannot spend the same stock.
  insert into public.ingredient_branches (ingredient_id, branch_id) values (_ingredient_id, _branch_id) on conflict do nothing;
  perform 1 from public.ingredient_branches where ingredient_id = _ingredient_id and branch_id = _branch_id for update;

  if exists (select 1 from public.stock_movements where source_key = _source_key) then
    raise exception 'already_posted' using errcode = '23505';
  end if;

  if _type = 'reversal' then
    select * into _original from public.stock_movements
      where id = _reverses_id and ingredient_id = _ingredient_id and storage_location_id = _location_id;
    if not found or _original.type in ('reversal', 'cost_change') then raise exception 'cannot_reverse'; end if;
    if exists (select 1 from public.stock_movements where reverses_id = _reverses_id) then
      raise exception 'already_posted' using errcode = '23505';
    end if;
    _counts_as := _original.type;
    _quantity := -_original.entered_quantity;
    _unit := _original.unit;
    _factor := _original.unit_factor;
    _base := -_original.quantity;
  else
    _factor := public.unit_factor(_ingredient_id, _unit);
    if _factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
    _base := round(_quantity * _factor, 4);
  end if;
  if _type <> 'cost_change' and coalesce(_base, 0) = 0 then
    raise exception 'quantity_required' using detail = _item.name;
  end if;
  if _type = 'opening_balance' and exists (
    select 1 from public.stock_movements m
    where m.ingredient_id = _ingredient_id and m.storage_location_id = _location_id and m.type <> 'reversal'
      and not exists (select 1 from public.stock_movements r where r.reverses_id = m.id)
  ) then
    raise exception 'opening_exists' using detail = _item.name;
  end if;

  select coalesce(sum(quantity) filter (where storage_location_id = _location_id), 0), coalesce(sum(quantity), 0), coalesce(sum(value), 0)
    into _here, _on_hand, _total
    from public.stock_movements where ingredient_id = _ingredient_id and branch_id = _branch_id;
  _average := public.average_cost(_ingredient_id, _branch_id);

  if _type = 'cost_change' then
    if coalesce(_unit_cost, 0) <= 0 then raise exception 'cost_required' using detail = _item.name; end if;
    _average := _unit_cost / _factor;
    _value := round(_on_hand * _average, 4) - _total;
  else
    if _here + _base < 0 then raise exception 'insufficient_stock' using detail = _item.name; end if;
    if _type = 'reversal' then
      _value := -_original.value;
      -- The average may have moved since. Never leave stock with a negative value.
      if _base < 0 and _total + _value < 0 then _value := round(_base * _average, 4); end if;
    elsif _base > 0 and _unit_cost is not null then
      if _unit_cost <= 0 then raise exception 'cost_required' using detail = _item.name; end if;
      _value := round(_quantity * _unit_cost, 4);
    else
      if _average is null then raise exception 'cost_required' using detail = _item.name; end if;
      _value := round(_base * _average, 4);
    end if;
    -- The last unit out takes the rounding with it, so no stock always means no value.
    if _on_hand + _base = 0 then _value := -_total; end if;
    _average := abs(_value / _base);
  end if;

  insert into public.stock_movements (source_key, type, counts_as, branch_id, storage_location_id, ingredient_id,
      entered_quantity, unit, unit_factor, quantity, unit_cost, value, responsible_id, approved_by, reason, reverses_id)
    values (_source_key, _type, _counts_as, _branch_id, case when _type <> 'cost_change' then _location_id end, _ingredient_id,
      case when _type = 'cost_change' then 0 else _quantity end, _unit, _factor, coalesce(_base, 0), round(_average, 6), _value,
      _responsible_id, _approved_by, btrim(_reason), _reverses_id)
    returning id into _id;
  return _id;
end $$;

-- ---------------------------------------------------------------- storage locations

create function public.create_main_storage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin insert into public.storage_locations (branch_id, name) values (new.id, 'Main Storage'); return new; end $$;

-- Adds a location, or renames it when the id exists.
create function public.save_storage_location(_id uuid, _branch_id uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
declare _before public.storage_locations;
begin
  select * into _before from public.storage_locations where id = _id for update;
  perform public.require_stock_permission('inventory.manage', coalesce(_before.branch_id, _branch_id));
  if _before.id is null then
    insert into public.storage_locations (id, branch_id, name) values (_id, _branch_id, btrim(_name));
    perform public.log_stock_action('created', 'storage_location', _id, btrim(_name), array[_branch_id], null, jsonb_build_object('name', btrim(_name)));
  elsif _before.name <> btrim(_name) then
    update public.storage_locations set name = btrim(_name) where id = _id;
    perform public.log_stock_action('updated', 'storage_location', _id, btrim(_name), array[_before.branch_id],
      jsonb_build_object('name', _before.name), jsonb_build_object('name', btrim(_name)));
  end if;
end $$;

create function public.set_storage_location_active(_id uuid, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _location public.storage_locations;
begin
  select * into _location from public.storage_locations where id = _id for update;
  perform public.require_stock_permission('inventory.manage', _location.branch_id);
  if _location.is_active = _is_active then return; end if;
  if not _is_active and (
    exists (select 1 from public.stock_movements where storage_location_id = _id group by ingredient_id having sum(quantity) <> 0)
    or exists (select 1 from public.stock_requests where storage_location_id = _id and status = 'pending')
    or exists (select 1 from public.stock_counts where storage_location_id = _id and status in ('draft', 'submitted'))
  ) then raise exception 'location_in_use'; end if;
  update public.storage_locations set is_active = _is_active where id = _id;
  perform public.log_stock_action(case when _is_active then 'reactivated' else 'deactivated' end, 'storage_location', _id,
    _location.name, array[_location.branch_id], jsonb_build_object('is_active', not _is_active), jsonb_build_object('is_active', _is_active));
end $$;

-- ---------------------------------------------------------------- ingredients

create function public.ingredient_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'code', i.code, 'name', i.name, 'category', i.category, 'base_unit', i.base_unit, 'purchase_unit', i.purchase_unit,
    'units_per_purchase', trim_scale(i.units_per_purchase),
    'minimum_stock', (select coalesce(jsonb_agg(b.name || ': ' || trim_scale(s.minimum_stock) || ' ' || i.base_unit order by b.name), '[]')
      from public.ingredient_branches s join public.branches b on b.id = s.branch_id where s.ingredient_id = i.id),
    'storage_location', (select coalesce(jsonb_agg(b.name || ': ' || l.name order by b.name), '[]')
      from public.ingredient_branches s join public.branches b on b.id = s.branch_id
      join public.storage_locations l on l.id = s.storage_location_id where s.ingredient_id = i.id)
  ) from public.ingredients i where i.id = _id
$$;

create function public.save_ingredient(
  _id uuid, _restaurant_id uuid, _name text, _category public.ingredient_category, _base_unit public.stock_unit,
  _purchase_unit public.stock_unit, _units_per_purchase numeric, _branches jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _current public.ingredients; _before jsonb; _after jsonb; _old jsonb; _new jsonb; _setting record; _branch_ids uuid[];
begin
  select * into _current from public.ingredients where id = _id for update;
  _restaurant_id := coalesce(_current.restaurant_id, _restaurant_id);
  if not public.can_do('inventory.manage') or not public.can_use_module('inventory')
    or _restaurant_id is null or _restaurant_id not in (select public.my_restaurant_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- kg and g, L and mL have a fixed conversion, whatever was typed.
  _units_per_purchase := coalesce(public.metric_factor(_base_unit, _purchase_unit), _units_per_purchase);

  if _current.id is null then
    -- Ingredients are never deleted, so the next number is the count plus one.
    perform pg_advisory_xact_lock(hashtextextended('ingredient-code:' || _restaurant_id, 0));
    insert into public.ingredients (id, restaurant_id, code, name, category, base_unit, purchase_unit, units_per_purchase)
      select _id, _restaurant_id, 'ING-' || lpad((count(*) + 1)::text, greatest(4, length((count(*) + 1)::text)), '0'),
        btrim(_name), _category, _base_unit, _purchase_unit, _units_per_purchase
      from public.ingredients where restaurant_id = _restaurant_id;
  else
    _before := public.ingredient_snapshot(_id);
    if _current.base_unit <> _base_unit and (
      exists (select 1 from public.stock_movements where ingredient_id = _id)
      or exists (select 1 from public.stock_requests where ingredient_id = _id)
      or exists (select 1 from public.stock_count_lines where ingredient_id = _id)
    ) then raise exception 'base_unit_locked'; end if;
    update public.ingredients set name = btrim(_name), category = _category, base_unit = _base_unit,
      purchase_unit = _purchase_unit, units_per_purchase = _units_per_purchase where id = _id;
  end if;

  for _setting in select * from jsonb_to_recordset(_branches) as s(branch_id uuid, minimum_stock numeric, storage_location_id uuid) loop
    if _setting.branch_id not in (select public.my_branch_ids())
      or not exists (select 1 from public.branches where id = _setting.branch_id and restaurant_id = _restaurant_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    insert into public.ingredient_branches (ingredient_id, branch_id, minimum_stock, storage_location_id)
      values (_id, _setting.branch_id, coalesce(_setting.minimum_stock, 0), _setting.storage_location_id)
      on conflict (ingredient_id, branch_id) do update
        set minimum_stock = excluded.minimum_stock, storage_location_id = excluded.storage_location_id;
  end loop;

  _after := public.ingredient_snapshot(_id);
  if _before is null then
    _new := _after;
  else
    select jsonb_object_agg(a.key, _before -> a.key), jsonb_object_agg(a.key, a.value) into _old, _new
      from jsonb_each(_after) a where _before -> a.key is distinct from a.value;
  end if;
  if _new is not null then
    _branch_ids := array(select id from public.branches where restaurant_id = _restaurant_id);
    perform public.log_stock_action(case when _before is null then 'created' else 'updated' end, 'ingredient', _id, btrim(_name), _branch_ids, _old, _new);
  end if;
end $$;

create function public.set_ingredient_active(_id uuid, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _item public.ingredients;
begin
  select * into _item from public.ingredients where id = _id for update;
  if not public.can_do('inventory.manage') or not public.can_use_module('inventory')
    or _item.id is null or _item.restaurant_id not in (select public.my_restaurant_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _item.is_active = _is_active then return; end if;
  if not _is_active and (
    exists (select 1 from public.stock_movements where ingredient_id = _id group by storage_location_id having sum(quantity) <> 0)
    or exists (select 1 from public.stock_requests where ingredient_id = _id and status = 'pending')
    or exists (select 1 from public.stock_count_lines n join public.stock_counts c on c.id = n.count_id
      where n.ingredient_id = _id and c.status in ('draft', 'submitted'))
  ) then raise exception 'ingredient_in_use'; end if;
  update public.ingredients set is_active = _is_active where id = _id;
  perform public.log_stock_action(case when _is_active then 'reactivated' else 'deactivated' end, 'ingredient', _id, _item.name,
    array(select id from public.branches where restaurant_id = _item.restaurant_id),
    jsonb_build_object('is_active', not _is_active), jsonb_build_object('is_active', _is_active));
end $$;

-- _request_id comes from the open form, so pressing Save twice changes the cost once.
create function public.set_ingredient_cost(_request_id uuid, _branch_id uuid, _ingredient_id uuid, _unit_cost numeric, _unit public.stock_unit, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _item public.ingredients; _before numeric;
begin
  perform public.require_stock_permission('inventory.change_costs', _branch_id);
  if char_length(btrim(coalesce(_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  select * into _item from public.ingredients where id = _ingredient_id;
  _before := public.average_cost(_ingredient_id, _branch_id);
  perform public.post_stock_movement('cost:' || _request_id, 'cost_change', _branch_id, null, _ingredient_id, 0, _unit, _unit_cost, _reason, auth.uid(), auth.uid());
  perform public.log_stock_action('cost_changed', 'ingredient', _ingredient_id, _item.name, array[_branch_id],
    jsonb_build_object('average_cost', round(_before, 4), 'cost_unit', _item.base_unit),
    jsonb_build_object('average_cost', round(public.average_cost(_ingredient_id, _branch_id), 4), 'cost_unit', _item.base_unit, 'reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- opening balances, adjustments and reversals

create function public.stock_request_details(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'kind', r.kind, 'ingredient', i.name, 'storage_location', l.name,
    'quantity', trim_scale(r.quantity) || ' ' || r.unit, 'reason', r.reason,
    'reverses', (select m.reference from public.stock_movements m where m.id = r.reverses_id),
    'requested_by', (select p.full_name from public.employee_profiles p where p.id = r.requested_by),
    'review_note', r.review_note,
    'posted_as', (select m.reference from public.stock_movements m where m.source_key = 'request:' || r.id)))
  from public.stock_requests r join public.ingredients i on i.id = r.ingredient_id
  join public.storage_locations l on l.id = r.storage_location_id where r.id = _id
$$;

create function public.apply_stock_request(_id uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.stock_requests;
begin
  select * into _request from public.stock_requests where id = _id;
  -- "2 sacks" must still mean what it meant when it was requested.
  if _request.kind <> 'reversal' and _request.unit_factor is distinct from public.unit_factor(_request.ingredient_id, _request.unit) then
    raise exception 'conversion_changed';
  end if;
  perform public.post_stock_movement('request:' || _id, _request.kind::text::public.stock_movement_type, _request.branch_id,
    _request.storage_location_id, _request.ingredient_id, _request.quantity, _request.unit, _request.unit_cost, _request.reason,
    _request.requested_by, auth.uid(), _request.reverses_id);
  update public.stock_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '')
    where id = _id;
  perform public.log_stock_action('approved', 'stock_request', _id, _request.reference, array[_request.branch_id], null, public.stock_request_details(_id));
end $$;

create function public.finish_stock_request(_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _request public.stock_requests;
begin
  if public.my_role() = 'owner' then
    perform public.apply_stock_request(_id, null);
  else
    select * into _request from public.stock_requests where id = _id;
    perform public.log_stock_action('requested', 'stock_request', _id, _request.reference, array[_request.branch_id], null, public.stock_request_details(_id));
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_requests where id = _id);
end $$;

-- _id comes from the open form: sending the same form twice returns the first result instead of a second request.
create function public.submit_stock_request(
  _id uuid, _kind public.stock_request_kind, _branch_id uuid, _location_id uuid, _ingredient_id uuid,
  _quantity numeric, _unit public.stock_unit, _unit_cost numeric, _reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _item public.ingredients; _factor numeric;
begin
  perform public.require_stock_permission('inventory.adjust', _branch_id);
  if exists (select 1 from public.stock_requests where id = _id and requested_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_requests where id = _id);
  end if;
  if _kind = 'reversal' or (_kind = 'opening_balance' and _quantity <= 0) or (_kind = 'adjustment' and _unit_cost is not null) then
    raise exception 'invalid_request';
  end if;
  if _unit_cost is not null and not public.can_do('inventory.change_costs') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  select i.* into _item from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
    where i.id = _ingredient_id and b.id = _branch_id for share of i;
  if not found then raise exception 'not_found'; end if;
  if not _item.is_active then raise exception 'ingredient_inactive' using detail = _item.name; end if;
  perform 1 from public.storage_locations where id = _location_id and branch_id = _branch_id and is_active for share;
  if not found then raise exception 'location_unavailable'; end if;
  _factor := public.unit_factor(_ingredient_id, _unit);
  if _factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
  if coalesce(round(_quantity * _factor, 4), 0) = 0 then raise exception 'quantity_required' using detail = _item.name; end if;

  insert into public.stock_requests (id, kind, branch_id, storage_location_id, ingredient_id, quantity, unit, unit_factor, unit_cost, reason, requested_by)
    values (_id, _kind, _branch_id, _location_id, _ingredient_id, _quantity, _unit, _factor, _unit_cost, btrim(_reason), auth.uid());
  return public.finish_stock_request(_id);
end $$;

create function public.request_stock_reversal(_id uuid, _movement_id bigint, _reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _original public.stock_movements;
begin
  select * into _original from public.stock_movements where id = _movement_id;
  perform public.require_stock_permission('inventory.adjust', _original.branch_id);
  if exists (select 1 from public.stock_requests where id = _id and requested_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_requests where id = _id);
  end if;
  if _original.type in ('reversal', 'cost_change') or _original.storage_location_id not in (select public.my_stock_location_ids()) then
    raise exception 'cannot_reverse';
  end if;
  if char_length(btrim(coalesce(_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if exists (select 1 from public.stock_movements where reverses_id = _movement_id) then
    raise exception 'already_posted' using errcode = '23505';
  end if;
  insert into public.stock_requests (id, kind, branch_id, storage_location_id, ingredient_id, quantity, unit, unit_factor, reason, reverses_id, requested_by)
    values (_id, 'reversal', _original.branch_id, _original.storage_location_id, _original.ingredient_id, -_original.entered_quantity,
      _original.unit, _original.unit_factor, btrim(_reason), _movement_id, auth.uid());
  return public.finish_stock_request(_id);
end $$;

create function public.review_stock_request(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.stock_requests;
begin
  select * into _request from public.stock_requests where id = _id for update;
  perform public.require_stock_permission('inventory.approve', _request.branch_id);
  if not public.can_approve_for(_request.requested_by) then raise exception 'own_request' using errcode = '42501'; end if;
  if _request.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if _approve then
    perform public.apply_stock_request(_id, _note);
  else
    if char_length(btrim(coalesce(_note, ''))) < 3 then raise exception 'reason_required'; end if;
    update public.stock_requests set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(_note) where id = _id;
    perform public.log_stock_action('rejected', 'stock_request', _id, _request.reference, array[_request.branch_id], null, public.stock_request_details(_id));
  end if;
end $$;

-- ---------------------------------------------------------------- physical counts

create function public.start_stock_count(_id uuid, _branch_id uuid, _location_id uuid, _count_date date, _is_blind boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _today date := (now() at time zone 'Asia/Manila')::date; _location text;
begin
  perform public.require_stock_permission('inventory.count', _branch_id);
  -- Expected stock is read while counting, so the date can only be today, or yesterday for a count that ran past midnight.
  if _count_date is null or _count_date not between _today - 1 and _today then raise exception 'count_date'; end if;
  select name into _location from public.storage_locations where id = _location_id and branch_id = _branch_id and is_active for share;
  if not found then raise exception 'location_unavailable'; end if;
  if exists (select 1 from public.stock_counts where storage_location_id = _location_id and status in ('draft', 'submitted')) then
    raise exception 'count_open';
  end if;
  insert into public.stock_counts (id, branch_id, storage_location_id, count_date, is_blind, counted_by)
    values (_id, _branch_id, _location_id, _count_date, coalesce(_is_blind, true), auth.uid());
  insert into public.stock_count_lines (count_id, ingredient_id, branch_id, unit)
    select _id, i.id, _branch_id, i.base_unit
    from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id and b.id = _branch_id
    where i.is_active and (
      exists (select 1 from public.ingredient_branches s
        where s.ingredient_id = i.id and s.branch_id = _branch_id and s.storage_location_id = _location_id)
      or exists (select 1 from public.stock_movements m where m.ingredient_id = i.id and m.storage_location_id = _location_id));
  perform public.log_stock_action('started', 'stock_count', _id, (select reference from public.stock_counts where id = _id), array[_branch_id], null,
    jsonb_build_object('storage_location', _location, 'count_date', _count_date, 'blind_count', coalesce(_is_blind, true)));
end $$;

-- Saves the sheet. A blank quantity means "not counted" and never changes stock.
create function public.save_stock_count(_id uuid, _lines jsonb, _submit boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _count public.stock_counts; _line record; _item public.ingredients; _factor numeric; _previous public.stock_count_lines;
begin
  select * into _count from public.stock_counts where id = _id for update;
  perform public.require_stock_permission('inventory.count', _count.branch_id);
  if _count.counted_by <> auth.uid() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if _count.status <> 'draft' then raise exception 'already_submitted'; end if;

  for _line in select * from jsonb_to_recordset(_lines) as l(ingredient_id uuid, quantity numeric, unit public.stock_unit, explanation text) loop
    select i.* into _item from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
      where i.id = _line.ingredient_id and b.id = _count.branch_id and i.is_active for share of i;
    if not found then raise exception 'not_found'; end if;
    _factor := public.unit_factor(_line.ingredient_id, _line.unit);
    if _factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
    if _line.quantity < 0 then raise exception 'quantity_required' using detail = _item.name; end if;

    select * into _previous from public.stock_count_lines where count_id = _id and ingredient_id = _line.ingredient_id;
    insert into public.stock_count_lines (count_id, ingredient_id, branch_id, unit, explanation)
      values (_id, _line.ingredient_id, _count.branch_id, _line.unit, nullif(btrim(_line.explanation), ''))
      on conflict (count_id, ingredient_id) do update set explanation = excluded.explanation, unit = excluded.unit;
    -- Expected stock is taken when the quantity is entered, so later movements do not turn into a false variance.
    if _line.quantity is distinct from _previous.entered_quantity
      or round(_line.quantity * _factor, 4) is distinct from _previous.counted_quantity then
      update public.stock_count_lines set entered_quantity = _line.quantity, counted_quantity = round(_line.quantity * _factor, 4),
        expected_quantity = case when _line.quantity is not null then public.stock_on_hand(_line.ingredient_id, _count.storage_location_id) end,
        counted_at = case when _line.quantity is not null then now() end
        where count_id = _id and ingredient_id = _line.ingredient_id;
    end if;
  end loop;

  if _submit then
    if not exists (select 1 from public.stock_count_lines where count_id = _id and counted_quantity is not null) then
      raise exception 'nothing_counted';
    end if;
    -- In a blind count the counter cannot know there is a variance, so the approver explains it instead.
    if not _count.is_blind and exists (select 1 from public.stock_count_lines
      where count_id = _id and counted_quantity <> expected_quantity and explanation is null) then
      raise exception 'explanation_required';
    end if;
    update public.stock_counts set status = 'submitted', submitted_at = now() where id = _id;
    perform public.log_stock_action('submitted', 'stock_count', _id, _count.reference, array[_count.branch_id], null,
      jsonb_build_object('items_counted', (select count(*) from public.stock_count_lines where count_id = _id and counted_quantity is not null)));
  end if;
end $$;

create function public.cancel_stock_count(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _count public.stock_counts;
begin
  select * into _count from public.stock_counts where id = _id for update;
  perform public.require_stock_permission('inventory.count', _count.branch_id);
  if _count.counted_by <> auth.uid() and not public.can_do('inventory.approve') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- A submitted count can only be approved or rejected, so a shortage cannot be cancelled away.
  if _count.status <> 'draft' then raise exception 'already_submitted'; end if;
  update public.stock_counts set status = 'cancelled' where id = _id;
  perform public.log_stock_action('cancelled', 'stock_count', _id, _count.reference, array[_count.branch_id], null, null);
end $$;

-- _explanations is {"<ingredient id>": "text"}; it fills in explanations the counter did not give.
create function public.review_stock_count(_id uuid, _approve boolean, _note text, _explanations jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _count public.stock_counts; _line record; _changed int := 0; _value numeric := 0; _movement_id bigint;
begin
  select * into _count from public.stock_counts where id = _id for update;
  perform public.require_stock_permission('inventory.approve', _count.branch_id);
  if not public.can_approve_for(_count.counted_by) then raise exception 'own_request' using errcode = '42501'; end if;
  if _count.status <> 'submitted' then raise exception 'already_reviewed'; end if;

  if not _approve then
    if char_length(btrim(coalesce(_note, ''))) < 3 then raise exception 'reason_required'; end if;
    update public.stock_counts set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(_note) where id = _id;
    perform public.log_stock_action('rejected', 'stock_count', _id, _count.reference, array[_count.branch_id], null, jsonb_build_object('review_note', btrim(_note)));
    return;
  end if;

  update public.stock_count_lines set explanation = nullif(btrim(_explanations ->> ingredient_id::text), '')
    where count_id = _id and explanation is null and _explanations ? ingredient_id::text;
  if exists (select 1 from public.stock_count_lines where count_id = _id and counted_quantity <> expected_quantity and explanation is null) then
    raise exception 'explanation_required';
  end if;
  -- Same order every time, so two approvals can never wait for each other.
  for _line in
    select n.*, i.base_unit from public.stock_count_lines n join public.ingredients i on i.id = n.ingredient_id
    where n.count_id = _id and n.counted_quantity <> n.expected_quantity order by n.ingredient_id
  loop
    _movement_id := public.post_stock_movement('count:' || _id || ':' || _line.ingredient_id, 'count_adjustment', _count.branch_id,
      _count.storage_location_id, _line.ingredient_id, _line.counted_quantity - _line.expected_quantity, _line.base_unit, null,
      _count.reference || ': ' || left(_line.explanation, 480), _count.counted_by, auth.uid());
    _changed := _changed + 1;
    _value := _value + (select value from public.stock_movements where id = _movement_id);
  end loop;
  update public.stock_counts set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), '') where id = _id;
  perform public.log_stock_action('approved', 'stock_count', _id, _count.reference, array[_count.branch_id], null, jsonb_strip_nulls(jsonb_build_object(
    'counted_by', (select full_name from public.employee_profiles where id = _count.counted_by),
    'items_changed', _changed, 'variance_value', round(_value, 2), 'review_note', nullif(btrim(_note), ''))));
end $$;

-- ---------------------------------------------------------------- what the screens read

create function public.list_ingredients() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'restaurantId', i.restaurant_id, 'code', i.code, 'name', i.name, 'category', i.category,
    'baseUnit', i.base_unit, 'purchaseUnit', i.purchase_unit, 'unitsPerPurchase', i.units_per_purchase, 'isActive', i.is_active,
    'baseUnitLocked', exists (select 1 from public.stock_movements m where m.ingredient_id = i.id)
      or exists (select 1 from public.stock_requests r where r.ingredient_id = i.id)
      or exists (select 1 from public.stock_count_lines n where n.ingredient_id = i.id),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object(
        'branchId', b.id, 'minimumStock', coalesce(s.minimum_stock, 0), 'storageLocationId', s.storage_location_id,
        'averageCost', case when public.can_do('inventory.view_costs') then public.average_cost(i.id, b.id) end) order by b.created_at, b.name), '[]')
      from public.branches b left join public.ingredient_branches s on s.branch_id = b.id and s.ingredient_id = i.id
      where b.restaurant_id = i.restaurant_id and b.id in (select public.my_branch_ids()))
  ) order by i.name), '[]')
  from public.ingredients i
  where (select public.can_use_module('inventory')) and i.restaurant_id in (select public.my_restaurant_ids())
$$;

-- One row per ingredient and branch. _from is the start of the period; without it, everything since the beginning.
create function public.inventory_overview(_branch_id uuid default null, _location_id uuid default null, _from timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with locations as materialized (
    select l.id, l.branch_id, l.name, l.id in (select public.my_stock_location_ids()) as visible
    from public.storage_locations l
    where (select public.can_use_module('inventory')) and l.branch_id in (select public.my_branch_ids())
  ), scope as materialized (
    select b.id, b.restaurant_id,
      exists (select 1 from locations l where l.branch_id = b.id and not l.visible) as counting,
      exists (select 1 from locations l where l.branch_id = b.id and not l.visible and (_location_id is null or l.id = _location_id)) as hidden
    from public.branches b
    where (select public.can_use_module('inventory')) and b.id in (select public.my_branch_ids())
      and (case when _branch_id is null then b.is_active else b.id = _branch_id end)
      and (_location_id is null or b.id in (select l.branch_id from locations l where l.id = _location_id))
  ), places as materialized (
    select m.branch_id, m.ingredient_id, m.storage_location_id,
      sum(m.quantity) as on_hand, sum(m.value) as value,
      coalesce(sum(m.quantity) filter (where m.occurred_at < _from or m.counts_as = 'opening_balance'), 0) as opening,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as in ('receiving', 'transfer_in')), 0) as received,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as in ('transfer_out', 'consumption', 'wastage')), 0) as released,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as in ('adjustment', 'count_adjustment')), 0) as adjusted
    from public.stock_movements m where m.branch_id in (select id from scope)
    group by m.branch_id, m.ingredient_id, m.storage_location_id
  ), totals as (
    select branch_id, ingredient_id, sum(on_hand) as on_hand,
      case when sum(on_hand) > 0 then sum(value) / sum(on_hand) else public.average_cost(ingredient_id, branch_id) end as average_cost
    from places group by branch_id, ingredient_id
  ), shown as (
    select p.branch_id, p.ingredient_id, sum(p.on_hand) as on_hand, sum(p.opening) as opening, sum(p.received) as received,
      sum(p.released) as released, sum(p.adjusted) as adjusted,
      coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'quantity', p.on_hand) order by l.name) filter (where p.on_hand <> 0), '[]') as places
    from places p join locations l on l.id = p.storage_location_id and l.visible
    where _location_id is null or p.storage_location_id = _location_id
    group by p.branch_id, p.ingredient_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredientId', i.id, 'code', i.code, 'name', i.name, 'category', i.category, 'unit', i.base_unit, 'branchId', s.id,
    'minimum', coalesce(b.minimum_stock, 0),
    'amounts', case when not s.hidden then jsonb_build_object(
      'opening', coalesce(w.opening, 0), 'received', coalesce(w.received, 0), 'released', abs(coalesce(w.released, 0)),
      'adjusted', coalesce(w.adjusted, 0), 'current', coalesce(w.on_hand, 0), 'places', coalesce(w.places, '[]')) end,
    'averageCost', case when (select public.can_do('inventory.view_costs')) then t.average_cost end,
    'value', case when not s.hidden and (select public.can_do('inventory.view_costs')) then coalesce(w.on_hand * t.average_cost, 0) end,
    'status', case when s.counting then 'counting' when coalesce(t.on_hand, 0) <= 0 then 'out'
      when b.minimum_stock > 0 and t.on_hand <= b.minimum_stock then 'low' else 'ok' end
  ) order by i.name, s.id), '[]')
  from scope s
  join public.ingredients i on i.restaurant_id = s.restaurant_id and i.is_active
  left join public.ingredient_branches b on b.ingredient_id = i.id and b.branch_id = s.id
  left join totals t on t.ingredient_id = i.id and t.branch_id = s.id
  left join shown w on w.ingredient_id = i.id and w.branch_id = s.id
  where _location_id is null or b.storage_location_id = _location_id or w.ingredient_id is not null
$$;

create function public.list_stock_movements(
  _branch_id uuid default null, _location_id uuid default null, _ingredient_id uuid default null,
  _type public.stock_movement_type default null, _before bigint default null, _limit int default 50
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.id desc), '[]') from (
    select m.id, m.reference, m.type, m.branch_id as "branchId", l.name as "location", m.ingredient_id as "ingredientId",
      i.name as "ingredient", i.base_unit as "baseUnit", m.entered_quantity as "enteredQuantity", m.unit, m.quantity,
      case when public.can_do('inventory.view_costs') then m.unit_cost end as "unitCost",
      case when public.can_do('inventory.view_costs') then m.value end as "value",
      m.occurred_at as "occurredAt", p.full_name as "responsible", a.full_name as "approvedBy", m.reason,
      (select o.reference from public.stock_movements o where o.id = m.reverses_id) as "reverses",
      (select r.reference from public.stock_movements r where r.reverses_id = m.id) as "reversedBy",
      exists (select 1 from public.stock_requests q where q.reverses_id = m.id and q.status = 'pending') as "reversalPending"
    from public.stock_movements m
    join public.ingredients i on i.id = m.ingredient_id
    join public.employee_profiles p on p.id = m.responsible_id
    left join public.employee_profiles a on a.id = m.approved_by
    left join public.storage_locations l on l.id = m.storage_location_id
    where (select public.can_use_module('inventory')) and m.branch_id in (select public.my_branch_ids())
      and (m.storage_location_id in (select public.my_stock_location_ids())
        or (m.type = 'cost_change' and (select public.can_do('inventory.view_costs'))))
      and (_branch_id is null or m.branch_id = _branch_id)
      and (_location_id is null or m.storage_location_id = _location_id)
      and (_ingredient_id is null or m.ingredient_id = _ingredient_id)
      and (_type is null or m.type = _type)
      and (_before is null or m.id < _before)
    order by m.id desc limit least(greatest(coalesce(_limit, 50), 1), 200)
  ) x
$$;

-- Everything waiting, then the 50 most recent decisions.
create function public.list_stock_requests() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.status <> 'pending', x."requestedAt" desc), '[]') from (
    select r.id, r.reference, r.kind, r.branch_id as "branchId", l.name as "location", i.name as "ingredient", i.base_unit as "baseUnit",
      r.quantity, r.unit, round(r.quantity * r.unit_factor, 4) as "baseQuantity",
      case when public.can_do('inventory.view_costs') then r.unit_cost end as "unitCost",
      case when r.status = 'pending' and public.can_do('inventory.approve') then public.stock_on_hand(r.ingredient_id, r.storage_location_id) end as "onHand",
      r.reason, r.status, p.full_name as "requestedBy", r.requested_at as "requestedAt", a.full_name as "reviewedBy",
      r.reviewed_at as "reviewedAt", r.review_note as "reviewNote",
      (select m.reference from public.stock_movements m where m.id = r.reverses_id) as "reverses",
      (select m.reference from public.stock_movements m where m.source_key = 'request:' || r.id) as "postedAs",
      r.status = 'pending' and public.can_approve_for(r.requested_by) as "canReview"
    from public.stock_requests r
    join public.ingredients i on i.id = r.ingredient_id
    join public.storage_locations l on l.id = r.storage_location_id
    join public.employee_profiles p on p.id = r.requested_by
    left join public.employee_profiles a on a.id = r.reviewed_by
    where (select public.can_use_module('inventory')) and r.branch_id in (select public.my_branch_ids())
      and (r.requested_by = auth.uid() or (select public.can_do('inventory.view_costs')))
    order by r.status <> 'pending', r.requested_at desc
    limit 50 + (select count(*) from public.stock_requests where status = 'pending')
  ) x
$$;

create function public.list_stock_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x."createdAt" desc), '[]') from (
    select c.id, c.reference, c.branch_id as "branchId", l.name as "location", c.count_date as "countDate", c.is_blind as "isBlind",
      c.status, p.full_name as "countedBy", c.counted_by = auth.uid() as "isMine", c.created_at as "createdAt",
      (select count(*) from public.stock_count_lines n where n.count_id = c.id) as "items",
      (select count(*) from public.stock_count_lines n where n.count_id = c.id and n.counted_quantity is not null) as "counted",
      c.status = 'submitted' and public.can_approve_for(c.counted_by) as "canReview"
    from public.stock_counts c
    join public.storage_locations l on l.id = c.storage_location_id
    join public.employee_profiles p on p.id = c.counted_by
    where (select public.can_use_module('inventory')) and c.branch_id in (select public.my_branch_ids())
    order by c.created_at desc limit 100
  ) x
$$;

-- Null when the count does not exist or belongs to a branch the caller cannot reach.
create function public.get_stock_count(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with sheet as (
    select c.*,
      -- A blind count shows expected stock to approvers once submitted, and to everyone else once approved.
      (not c.is_blind or c.status = 'approved' or (c.status <> 'draft' and public.can_do('inventory.approve'))) as open_book
    from public.stock_counts c
    where c.id = _id and public.can_use_module('inventory') and c.branch_id in (select public.my_branch_ids())
  )
  select jsonb_build_object(
    'id', c.id, 'reference', c.reference, 'branchId', c.branch_id, 'location', l.name, 'countDate', c.count_date, 'isBlind', c.is_blind,
    'status', c.status, 'countedBy', p.full_name, 'submittedAt', c.submitted_at, 'reviewedBy', a.full_name, 'reviewedAt', c.reviewed_at,
    'reviewNote', c.review_note, 'expectedVisible', c.open_book,
    'canEdit', c.status = 'draft' and c.counted_by = auth.uid() and public.can_do('inventory.count'),
    'canCancel', c.status = 'draft' and public.can_do('inventory.count') and (c.counted_by = auth.uid() or public.can_do('inventory.approve')),
    'canReview', c.status = 'submitted' and public.can_approve_for(c.counted_by),
    'needsOtherApprover', c.status = 'submitted' and c.counted_by = auth.uid() and not public.can_approve_for(c.counted_by),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
        'ingredientId', i.id, 'code', i.code, 'name', i.name, 'category', i.category, 'baseUnit', i.base_unit,
        'purchaseUnit', i.purchase_unit, 'unitsPerPurchase', i.units_per_purchase,
        'enteredQuantity', n.entered_quantity, 'unit', n.unit, 'counted', n.counted_quantity, 'explanation', n.explanation,
        'expected', case when c.open_book then coalesce(n.expected_quantity, case when c.status = 'draft' then public.stock_on_hand(i.id, c.storage_location_id) end) end,
        'variance', case when c.open_book then n.counted_quantity - n.expected_quantity end,
        'varianceValue', case when c.open_book and public.can_do('inventory.view_costs') then coalesce(
          (select m.value from public.stock_movements m where m.source_key = 'count:' || c.id || ':' || i.id),
          round((n.counted_quantity - n.expected_quantity) * public.average_cost(i.id, c.branch_id), 4)) end
      ) order by i.category, i.name), '[]')
      from public.stock_count_lines n join public.ingredients i on i.id = n.ingredient_id where n.count_id = c.id))
  from sheet c
  join public.storage_locations l on l.id = c.storage_location_id
  join public.employee_profiles p on p.id = c.counted_by
  left join public.employee_profiles a on a.id = c.reviewed_by
$$;

-- How many requests and counts are waiting for the caller's decision.
create function public.count_pending_stock_reviews() returns int
language sql stable security definer set search_path = '' as $$
  select case when public.can_use_module('inventory') and public.can_do('inventory.approve') then (
    (select count(*) from public.stock_requests r where r.status = 'pending' and r.branch_id in (select public.my_branch_ids()) and public.can_approve_for(r.requested_by))
    + (select count(*) from public.stock_counts c where c.status = 'submitted' and c.branch_id in (select public.my_branch_ids()) and public.can_approve_for(c.counted_by))
  )::int else 0 end
$$;

-- Same as before, plus which roles may do each action.
create or replace function public.get_my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', p.id, 'fullName', p.full_name, 'username', p.username,
    'isActive', p.is_active, 'mustChangePassword', p.must_change_password, 'role', r.role,
    'permissions', (select coalesce(jsonb_object_agg(m.module_id, m.roles), '{}')
      from (select module_id, jsonb_agg(role order by role) as roles from public.role_modules group by module_id) m
      where public.my_role() is not null),
    'actions', (select coalesce(jsonb_object_agg(m.permission, m.roles), '{}')
      from (select permission, jsonb_agg(role order by role) as roles from public.role_permissions group by permission) m
      where public.my_role() is not null),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'isActive', b.is_active and t.is_active,
        'restaurantId', t.id, 'restaurantName', t.name,
        'tax', jsonb_build_object('registration', s.tax_registration, 'vatRatePct', s.vat_rate_pct),
        'targetFoodCostPct', s.target_food_cost_pct, 'wastageLimitPct', s.wastage_limit_pct
      ) order by t.created_at, t.name, b.created_at, b.name), '[]')
      from public.branches b
      join public.restaurants t on t.id = b.restaurant_id
      join public.restaurant_settings s on s.restaurant_id = t.id
      where b.id in (select public.my_branch_ids()))
  )
  from public.employee_profiles p join public.user_roles r on r.user_id = p.id
  where p.id = auth.uid()
$$;

-- ---------------------------------------------------------------- who may call what

do $$
declare
  _function record;
  _callable text[] := array['can_do', 'can_approve_for', 'my_stock_location_ids', 'save_storage_location', 'set_storage_location_active',
    'save_ingredient', 'set_ingredient_active', 'set_ingredient_cost', 'submit_stock_request', 'request_stock_reversal',
    'review_stock_request', 'start_stock_count', 'save_stock_count', 'cancel_stock_count', 'review_stock_count', 'list_ingredients',
    'inventory_overview', 'list_stock_movements', 'list_stock_requests', 'list_stock_counts', 'get_stock_count', 'count_pending_stock_reviews'];
  _internal text[] := array['metric_factor', 'unit_factor', 'stock_on_hand', 'average_cost', 'log_stock_action', 'post_stock_movement',
    'create_main_storage', 'ingredient_snapshot', 'stock_request_details', 'apply_stock_request', 'finish_stock_request', 'require_stock_permission'];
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
  ('inventory.manage', 'owner,administrator,manager'),
  ('inventory.view_costs', 'owner,administrator,manager'),
  ('inventory.change_costs', 'owner,manager'),
  ('inventory.adjust', 'owner,administrator,manager,inventory'),
  ('inventory.count', 'owner,administrator,manager,inventory'),
  ('inventory.approve', 'owner,manager')
) as p(permission, roles);

insert into public.storage_locations (branch_id, name, created_at)
select b.id, p.name, now() + p.position * interval '1 second'
from public.branches b cross join (values ('Freezer', 1), ('Chiller', 2), ('Storage Box', 3)) as p(name, position);

create trigger branches_main_storage after insert on public.branches for each row execute function public.create_main_storage();
create trigger storage_locations_touch before update on public.storage_locations for each row execute function public.touch_updated_at();
create trigger ingredients_touch before update on public.ingredients for each row execute function public.touch_updated_at();
