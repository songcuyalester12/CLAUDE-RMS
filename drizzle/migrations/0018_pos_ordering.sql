-- Ordering: kitchen notes, extras, merging tables, sold out, table map, delivery and customer QR orders.
alter table public.pos_order_lines add column note text check (char_length(note) <= 100);
alter table public.pos_order_lines add column parent_id uuid;

alter table public.pos_orders drop constraint pos_orders_order_type_check;
alter table public.pos_orders add constraint pos_orders_order_type_check check (order_type in ('dine_in', 'takeout', 'delivery'));
alter table public.pos_orders add column customer_name text check (char_length(customer_name) <= 80);
alter table public.pos_orders add column customer_phone text check (char_length(customer_phone) <= 30);
alter table public.pos_orders add column delivery_address text check (char_length(delivery_address) <= 250);
alter table public.pos_orders add column rider text check (char_length(rider) <= 80);

alter table public.pos_settings add column table_count int not null default 0 check (table_count between 0 and 100);
-- The secret in the customers' ordering link. Empty means customer ordering is off.
alter table public.pos_settings add column qr_token uuid unique;

create table public.pos_sold_out (
  branch_id uuid not null references public.branches(id),
  size_id uuid not null references public.menu_item_sizes(id),
  primary key (branch_id, size_id)
);
-- What customers asked for from their own phones, waiting for staff to accept.
create table public.pos_requests (
  id uuid primary key,
  branch_id uuid not null references public.branches(id),
  table_no text not null check (char_length(table_no) <= 20),
  lines jsonb not null,
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'rejected')),
  order_id uuid references public.pos_orders(id),
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id)
);
create index pos_requests_waiting_idx on public.pos_requests (branch_id) where status = 'waiting';
alter table public.pos_sold_out enable row level security;
alter table public.pos_requests enable row level security;
revoke all on public.pos_sold_out, public.pos_requests from anon, authenticated, service_role;
grant select on public.pos_sold_out, public.pos_requests to service_role;

create or replace function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout,
    'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch_id and o.size_id = m.size_id)) order by m.category, m.name, m.size_name), '[]')
    from public.pos_sellable(_branch_id) m);
end $$;

create or replace function public.save_pos_order(
  _id uuid, _branch_id uuid, _order_type text, _table_no text, _lines jsonb, _remove uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _item record;
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  if _order_type not in ('dine_in', 'takeout', 'delivery') then raise exception 'not_found'; end if;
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
  -- An extra that has not been sent leaves with its dish.
  delete from public.pos_order_lines where order_id = _id and sent_at is null
    and (id = any(coalesce(_remove, '{}')) or parent_id = any(coalesce(_remove, '{}')));
  for _line in select * from jsonb_to_recordset(_lines) as l(id uuid, size_id uuid, note text, parent_id uuid) loop
    if exists (select 1 from public.pos_order_lines where id = _line.id and order_id = _id) then
      -- A note can change until the dish is sent.
      if _line.note is not null then
        update public.pos_order_lines set note = nullif(btrim(_line.note), '') where id = _line.id and sent_at is null;
      end if;
      continue;
    end if;
    if exists (select 1 from public.pos_sold_out where branch_id = _branch_id and size_id = _line.size_id) then
      raise exception 'sold_out';
    end if;
    select * into _item from public.pos_sellable(_branch_id) m
      where m.size_id = _line.size_id and case when _order_type = 'dine_in' then m.dine_in else m.takeout end;
    if not found then raise exception 'not_sellable'; end if;
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id)
      values (_line.id, _id, _branch_id, _line.size_id, _item.price, _item.regular_price, _item.kind = 'combo',
        nullif(btrim(_line.note), ''), _line.parent_id);
  end loop;
  if (select count(*) from public.pos_order_lines where order_id = _id) > 300 then raise exception 'order_too_big'; end if;
  return jsonb_build_object('reference', _order.reference, 'status', _order.status);
end $$;

create or replace function public.send_pos_order(_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _order public.pos_orders; _line record; _part record; _need record; _place record;
  _needs jsonb := '[]'; _sent int := 0; _before bigint; _left numeric; _take numeric;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if _order.status = 'cancelled' then raise exception 'order_closed'; end if;
  if _order.order_type = 'delivery' and (_order.customer_name is null or _order.customer_phone is null or _order.delivery_address is null) then
    raise exception 'delivery_details';
  end if;
  select count(*) into _before from public.pos_warnings where order_id = _order_id;

  for _line in select * from public.pos_order_lines
    where order_id = _order_id and sent_at is null and cancelled_at is null order by seq loop
    -- A bundle is worked out dish by dish, so one dish without a recipe does not stop the others.
    for _part in
      select _line.size_id as size_id, 1::numeric as quantity where not _line.is_combo
      union all
      select c.size_id, c.quantity from public.menu_item_sizes z join public.menu_combo_items c on c.combo_id = z.menu_item_id
        where _line.is_combo and z.id = _line.size_id
    loop
      begin
        _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('line', _line.id, 'item', u.item_id, 'quantity', u.quantity * _part.quantity))
          from public.menu_item_usage(_part.size_id, _order.order_type <> 'dine_in', clock_timestamp()) u), '[]');
      exception when raise_exception then
        if sqlerrm <> 'no_recipe' then raise; end if;
        insert into public.pos_warnings (branch_id, order_id, line_id, size_id, kind)
          values (_order.branch_id, _order_id, _line.id, _part.size_id, 'no_recipe');
      end;
    end loop;
    update public.pos_order_lines set sent_at = now() where id = _line.id;
    _sent := _sent + 1;
  end loop;

  -- Lock every ingredient first, always in the same order, so two orders can never wait for each other.
  insert into public.ingredient_branches (ingredient_id, branch_id)
    select distinct n.item, _order.branch_id from jsonb_to_recordset(_needs) as n(item uuid) on conflict do nothing;
  perform 1 from public.ingredient_branches where branch_id = _order.branch_id
    and ingredient_id in (select n.item from jsonb_to_recordset(_needs) as n(item uuid)) order by ingredient_id for update;

  for _need in select n.line, n.item, n.quantity, i.is_active, i.base_unit, b.storage_location_id as usual
    from (select x.line, x.item, round(sum(x.quantity), 4) as quantity
      from jsonb_to_recordset(_needs) as x(line uuid, item uuid, quantity numeric)
      group by x.line, x.item having round(sum(x.quantity), 4) > 0) n
    join public.ingredients i on i.id = n.item
    join public.ingredient_branches b on b.ingredient_id = n.item and b.branch_id = _order.branch_id
    order by n.item, n.line loop
    if not _need.is_active then
      insert into public.pos_warnings (branch_id, order_id, line_id, ingredient_id, kind, quantity)
        values (_order.branch_id, _order_id, _need.line, _need.item, 'inactive', _need.quantity);
      continue;
    end if;
    _left := _need.quantity;
    for _place in select l.id, coalesce((select sum(m.quantity) from public.stock_movements m
        where m.storage_location_id = l.id and m.ingredient_id = _need.item), 0) as here
      from public.storage_locations l where l.branch_id = _order.branch_id and l.is_active
      order by (l.id is not distinct from _need.usual) desc, l.name loop
      _take := least(_place.here, _left);
      if _take <= 0 then continue; end if;
      perform public.post_stock_movement('sale:' || _need.line || ':' || _need.item || ':' || _place.id, 'consumption',
        _order.branch_id, _place.id, _need.item, -_take, _need.base_unit, null, 'Sale ' || _order.reference, auth.uid(), null);
      _left := _left - _take;
    end loop;
    if _left > 0 then
      insert into public.pos_warnings (branch_id, order_id, line_id, ingredient_id, kind, quantity)
        values (_order.branch_id, _order_id, _need.line, _need.item, 'shortage', _left);
    end if;
  end loop;

  return jsonb_build_object('sent', _sent,
    'warnings', (select count(*) from public.pos_warnings where order_id = _order_id) - _before);
end $$;

create or replace function public.get_pos_order(_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _id;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  return jsonb_build_object('id', _order.id, 'reference', _order.reference, 'branchId', _order.branch_id,
    'orderType', _order.order_type, 'tableNo', _order.table_no, 'status', _order.status, 'total', _order.total,
    'vat', _order.vat, 'discount', _order.discount, 'received', _order.received, 'method', _order.payment_method,
    'paymentReference', _order.payment_reference, 'refund', _order.refund_amount, 'paidAt', _order.paid_at,
    'customerName', _order.customer_name, 'customerPhone', _order.customer_phone,
    'deliveryAddress', _order.delivery_address, 'rider', _order.rider,
    'serviceCharge', _order.service_charge,
    'managerDiscount', _order.manager_discount_pct, 'managerReason', _order.manager_discount_reason,
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', p.method, 'amount', p.amount, 'reference', p.reference) order by p.id), '[]')
      from public.pos_payments p where p.order_id = _id),
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = _id and c.status = 'pending'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'sizeId', l.size_id, 'name', public.size_label(l.size_id),
      'price', l.price, 'regularPrice', l.regular_price, 'isCombo', l.is_combo, 'sent', l.sent_at is not null,
      'cancelled', l.cancelled_at is not null, 'note', l.note, 'parentId', l.parent_id, 'ready', l.ready_by is not null, 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;

create or replace function public.pos_order_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'orderType', o.order_type,
    'tableNo', o.table_no, 'customerName', o.customer_name, 'status', o.status, 'paidAt', o.paid_at, 'refund', o.refund_amount,
    'count', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null),
    'ready', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.ready_by is not null),
    'unsent', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.sent_at is null))
    order by o.status <> 'open', o.number desc), '[]')
    from public.pos_orders o where o.branch_id = _branch_id
      and (o.status = 'open' or (o.paid_at at time zone 'Asia/Manila')::date >= public.manila_today() - 7));
end $$;

create or replace function public.kitchen_board(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.kitchen', 'kitchen-screen', _branch_id);
  return (
    with made as (
      select l.*, o.reference, o.order_type, o.table_no, c.station, public.size_label(l.size_id) as label
      from public.pos_order_lines l join public.pos_orders o on o.id = l.order_id
      join public.menu_item_sizes s on s.id = l.size_id join public.menu_items i on i.id = s.menu_item_id
      join public.menu_categories c on c.id = i.category_id
      where l.branch_id = _branch_id and c.station <> 'none' and l.sent_at > now() - interval '24 hours'
    )
    select jsonb_build_object(
      'tickets', (select coalesce(jsonb_agg(t.ticket order by t.since, t.reference), '[]') from (
        select m.reference, min(m.sent_at) filter (where m.ready_at is null) as since,
          jsonb_build_object('orderId', m.order_id, 'reference', m.reference, 'orderType', m.order_type, 'tableNo', m.table_no,
            'lines', jsonb_agg(jsonb_build_object('id', m.id, 'name', m.label, 'station', m.station, 'note', m.note,
              'forDish', (select public.size_label(p.size_id) from public.pos_order_lines p where p.id = m.parent_id), 'sentAt', m.sent_at,
              'ready', m.ready_at is not null, 'cancelled', m.cancelled_at is not null,
              'cancelAsked', exists (select 1 from public.pos_cancellations x where x.status = 'pending' and m.id = any(x.line_ids)),
              'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
                from public.menu_item_sizes s join public.menu_combo_items x on x.combo_id = s.menu_item_id where s.id = m.size_id)
            ) order by m.seq)) as ticket
        from made m
        -- A cancelled dish that was already made has nothing left to tell the cook.
        where m.cancelled_at is null or m.ready_at is null
        group by m.order_id, m.reference, m.order_type, m.table_no
        having bool_or(m.ready_at is null)) t),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.label, 'reference', r.reference,
          'tableNo', r.table_no) order by r.ready_at desc), '[]') from (
        select * from made where ready_by is not null and cancelled_at is null order by ready_at desc limit 5) r),
      'today', (select jsonb_build_object('count', count(*),
          'averageMinutes', round(avg(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1),
          'longestMinutes', round(max(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1))
        from public.pos_order_lines l where l.branch_id = _branch_id and l.ready_by is not null and l.cancelled_at is null
          and (l.ready_at at time zone 'Asia/Manila')::date = public.manila_today())
    ));
end $$;

create function public.merge_pos_orders(_from uuid, _into uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _a public.pos_orders; _b public.pos_orders;
begin
  perform 1 from public.pos_orders where id in (_from, _into) order by id for update;
  select * into _a from public.pos_orders where id = _from;
  select * into _b from public.pos_orders where id = _into;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _a.branch_id);
  if _a.id is null or _b.id is null or _a.id = _b.id or _a.branch_id <> _b.branch_id then raise exception 'not_found'; end if;
  if _a.status <> 'open' or _b.status <> 'open' then raise exception 'order_closed'; end if;
  if _a.order_type <> _b.order_type then raise exception 'merge_type'; end if;
  if exists (select 1 from public.pos_cancellations where order_id in (_from, _into) and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  update public.pos_order_lines set order_id = _into where order_id = _from;
  update public.pos_warnings set order_id = _into where order_id = _from;
  update public.pos_orders set status = 'cancelled' where id = _from;
  perform public.log_stock_action('updated', 'pos_order', _into, _b.reference, array[_b.branch_id], null,
    jsonb_build_object('merged_from', _a.reference));
end $$;

create function public.set_pos_sold_out(_branch_id uuid, _size_id uuid, _sold_out boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.can_do('pos.pay') or public.can_do('pos.kitchen') or public.can_do('pos.manage'))
    or _branch_id not in (select public.my_branch_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _sold_out then
    insert into public.pos_sold_out values (_branch_id, _size_id) on conflict do nothing;
  else
    delete from public.pos_sold_out where branch_id = _branch_id and size_id = _size_id;
  end if;
  return _sold_out;
end $$;

create function public.pos_setup(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return jsonb_build_object(
    'tableCount', coalesce((select table_count from public.pos_settings where branch_id = _branch_id), 0),
    -- Only a manager may see the customers' ordering link.
    'qrToken', case when public.can_do('pos.manage') then (select qr_token from public.pos_settings where branch_id = _branch_id) end);
end $$;

create function public.set_pos_table_count(_branch_id uuid, _count int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _count is null or _count < 0 or _count > 100 then raise exception 'table_range'; end if;
  insert into public.pos_settings (branch_id, table_count) values (_branch_id, _count)
    on conflict (branch_id) do update set table_count = _count;
end $$;

create function public.set_pos_delivery(_order_id uuid, _name text, _phone text, _address text, _rider text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if _order.status <> 'open' or _order.order_type <> 'delivery' then raise exception 'order_closed'; end if;
  if char_length(btrim(coalesce(_name, ''))) < 2 or char_length(btrim(coalesce(_phone, ''))) < 7
    or char_length(btrim(coalesce(_address, ''))) < 5 then raise exception 'delivery_details'; end if;
  update public.pos_orders set customer_name = btrim(_name), customer_phone = btrim(_phone),
    delivery_address = btrim(_address), rider = nullif(btrim(_rider), '') where id = _order_id;
end $$;

create function public.set_pos_qr(_branch_id uuid, _on boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _token uuid;
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  insert into public.pos_settings (branch_id, qr_token) values (_branch_id, case when _on then gen_random_uuid() end)
    on conflict (branch_id) do update set qr_token = case when _on then coalesce(pos_settings.qr_token, gen_random_uuid()) end
    returning qr_token into _token;
  return _token;
end $$;

-- The two functions below are all that someone without a login can call.
create function public.public_menu(_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branch uuid;
begin
  select branch_id into _branch from public.pos_settings where qr_token = _token;
  if _branch is null then raise exception 'qr_off'; end if;
  return jsonb_build_object(
    'branch', (select name from public.branches where id = _branch),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'name', m.name, 'sizeName', m.size_name,
        'category', m.category, 'price', m.price,
        'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch and o.size_id = m.size_id))
        order by m.category, m.name, m.size_name), '[]')
      from public.pos_sellable(_branch) m where m.dine_in));
end $$;

create function public.public_order(_token uuid, _id uuid, _table_no text, _lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _branch uuid;
begin
  -- Locking the setting makes two orders take turns, so the limits below cannot be slipped past.
  select branch_id into _branch from public.pos_settings where qr_token = _token for update;
  if _branch is null then raise exception 'qr_off'; end if;
  if exists (select 1 from public.pos_requests where id = _id) then return; end if;
  if char_length(btrim(coalesce(_table_no, ''))) not between 1 and 20 then raise exception 'table_required'; end if;
  if jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) not between 1 and 30 then raise exception 'order_too_big'; end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int, note text)
    where l.quantity is null or l.quantity not between 1 and 20 or char_length(coalesce(l.note, '')) > 100) then
    raise exception 'order_too_big';
  end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid)
    where not exists (select 1 from public.pos_sellable(_branch) m where m.size_id = l.size_id and m.dine_in)) then
    raise exception 'not_sellable';
  end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid)
    join public.pos_sold_out o on o.branch_id = _branch and o.size_id = l.size_id) then raise exception 'sold_out'; end if;
  if (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting') >= 30
    or (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting' and table_no = btrim(_table_no)) >= 3 then
    raise exception 'too_many_waiting';
  end if;
  -- Only the expected keys are kept.
  insert into public.pos_requests (id, branch_id, table_no, lines)
    select _id, _branch, btrim(_table_no), jsonb_agg(jsonb_build_object('size_id', l.size_id, 'quantity', l.quantity,
      'note', nullif(btrim(l.note), '')))
    from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int, note text);
end $$;

create function public.pos_requests_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tableNo', r.table_no, 'at', r.created_at,
      'items', (select jsonb_agg((l.quantity || ' x ' || public.size_label(l.size_id)) || coalesce(' (' || l.note || ')', ''))
        from jsonb_to_recordset(r.lines) as l(size_id uuid, quantity int, note text))) order by r.created_at), '[]')
    from public.pos_requests r where r.branch_id = _branch_id and r.status = 'waiting' and r.created_at > now() - interval '12 hours');
end $$;

-- Adds the dishes to the table's open order, or starts one. Staff still press Send to kitchen.
create function public.accept_pos_request(_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _request public.pos_requests; _order uuid;
begin
  select * into _request from public.pos_requests where id = _id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _request.branch_id);
  if _request.status <> 'waiting' then raise exception 'already_reviewed'; end if;
  select id into _order from public.pos_orders where branch_id = _request.branch_id and status = 'open'
    and order_type = 'dine_in' and table_no = _request.table_no order by number desc limit 1;
  _order := coalesce(_order, _request.id);
  perform public.save_pos_order(_order, _request.branch_id, 'dine_in', _request.table_no,
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'size_id', l.size_id, 'note', l.note))
      from jsonb_to_recordset(_request.lines) as l(size_id uuid, quantity int, note text), generate_series(1, l.quantity)),
    '{}');
  update public.pos_requests set status = 'accepted', order_id = _order, reviewed_by = auth.uid() where id = _id;
  return _order;
end $$;

create function public.reject_pos_request(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', (select branch_id from public.pos_requests where id = _id));
  update public.pos_requests set status = 'rejected', reviewed_by = auth.uid() where id = _id and status = 'waiting';
end $$;

revoke execute on function public.merge_pos_orders(uuid, uuid) from public, anon;
grant execute on function public.merge_pos_orders(uuid, uuid) to authenticated;
revoke execute on function public.set_pos_sold_out(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_pos_sold_out(uuid, uuid, boolean) to authenticated;
revoke execute on function public.pos_setup(uuid) from public, anon;
grant execute on function public.pos_setup(uuid) to authenticated;
revoke execute on function public.set_pos_table_count(uuid, int) from public, anon;
grant execute on function public.set_pos_table_count(uuid, int) to authenticated;
revoke execute on function public.set_pos_delivery(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_pos_delivery(uuid, text, text, text, text) to authenticated;
revoke execute on function public.set_pos_qr(uuid, boolean) from public, anon;
grant execute on function public.set_pos_qr(uuid, boolean) to authenticated;
revoke execute on function public.pos_requests_list(uuid) from public, anon;
grant execute on function public.pos_requests_list(uuid) to authenticated;
revoke execute on function public.accept_pos_request(uuid) from public, anon;
grant execute on function public.accept_pos_request(uuid) to authenticated;
revoke execute on function public.reject_pos_request(uuid) from public, anon;
grant execute on function public.reject_pos_request(uuid) to authenticated;
revoke execute on function public.public_menu(uuid) from public;
grant execute on function public.public_menu(uuid) to anon, authenticated;
revoke execute on function public.public_order(uuid, uuid, text, jsonb) from public;
grant execute on function public.public_order(uuid, uuid, text, jsonb) to anon, authenticated;
