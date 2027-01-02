-- Fixes: splitting and joining orders keep their notes, delivery details and stamp,
-- and the order screen knows which dishes never show in the kitchen.
create or replace function public.split_pos_order(_order_id uuid, _new_id uuid, _line_ids uuid[]) returns text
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
      manager_discount_pct, manager_discount_reason, manager_discount_by,
      note, customer_name, customer_phone, delivery_address, rider)
    values (_new_id, _order.branch_id, _order.order_type, _order.table_no, auth.uid(),
      _order.manager_discount_pct, _order.manager_discount_reason, _order.manager_discount_by,
      _order.note, _order.customer_name, _order.customer_phone, _order.delivery_address, _order.rider) returning * into _new;
  update public.pos_order_lines set order_id = _new_id where id = any(_line_ids);
  update public.pos_warnings set order_id = _new_id where line_id = any(_line_ids);
  return _new.reference;
end $$;
--> statement-breakpoint
create or replace function public.merge_pos_orders(_from uuid, _into uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _a public.pos_orders; _b public.pos_orders;
begin
  perform 1 from public.pos_orders where id in (_from, _into) order by id for update;
  select * into _a from public.pos_orders where id = _from;
  select * into _b from public.pos_orders where id = _into;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _a.branch_id);
  if _a.id is null or _b.id is null or _a.id = _b.id or _a.branch_id <> _b.branch_id then raise exception 'not_found'; end if;
  if _a.status <> 'open' or _b.status <> 'open' then raise exception 'order_closed'; end if;
  if _a.order_type <> _b.order_type then raise exception 'merge_type'; end if;
  if exists (select 1 from public.pos_cancellations where order_id in (_from, _into) and status = 'pending') then
    raise exception 'cancel_waiting';
  end if;
  update public.pos_order_lines set order_id = _into where order_id = _from;
  update public.pos_warnings set order_id = _into where order_id = _from;
  -- What was written on the order that goes is kept on the order that stays.
  update public.pos_orders set
    note = case when _a.note is null or _a.note is not distinct from _b.note then _b.note
      when _b.note is null then _a.note else left(_b.note || ' / ' || _a.note, 200) end,
    customer_name = coalesce(nullif(_b.customer_name, ''), _a.customer_name),
    customer_phone = coalesce(nullif(_b.customer_phone, ''), _a.customer_phone),
    delivery_address = coalesce(nullif(_b.delivery_address, ''), _a.delivery_address),
    rider = coalesce(nullif(_b.rider, ''), _a.rider)
    where id = _into;
  -- An order holds one stamp, so this only moves when the order that stays has none.
  update public.loyalty_stamps set order_id = _into
    where order_id = _from and not exists (select 1 from public.loyalty_stamps s where s.order_id = _into);
  update public.pos_orders set status = 'cancelled' where id = _from;
  perform public.log_stock_action('updated', 'pos_order', _into, _b.reference, array[_b.branch_id], null,
    jsonb_build_object('merged_from', _a.reference));
end $$;
--> statement-breakpoint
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
    'customerName', _order.customer_name, 'customerPhone', _order.customer_phone,
    'deliveryAddress', _order.delivery_address, 'rider', _order.rider,
    'serviceCharge', _order.service_charge,
    'managerDiscount', _order.manager_discount_pct, 'managerReason', _order.manager_discount_reason,
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', p.method, 'amount', p.amount, 'reference', p.reference) order by p.id), '[]')
      from public.pos_payments p where p.order_id = _id),
    'cancelWaiting', exists (select 1 from public.pos_cancellations c where c.order_id = _id and c.status = 'pending'),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'sizeId', l.size_id, 'name', public.size_label(l.size_id),
      'price', l.price, 'regularPrice', l.regular_price, 'isCombo', l.is_combo, 'sent', l.sent_at is not null,
      'cancelled', l.cancelled_at is not null, 'note', l.note, 'parentId', l.parent_id, 'choices', public.pos_chosen_names(l.choices), 'picks', l.choices,
      'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
        from public.pos_line_parts(l.size_id, l.is_combo, l.choices) x where l.is_combo), 'ready', l.ready_by is not null,
      -- False for categories set to "Not shown here" on the Kitchen Screen.
      'inKitchen', (select c.station <> 'none' from public.menu_item_sizes z
        join public.menu_items i on i.id = z.menu_item_id join public.menu_categories c on c.id = i.category_id
        where z.id = l.size_id), 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;
