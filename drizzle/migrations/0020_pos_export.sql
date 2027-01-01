-- A copy of the sales between two dates, for the manager to keep. Senior/PWD names and ID numbers are left out.
create function public.pos_export(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return (
    with orders as (
      select o.*, coalesce(o.paid_at, o.created_at) as at from public.pos_orders o
      where o.branch_id = _branch_id and o.status <> 'open'
        and (coalesce(o.paid_at, o.created_at) at time zone 'Asia/Manila')::date between _from and _to
    )
    select jsonb_build_object(
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('reference', reference, 'at', at, 'type', order_type,
        'tableNo', table_no, 'status', status, 'total', total, 'discount', discount, 'vat', vat,
        'serviceCharge', service_charge, 'refund', refund_amount, 'cashier', public.person_name(paid_by)) order by number), '[]') from orders),
      'dishes', (select coalesce(jsonb_agg(jsonb_build_object('reference', o.reference, 'at', o.at,
        'dish', public.size_label(l.size_id), 'price', l.price, 'amount', l.amount, 'discountKind', l.applied,
        'note', l.note, 'cancelled', l.cancelled_at is not null) order by o.number, l.seq), '[]')
        from orders o join public.pos_order_lines l on l.order_id = o.id),
      'payments', (select coalesce(jsonb_agg(jsonb_build_object('reference', o.reference, 'at', o.at,
        'method', p.method, 'amount', p.amount, 'paymentReference', p.reference) order by o.number), '[]')
        from orders o join public.pos_payments p on p.order_id = o.id),
      'shifts', (select coalesce(jsonb_agg(public.pos_shift_summary(id) order by opened_at), '[]') from public.pos_shifts
        where branch_id = _branch_id and (opened_at at time zone 'Asia/Manila')::date between _from and _to)));
end $$;
revoke execute on function public.pos_export(uuid, date, date) from public, anon;
grant execute on function public.pos_export(uuid, date, date) to authenticated;
