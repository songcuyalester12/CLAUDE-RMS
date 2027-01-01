-- Selling is limited to what the stock can still make.
-- Null: the ingredient is not counted here (never stocked, or deactivated), so it limits nothing.
create function public.pos_on_hand(_branch_id uuid, _ingredient_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select sum(m.quantity) from public.stock_movements m
    join public.storage_locations l on l.id = m.storage_location_id and l.branch_id = _branch_id and l.is_active
    join public.ingredients i on i.id = m.ingredient_id and i.is_active
    where m.ingredient_id = _ingredient_id
$$;
--> statement-breakpoint
-- Servings the stock can still make. Null: nothing to count (no recipe, or nothing counted).
create function public.pos_left(_branch_id uuid, _size_id uuid, _takeout boolean) returns int
language plpgsql stable security definer set search_path = '' as $$
declare _part record; _needs jsonb := '[]';
begin
  for _part in
    select _size_id as size_id, 1::numeric as quantity
      where not exists (select 1 from public.menu_item_sizes z join public.menu_items i on i.id = z.menu_item_id
        where z.id = _size_id and i.kind = 'combo')
    union all
    select c.size_id, c.quantity from public.menu_item_sizes z join public.menu_combo_items c on c.combo_id = z.menu_item_id
      where z.id = _size_id
  loop
    begin
      _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('item', u.item_id, 'quantity', u.quantity * _part.quantity))
        from public.menu_item_usage(_part.size_id, _takeout, clock_timestamp()) u), '[]');
    exception when raise_exception then
      if sqlerrm <> 'no_recipe' then raise; end if;
    end;
  end loop;
  -- greatest() skips a null, so nothing to count must be kept null here.
  return (select case when count(*) = 0 then null else greatest(min(floor(s.here / n.quantity)), 0)::int end
    from (select x.item, round(sum(x.quantity), 4) as quantity from jsonb_to_recordset(_needs) as x(item uuid, quantity numeric)
      group by x.item having round(sum(x.quantity), 4) > 0) n
    cross join lateral (select public.pos_on_hand(_branch_id, n.item) as here) s
    where s.here is not null);
end $$;
--> statement-breakpoint
-- Refuses when the dishes of one order that are not yet sent need more than is on the shelf.
create function public.pos_check_stock(_order_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _part record; _needs jsonb := '[]';
begin
  select * into _order from public.pos_orders where id = _order_id;
  for _line in select * from public.pos_order_lines where order_id = _order_id and sent_at is null and cancelled_at is null loop
    for _part in
      select _line.size_id as size_id, 1::numeric as quantity where not _line.is_combo
      union all
      select c.size_id, c.quantity from public.menu_item_sizes z join public.menu_combo_items c on c.combo_id = z.menu_item_id
        where _line.is_combo and z.id = _line.size_id
    loop
      begin
        _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('item', u.item_id, 'quantity', u.quantity * _part.quantity))
          from public.menu_item_usage(_part.size_id, _order.order_type <> 'dine_in', clock_timestamp()) u), '[]');
      exception when raise_exception then
        if sqlerrm <> 'no_recipe' then raise; end if;
      end;
    end loop;
  end loop;
  if exists (select 1 from (select x.item, round(sum(x.quantity), 4) as quantity
      from jsonb_to_recordset(_needs) as x(item uuid, quantity numeric) group by x.item) n
      where n.quantity > public.pos_on_hand(_order.branch_id, n.item)) then
    raise exception 'not_enough_stock';
  end if;
end $$;
--> statement-breakpoint
create or replace function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout,
    'left', public.pos_left(_branch_id, m.size_id, false), 'leftTakeout', public.pos_left(_branch_id, m.size_id, true),
    'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch_id and o.size_id = m.size_id)) order by m.category, m.name, m.size_name), '[]')
    from public.pos_sellable(_branch_id) m);
end $$;
--> statement-breakpoint
create or replace function public.save_pos_order(
  _id uuid, _branch_id uuid, _order_type text, _table_no text, _lines jsonb, _remove uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _item record; _added int := 0;
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  if _order_type not in ('dine_in', 'takeout', 'delivery') then raise exception 'not_found'; end if;
  if _order_type = 'dine_in' and coalesce(btrim(_table_no), '') = '' then raise exception 'table_required'; end if;
  select * into _order from public.pos_orders where id = _id for update;
  if not found then
    insert into public.pos_orders (id, branch_id, order_type, table_no, created_by)
      values (_id, _branch_id, _order_type, nullif(btrim(_table_no), ''), auth.uid()) returning * into _order;
  else
    if _order.branch_id <> _branch_id then raise exception 'not_found'; end if;
    if _order.status <> 'open' then raise exception 'order_closed'; end if;
    if _order.order_type <> _order_type and exists (select 1 from public.pos_order_lines where order_id = _id) then
      raise exception 'order_type_locked';
    end if;
    update public.pos_orders set table_no = nullif(btrim(_table_no), '') where id = _id;
  end if;
  -- An extra that has not been sent leaves with its dish.
  delete from public.pos_order_lines where order_id = _id and sent_at is null
    and (id = any(coalesce(_remove, '{}')) or parent_id = any(coalesce(_remove, '{}')));
  for _line in select * from jsonb_to_recordset(_lines) as l(id uuid, size_id uuid, note text, parent_id uuid) loop
    if exists (select 1 from public.pos_order_lines where id = _line.id and order_id = _id) then
      -- A note can change until the dish is sent.
      if _line.note is not null then
        update public.pos_order_lines set note = nullif(btrim(_line.note), '') where id = _line.id and sent_at is null;
      end if;
      continue;
    end if;
    if exists (select 1 from public.pos_sold_out where branch_id = _branch_id and size_id = _line.size_id) then
      raise exception 'sold_out';
    end if;
    select * into _item from public.pos_sellable(_branch_id) m
      where m.size_id = _line.size_id and case when _order_type = 'dine_in' then m.dine_in else m.takeout end;
    if not found then raise exception 'not_sellable'; end if;
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id)
      values (_line.id, _id, _branch_id, _line.size_id, _item.price, _item.regular_price, _item.kind = 'combo',
        nullif(btrim(_line.note), ''), _line.parent_id);
    _added := _added + 1;
  end loop;
  if (select count(*) from public.pos_order_lines where order_id = _id) > 300 then raise exception 'order_too_big'; end if;
  -- Only when something is added, so an order can always be cut down.
  if _added > 0 then perform public.pos_check_stock(_id); end if;
  return jsonb_build_object('reference', _order.reference, 'status', _order.status);
end $$;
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
    for _part in
      select _line.size_id as size_id, 1::numeric as quantity where not _line.is_combo
      union all
      select c.size_id, c.quantity from public.menu_item_sizes z join public.menu_combo_items c on c.combo_id = z.menu_item_id
        where _line.is_combo and z.id = _line.size_id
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
  if exists (select 1 from (select x.item, round(sum(x.quantity), 4) as quantity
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
revoke execute on function public.pos_on_hand(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_left(uuid, uuid, boolean) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_check_stock(uuid) from public, anon, authenticated;
