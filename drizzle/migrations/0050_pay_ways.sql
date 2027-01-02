-- The owner's ways of paying: switched on or off, renamed, arranged, and up to five added ones.
create table public.pos_payment_methods (
  restaurant_id uuid not null references public.restaurant_settings (restaurant_id),
  method text not null check (method in ('cash', 'gcash', 'maya', 'qrph', 'card', 'custom1', 'custom2', 'custom3', 'custom4', 'custom5')),
  label text not null check (char_length(btrim(label)) between 1 and 20),
  enabled boolean not null,
  position int not null,
  primary key (restaurant_id, method)
);
--> statement-breakpoint
alter table public.pos_payment_methods enable row level security;
--> statement-breakpoint
revoke all on public.pos_payment_methods from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.pos_payment_methods to service_role;
--> statement-breakpoint
alter table public.pos_payments drop constraint pos_payments_method_check;
--> statement-breakpoint
alter table public.pos_payments add constraint pos_payments_method_check check (method in ('cash', 'gcash', 'maya', 'qrph', 'card', 'custom1', 'custom2', 'custom3', 'custom4', 'custom5'));
--> statement-breakpoint
alter table public.pos_orders drop constraint pos_orders_payment_method_check;
--> statement-breakpoint
alter table public.pos_orders add constraint pos_orders_payment_method_check check (payment_method in ('cash', 'gcash', 'maya', 'qrph', 'card', 'custom1', 'custom2', 'custom3', 'custom4', 'custom5', 'mixed'));
--> statement-breakpoint
alter table public.pos_day_checks drop constraint pos_day_checks_method_check;
--> statement-breakpoint
alter table public.pos_day_checks add constraint pos_day_checks_method_check check (method in ('cash', 'gcash', 'maya', 'qrph', 'card', 'custom1', 'custom2', 'custom3', 'custom4', 'custom5'));
--> statement-breakpoint
-- Every way of paying the branch's restaurant has, in the owner's order.
create function public.pos_way_list(_branch_id uuid) returns table (method text, label text, enabled boolean, seq int)
language sql stable security definer set search_path = '' as $$
  with own as (
    select m.* from public.pos_payment_methods m join public.branches b on b.restaurant_id = m.restaurant_id where b.id = _branch_id
  ), usual(method, label, position) as (
    values ('cash', 'Cash', 100), ('gcash', 'GCash', 101), ('maya', 'Maya', 102), ('qrph', 'QR Ph', 103), ('card', 'Card', 104)
  )
  select x.method, x.label, x.enabled, (row_number() over (order by x.position, x.method))::int from (
    select o.method, o.label, o.enabled, o.position from own o
    union all
    select u.method, u.label, true, u.position from usual u where not exists (select 1 from own o where o.method = u.method)
  ) x
$$;
--> statement-breakpoint
create function public.pos_payment_methods(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select jsonb_agg(jsonb_build_object('method', w.method, 'label', w.label, 'enabled', w.enabled) order by w.seq)
    from public.pos_way_list(_branch_id) w);
end $$;
--> statement-breakpoint
create function public.save_pos_payment_methods(_branch_id uuid, _methods jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid;
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if public.my_role() is distinct from 'owner' then raise exception 'not_allowed' using errcode = '42501'; end if;
  select restaurant_id into _restaurant from public.branches where id = _branch_id;
  -- Nothing is removed, so an old sale keeps its name. A way that is not wanted is switched off.
  insert into public.pos_payment_methods (restaurant_id, method, label, enabled, position)
    select _restaurant, x ->> 'method',
      case when x ->> 'method' = 'cash' then 'Cash' else btrim(x ->> 'label') end,
      x ->> 'method' = 'cash' or coalesce((x ->> 'enabled')::boolean, false), t.n
    from jsonb_array_elements(_methods) with ordinality as t(x, n)
    on conflict (restaurant_id, method) do update set label = excluded.label, enabled = excluded.enabled, position = excluded.position;
end $$;
--> statement-breakpoint
create or replace function public.pay_pos_order_parts(_order_id uuid, _parts jsonb, _cardholders jsonb, _expected_total numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _sum record; _part record; _change numeric := 0; _count int := 0; _method text; _reference text;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  if _order.paid_at is not null then
    if _order.paid_by <> auth.uid() then raise exception 'already_paid'; end if;
    return jsonb_build_object('reference', _order.reference, 'total', _order.total, 'change',
      (select coalesce(sum(coalesce(received, amount) - amount), 0) from public.pos_payments where order_id = _order_id));
  end if;
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  if exists (select 1 from public.pos_cancellations where order_id = _order_id and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  if not exists (select 1 from public.pos_order_lines where order_id = _order_id and cancelled_at is null) then
    raise exception 'items_required';
  end if;
  perform public.send_pos_order(_order_id);
  select * into _sum from public.pos_totals(_order_id, _cardholders);
  -- Another device may have changed the order after the total was read out to the customer.
  if _expected_total is distinct from _sum.total then raise exception 'total_changed'; end if;
  if jsonb_array_length(_parts) not between 1 and 20
    or (select sum(p.amount) from jsonb_to_recordset(_parts) as p(amount numeric)) is distinct from _sum.total then
    raise exception 'parts_mismatch';
  end if;
  for _part in select * from jsonb_to_recordset(_parts) as p(method text, amount numeric, reference text, received numeric) loop
    if not exists (select 1 from public.pos_way_list(_order.branch_id) w where w.method = _part.method and w.enabled) then
      raise exception 'method_unavailable';
    end if;
    if _part.amount is null or _part.amount in ('NaN', 'Infinity') or _part.amount <> round(_part.amount, 2)
      or _part.amount < 0 or (_part.amount = 0 and _sum.total > 0) then raise exception 'parts_mismatch'; end if;
    if _part.method = 'cash' then
      if _part.received is null or _part.received in ('NaN', 'Infinity') or _part.received <> round(_part.received, 2)
        or _part.received < _part.amount then raise exception 'cash_short'; end if;
      _change := _change + _part.received - _part.amount;
    elsif char_length(btrim(coalesce(_part.reference, ''))) < 3 then
      raise exception 'reference_required';
    end if;
    insert into public.pos_payments (order_id, branch_id, method, amount, reference, received)
      values (_order_id, _order.branch_id, _part.method, _part.amount,
        case when _part.method <> 'cash' then btrim(_part.reference) end,
        case when _part.method = 'cash' then _part.received else _part.amount end);
    _count := _count + 1;
  end loop;
  select case when count(distinct method) = 1 then min(method) else 'mixed' end,
    case when count(*) = 1 then min(reference) end into _method, _reference
    from public.pos_payments where order_id = _order_id;
  update public.pos_order_lines l set amount = q.amount, applied = q.applied, cardholder = q.cardholder
    from public.pos_price_lines(_order_id, _cardholders) q where l.id = q.line_id;
  update public.pos_orders set status = 'paid', paid_by = auth.uid(), paid_at = now(), payment_method = _method,
    payment_reference = _reference, total = _sum.total, vat = _sum.vat, discount = _sum.discount,
    service_charge = _sum.service, received = _sum.total + _change where id = _order_id;
  perform public.log_stock_action('paid', 'pos_order', _order_id, _order.reference, array[_order.branch_id], null,
    jsonb_strip_nulls(jsonb_build_object('total', _sum.total, 'discount', nullif(_sum.discount, 0), 'payment_method', _method)));
  return jsonb_build_object('reference', _order.reference, 'total', _sum.total, 'change', _change);
end $$;
--> statement-breakpoint
create or replace function public.pos_daily_report(_branch_id uuid, _date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return (
    with paid as (
      select id, total, discount, service_charge from public.pos_orders
      where branch_id = _branch_id and (paid_at at time zone 'Asia/Manila')::date = _date
    ), money as (select p.method, p.amount from public.pos_payments p join paid o on o.id = p.order_id),
    cancels as (
      select c.*, o.reference from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id
      where c.branch_id = _branch_id and c.status = 'approved' and (c.reviewed_at at time zone 'Asia/Manila')::date = _date
    ), outs as (
      select o.* from public.pos_cash_outs o join public.pos_shifts s on s.id = o.shift_id
      where s.branch_id = _branch_id and (o.created_at at time zone 'Asia/Manila')::date = _date
    )
    select jsonb_build_object(
      'orders', (select count(*) from paid),
      'sales', (select coalesce(sum(total), 0) from paid),
      'discount', (select coalesce(sum(discount), 0) from paid),
      'serviceCharge', (select coalesce(sum(service_charge), 0) from paid),
      'cash', (select coalesce(sum(amount), 0) from money where method = 'cash'),
      'gcash', (select coalesce(sum(amount), 0) from money where method = 'gcash'),
      'maya', (select coalesce(sum(amount), 0) from money where method = 'maya'),
      'qrph', (select coalesce(sum(amount), 0) from money where method = 'qrph'),
      'card', (select coalesce(sum(amount), 0) from money where method = 'card'),
      'custom1', (select coalesce(sum(amount), 0) from money where method = 'custom1'),
      'custom2', (select coalesce(sum(amount), 0) from money where method = 'custom2'),
      'custom3', (select coalesce(sum(amount), 0) from money where method = 'custom3'),
      'custom4', (select coalesce(sum(amount), 0) from money where method = 'custom4'),
      'custom5', (select coalesce(sum(amount), 0) from money where method = 'custom5'),
      'refunds', (select coalesce(sum(refund_amount), 0) from cancels),
      'cashOut', (select coalesce(sum(amount), 0) from outs),
      'cancellations', (select coalesce(jsonb_agg(jsonb_build_object('reference', c.reference, 'reason', c.reason,
        'refund', c.refund_amount, 'items', (select jsonb_agg(public.size_label(l.size_id) order by l.seq)
          from public.pos_order_lines l where l.id = any(c.line_ids))) order by c.reviewed_at), '[]') from cancels c),
      'cashOuts', (select coalesce(jsonb_agg(jsonb_build_object('amount', amount, 'reason', reason,
        'by', public.person_name(created_by), 'at', created_at) order by created_at), '[]') from outs),
      'shifts', (select coalesce(jsonb_agg(public.pos_shift_summary(id) order by opened_at), '[]') from public.pos_shifts
        where branch_id = _branch_id and ((opened_at at time zone 'Asia/Manila')::date = _date
          or (closed_at at time zone 'Asia/Manila')::date = _date))));
end $$;
--> statement-breakpoint
create or replace function public.pos_sales_report(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return (
    with paid as (
      select id, total, discount, service_charge, paid_by, (paid_at at time zone 'Asia/Manila')::date as day
      from public.pos_orders
      where branch_id = _branch_id and (paid_at at time zone 'Asia/Manila')::date between _from and _to
    ), money as (select p.method, p.amount from public.pos_payments p join paid o on o.id = p.order_id),
    cancels as (
      select * from public.pos_cancellations
      where branch_id = _branch_id and status = 'approved'
        and (reviewed_at at time zone 'Asia/Manila')::date between _from and _to
    ), items as (
      select public.size_label(l.size_id) as name, count(*) as quantity, coalesce(sum(l.amount), 0) as amount
      from public.pos_order_lines l join paid o on o.id = l.order_id where l.cancelled_at is null group by l.size_id
    ), cashiers as (
      select public.person_name(paid_by) as name, count(*) as orders, sum(total) as sales from paid group by paid_by
    ), days as (
      select d::date as day, count(o.id) as orders, coalesce(sum(o.total), 0) as sales
      from generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
      left join paid o on o.day = d::date group by d
    )
    select jsonb_build_object(
      'orders', (select count(*) from paid),
      'sales', (select coalesce(sum(total), 0) from paid),
      'discount', (select coalesce(sum(discount), 0) from paid),
      'serviceCharge', (select coalesce(sum(service_charge), 0) from paid),
      'refunds', (select coalesce(sum(refund_amount), 0) from cancels),
      'cancelled', (select count(*) from cancels),
      'cash', (select coalesce(sum(amount), 0) from money where method = 'cash'),
      'gcash', (select coalesce(sum(amount), 0) from money where method = 'gcash'),
      'maya', (select coalesce(sum(amount), 0) from money where method = 'maya'),
      'qrph', (select coalesce(sum(amount), 0) from money where method = 'qrph'),
      'card', (select coalesce(sum(amount), 0) from money where method = 'card'),
      'custom1', (select coalesce(sum(amount), 0) from money where method = 'custom1'),
      'custom2', (select coalesce(sum(amount), 0) from money where method = 'custom2'),
      'custom3', (select coalesce(sum(amount), 0) from money where method = 'custom3'),
      'custom4', (select coalesce(sum(amount), 0) from money where method = 'custom4'),
      'custom5', (select coalesce(sum(amount), 0) from money where method = 'custom5'),
      'days', (select jsonb_agg(jsonb_build_object('date', day, 'orders', orders, 'sales', sales) order by day) from days),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity, 'amount', amount)
        order by quantity desc, amount desc, name), '[]') from items),
      'cashiers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'orders', orders, 'sales', sales)
        order by sales desc, name), '[]') from cashiers)));
end $$;
--> statement-breakpoint
create or replace function public.pos_day_expected(_branch_id uuid, _date date)
returns table (method text, seq int, amount numeric)
language sql stable security definer set search_path = '' as $$
  select m.method, m.seq::int,
    coalesce((select sum(p.amount) from public.pos_payments p join public.pos_orders o on o.id = p.order_id
      where o.branch_id = _branch_id and (o.paid_at at time zone 'Asia/Manila')::date = _date and p.method = m.method), 0)
    - case when m.method = 'cash' then
        coalesce((select sum(c.refund_amount) from public.pos_cancellations c where c.branch_id = _branch_id
          and c.status = 'approved' and (c.reviewed_at at time zone 'Asia/Manila')::date = _date), 0)
        + coalesce((select sum(x.amount) from public.pos_cash_outs x join public.pos_shifts s on s.id = x.shift_id
          where s.branch_id = _branch_id and (x.created_at at time zone 'Asia/Manila')::date = _date), 0)
      else 0 end
  from (
    -- A way that is switched off still shows on the days it took money.
    select w.method, w.seq from public.pos_way_list(_branch_id) w
    where w.enabled or exists (select 1 from public.pos_payments p join public.pos_orders o on o.id = p.order_id
      where o.branch_id = _branch_id and (o.paid_at at time zone 'Asia/Manila')::date = _date and p.method = w.method)
  ) m
$$;
--> statement-breakpoint
-- What a cashier's cash out was for, using the same types as Expenses.
alter table public.pos_cash_outs add column category text not null default 'other' check (category in ('rent', 'electricity', 'water', 'internet', 'gas', 'salaries', 'repairs', 'supplies', 'other'));
--> statement-breakpoint
drop function public.add_pos_cash_out(uuid, uuid, numeric, text);
--> statement-breakpoint
create function public.add_pos_cash_out(_id uuid, _shift_id uuid, _amount numeric, _reason text, _category text default 'other') returns void
language plpgsql security definer set search_path = '' as $$
declare _shift public.pos_shifts;
begin
  select * into _shift from public.pos_shifts where id = _shift_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _shift.branch_id);
  if exists (select 1 from public.pos_cash_outs where id = _id and created_by = auth.uid()) then return; end if;
  if _shift.closed_at is not null then raise exception 'shift_closed'; end if;
  if public.pos_money(_amount) = 0 then raise exception 'amount_required'; end if;
  if _amount > (public.pos_shift_summary(_shift_id) ->> 'expected')::numeric then raise exception 'cash_out_too_big'; end if;
  insert into public.pos_cash_outs (id, shift_id, amount, reason, created_by, category)
    values (_id, _shift_id, _amount, public.require_reason(_reason), auth.uid(), _category);
end $$;
--> statement-breakpoint
create or replace function public.list_expenses(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'expenses', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return jsonb_build_object(
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'spentOn', spent_on, 'category', category,
        'amount', amount, 'method', method, 'note', note, 'receiptPath', receipt_path, 'by', public.person_name(created_by),
        'cancelled', cancel_reason) order by spent_on desc, created_at desc), '[]')
      from public.expenses where branch_id = _branch_id and spent_on between _from and _to),
    'drawer', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'at', o.created_at, 'amount', o.amount,
        'reason', o.reason, 'category', o.category, 'by', public.person_name(o.created_by)) order by o.created_at desc), '[]')
      from public.pos_cash_outs o join public.pos_shifts s on s.id = o.shift_id
      where s.branch_id = _branch_id and (o.created_at at time zone 'Asia/Manila')::date between _from and _to));
end $$;
--> statement-breakpoint
revoke execute on function public.pos_way_list(uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_payment_methods(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_payment_methods(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.save_pos_payment_methods(uuid, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.save_pos_payment_methods(uuid, jsonb) to authenticated;
--> statement-breakpoint
revoke execute on function public.add_pos_cash_out(uuid, uuid, numeric, text, text) from public, anon;
--> statement-breakpoint
grant execute on function public.add_pos_cash_out(uuid, uuid, numeric, text, text) to authenticated;
