-- Kitchen screen: what was sent and is not made yet, who made it ready and when.
-- Each menu category is made in the kitchen ('food'), at the bar ('drinks') or not at all ('none').
alter table public.menu_categories add column station text not null default 'food' check (station in ('food', 'drinks', 'none'));
update public.menu_categories set station = 'drinks' where lower(btrim(name)) in
  ('drinks', 'bottled water', 'fruit tea', 'hot coffee', 'iced coffee', 'lemonade', 'milk tea', 'non coffee', 'shakes', 'soda');
update public.menu_categories set station = 'none' where lower(btrim(name)) in ('delivery fee', 'take out container', 'kraft bowl', 'others');

alter table public.pos_order_lines add column ready_at timestamptz;
alter table public.pos_order_lines add column ready_by uuid references public.employee_profiles(id);
-- Dishes sent before there was a kitchen screen were served long ago. Without ready_by they are not timed.
update public.pos_order_lines set ready_at = sent_at where sent_at is not null;
create index pos_order_lines_kitchen_idx on public.pos_order_lines (branch_id, sent_at) where ready_at is null;

insert into public.role_modules (role, module_id)
  select r::public.app_role, 'kitchen-screen' from unnest(array['owner', 'manager', 'kitchen']) r on conflict do nothing;
insert into public.role_permissions (role, permission)
  select r::public.app_role, 'pos.kitchen' from unnest(array['owner', 'manager', 'kitchen']) r on conflict do nothing;

create function public.kitchen_board(_branch_id uuid) returns jsonb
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
            'lines', jsonb_agg(jsonb_build_object('id', m.id, 'name', m.label, 'station', m.station, 'sentAt', m.sent_at,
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

-- Marks dishes ready, or takes that back. On a cancelled dish, ready means the cook has seen it.
create function public.kitchen_set_ready(_branch_id uuid, _line_ids uuid[], _ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.kitchen', 'kitchen-screen', _branch_id);
  update public.pos_order_lines set ready_at = case when _ready then now() end, ready_by = case when _ready then auth.uid() end
    where branch_id = _branch_id and id = any(_line_ids) and sent_at is not null and (ready_at is null) = _ready;
end $$;

create function public.list_category_stations(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'kitchen-screen', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'station', c.station) order by c.name), '[]')
    from public.menu_categories c join public.branches b on b.restaurant_id = c.restaurant_id where b.id = _branch_id and c.is_active);
end $$;

create function public.set_category_station(_category_id uuid, _station text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_do('pos.manage') or not exists (select 1 from public.menu_categories
    where id = _category_id and restaurant_id in (select public.my_restaurant_ids())) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.menu_categories set station = _station where id = _category_id;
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
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = _id and c.status = 'pending'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'sizeId', l.size_id, 'name', public.size_label(l.size_id),
      'price', l.price, 'regularPrice', l.regular_price, 'isCombo', l.is_combo, 'sent', l.sent_at is not null,
      'cancelled', l.cancelled_at is not null, 'ready', l.ready_by is not null, 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;

create or replace function public.pos_order_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'orderType', o.order_type,
    'tableNo', o.table_no, 'status', o.status, 'paidAt', o.paid_at, 'refund', o.refund_amount,
    'count', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null),
    'ready', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.ready_by is not null),
    'unsent', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.sent_at is null))
    order by o.status <> 'open', o.number desc), '[]')
    from public.pos_orders o where o.branch_id = _branch_id
      and (o.status = 'open' or (o.paid_at at time zone 'Asia/Manila')::date >= public.manila_today() - 7));
end $$;

revoke execute on function public.kitchen_board(uuid) from public, anon;
grant execute on function public.kitchen_board(uuid) to authenticated;
revoke execute on function public.kitchen_set_ready(uuid, uuid[], boolean) from public, anon;
grant execute on function public.kitchen_set_ready(uuid, uuid[], boolean) to authenticated;
revoke execute on function public.list_category_stations(uuid) from public, anon;
grant execute on function public.list_category_stations(uuid) to authenticated;
revoke execute on function public.set_category_station(uuid, text) from public, anon;
grant execute on function public.set_category_station(uuid, text) to authenticated;
