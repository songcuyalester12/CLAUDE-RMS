-- What each serving costs, with the senior citizen or PWD price where it is lower than the promo.
-- _cardholders: [{"name", "id_number", "kind": "senior"|"pwd", "line_ids": [..]}]
create function public.pos_price_lines(_order_id uuid, _cardholders jsonb) returns table (
  line_id uuid, price numeric, amount numeric, vat numeric, applied text, cardholder jsonb
) language plpgsql stable security definer set search_path = '' as $$
declare _vat boolean; _rate numeric;
begin
  select s.tax_registration = 'vat', s.vat_rate_pct into _vat, _rate
    from public.pos_orders o join public.branches b on b.id = o.branch_id
    join public.restaurant_settings s on s.restaurant_id = b.restaurant_id where o.id = _order_id;
  if exists (select 1 from jsonb_to_recordset(_cardholders) as c(name text, id_number text, kind text)
    where char_length(btrim(coalesce(c.name, ''))) < 2 or char_length(btrim(coalesce(c.id_number, ''))) < 3
      or coalesce(c.kind, '') not in ('senior', 'pwd')) then raise exception 'card_required'; end if;
  if exists (select 1 from jsonb_array_elements(_cardholders) c, jsonb_array_elements_text(c -> 'line_ids') x
    group by x having count(*) > 1) then raise exception 'one_discount'; end if;
  if exists (select 1 from jsonb_array_elements(_cardholders) c, jsonb_array_elements_text(c -> 'line_ids') x
    where not exists (select 1 from public.pos_order_lines l where l.id = x::uuid and l.order_id = _order_id and l.cancelled_at is null)) then
    raise exception 'not_found';
  end if;
  return query
    with marked as (
      select x::uuid as id, jsonb_build_object('name', btrim(c ->> 'name'), 'idNumber', btrim(c ->> 'id_number'), 'kind', c ->> 'kind') as holder
      from jsonb_array_elements(_cardholders) c, jsonb_array_elements_text(c -> 'line_ids') x
    ), priced as (
      select l.id, l.seq, l.price as list, m.holder,
        round(case when _vat then coalesce(l.regular_price, l.price) / (1 + _rate / 100) * 0.80
          else coalesce(l.regular_price, l.price) * 0.80 end, 2) as statutory
      from public.pos_order_lines l left join marked m on m.id = l.id
      where l.order_id = _order_id and l.cancelled_at is null
    )
    select p.id, p.list,
      case when p.holder is not null and p.statutory < p.list then p.statutory else p.list end,
      case when not _vat or (p.holder is not null and p.statutory < p.list) then 0::numeric
        else round(p.list * _rate / (100 + _rate), 2) end,
      case when p.holder is not null and p.statutory < p.list then 'statutory'
        when p.holder is not null then 'promo' else 'none' end,
      p.holder
    from priced p order by p.seq;
end $$;

create function public.quote_pos_order(_order_id uuid, _cardholders jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branch uuid;
begin
  select branch_id into _branch from public.pos_orders where id = _order_id;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch);
  return (select jsonb_build_object(
    'lines', coalesce(jsonb_agg(jsonb_build_object('id', q.line_id, 'amount', q.amount, 'vat', q.vat, 'applied', q.applied)), '[]'),
    'subtotal', coalesce(sum(q.price), 0), 'discount', coalesce(sum(q.price - q.amount), 0),
    'vat', coalesce(sum(q.vat), 0), 'total', coalesce(sum(q.amount), 0))
    from public.pos_price_lines(_order_id, _cardholders) q);
end $$;

-- Anything not yet sent is sent first, so nothing is paid for without leaving stock. One failure undoes everything.
create function public.pay_pos_order(
  _order_id uuid, _method text, _received numeric, _reference text, _cardholders jsonb, _expected_total numeric
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _sum record; _money numeric;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  if _order.paid_at is not null then
    if _order.paid_by <> auth.uid() then raise exception 'already_paid'; end if;
    return jsonb_build_object('reference', _order.reference, 'total', _order.total, 'change', _order.received - _order.total);
  end if;
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  if exists (select 1 from public.pos_cancellations where order_id = _order_id and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  if not exists (select 1 from public.pos_order_lines where order_id = _order_id and cancelled_at is null) then
    raise exception 'items_required';
  end if;
  perform public.send_pos_order(_order_id);
  select sum(q.amount) as total, sum(q.vat) as vat, sum(q.price - q.amount) as discount into _sum
    from public.pos_price_lines(_order_id, _cardholders) q;
  -- Another device may have changed the order after the total was read out to the customer.
  if _expected_total is distinct from _sum.total then raise exception 'total_changed'; end if;
  if _method = 'cash' then
    if _received is null or _received in ('NaN', 'Infinity') or _received <> round(_received, 2) or _received < _sum.total then
      raise exception 'cash_short';
    end if;
    _money := _received;
  elsif _method = 'gcash' then
    if char_length(btrim(coalesce(_reference, ''))) < 3 then raise exception 'reference_required'; end if;
    _money := _sum.total;
  else
    raise exception 'method_unavailable';
  end if;
  update public.pos_order_lines l set amount = q.amount, applied = q.applied, cardholder = q.cardholder
    from public.pos_price_lines(_order_id, _cardholders) q where l.id = q.line_id;
  update public.pos_orders set status = 'paid', paid_by = auth.uid(), paid_at = now(), payment_method = _method,
    payment_reference = case when _method = 'gcash' then btrim(_reference) end,
    total = _sum.total, vat = _sum.vat, discount = _sum.discount, received = _money where id = _order_id;
  perform public.log_stock_action('paid', 'pos_order', _order_id, _order.reference, array[_order.branch_id], null,
    jsonb_strip_nulls(jsonb_build_object('total', _sum.total, 'discount', nullif(_sum.discount, 0), 'payment_method', _method)));
  return jsonb_build_object('reference', _order.reference, 'total', _sum.total, 'change', _money - _sum.total);
end $$;
revoke execute on function public.pos_price_lines(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.quote_pos_order(uuid, jsonb) from public, anon;
grant execute on function public.quote_pos_order(uuid, jsonb) to authenticated;
revoke execute on function public.pay_pos_order(uuid, text, numeric, text, jsonb, numeric) from public, anon;
grant execute on function public.pay_pos_order(uuid, text, numeric, text, jsonb, numeric) to authenticated;
