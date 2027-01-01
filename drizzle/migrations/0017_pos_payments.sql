-- Payment: several ways to pay one bill, manager discounts, service charge and splitting a bill.
create table public.pos_payments (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.pos_orders(id),
  branch_id uuid not null references public.branches(id),
  method text not null check (method in ('cash', 'gcash', 'maya', 'qrph', 'card')),
  amount numeric(12,2) not null check (amount >= 0 and amount not in ('NaN', 'Infinity')),
  reference text check (char_length(reference) <= 60),
  received numeric(12,2) check (received not in ('NaN', 'Infinity', '-Infinity'))
);
create index pos_payments_order_idx on public.pos_payments (order_id);
insert into public.pos_payments (order_id, branch_id, method, amount, reference, received)
  select id, branch_id, payment_method, total, payment_reference, received from public.pos_orders where paid_at is not null;

create table public.pos_settings (
  branch_id uuid primary key references public.branches(id),
  service_charge_pct numeric(5,2) not null default 0 check (service_charge_pct between 0 and 30)
);
alter table public.pos_payments enable row level security;
alter table public.pos_settings enable row level security;
revoke all on public.pos_payments, public.pos_settings from anon, authenticated, service_role;
grant select on public.pos_payments, public.pos_settings to service_role;

alter table public.pos_orders drop constraint pos_orders_payment_method_check;
alter table public.pos_orders add constraint pos_orders_payment_method_check
  check (payment_method in ('cash', 'gcash', 'maya', 'qrph', 'card', 'mixed'));
alter table public.pos_orders add column service_charge numeric(12,2) not null default 0;
alter table public.pos_orders add column manager_discount_pct numeric(5,2) not null default 0
  check (manager_discount_pct between 0 and 100);
alter table public.pos_orders add column manager_discount_reason text check (char_length(manager_discount_reason) <= 200);
alter table public.pos_orders add column manager_discount_by uuid references public.employee_profiles(id);
alter table public.pos_payments add constraint pos_payments_amount_is_number check (amount not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_payments add constraint pos_payments_received_is_number check (received not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_settings add constraint pos_settings_service_charge_pct_is_number check (service_charge_pct not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_service_charge_is_number check (service_charge not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_orders add constraint pos_orders_manager_discount_pct_is_number check (manager_discount_pct not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_order_lines drop constraint pos_order_lines_applied_check;
alter table public.pos_order_lines add constraint pos_order_lines_applied_check
  check (applied in ('none', 'promo', 'statutory', 'manager'));


create or replace function public.pos_price_lines(_order_id uuid, _cardholders jsonb) returns table (
  line_id uuid, price numeric, amount numeric, vat numeric, applied text, cardholder jsonb
) language plpgsql stable security definer set search_path = '' as $$
declare _vat boolean; _rate numeric; _pct numeric;
begin
  select s.tax_registration = 'vat', s.vat_rate_pct, o.manager_discount_pct into _vat, _rate, _pct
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
        case when m.holder is not null then
          round(case when _vat then coalesce(l.regular_price, l.price) / (1 + _rate / 100) * 0.80
            else coalesce(l.regular_price, l.price) * 0.80 end, 2) end as statutory,
        case when _pct > 0 then round(coalesce(l.regular_price, l.price) * (1 - _pct / 100), 2) end as manager
      from public.pos_order_lines l left join marked m on m.id = l.id
      where l.order_id = _order_id and l.cancelled_at is null
    ), chosen as (
      -- Never stacked: a dish takes the lowest single price it is entitled to.
      select p.*, least(p.list, p.statutory, p.manager) as charged from priced p
    )
    select p.id, p.list, p.charged,
      case when not _vat or (p.charged < p.list and p.charged is not distinct from p.statutory) then 0::numeric
        else round(p.charged * _rate / (100 + _rate), 2) end,
      case when p.charged < p.list and p.charged is not distinct from p.statutory then 'statutory'
        when p.charged < p.list then 'manager'
        when p.holder is not null then 'promo' else 'none' end,
      p.holder
    from chosen p order by p.seq;
end $$;

create function public.pos_totals(_order_id uuid, _cardholders jsonb) returns table (
  subtotal numeric, discount numeric, vat numeric, service numeric, total numeric
) language sql stable security definer set search_path = '' as $$
  with lines as (
    select coalesce(sum(q.price), 0) as subtotal, coalesce(sum(q.price - q.amount), 0) as discount,
      coalesce(sum(q.vat), 0) as vat, coalesce(sum(q.amount), 0) as due
    from public.pos_price_lines(_order_id, _cardholders) q
  ), charged as (
    select l.*, case when o.order_type = 'dine_in' then round(l.due * coalesce(s.service_charge_pct, 0) / 100, 2) else 0 end as service
    from lines l cross join public.pos_orders o left join public.pos_settings s on s.branch_id = o.branch_id
    where o.id = _order_id
  )
  select subtotal, discount, vat, service, due + service from charged
$$;

create or replace function public.quote_pos_order(_order_id uuid, _cardholders jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branch uuid;
begin
  select branch_id into _branch from public.pos_orders where id = _order_id;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch);
  return (select jsonb_build_object(
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', q.line_id, 'amount', q.amount, 'vat', q.vat, 'applied', q.applied)), '[]')
        from public.pos_price_lines(_order_id, _cardholders) q),
      'subtotal', t.subtotal, 'discount', t.discount, 'vat', t.vat, 'service', t.service, 'total', t.total)
    from public.pos_totals(_order_id, _cardholders) t);
end $$;

-- _parts: [{"method", "amount", "reference", "received"}]. Their amounts must add up to the total.
create function public.pay_pos_order_parts(_order_id uuid, _parts jsonb, _cardholders jsonb, _expected_total numeric) returns jsonb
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
    if coalesce(_part.method, '') not in ('cash', 'gcash', 'maya', 'qrph', 'card') then raise exception 'method_unavailable'; end if;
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

-- The one-method form, kept so that a screen not yet updated can still take payment.
create or replace function public.pay_pos_order(
  _order_id uuid, _method text, _received numeric, _reference text, _cardholders jsonb, _expected_total numeric
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return public.pay_pos_order_parts(_order_id, jsonb_build_array(jsonb_build_object('method', _method,
    'amount', _expected_total, 'reference', _reference, 'received', _received)), _cardholders, _expected_total);
end $$;

create function public.set_pos_discount(_order_id uuid, _pct numeric, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _order.branch_id);
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  if _pct is null or _pct in ('NaN', 'Infinity') or _pct < 0 or _pct > 100 then raise exception 'discount_range'; end if;
  if _pct > 0 then perform public.require_reason(_reason); end if;
  update public.pos_orders set manager_discount_pct = _pct,
    manager_discount_reason = case when _pct > 0 then btrim(_reason) end,
    manager_discount_by = case when _pct > 0 then auth.uid() end where id = _order_id;
  perform public.log_stock_action('updated', 'pos_order', _order_id, _order.reference, array[_order.branch_id], null,
    jsonb_strip_nulls(jsonb_build_object('manager_discount_pct', _pct, 'reason', nullif(btrim(coalesce(_reason, '')), ''))));
end $$;

create function public.set_pos_service_charge(_branch_id uuid, _pct numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _pct is null or _pct in ('NaN', 'Infinity') or _pct < 0 or _pct > 30 then raise exception 'service_range'; end if;
  insert into public.pos_settings (branch_id, service_charge_pct) values (_branch_id, _pct)
    on conflict (branch_id) do update set service_charge_pct = _pct;
end $$;

-- Moves dishes to a new order so that one customer can pay for their own.
create function public.split_pos_order(_order_id uuid, _new_id uuid, _line_ids uuid[]) returns text
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _new public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  select * into _new from public.pos_orders where id = _new_id;
  if found then
    if _new.branch_id <> _order.branch_id then raise exception 'not_found'; end if;
    return _new.reference;
  end if;
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  if exists (select 1 from public.pos_cancellations where order_id = _order_id and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  if coalesce(cardinality(_line_ids), 0) = 0 or exists (select 1 from unnest(_line_ids) x where not exists (
    select 1 from public.pos_order_lines l where l.id = x and l.order_id = _order_id and l.cancelled_at is null)) then
    raise exception 'not_found';
  end if;
  if not exists (select 1 from public.pos_order_lines where order_id = _order_id and cancelled_at is null
    and not id = any(_line_ids)) then raise exception 'split_all'; end if;
  insert into public.pos_orders (id, branch_id, order_type, table_no, created_by,
      manager_discount_pct, manager_discount_reason, manager_discount_by)
    values (_new_id, _order.branch_id, _order.order_type, _order.table_no, auth.uid(),
      _order.manager_discount_pct, _order.manager_discount_reason, _order.manager_discount_by) returning * into _new;
  update public.pos_order_lines set order_id = _new_id where id = any(_line_ids);
  update public.pos_warnings set order_id = _new_id where line_id = any(_line_ids);
  return _new.reference;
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
    'serviceCharge', _order.service_charge,
    'managerDiscount', _order.manager_discount_pct, 'managerReason', _order.manager_discount_reason,
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', p.method, 'amount', p.amount, 'reference', p.reference) order by p.id), '[]')
      from public.pos_payments p where p.order_id = _id),
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = _id and c.status = 'pending'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'sizeId', l.size_id, 'name', public.size_label(l.size_id),
      'price', l.price, 'regularPrice', l.regular_price, 'isCombo', l.is_combo, 'sent', l.sent_at is not null,
      'cancelled', l.cancelled_at is not null, 'ready', l.ready_by is not null, 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;

create or replace function public.review_pos_cancel(_id uuid, _approve boolean, _prepared boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.pos_cancellations; _order public.pos_orders; _move record; _refund numeric := 0;
begin
  perform 1 from public.pos_orders where id = (select order_id from public.pos_cancellations where id = _id) for update;
  select * into _request from public.pos_cancellations where id = _id for update;
  perform public.require_review('pos.manage', 'point-of-sale', _request.branch_id, _request.requested_by);
  if _request.status <> 'pending' then raise exception 'already_reviewed'; end if;
  select * into _order from public.pos_orders where id = _request.order_id;
  if not _approve then
    perform public.require_reason(_note);
  else
    if _prepared is null then raise exception 'prepared_required'; end if;
    if not _prepared then
      for _move in select m.*, i.is_active as item_active, s.is_active as place_active, x as line
        from unnest(_request.line_ids) x
        join public.stock_movements m on m.source_key like 'sale:' || x || ':%'
        join public.ingredients i on i.id = m.ingredient_id join public.storage_locations s on s.id = m.storage_location_id
          and not exists (select 1 from public.stock_movements r where r.reverses_id = m.id)
        order by m.ingredient_id, m.id loop
        if not _move.item_active or not _move.place_active then
          insert into public.pos_warnings (branch_id, order_id, line_id, ingredient_id, kind, quantity)
            values (_request.branch_id, _order.id, _move.line, _move.ingredient_id, 'not_returned', -_move.quantity);
          continue;
        end if;
        perform public.post_stock_movement('sale-reversal:' || _move.id, 'reversal', _move.branch_id, _move.storage_location_id,
          _move.ingredient_id, null, _move.unit, null, 'Cancelled ' || _order.reference, auth.uid(), auth.uid(), _move.id);
      end loop;
      update public.pos_warnings set voided = true where line_id = any(_request.line_ids) and kind <> 'not_returned';
    end if;
    if _order.paid_at is not null then
      -- The service charge on a returned dish goes back with it.
      select coalesce(round(sum(amount) * coalesce(_order.total / nullif(_order.total - _order.service_charge, 0), 1), 2), 0) into _refund from public.pos_order_lines where id = any(_request.line_ids);
    end if;
    update public.pos_order_lines set cancelled_at = now() where id = any(_request.line_ids);
    update public.pos_orders set refund_amount = refund_amount + _refund,
      status = case when exists (select 1 from public.pos_order_lines where order_id = _order.id and cancelled_at is null)
        then status else 'cancelled' end
      where id = _order.id;
  end if;
  update public.pos_cancellations set status = case when _approve then 'approved' else 'rejected' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(_note), ''), prepared = _prepared,
    refund_amount = _refund where id = _id;
  perform public.log_stock_action(case when _approve then 'approved' else 'rejected' end, 'pos_cancellation', _id, _order.reference,
    array[_request.branch_id], null, jsonb_strip_nulls(jsonb_build_object('reason', _request.reason,
      'review_note', nullif(btrim(_note), ''), 'amount', nullif(_refund, 0))));
end $$;

create or replace function public.pos_manager_overview(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return jsonb_build_object(
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'reference', o.reference, 'tableNo', o.table_no,
      'paid', o.paid_at is not null, 'reason', c.reason, 'requestedBy', public.person_name(c.requested_by),
      'mine', c.requested_by = auth.uid(), 'requestedAt', c.requested_at,
      'items', (select jsonb_agg(public.size_label(l.size_id) order by l.seq) from public.pos_order_lines l where l.id = any(c.line_ids)))
      order by c.requested_at), '[]')
      from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id where c.branch_id = _branch_id and c.status = 'pending'),
    'warnings', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'reference', o.reference, 'kind', w.kind,
      'item', coalesce(public.size_label(w.size_id), (select public.size_label(l.size_id) from public.pos_order_lines l where l.id = w.line_id)),
      'ingredient', i.name, 'quantity', w.quantity, 'unit', i.base_unit, 'at', w.created_at) order by w.id desc), '[]')
      from public.pos_warnings w join public.pos_orders o on o.id = w.order_id left join public.ingredients i on i.id = w.ingredient_id
      where w.branch_id = _branch_id and w.checked_at is null and not w.voided),
    'serviceChargePct', coalesce((select service_charge_pct from public.pos_settings where branch_id = _branch_id), 0),
    'paid', (with today as (
        select id, total from public.pos_orders
        where branch_id = _branch_id and (paid_at at time zone 'Asia/Manila')::date = public.manila_today()
      ), money as (select p.method, p.amount from public.pos_payments p join today t on t.id = p.order_id)
      select jsonb_build_object('count', (select count(*) from today),
        'cash', (select coalesce(sum(amount), 0) from money where method = 'cash'),
        'gcash', (select coalesce(sum(amount), 0) from money where method = 'gcash'),
        'maya', (select coalesce(sum(amount), 0) from money where method = 'maya'),
        'qrph', (select coalesce(sum(amount), 0) from money where method = 'qrph'),
        'card', (select coalesce(sum(amount), 0) from money where method = 'card'),
        'refunds', (select coalesce(sum(c.refund_amount), 0) from public.pos_cancellations c where c.branch_id = _branch_id
          and (c.reviewed_at at time zone 'Asia/Manila')::date = public.manila_today()))));
end $$;

revoke execute on function public.pay_pos_order_parts(uuid, jsonb, jsonb, numeric) from public, anon;
grant execute on function public.pay_pos_order_parts(uuid, jsonb, jsonb, numeric) to authenticated;
revoke execute on function public.set_pos_discount(uuid, numeric, text) from public, anon;
grant execute on function public.set_pos_discount(uuid, numeric, text) to authenticated;
revoke execute on function public.set_pos_service_charge(uuid, numeric) from public, anon;
grant execute on function public.set_pos_service_charge(uuid, numeric) to authenticated;
revoke execute on function public.split_pos_order(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.split_pos_order(uuid, uuid, uuid[]) to authenticated;
revoke execute on function public.pos_totals(uuid, jsonb) from public, anon, authenticated;
