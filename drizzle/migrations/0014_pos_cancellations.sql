-- Dishes already sent can only be cancelled with a manager's approval.
-- A sale's stock goes back only by cancelling the dish, so a sale and its stock cannot disagree.
create or replace function public.protect_receipt_movements() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _key text;
begin
  select source_key into _key from public.stock_movements where id = new.reverses_id;
  if _key like 'receipt:%' then raise exception 'reverse_delivery'; end if;
  if _key like 'production:%' then raise exception 'reverse_batch'; end if;
  if _key like 'sale:%' or _key like 'sale-reversal:%' then
    raise exception 'reverse_sale';
  end if;
  return new;
end $$;

create function public.request_pos_cancel(_id uuid, _order_id uuid, _line_ids uuid[], _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if exists (select 1 from public.pos_cancellations where id = _id and requested_by = auth.uid()) then return; end if;
  if exists (select 1 from public.pos_cancellations where order_id = _order_id and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  if coalesce(cardinality(_line_ids), 0) = 0 or exists (select 1 from unnest(_line_ids) x where not exists (
    select 1 from public.pos_order_lines l where l.id = x and l.order_id = _order_id and l.sent_at is not null and l.cancelled_at is null)) then
    raise exception 'not_found';
  end if;
  perform public.require_reason(_reason);
  insert into public.pos_cancellations (id, order_id, branch_id, line_ids, reason, requested_by)
    values (_id, _order_id, _order.branch_id, _line_ids, btrim(_reason), auth.uid());
  perform public.log_stock_action('submitted', 'pos_cancellation', _id, _order.reference, array[_order.branch_id], null,
    jsonb_build_object('reason', btrim(_reason),
      'items', (select jsonb_agg(public.size_label(l.size_id)) from public.pos_order_lines l where l.id = any(_line_ids))));
end $$;

create function public.review_pos_cancel(_id uuid, _approve boolean, _prepared boolean, _note text) returns void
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
      select coalesce(sum(amount), 0) into _refund from public.pos_order_lines where id = any(_request.line_ids);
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

create function public.pos_manager_overview(_branch_id uuid) returns jsonb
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
    'paid', (select jsonb_build_object('count', count(*),
        'cash', coalesce(sum(total) filter (where payment_method = 'cash'), 0),
        'gcash', coalesce(sum(total) filter (where payment_method = 'gcash'), 0),
        'refunds', (select coalesce(sum(c.refund_amount), 0) from public.pos_cancellations c where c.branch_id = _branch_id
          and (c.reviewed_at at time zone 'Asia/Manila')::date = public.manila_today()))
      from public.pos_orders where branch_id = _branch_id and (paid_at at time zone 'Asia/Manila')::date = public.manila_today()));
end $$;

create function public.check_pos_warning(_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', (select branch_id from public.pos_warnings where id = _id));
  update public.pos_warnings set checked_by = auth.uid(), checked_at = now() where id = _id and checked_at is null;
end $$;
revoke execute on function public.request_pos_cancel(uuid, uuid, uuid[], text) from public, anon;
grant execute on function public.request_pos_cancel(uuid, uuid, uuid[], text) to authenticated;
revoke execute on function public.review_pos_cancel(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.review_pos_cancel(uuid, boolean, boolean, text) to authenticated;
revoke execute on function public.pos_manager_overview(uuid) from public, anon;
grant execute on function public.pos_manager_overview(uuid) to authenticated;
revoke execute on function public.check_pos_warning(bigint) from public, anon;
grant execute on function public.check_pos_warning(bigint) to authenticated;
