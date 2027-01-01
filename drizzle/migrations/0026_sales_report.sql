-- Sales of a branch between two days, for the Reports page.
create function public.pos_sales_report(_branch_id uuid, _from date, _to date) returns jsonb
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
      'days', (select jsonb_agg(jsonb_build_object('date', day, 'orders', orders, 'sales', sales) order by day) from days),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity, 'amount', amount)
        order by quantity desc, amount desc, name), '[]') from items),
      'cashiers', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'orders', orders, 'sales', sales)
        order by sales desc, name), '[]') from cashiers)));
end $$;
--> statement-breakpoint
revoke execute on function public.pos_sales_report(uuid, date, date) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_sales_report(uuid, date, date) to authenticated;
