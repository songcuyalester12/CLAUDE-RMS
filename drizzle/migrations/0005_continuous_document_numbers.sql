-- Document numbers without gaps. An identity column loses a number whenever a form is refused, and a missing number
-- looks like a deleted document. This counter is part of the same transaction, so a refused form gives its number back.
create table public.document_counters (
  kind text primary key,
  last_number bigint not null
);
revoke all on public.document_counters from anon, authenticated, service_role;
grant select on public.document_counters to service_role;
alter table public.document_counters enable row level security;

create function public.next_document_number(_kind text) returns bigint
language sql volatile security definer set search_path = '' as $$
  insert into public.document_counters as c (kind, last_number) values (_kind, 1)
    on conflict (kind) do update set last_number = c.last_number + 1 returning last_number
$$;
revoke execute on function public.next_document_number(text) from public, anon, authenticated, service_role;

insert into public.document_counters (kind, last_number)
  select 'purchase_request', max(number) from public.purchase_requests having max(number) is not null
  union all select 'purchase_order', max(number) from public.purchase_orders having max(number) is not null
  union all select 'stock_receipt', max(number) from public.stock_receipts having max(number) is not null
  union all select 'supplier_payment', max(number) from public.supplier_payments having max(number) is not null;

alter table public.purchase_requests alter column number drop identity;
alter table public.purchase_requests alter column number set default public.next_document_number('purchase_request');
alter table public.purchase_orders alter column number drop identity;
alter table public.purchase_orders alter column number set default public.next_document_number('purchase_order');
alter table public.stock_receipts alter column number drop identity;
alter table public.stock_receipts alter column number set default public.next_document_number('stock_receipt');
alter table public.supplier_payments alter column number drop identity;
alter table public.supplier_payments alter column number set default public.next_document_number('supplier_payment');

-- Same as before, except that saving an existing draft or order keeps its number instead of taking a new one.
create or replace function public.save_purchase_request(
  _id uuid, _branch_id uuid, _supplier_id uuid, _required_date date, _reason text, _lines jsonb, _submit boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _current public.purchase_requests;
begin
  perform public.require_purchase_permission('purchasing.request', 'purchasing', _branch_id);
  select * into _current from public.purchase_requests where id = _id for update;
  if _current.id is not null and (_current.requested_by <> auth.uid() or _current.branch_id not in (select public.my_branch_ids())) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _current.id is null or _current.status = 'draft' then
    if _supplier_id is not null then perform public.require_active_supplier(_supplier_id, _branch_id); end if;
    insert into public.purchase_requests (number, id, branch_id, supplier_id, reason, required_date, requested_by)
      values (coalesce(_current.number, public.next_document_number('purchase_request')), _id, _branch_id, _supplier_id, btrim(coalesce(_reason, '')), _required_date, auth.uid())
      on conflict (id) do update set branch_id = excluded.branch_id, supplier_id = excluded.supplier_id, reason = excluded.reason,
        required_date = excluded.required_date;
    delete from public.purchase_request_lines where request_id = _id;
    insert into public.purchase_request_lines (request_id, ingredient_id, quantity, unit, unit_factor, unit_price)
      select _id, l.item_id, l.amount, l.measure, l.factor, l.price from public.read_purchase_lines(_branch_id, _lines) l;
    update public.purchase_requests set total = (
      select coalesce(sum(round(l.quantity * l.unit_price, 2)), 0) from public.purchase_request_lines l where l.request_id = _id) where id = _id;
    if _submit then
      if not exists (select 1 from public.purchase_request_lines where request_id = _id) then raise exception 'items_required'; end if;
      perform public.require_reason(_reason);
      if _required_date is null or _required_date < public.manila_today() then raise exception 'date_passed'; end if;
      update public.purchase_request_lines set stock_when_sent = public.visible_stock(ingredient_id, _branch_id) where request_id = _id;
      update public.purchase_requests set status = 'pending', submitted_at = now() where id = _id;
      perform public.log_stock_action('submitted', 'purchase_request', _id, (select reference from public.purchase_requests where id = _id),
        array[_branch_id], null, public.purchase_request_snapshot(_id));
      if public.my_role() = 'owner' then perform public.decide_purchase_request(_id, true, null); end if;
    end if;
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.purchase_requests where id = _id);
end $$;

create or replace function public.save_purchase_order(
  _id uuid, _request_id uuid, _supplier_id uuid, _expected_date date, _payment_terms_days int, _discount numeric,
  _tax_mode public.purchase_tax_mode, _lines jsonb, _reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _current public.purchase_orders; _request public.purchase_requests; _before jsonb; _after jsonb;
  _rate numeric; _subtotal numeric; _tax numeric; _covered boolean; _reference text; _checked jsonb;
begin
  select * into _current from public.purchase_orders where id = _id for update;
  _request_id := coalesce(_current.request_id, _request_id);
  select * into _request from public.purchase_requests where id = _request_id for update;
  perform public.require_purchase_permission('purchasing.order', 'purchasing', _request.branch_id);
  if _request.status <> 'approved' then raise exception 'request_not_approved'; end if;

  if _current.id is null then
    if exists (select 1 from public.purchase_orders where request_id = _request_id and status <> 'cancelled') then
      raise exception 'has_order' using errcode = '23505';
    end if;
  else
    -- The same form sent twice: the order is already there.
    if _reason is null and _current.created_by = auth.uid() then
      return jsonb_build_object('reference', _current.reference, 'status', _current.status);
    end if;
    if _current.status not in ('pending', 'approved', 'rejected') then raise exception 'order_not_open'; end if;
    if exists (select 1 from public.stock_receipts where order_id = _id and status in ('pending', 'posted')) then raise exception 'has_deliveries'; end if;
    perform public.require_reason(_reason);
    _before := public.purchase_order_snapshot(_id);
  end if;
  perform public.require_active_supplier(_supplier_id, _request.branch_id);
  if _expected_date is null or _expected_date < public.manila_today() then raise exception 'date_passed'; end if;

  select jsonb_agg(to_jsonb(l)), sum(round(l.amount * l.price, 2)) into _checked, _subtotal from public.read_purchase_lines(_request.branch_id, _lines) l;
  if _checked is null then raise exception 'items_required'; end if;
  if exists (select 1 from jsonb_array_elements(_checked) l where not exists (
    select 1 from public.purchase_request_lines r where r.request_id = _request_id and r.ingredient_id = (l ->> 'item_id')::uuid)) then
    raise exception 'not_requested';
  end if;

  _discount := round(coalesce(_discount, 0), 2);
  if _discount < 0 or _discount >= _subtotal then raise exception 'discount_too_high'; end if;
  select s.vat_rate_pct into _rate from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id where b.id = _request.branch_id;
  _tax := public.purchase_tax(_subtotal - _discount, _tax_mode, _rate);

  insert into public.purchase_orders (number, id, request_id, branch_id, supplier_id, expected_date, payment_terms_days, discount, tax_mode, tax_rate_pct,
      subtotal, tax, total, status, created_by, submitted_by)
    values (coalesce(_current.number, public.next_document_number('purchase_order')), _id, _request_id, _request.branch_id, _supplier_id, _expected_date, _payment_terms_days, _discount, _tax_mode, _rate,
      _subtotal, _tax, _subtotal - _discount + case when _tax_mode = 'added' then _tax else 0 end, 'pending', auth.uid(), auth.uid())
    on conflict (id) do update set supplier_id = excluded.supplier_id, expected_date = excluded.expected_date,
      payment_terms_days = excluded.payment_terms_days, discount = excluded.discount, tax_mode = excluded.tax_mode, tax_rate_pct = excluded.tax_rate_pct,
      subtotal = excluded.subtotal, tax = excluded.tax, total = excluded.total;
  delete from public.purchase_order_lines where order_id = _id;
  insert into public.purchase_order_lines (order_id, ingredient_id, quantity, unit, unit_factor, unit_price)
    select _id, l.item_id, l.amount, l.measure, l.factor, l.price
    from jsonb_to_recordset(_checked) as l(item_id uuid, amount numeric, measure public.stock_unit, factor numeric, price numeric);

  _after := public.purchase_order_snapshot(_id);
  select reference into _reference from public.purchase_orders where id = _id;
  perform public.log_change('purchase_order', _id, _reference, array[_request.branch_id], _before, _after,
    jsonb_strip_nulls(jsonb_build_object('reason', nullif(btrim(_reason), ''), 'request', case when _before is null then _request.reference end)));

  if _before is null then
    select _supplier_id is not distinct from _request.supplier_id and o.total <= _request.total and not exists (
        select 1 from public.purchase_order_lines l join public.purchase_request_lines r on r.request_id = _request_id and r.ingredient_id = l.ingredient_id
        where l.order_id = _id and (l.quantity * l.unit_factor > r.quantity * r.unit_factor + 0.00005
          or l.unit_price / l.unit_factor > r.unit_price / r.unit_factor + 0.00005))
      into _covered from public.purchase_orders o where o.id = _id;
    if _covered then perform public.decide_purchase_order(_id, true, _request.reviewed_by, null);
    elsif public.my_role() = 'owner' then perform public.decide_purchase_order(_id, true, auth.uid(), null); end if;
  elsif _current.status = 'rejected' or _before - 'expected_date' <> _after - 'expected_date' then
    update public.purchase_orders set status = 'pending', submitted_by = auth.uid(), submitted_at = now(), reviewed_by = null, reviewed_at = null, review_note = null
      where id = _id;
    if public.my_role() = 'owner' then perform public.decide_purchase_order(_id, true, auth.uid(), null); end if;
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.purchase_orders where id = _id);
end $$;
