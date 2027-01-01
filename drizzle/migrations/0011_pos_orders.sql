-- Orders. Each row of pos_order_lines is one serving, so it can be discounted or cancelled on its own.
create table public.pos_orders (
  id uuid primary key,
  number bigint not null unique default public.next_document_number('pos_order'),
  reference text not null generated always as ('OR-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  order_type text not null check (order_type in ('dine_in', 'takeout')),
  table_no text check (char_length(table_no) <= 20),
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  paid_by uuid references public.employee_profiles(id),
  paid_at timestamptz,
  payment_method text check (payment_method in ('cash', 'gcash')),
  payment_reference text check (char_length(payment_reference) <= 60),
  total numeric(12,2),
  vat numeric(12,2),
  discount numeric(12,2),
  received numeric(12,2),
  refund_amount numeric(12,2) not null default 0
);
create index pos_orders_branch_idx on public.pos_orders (branch_id, status, paid_at);

create table public.pos_order_lines (
  id uuid primary key,
  seq bigint generated always as identity,
  order_id uuid not null references public.pos_orders(id),
  branch_id uuid not null references public.branches(id),
  size_id uuid not null references public.menu_item_sizes(id),
  price numeric(12,2) not null,
  regular_price numeric(12,2),
  is_combo boolean not null,
  sent_at timestamptz,
  cancelled_at timestamptz,
  amount numeric(12,2),
  applied text check (applied in ('none', 'promo', 'statutory')),
  cardholder jsonb
);
create index pos_order_lines_order_idx on public.pos_order_lines (order_id);

create table public.pos_cancellations (
  id uuid primary key,
  order_id uuid not null references public.pos_orders(id),
  branch_id uuid not null references public.branches(id),
  line_ids uuid[] not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references public.employee_profiles(id),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  prepared boolean,
  refund_amount numeric(12,2) not null default 0
);
create unique index pos_cancellations_one_pending on public.pos_cancellations (order_id) where status = 'pending';
alter table public.pos_orders add constraint pos_orders_total_is_number check (total not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_vat_is_number check (vat not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_discount_is_number check (discount not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_received_is_number check (received not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_refund_amount_is_number check (refund_amount not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_order_lines add constraint pos_order_lines_price_is_number check (price not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_order_lines add constraint pos_order_lines_regular_price_is_number check (regular_price not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_order_lines add constraint pos_order_lines_amount_is_number check (amount not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_cancellations add constraint pos_cancellations_refund_amount_is_number check (refund_amount not in ('NaN', 'Infinity', '-Infinity'));

alter table public.pos_orders enable row level security;
alter table public.pos_order_lines enable row level security;
alter table public.pos_cancellations enable row level security;
revoke all on public.pos_orders, public.pos_order_lines, public.pos_cancellations from anon, authenticated, service_role;
grant select on public.pos_orders, public.pos_order_lines, public.pos_cancellations to service_role;

-- Every size that can be sold in this branch today, with the price a new order would get.
create function public.pos_sellable(_branch_id uuid) returns table (
  size_id uuid, item_id uuid, name text, size_name text, category text, kind public.menu_item_kind,
  price numeric, regular_price numeric, dine_in boolean, takeout boolean
) language sql stable security definer set search_path = '' as $$
  select s.id, i.id, i.name, s.name, c.name, i.kind, public.menu_price(s.id, _branch_id),
    case when i.kind = 'combo' then
      (select sum(public.menu_price(x.size_id, _branch_id) * x.quantity) from public.menu_combo_items x where x.combo_id = i.id)
    else public.menu_regular_price(s.id, _branch_id) end,
    i.dine_in, i.takeout
  from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id join public.menu_categories c on c.id = i.category_id
  join public.menu_item_branches b on b.menu_item_id = i.id and b.branch_id = _branch_id and b.status = 'active'
  where s.is_active and public.menu_price(s.id, _branch_id) is not null
    and (i.kind <> 'combo' or not exists (select 1 from public.menu_combo_items x
      where x.combo_id = i.id and public.menu_price(x.size_id, _branch_id) is null))
$$;

create function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout) order by m.category, m.name, m.size_name), '[]')
    from public.pos_sellable(_branch_id) m);
end $$;

-- _lines: new servings [{"id", "size_id"}]. _remove: unsent servings to take off. Anything else is left as it is,
-- so two devices on one order never erase each other's dishes.
create function public.save_pos_order(
  _id uuid, _branch_id uuid, _order_type text, _table_no text, _lines jsonb, _remove uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _item record;
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  if _order_type not in ('dine_in', 'takeout') then raise exception 'not_found'; end if;
  if _order_type = 'dine_in' and coalesce(btrim(_table_no), '') = '' then raise exception 'table_required'; end if;
  select * into _order from public.pos_orders where id = _id for update;
  if not found then
    insert into public.pos_orders (id, branch_id, order_type, table_no, created_by)
      values (_id, _branch_id, _order_type, nullif(btrim(_table_no), ''), auth.uid()) returning * into _order;
  else
    if _order.branch_id <> _branch_id then raise exception 'not_found'; end if;
    if _order.status <> 'open' then raise exception 'order_closed'; end if;
    if _order.order_type <> _order_type and exists (select 1 from public.pos_order_lines where order_id = _id) then
      raise exception 'order_type_locked';
    end if;
    update public.pos_orders set table_no = nullif(btrim(_table_no), '') where id = _id;
  end if;
  delete from public.pos_order_lines where order_id = _id and sent_at is null and id = any(coalesce(_remove, '{}'));
  for _line in select * from jsonb_to_recordset(_lines) as l(id uuid, size_id uuid) loop
    if exists (select 1 from public.pos_order_lines where id = _line.id and order_id = _id) then continue; end if;
    select * into _item from public.pos_sellable(_branch_id) m
      where m.size_id = _line.size_id and case when _order_type = 'dine_in' then m.dine_in else m.takeout end;
    if not found then raise exception 'not_sellable'; end if;
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo)
      values (_line.id, _id, _branch_id, _line.size_id, _item.price, _item.regular_price, _item.kind = 'combo');
  end loop;
  if (select count(*) from public.pos_order_lines where order_id = _id) > 300 then raise exception 'order_too_big'; end if;
  return jsonb_build_object('reference', _order.reference, 'status', _order.status);
end $$;

create function public.get_pos_order(_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _id;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  return jsonb_build_object('id', _order.id, 'reference', _order.reference, 'branchId', _order.branch_id,
    'orderType', _order.order_type, 'tableNo', _order.table_no, 'status', _order.status, 'total', _order.total,
    'vat', _order.vat, 'discount', _order.discount, 'received', _order.received, 'method', _order.payment_method,
    'paymentReference', _order.payment_reference, 'refund', _order.refund_amount, 'paidAt', _order.paid_at,
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = _id and c.status = 'pending'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'sizeId', l.size_id, 'name', public.size_label(l.size_id),
      'price', l.price, 'regularPrice', l.regular_price, 'isCombo', l.is_combo, 'sent', l.sent_at is not null,
      'cancelled', l.cancelled_at is not null, 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;

-- Open orders, and the last week's paid ones, so that a complaint can still be handled and money returned.
create function public.pos_order_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'orderType', o.order_type,
    'tableNo', o.table_no, 'status', o.status, 'paidAt', o.paid_at, 'refund', o.refund_amount,
    'count', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null),
    'unsent', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.sent_at is null))
    order by o.status <> 'open', o.number desc), '[]')
    from public.pos_orders o where o.branch_id = _branch_id
      and (o.status = 'open' or (o.paid_at at time zone 'Asia/Manila')::date >= public.manila_today() - 7));
end $$;
revoke execute on function public.pos_sellable(uuid) from public, anon, authenticated;
revoke execute on function public.pos_menu(uuid) from public, anon;
grant execute on function public.pos_menu(uuid) to authenticated;
revoke execute on function public.save_pos_order(uuid, uuid, text, text, jsonb, uuid[]) from public, anon;
grant execute on function public.save_pos_order(uuid, uuid, text, text, jsonb, uuid[]) to authenticated;
revoke execute on function public.get_pos_order(uuid) from public, anon;
grant execute on function public.get_pos_order(uuid) to authenticated;
revoke execute on function public.pos_order_list(uuid) from public, anon;
grant execute on function public.pos_order_list(uuid) to authenticated;
