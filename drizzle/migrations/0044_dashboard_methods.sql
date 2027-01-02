-- The dashboard also splits the sales into cash, GCash and bank payments.
create or replace function public.dashboard_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branches uuid[]; _today date := public.manila_today();
begin
  if not coalesce(public.can_use_module('dashboard'), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select coalesce(array_agg(id), '{}') into _branches from public.branches
    where is_active and id in (select public.my_branch_ids());
  return jsonb_build_object(
    'today', (select coalesce(jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'orders', s.orders, 'sales', s.sales)), '[]')
      from (select branch_id, count(*) as orders, sum(total - refund_amount) as sales from public.pos_orders
        where branch_id = any(_branches) and status = 'paid' and (paid_at at time zone 'Asia/Manila')::date = _today
        group by branch_id) s),
    'lastWeek', (select coalesce(jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'orders', s.orders, 'sales', s.sales)), '[]')
      from (select branch_id, count(*) as orders, sum(total - refund_amount) as sales from public.pos_orders
        where branch_id = any(_branches) and status = 'paid' and (paid_at at time zone 'Asia/Manila')::date = _today - 7
        group by branch_id) s),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'hour', s.hour, 'sales', s.sales) order by s.hour), '[]')
      from (select branch_id, extract(hour from paid_at at time zone 'Asia/Manila')::int as hour,
          sum(total - refund_amount) as sales from public.pos_orders
        where branch_id = any(_branches) and status = 'paid' and (paid_at at time zone 'Asia/Manila')::date = _today
        group by 1, 2) s),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('branchId', r.branch_id, 'id', r.id, 'reference', r.reference,
        'at', r.at, 'orderType', r.order_type, 'tableNo', r.table_no, 'method', r.payment_method, 'count', r.count,
        'total', coalesce(r.total, r.priced), 'status', r.state) order by r.at desc), '[]')
      from (select o.*, coalesce(o.paid_at, o.created_at) as at,
          (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null) as count,
          (select coalesce(sum(l.price), 0) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null) as priced,
          case when exists (select 1 from public.pos_cancellations c where c.order_id = o.id and c.status = 'pending')
            then 'waiting' else o.status end as state
        from public.pos_orders o
        -- A merged or emptied order has nothing to show; a cancelled one still does.
        where o.branch_id = any(_branches) and (exists (select 1 from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null)
          or exists (select 1 from public.pos_cancellations c where c.order_id = o.id and c.status = 'approved'))
        order by coalesce(o.paid_at, o.created_at) desc limit 8) r),
    'openShifts', (select coalesce(jsonb_agg(jsonb_build_object('branchId', branch_id)), '[]')
      from public.pos_shifts where branch_id = any(_branches) and closed_at is null),
    -- Today and this month by way of paying. Refunds are handed back in cash.
    'methods', (select coalesce(jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'period', s.period,
          'method', s.method, 'amount', s.amount) order by s.period desc, s.method), '[]')
      from (select m.branch_id, p.period, m.method, sum(m.amount) as amount
        from (
          select o.branch_id, x.method, x.amount, (o.paid_at at time zone 'Asia/Manila')::date as day
          from public.pos_orders o join public.pos_payments x on x.order_id = o.id
          where o.branch_id = any(_branches) and o.status = 'paid'
          union all
          select branch_id, 'cash', -refund_amount, (paid_at at time zone 'Asia/Manila')::date from public.pos_orders
          where branch_id = any(_branches) and status = 'paid' and refund_amount > 0
        ) m
        join (values ('today', _today), ('month', date_trunc('month', _today)::date)) as p(period, since)
          on m.day between p.since and _today
        group by m.branch_id, p.period, m.method) s));
end $$;
