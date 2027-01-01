-- A delivery whose VAT choice differs from its order now waits for approval.
create or replace function public.record_stock_receipt(
  _id uuid, _order_id uuid, _document_type text, _document_no text, _document_date date, _discount numeric,
  _tax_mode public.purchase_tax_mode, _is_final boolean, _document_path text, _remarks text, _lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _order public.purchase_orders; _settings public.restaurant_settings; _line record; _ordered record;
  _subtotal numeric := 0; _tax numeric; _total numeric; _order_factor numeric; _factor numeric; _issues jsonb := '[]'; _accepted numeric;
begin
  select * into _order from public.purchase_orders where id = _order_id for update;
  perform public.require_purchase_permission('receiving.record', 'stock-receiving', _order.branch_id);
  if exists (select 1 from public.stock_receipts where id = _id and received_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_receipts where id = _id);
  end if;
  if _order.status <> 'approved' then raise exception 'order_not_open'; end if;
  if coalesce(public.document_key(_document_no), '') = '' then raise exception 'document_required'; end if;
  if _document_date is null or _document_date not between public.manila_today() - 365 and public.manila_today() then raise exception 'document_date'; end if;
  if _document_path is not null and not public.document_uploaded(_document_path, _order.branch_id) then raise exception 'document_missing'; end if;
  select s.* into _settings from public.restaurant_settings s join public.branches b on b.restaurant_id = s.restaurant_id where b.id = _order.branch_id;

  insert into public.stock_receipts (id, order_id, branch_id, supplier_id, document_type, document_no, document_date, due_date, discount, tax_mode,
      tax_rate_pct, subtotal, tax, total, is_final, document_path, remarks, received_by)
    values (_id, _order_id, _order.branch_id, _order.supplier_id, _document_type, btrim(_document_no), _document_date,
      _document_date + _order.payment_terms_days, 0, _tax_mode, _settings.vat_rate_pct, 0, 0, 0, coalesce(_is_final, false), _document_path,
      nullif(btrim(_remarks), ''), auth.uid());
  _order_factor := public.purchase_cost_factor(_order.branch_id, _order.subtotal, _order.tax, _order.total);

  for _line in select * from jsonb_to_recordset(_lines) as l(ingredient_id uuid, delivered numeric, rejected numeric, price numeric,
    storage_location_id uuid, expiry_date date, condition public.item_condition, remarks text) loop
    select o.*, i.name into _ordered from public.purchase_order_lines o join public.ingredients i on i.id = o.ingredient_id
      where o.order_id = _order_id and o.ingredient_id = _line.ingredient_id;
    if not found then raise exception 'not_ordered'; end if;
    _line.delivered := round(coalesce(_line.delivered, 0), 4);
    _line.rejected := round(coalesce(_line.rejected, 0), 4);
    if _line.delivered = 0 then continue; end if;
    _accepted := _line.delivered - _line.rejected;
    if _line.delivered < 0 or _line.rejected < 0 or _accepted < 0 then raise exception 'rejected_too_high' using detail = _ordered.name; end if;
    if coalesce(_line.price, 0) <= 0 then raise exception 'price_required' using detail = _ordered.name; end if;
    if _line.rejected > 0 and coalesce(_line.condition, 'good') = 'good' then raise exception 'condition_required' using detail = _ordered.name; end if;
    if _accepted > 0 and _line.expiry_date < public.manila_today() then raise exception 'expired' using detail = _ordered.name; end if;
    if _accepted > 0 and not exists (select 1 from public.storage_locations l
      where l.id = _line.storage_location_id and l.branch_id = _order.branch_id and l.is_active) then
      raise exception 'location_unavailable' using detail = _ordered.name;
    end if;
    insert into public.stock_receipt_lines (receipt_id, ingredient_id, expected_quantity, delivered_quantity, rejected_quantity, unit, unit_factor,
        unit_price, order_net_cost, net_cost, storage_location_id, expiry_date, condition, remarks)
      values (_id, _line.ingredient_id, greatest(_ordered.quantity - public.accepted_so_far(_order_id, _line.ingredient_id), 0), _line.delivered,
        _line.rejected, _ordered.unit, _ordered.unit_factor, round(_line.price, 4), round(_ordered.unit_price * _order_factor, 6), 0,
        case when _accepted > 0 then _line.storage_location_id end, _line.expiry_date, coalesce(_line.condition, 'good'), nullif(btrim(_line.remarks), ''));
    _subtotal := _subtotal + round(_accepted * round(_line.price, 4), 2);
    if _line.rejected > _line.delivered * _settings.quantity_tolerance_pct / 100 then
      _issues := _issues || jsonb_build_object('code', 'rejected', 'item', _ordered.name, 'expected', _line.delivered, 'actual', _line.rejected, 'unit', _ordered.unit);
    end if;
  end loop;
  if not exists (select 1 from public.stock_receipt_lines where receipt_id = _id) then raise exception 'items_required'; end if;

  -- Money: only what was accepted is owed.
  _discount := case when _subtotal > 0 then round(coalesce(_discount, 0), 2) else 0 end;
  if _discount < 0 or (_subtotal > 0 and _discount >= _subtotal) then raise exception 'discount_too_high'; end if;
  _tax := public.purchase_tax(_subtotal - _discount, _tax_mode, _settings.vat_rate_pct);
  _total := _subtotal - _discount + case when _tax_mode = 'added' then _tax else 0 end;
  _factor := public.purchase_cost_factor(_order.branch_id, _subtotal, _tax, _total);
  update public.stock_receipt_lines set net_cost = round(unit_price * _factor, 6) where receipt_id = _id;
  if _total > 0 and exists (select 1 from public.stock_receipts where supplier_id = _order.supplier_id
    and document_key = public.document_key(_document_no) and status in ('pending', 'posted') and total > 0) then
    raise exception 'duplicate_document' using errcode = '23505';
  end if;

  for _ordered in select l.*, i.name, i.base_unit, public.accepted_so_far(_order_id, l.ingredient_id) as accepted, n.net_cost, n.order_net_cost, n.accepted_quantity as received
    from public.purchase_order_lines l join public.ingredients i on i.id = l.ingredient_id
    left join public.stock_receipt_lines n on n.receipt_id = _id and n.ingredient_id = l.ingredient_id
    where l.order_id = _order_id order by i.name loop
    if _ordered.net_cost is not null and _ordered.accepted > _ordered.quantity * (1 + _settings.quantity_tolerance_pct / 100) then
      _issues := _issues || jsonb_build_object('code', 'over', 'item', _ordered.name, 'expected', _ordered.quantity, 'actual', _ordered.accepted, 'unit', _ordered.unit);
    elsif _is_final and _ordered.accepted < _ordered.quantity * (1 - _settings.quantity_tolerance_pct / 100) then
      _issues := _issues || jsonb_build_object('code', 'short', 'item', _ordered.name, 'expected', _ordered.quantity, 'actual', _ordered.accepted, 'unit', _ordered.unit);
    end if;
    if _ordered.received > 0 and abs(_ordered.net_cost - _ordered.order_net_cost) > _ordered.order_net_cost * _settings.price_tolerance_pct / 100 + 0.000001 then
      _issues := _issues || jsonb_build_object('code', 'price', 'item', _ordered.name, 'expected', _ordered.order_net_cost, 'actual', _ordered.net_cost, 'unit', _ordered.unit);
    end if;
  end loop;
  -- Ordering and receiving by one person is how missing deliveries stay hidden.
  if auth.uid() in (_order.created_by, _order.submitted_by) then _issues := _issues || jsonb_build_object('code', 'same_person'); end if;
  -- Changing how VAT applies changes what is owed, so someone has to agree to it.
  if _total > 0 and _tax_mode <> _order.tax_mode then _issues := _issues || jsonb_build_object('code', 'tax'); end if;
  if _document_path is null then _issues := _issues || jsonb_build_object('code', 'no_photo'); end if;

  update public.stock_receipts set discount = _discount, subtotal = _subtotal, tax = _tax, total = _total, issues = _issues where id = _id;
  if public.my_role() = 'owner' then
    perform public.post_stock_receipt(_id, auth.uid(), null);
  elsif _issues = '[]' then
    perform public.post_stock_receipt(_id, null, null);
  else
    perform public.log_stock_action('submitted', 'stock_receipt', _id, (select reference from public.stock_receipts where id = _id),
      array[_order.branch_id], null, public.stock_receipt_snapshot(_id));
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.stock_receipts where id = _id);
end $$;
