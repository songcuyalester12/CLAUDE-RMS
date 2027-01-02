-- The order list also says which orders are cancelled or waiting to be, for their own tab.
create or replace function public.pos_order_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'orderType', o.order_type,
    'tableNo', o.table_no, 'customerName', o.customer_name, 'status', o.status, 'paidAt', o.paid_at, 'refund', o.refund_amount,
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = o.id and c.status = 'pending'),
    'cancelReason', (select c.reason from public.pos_cancellations c where c.order_id = o.id and c.status <> 'rejected'
      order by c.requested_at desc limit 1),
    'count', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null),
    'ready', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.ready_by is not null),
    'unsent', (select count(*) from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null and l.sent_at is null))
    order by o.status <> 'open', o.number desc), '[]')
    from public.pos_orders o where o.branch_id = _branch_id
      and (o.status = 'open' or (o.paid_at at time zone 'Asia/Manila')::date >= public.manila_today() - 7
        -- A cancelled order that was never paid. A merged order has no dishes left, so it stays out.
        or (o.status = 'cancelled'
          and exists (select 1 from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is not null)
          and exists (select 1 from public.pos_cancellations c where c.order_id = o.id and c.status = 'approved'
            and (c.reviewed_at at time zone 'Asia/Manila')::date >= public.manila_today() - 7))));
end $$;
