-- Selling without internet: the sale is recorded when the tablet is back online.
alter table public.pos_orders add column offline_ref text check (char_length(offline_ref) <= 20);
--> statement-breakpoint
alter table public.pos_warnings drop constraint pos_warnings_kind_check;
--> statement-breakpoint
alter table public.pos_warnings add constraint pos_warnings_kind_check
  check (kind in ('shortage', 'no_recipe', 'inactive', 'not_returned', 'offline_price'));
--> statement-breakpoint
create or replace function public.send_pos_order(_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _order public.pos_orders; _line record; _part record; _need record; _place record;
  _needs jsonb := '[]'; _sent int := 0; _before bigint; _left numeric; _take numeric;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if _order.status = 'cancelled' then raise exception 'order_closed'; end if;
  if _order.order_type = 'delivery' and (_order.customer_name is null or _order.customer_phone is null or _order.delivery_address is null) then
    raise exception 'delivery_details';
  end if;
  select count(*) into _before from public.pos_warnings where order_id = _order_id;

  for _line in select * from public.pos_order_lines
    where order_id = _order_id and sent_at is null and cancelled_at is null order by seq loop
    -- A bundle is worked out dish by dish, so one dish without a recipe does not stop the others.
    for _part in select * from public.pos_line_parts(_line.size_id, _line.is_combo, _line.choices)
    loop
      begin
        _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('line', _line.id, 'item', u.item_id, 'quantity', u.quantity * _part.quantity))
          from public.menu_item_usage(_part.size_id, _order.order_type <> 'dine_in', clock_timestamp()) u), '[]');
      exception when raise_exception then
        if sqlerrm <> 'no_recipe' then raise; end if;
        insert into public.pos_warnings (branch_id, order_id, line_id, size_id, kind)
          values (_order.branch_id, _order_id, _line.id, _part.size_id, 'no_recipe');
      end;
    end loop;
    update public.pos_order_lines set sent_at = now() where id = _line.id;
    _sent := _sent + 1;
  end loop;

  -- Lock every ingredient first, always in the same order, so two orders can never wait for each other.
  insert into public.ingredient_branches (ingredient_id, branch_id)
    select distinct n.item, _order.branch_id from jsonb_to_recordset(_needs) as n(item uuid) on conflict do nothing;
  perform 1 from public.ingredient_branches where branch_id = _order.branch_id
    and ingredient_id in (select n.item from jsonb_to_recordset(_needs) as n(item uuid)) order by ingredient_id for update;

  -- Checked with the ingredients locked, so two devices cannot both take the last one.
  -- A sale taken without internet already happened, so a shortage is reported instead of refused.
  if coalesce(current_setting('pos.offline_upload', true), '') <> 'on' and exists (select 1 from (select x.item, round(sum(x.quantity), 4) as quantity
      from jsonb_to_recordset(_needs) as x(line uuid, item uuid, quantity numeric) group by x.item) n
      where n.quantity > public.pos_on_hand(_order.branch_id, n.item)) then
    raise exception 'not_enough_stock';
  end if;

  for _need in select n.line, n.item, n.quantity, i.is_active, i.base_unit, b.storage_location_id as usual
    from (select x.line, x.item, round(sum(x.quantity), 4) as quantity
      from jsonb_to_recordset(_needs) as x(line uuid, item uuid, quantity numeric)
      group by x.line, x.item having round(sum(x.quantity), 4) > 0) n
    join public.ingredients i on i.id = n.item
    join public.ingredient_branches b on b.ingredient_id = n.item and b.branch_id = _order.branch_id
    order by n.item, n.line loop
    if not _need.is_active then
      insert into public.pos_warnings (branch_id, order_id, line_id, ingredient_id, kind, quantity)
        values (_order.branch_id, _order_id, _need.line, _need.item, 'inactive', _need.quantity);
      continue;
    end if;
    _left := _need.quantity;
    for _place in select l.id, coalesce((select sum(m.quantity) from public.stock_movements m
        where m.storage_location_id = l.id and m.ingredient_id = _need.item), 0) as here
      from public.storage_locations l where l.branch_id = _order.branch_id and l.is_active
      order by (l.id is not distinct from _need.usual) desc, l.name loop
      _take := least(_place.here, _left);
      if _take <= 0 then continue; end if;
      perform public.post_stock_movement('sale:' || _need.line || ':' || _need.item || ':' || _place.id, 'consumption',
        _order.branch_id, _place.id, _need.item, -_take, _need.base_unit, null, 'Sale ' || _order.reference, auth.uid(), null);
      _left := _left - _take;
    end loop;
    if _left > 0 then
      insert into public.pos_warnings (branch_id, order_id, line_id, ingredient_id, kind, quantity)
        values (_order.branch_id, _order_id, _need.line, _need.item, 'shortage', _left);
    end if;
  end loop;

  return jsonb_build_object('sent', _sent,
    'warnings', (select count(*) from public.pos_warnings where order_id = _order_id) - _before);
end $$;
--> statement-breakpoint
create or replace function public.guard_reserved_table() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.order_type = 'dine_in' and coalesce(current_setting('pos.offline_upload', true), '') <> 'on' and (tg_op = 'INSERT' or new.table_no is distinct from old.table_no)
    and exists (select 1 from public.pos_reservations r join public.pos_tables t on t.id = r.table_id
      where t.branch_id = new.branch_id and t.name = new.table_no and t.removed_at is null
        and r.status = 'booked' and public.pos_booking_held(r.at))
    -- People already at the table may still order, or split their bill.
    and not public.pos_table_seated(new.branch_id, new.table_no) then
    raise exception 'table_reserved';
  end if;
  return new;
end $$;
--> statement-breakpoint
-- What the tablet keeps so that it can work out a total without internet.
create function public.pos_offline_setup(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  return (select jsonb_build_object('vatRegistered', s.tax_registration = 'vat', 'vatRate', s.vat_rate_pct,
      'servicePct', coalesce((select p.service_charge_pct from public.pos_settings p where p.branch_id = b.id), 0),
      -- What is always inside each bundle, for the kitchen slip.
      'bundles', (select coalesce(jsonb_object_agg(x.size_id, x.parts), '{}') from (
        select m.size_id, jsonb_agg(q.quantity || ' x ' || public.size_label(q.size_id) order by public.size_label(q.size_id)) as parts
        from public.pos_sellable(b.id) m cross join lateral public.pos_line_parts(m.size_id, true, '[]') q
        where m.kind = 'combo' group by m.size_id) x))
    from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id where b.id = _branch_id);
end $$;
--> statement-breakpoint
-- _sale: {id, branchId, ref, at, orderType, tableNo, note, service, method, received, reference,
--   lines: [{id, size_id, price, regular_price, amount, vat, applied, cardholder, note, parent_id, picks}]}
-- The amounts are what the customer was charged. Anything that differs from today's prices is shown to the manager.
create function public.upload_offline_sale(_sale jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _id uuid := (_sale ->> 'id')::uuid; _branch uuid := (_sale ->> 'branchId')::uuid; _order public.pos_orders;
  _type text := _sale ->> 'orderType'; _method text := _sale ->> 'method'; _at timestamptz;
  _line record; _combo boolean; _item uuid; _choices jsonb; _due numeric := 0; _vat numeric := 0; _discount numeric := 0;
  _service numeric; _total numeric; _received numeric; _reference text := btrim(coalesce(_sale ->> 'reference', ''));
  _cards jsonb := '[]'; _count int := 0;
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch);
  select * into _order from public.pos_orders where id = _id for update;
  if found then
    -- Sent again because the answer was lost on the way back.
    if _order.offline_ref is null or _order.branch_id <> _branch then raise exception 'already_posted'; end if;
    return jsonb_build_object('reference', _order.reference);
  end if;
  if _type not in ('dine_in', 'takeout') then raise exception 'not_found'; end if;
  if _type = 'dine_in' and coalesce(btrim(_sale ->> 'tableNo'), '') = '' then raise exception 'table_required'; end if;
  if coalesce(_method, '') not in ('cash', 'gcash') then raise exception 'method_unavailable'; end if;
  if char_length(coalesce(_sale ->> 'note', '')) > 200 then raise exception 'note_too_long'; end if;
  if jsonb_array_length(_sale -> 'lines') not between 1 and 300 then raise exception 'items_required'; end if;
  -- The tablet's clock is trusted only within the last week.
  _at := greatest(least(coalesce((_sale ->> 'at')::timestamptz, now()), now()), now() - interval '7 days');

  perform set_config('pos.offline_upload', 'on', true);
  insert into public.pos_orders (id, branch_id, order_type, table_no, note, offline_ref, created_by, created_at)
    values (_id, _branch, _type, case when _type = 'dine_in' then btrim(_sale ->> 'tableNo') end,
      nullif(btrim(coalesce(_sale ->> 'note', '')), ''), left(_sale ->> 'ref', 20), auth.uid(), _at);

  for _line in select * from jsonb_to_recordset(_sale -> 'lines') as l(id uuid, size_id uuid, price numeric,
    regular_price numeric, amount numeric, vat numeric, applied text, cardholder jsonb, note text, parent_id uuid, picks jsonb) loop
    select i.id, i.kind = 'combo' into _item, _combo from public.menu_item_sizes s
      join public.menu_items i on i.id = s.menu_item_id
      join public.menu_item_branches b on b.menu_item_id = i.id and b.branch_id = _branch
      where s.id = _line.size_id;
    if not found then raise exception 'not_sellable'; end if;
    perform public.pos_money(_line.price), public.pos_money(_line.amount), public.pos_money(_line.vat);
    if _line.regular_price is not null then perform public.pos_money(_line.regular_price); end if;
    if _line.amount > _line.price or _line.vat > _line.amount or coalesce(_line.applied, '') not in ('none', 'promo', 'statutory')
      or (_line.applied = 'none' and _line.amount <> _line.price) or (_line.applied = 'statutory' and _combo) then
      raise exception 'amount_required';
    end if;
    if _line.applied <> 'none' and (char_length(btrim(coalesce(_line.cardholder ->> 'name', ''))) < 2
      or char_length(btrim(coalesce(_line.cardholder ->> 'id_number', ''))) < 3
      or coalesce(_line.cardholder ->> 'kind', '') not in ('senior', 'pwd')) then raise exception 'card_required'; end if;
    -- The flavors the customer chose, even if one has since run out.
    select coalesce(jsonb_agg(jsonb_build_object('choice_id', c.id, 'size_id', p.size_id, 'quantity', c.per_pick)
        order by c.position, public.size_label(p.size_id)), '[]') into _choices
      from jsonb_to_recordset(coalesce(_line.picks, '[]')) as p(choice_id uuid, size_id uuid)
      join public.menu_combo_choices c on c.id = p.choice_id and c.combo_id = _item;
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id,
        choices, amount, applied, cardholder)
      values (_line.id, _id, _branch, _line.size_id, _line.price, _line.regular_price, _combo,
        nullif(btrim(coalesce(_line.note, '')), ''), _line.parent_id, _choices, _line.amount, _line.applied,
        case when _line.applied <> 'none' then jsonb_build_object('name', btrim(_line.cardholder ->> 'name'),
          'idNumber', btrim(_line.cardholder ->> 'id_number'), 'kind', _line.cardholder ->> 'kind') end);
    if _line.applied <> 'none' then
      _cards := _cards || jsonb_build_object('name', _line.cardholder ->> 'name', 'id_number', _line.cardholder ->> 'id_number',
        'kind', _line.cardholder ->> 'kind', 'line_ids', jsonb_build_array(_line.id));
    end if;
    _due := _due + _line.amount;
    _vat := _vat + _line.vat;
    _discount := _discount + _line.price - _line.amount;
    _count := _count + 1;
  end loop;

  _service := public.pos_money(coalesce((_sale ->> 'service')::numeric, 0));
  if _service > round(_due * 0.30, 2) or (_type <> 'dine_in' and _service > 0) then raise exception 'amount_required'; end if;
  _total := _due + _service;
  if _method = 'cash' then
    _received := (_sale ->> 'received')::numeric;
    if _received is null or _received < _total then raise exception 'cash_short'; end if;
    perform public.pos_money(_received);
  elsif char_length(_reference) < 3 then
    raise exception 'reference_required';
  end if;

  perform public.send_pos_order(_id);
  -- The slip was printed when the sale was taken, so the Kitchen Screen does not ask for it again.
  update public.pos_order_lines set ready_at = sent_at where order_id = _id;

  -- Checked after sending, so that the warnings for the manager are added to the ones about stock.
  insert into public.pos_warnings (branch_id, order_id, line_id, size_id, kind)
    select _branch, _id, l.id, l.size_id, 'offline_price'
    from public.pos_order_lines l join public.pos_price_lines(_id, _cards) q on q.line_id = l.id
    left join public.pos_sellable(_branch) m on m.size_id = l.size_id
    where l.order_id = _id and (l.amount <> q.amount or l.price is distinct from m.price
      or l.regular_price is distinct from m.regular_price
      or (_type = 'dine_in' and _service <> round(_due * coalesce(
        (select s.service_charge_pct from public.pos_settings s where s.branch_id = _branch), 0) / 100, 2)));

  insert into public.pos_payments (order_id, branch_id, method, amount, reference, received)
    values (_id, _branch, _method, _total, case when _method <> 'cash' then _reference end,
      case when _method = 'cash' then _received else _total end);
  update public.pos_orders set status = 'paid', paid_by = auth.uid(), paid_at = _at, payment_method = _method,
    payment_reference = case when _method <> 'cash' then _reference end, total = _total, vat = _vat,
    discount = _discount, service_charge = _service, received = case when _method = 'cash' then _received else _total end,
    -- A table paid long ago is free again.
    left_at = case when _type = 'dine_in' and _at < now() - interval '2 hours' then now() end
    where id = _id returning * into _order;
  perform set_config('pos.offline_upload', 'off', true);
  perform public.log_stock_action('paid', 'pos_order', _id, _order.reference, array[_branch], null,
    jsonb_strip_nulls(jsonb_build_object('total', _total, 'discount', nullif(_discount, 0), 'payment_method', _method,
      'offline_number', _order.offline_ref)));
  return jsonb_build_object('reference', _order.reference);
end $$;
--> statement-breakpoint
revoke execute on function public.pos_offline_setup(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_offline_setup(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.upload_offline_sale(jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.upload_offline_sale(jsonb) to authenticated;
