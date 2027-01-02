-- Choices on a single dish: pork or chicken, flavor, sweetness. Each question takes exactly one answer.
create table public.menu_item_options (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 30),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  extra_price numeric not null default 0 check (extra_price >= 0 and extra_price <= 100000),
  ingredient_id uuid references public.ingredients (id),
  quantity numeric check (quantity > 0 and quantity <= 100000),
  position int not null,
  check ((ingredient_id is null) = (quantity is null))
);
--> statement-breakpoint
alter table public.menu_item_options add constraint menu_item_options_extra_price_is_number check (extra_price not in ('NaN', 'Infinity', '-Infinity'));
--> statement-breakpoint
alter table public.menu_item_options add constraint menu_item_options_quantity_is_number check (quantity not in ('NaN', 'Infinity', '-Infinity'));
--> statement-breakpoint
create index menu_item_options_item_idx on public.menu_item_options (menu_item_id);
--> statement-breakpoint
create index menu_item_options_ingredient_idx on public.menu_item_options (ingredient_id);
--> statement-breakpoint
alter table public.menu_item_options enable row level security;
--> statement-breakpoint
revoke all on public.menu_item_options from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.menu_item_options to service_role;
--> statement-breakpoint
-- What was chosen is copied onto the order, so changing the menu later never changes a sale.
alter table public.pos_order_lines add column options jsonb not null default '[]';
--> statement-breakpoint
-- Checks the answers for one serving. A sale already taken without internet is not turned away.
create function public.pos_resolve_options(_size_id uuid, _picks jsonb, _must boolean default true) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _item uuid; _given uuid[]; _found jsonb;
begin
  select menu_item_id into _item from public.menu_item_sizes where id = _size_id;
  _given := array(select x::uuid from jsonb_array_elements_text(
    case when jsonb_typeof(_picks) = 'array' then _picks else '[]' end) x);
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'name', o.name, 'extra', o.extra_price,
      'item', o.ingredient_id, 'quantity', o.quantity) order by o.position), '[]')
    into _found from public.menu_item_options o where o.menu_item_id = _item and o.id = any(_given);
  if _must and (jsonb_array_length(_found) <> cardinality(_given)
    or exists (select 1 from public.menu_item_options o where o.menu_item_id = _item
      group by o.label having count(*) filter (where o.id = any(_given)) <> 1)) then
    raise exception 'choose_option';
  end if;
  return _found;
end $$;
--> statement-breakpoint
create function public.pos_option_extra(_options jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum((x ->> 'extra')::numeric), 0) from jsonb_array_elements(_options) x
$$;
--> statement-breakpoint
-- "Chicken", or "Sweetness 50%" where a number alone would not say what it is about.
create function public.pos_option_names(_options jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when x ->> 'name' ~ '^[0-9]' then (x ->> 'label') || ' ' || (x ->> 'name') else x ->> 'name' end order by n), '[]')
  from jsonb_array_elements(_options) with ordinality as t(x, n)
$$;
--> statement-breakpoint
-- The questions to ask for a dish, without saying how much stock there is.
create function public.pos_option_menu(_branch_id uuid, _size_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('label', g.label, 'options', g.options) order by g.position), '[]') from (
    select o.label, min(o.position) as position, jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'extra', o.extra_price,
        'soldOut', o.ingredient_id is not null and coalesce(public.pos_on_hand(_branch_id, o.ingredient_id) < o.quantity, false))
        order by o.position) as options
    from public.menu_item_sizes z join public.menu_item_options o on o.menu_item_id = z.menu_item_id
    where z.id = _size_id group by o.label) g
$$;
--> statement-breakpoint
create or replace function public.pos_left(_branch_id uuid, _size_id uuid, _takeout boolean) returns int
language plpgsql stable security definer set search_path = '' as $$
declare _part record; _needs jsonb := '[]'; _choice record; _fixed int; _group int;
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
  _fixed := (select case when count(*) = 0 then null else greatest(min(floor(s.here / n.quantity)), 0)::int end
    from (select x.item, round(sum(x.quantity), 4) as quantity from jsonb_to_recordset(_needs) as x(item uuid, quantity numeric)
      group by x.item having round(sum(x.quantity), 4) > 0) n
    cross join lateral (select public.pos_on_hand(_branch_id, n.item) as here) s
    where s.here is not null);
  for _choice in select c.* from public.menu_item_sizes z join public.menu_combo_choices c on c.combo_id = z.menu_item_id
    where z.id = _size_id loop
    -- One flavor that is not counted means the choice is not counted.
    select case when bool_or(f.here is null) then null else (sum(floor(f.here / _choice.per_pick))::int / _choice.picks) end into _group
      from (select case when exists (select 1 from public.pos_sold_out x where x.branch_id = _branch_id and x.size_id = o.size_id) then 0
          else public.pos_left(_branch_id, o.size_id, _takeout) end as here
        from public.menu_combo_choice_options o where o.choice_id = _choice.id) f;
    _fixed := least(_fixed, _group);
  end loop;
  -- A question where every answer uses stock: together they say how many servings can still be made.
  for _choice in select o.label from public.menu_item_sizes z join public.menu_item_options o on o.menu_item_id = z.menu_item_id
    where z.id = _size_id group by o.label having count(*) = count(o.ingredient_id) loop
    select case when bool_or(f.here is null) then null else sum(greatest(floor(f.here / f.quantity), 0))::int end into _group
      from (select o.quantity, public.pos_on_hand(_branch_id, o.ingredient_id) as here
        from public.menu_item_sizes z join public.menu_item_options o on o.menu_item_id = z.menu_item_id
        where z.id = _size_id and o.label = _choice.label) f;
    _fixed := least(_fixed, _group);
  end loop;
  return _fixed;
end $$;
--> statement-breakpoint
create or replace function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'imagePath', (select i.image_path from public.menu_items i where i.id = m.item_id),
    'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout, 'options', public.pos_option_menu(_branch_id, m.size_id), 'choices', public.pos_choice_menu(_branch_id, m.size_id),
    'left', public.pos_left(_branch_id, m.size_id, false), 'leftTakeout', public.pos_left(_branch_id, m.size_id, true),
    'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch_id and o.size_id = m.size_id)) order by m.category, m.name, m.size_name), '[]')
    from public.pos_sellable(_branch_id) m);
end $$;
--> statement-breakpoint
create or replace function public.public_menu(_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branch uuid;
begin
  select branch_id into _branch from public.pos_settings where qr_token = _token;
  if _branch is null then raise exception 'qr_off'; end if;
  return jsonb_build_object(
    'branch', (select name from public.branches where id = _branch),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'name', m.name, 'sizeName', m.size_name,
        'category', m.category, 'price', m.price, 'options', public.pos_option_menu(_branch, m.size_id), 'choices', public.pos_choice_menu(_branch, m.size_id),
        'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch and o.size_id = m.size_id))
        order by m.category, m.name, m.size_name), '[]')
      from public.pos_sellable(_branch) m where m.dine_in));
end $$;
--> statement-breakpoint
create or replace function public.public_order(_token uuid, _id uuid, _table_no text, _lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _branch uuid;
begin
  -- Locking the setting makes two orders take turns, so the limits below cannot be slipped past.
  select branch_id into _branch from public.pos_settings where qr_token = _token for update;
  if _branch is null then raise exception 'qr_off'; end if;
  if exists (select 1 from public.pos_requests where id = _id) then return; end if;
  if char_length(btrim(coalesce(_table_no, ''))) not between 1 and 20 then raise exception 'table_required'; end if;
  if jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) not between 1 and 30 then raise exception 'order_too_big'; end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int, note text)
    where l.quantity is null or l.quantity not between 1 and 20 or char_length(coalesce(l.note, '')) > 100) then
    raise exception 'order_too_big';
  end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid)
    where not exists (select 1 from public.pos_sellable(_branch) m where m.size_id = l.size_id and m.dine_in)) then
    raise exception 'not_sellable';
  end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(size_id uuid)
    join public.pos_sold_out o on o.branch_id = _branch and o.size_id = l.size_id) then raise exception 'sold_out'; end if;
  perform public.pos_resolve_choices(_branch, l.size_id, l.choices)
    from jsonb_to_recordset(_lines) as l(size_id uuid, choices jsonb);
  perform public.pos_resolve_options(l.size_id, l.options)
    from jsonb_to_recordset(_lines) as l(size_id uuid, options jsonb);
  if (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting') >= 30
    or (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting' and table_no = btrim(_table_no)) >= 3 then
    raise exception 'too_many_waiting';
  end if;
  -- Only the expected keys are kept.
  insert into public.pos_requests (id, branch_id, table_no, lines)
    select _id, _branch, btrim(_table_no), jsonb_agg(jsonb_build_object('size_id', l.size_id, 'quantity', l.quantity,
      'note', nullif(btrim(l.note), ''), 'choices', public.pos_resolve_choices(_branch, l.size_id, l.choices), 'options', coalesce(l.options, '[]')))
    from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int, note text, choices jsonb, options jsonb);
end $$;
--> statement-breakpoint
create or replace function public.accept_pos_request(_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _request public.pos_requests; _order uuid;
begin
  select * into _request from public.pos_requests where id = _id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _request.branch_id);
  if _request.status <> 'waiting' then raise exception 'already_reviewed'; end if;
  select id into _order from public.pos_orders where branch_id = _request.branch_id and status = 'open'
    and order_type = 'dine_in' and table_no = _request.table_no order by number desc limit 1;
  _order := coalesce(_order, _request.id);
  perform public.save_pos_order(_order, _request.branch_id, 'dine_in', _request.table_no,
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'size_id', l.size_id, 'note', l.note, 'choices', l.choices, 'options', l.options))
      from jsonb_to_recordset(_request.lines) as l(size_id uuid, quantity int, note text, choices jsonb, options jsonb), generate_series(1, l.quantity)),
    '{}');
  update public.pos_requests set status = 'accepted', order_id = _order, reviewed_by = auth.uid() where id = _id;
  return _order;
end $$;
--> statement-breakpoint
create or replace function public.pos_requests_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tableNo', r.table_no, 'at', r.created_at,
      'items', (select jsonb_agg((l.quantity || ' x ' || public.size_label(l.size_id))
        || coalesce(' [' || (select string_agg(n, ', ') from jsonb_array_elements_text(public.pos_chosen_names(l.choices)
          || public.pos_option_names(public.pos_resolve_options(l.size_id, l.options, false))) n) || ']', '')
        || coalesce(' (' || l.note || ')', ''))
        from jsonb_to_recordset(r.lines) as l(size_id uuid, quantity int, note text, choices jsonb, options jsonb))) order by r.created_at), '[]')
    from public.pos_requests r where r.branch_id = _branch_id and r.status = 'waiting' and r.created_at > now() - interval '12 hours');
end $$;
--> statement-breakpoint
create or replace function public.save_pos_order(
  _id uuid, _branch_id uuid, _order_type text, _table_no text, _lines jsonb, _remove uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _item record; _added int := 0; _options jsonb; _extra numeric;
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
  for _line in select * from jsonb_to_recordset(_lines) as l(id uuid, size_id uuid, note text, parent_id uuid, choices jsonb, options jsonb) loop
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
    _options := public.pos_resolve_options(_line.size_id, _line.options);
    _extra := public.pos_option_extra(_options);
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id, choices, options)
      values (_line.id, _id, _branch_id, _line.size_id, _item.price + _extra, _item.regular_price + _extra, _item.kind = 'combo',
        nullif(btrim(_line.note), ''), _line.parent_id,
        public.pos_resolve_choices(_branch_id, _line.size_id, _line.choices), _options);
    _added := _added + 1;
  end loop;
  if (select count(*) from public.pos_order_lines where order_id = _id) > 300 then raise exception 'order_too_big'; end if;
  -- Only when something is added, so an order can always be cut down.
  if _added > 0 then perform public.pos_check_stock(_id); end if;
  return jsonb_build_object('reference', _order.reference, 'status', _order.status);
end $$;
--> statement-breakpoint
create or replace function public.pos_check_stock(_order_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders; _line record; _part record; _needs jsonb := '[]';
begin
  select * into _order from public.pos_orders where id = _order_id;
  for _line in select * from public.pos_order_lines where order_id = _order_id and sent_at is null and cancelled_at is null loop
    _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('item', o.item, 'quantity', o.quantity))
      from jsonb_to_recordset(_line.options) as o(item uuid, quantity numeric) where o.item is not null), '[]');
    for _part in select * from public.pos_line_parts(_line.size_id, _line.is_combo, _line.choices)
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
    _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('line', _line.id, 'item', o.item, 'quantity', o.quantity))
      from jsonb_to_recordset(_line.options) as o(item uuid, quantity numeric) where o.item is not null), '[]');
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
      'cancelled', l.cancelled_at is not null, 'note', l.note, 'parentId', l.parent_id, 'choices', public.pos_chosen_names(l.choices) || public.pos_option_names(l.options), 'picks', l.choices,
      'options', (select coalesce(jsonb_agg(x -> 'id'), '[]') from jsonb_array_elements(l.options) x),
      'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
        from public.pos_line_parts(l.size_id, l.is_combo, l.choices) x where l.is_combo), 'ready', l.ready_by is not null,
      -- False for categories set to "Not shown here" on the Kitchen Screen.
      'inKitchen', (select c.station <> 'none' from public.menu_item_sizes z
        join public.menu_items i on i.id = z.menu_item_id join public.menu_categories c on c.id = i.category_id
        where z.id = l.size_id), 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
      from public.pos_order_lines l where l.order_id = _id));
end $$;
--> statement-breakpoint
create or replace function public.kitchen_board(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.kitchen', 'kitchen-screen', _branch_id);
  return (
    with made as (
      select l.*, o.reference, o.order_type, o.table_no, c.station, public.size_label(l.size_id) as label
      from public.pos_order_lines l join public.pos_orders o on o.id = l.order_id
      join public.menu_item_sizes s on s.id = l.size_id join public.menu_items i on i.id = s.menu_item_id
      join public.menu_categories c on c.id = i.category_id
      where l.branch_id = _branch_id and c.station <> 'none' and l.sent_at > now() - interval '24 hours'
    )
    select jsonb_build_object(
      'tickets', (select coalesce(jsonb_agg(t.ticket order by t.since, t.reference), '[]') from (
        select m.reference, min(m.sent_at) filter (where m.ready_at is null) as since,
          jsonb_build_object('orderId', m.order_id, 'reference', m.reference, 'orderType', m.order_type, 'tableNo', m.table_no,
            'note', (select n.note from public.pos_orders n where n.id = m.order_id),
            'lines', jsonb_agg(jsonb_build_object('id', m.id, 'name', m.label, 'station', m.station, 'note', m.note,
              'forDish', (select public.size_label(p.size_id) from public.pos_order_lines p where p.id = m.parent_id), 'sentAt', m.sent_at,
              'ready', m.ready_at is not null, 'cancelled', m.cancelled_at is not null,
              'cancelAsked', exists (select 1 from public.pos_cancellations x where x.status = 'pending' and m.id = any(x.line_ids)),
              'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
              from public.pos_line_parts(m.size_id, m.is_combo, m.choices) x where m.is_combo) || public.pos_option_names(m.options)
            ) order by m.seq)) as ticket
        from made m
        -- A cancelled dish that was already made has nothing left to tell the cook.
        where m.cancelled_at is null or m.ready_at is null
        group by m.order_id, m.reference, m.order_type, m.table_no
        having bool_or(m.ready_at is null)) t),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.label, 'reference', r.reference,
          'tableNo', r.table_no) order by r.ready_at desc), '[]') from (
        select * from made where ready_by is not null and cancelled_at is null order by ready_at desc limit 5) r),
      'today', (select jsonb_build_object('count', count(*),
          'averageMinutes', round(avg(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1),
          'longestMinutes', round(max(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1))
        from public.pos_order_lines l where l.branch_id = _branch_id and l.ready_by is not null and l.cancelled_at is null
          and (l.ready_at at time zone 'Asia/Manila')::date = public.manila_today())
    ));
end $$;
--> statement-breakpoint
create or replace function public.upload_offline_sale(_sale jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _id uuid := (_sale ->> 'id')::uuid; _branch uuid := (_sale ->> 'branchId')::uuid; _order public.pos_orders;
  _type text := _sale ->> 'orderType'; _method text := _sale ->> 'method'; _at timestamptz;
  _line record; _combo boolean; _item uuid; _choices jsonb; _options jsonb; _due numeric := 0; _vat numeric := 0; _discount numeric := 0;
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
    regular_price numeric, amount numeric, vat numeric, applied text, cardholder jsonb, note text, parent_id uuid, picks jsonb, options jsonb) loop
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
    _options := public.pos_resolve_options(_line.size_id, _line.options, false);
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id,
        choices, options, amount, applied, cardholder)
      values (_line.id, _id, _branch, _line.size_id, _line.price, _line.regular_price, _combo,
        nullif(btrim(coalesce(_line.note, '')), ''), _line.parent_id, _choices, _options, _line.amount, _line.applied,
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
    where l.order_id = _id and (l.amount <> q.amount or l.price is distinct from m.price + public.pos_option_extra(l.options)
      or l.regular_price is distinct from m.regular_price + public.pos_option_extra(l.options)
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
drop function public.loyalty_claim_accept(uuid, uuid, text, text);
--> statement-breakpoint
create function public.loyalty_claim_accept(_id uuid, _order_id uuid, _order_type text, _table_no text, _options jsonb default '[]') returns void
language plpgsql security definer set search_path = '' as $$
declare _claim public.loyalty_claims; _order public.pos_orders; _branch uuid; _restaurant uuid; _line uuid := gen_random_uuid();
begin
  select * into _claim from public.loyalty_claims where id = _id for update;
  if not found then raise exception 'not_found'; end if;
  select restaurant_id into _restaurant from public.loyalty_members where id = _claim.member_id;
  select * into _order from public.pos_orders where id = _order_id;
  if found then
    _branch := _order.branch_id;
  else
    -- A new order goes to the cashier's own branch of this restaurant.
    select b.id into _branch from public.branches b where b.restaurant_id = _restaurant
      and b.id in (select public.my_branch_ids()) order by b.is_active desc, b.name limit 1;
  end if;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch);
  if not exists (select 1 from public.branches where id = _branch and restaurant_id = _restaurant) then
    raise exception 'not_found';
  end if;
  if _claim.status <> 'waiting' or _claim.created_at <= now() - interval '3 hours' then raise exception 'already_reviewed'; end if;
  if _order.id is not null then
    -- Sending would also send dishes the cashier has only saved.
    if exists (select 1 from public.pos_order_lines where order_id = _order_id and sent_at is null and cancelled_at is null) then
      raise exception 'send_first';
    end if;
  elsif _order_type not in ('dine_in', 'takeout') then
    raise exception 'not_found';
  end if;
  perform public.save_pos_order(_order_id, _branch, coalesce(_order.order_type, _order_type),
    case when _order.id is null then _table_no else _order.table_no end,
    jsonb_build_array(jsonb_build_object('id', _line, 'size_id', _claim.size_id, 'options', _options)), '{}');
  perform public.loyalty_redeem(_order_id, _claim.member_id, _line);
  perform public.send_pos_order(_order_id);
  update public.loyalty_claims set status = 'accepted', order_id = _order_id, reviewed_by = auth.uid(), reviewed_at = now()
    where id = _id;
end $$;
--> statement-breakpoint
create or replace function public.loyalty_claims_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'member', m.name, 'item', public.size_label(c.size_id), 'sizeId', c.size_id,
      'at', c.created_at) order by c.created_at), '[]')
    from public.loyalty_claims c
    join public.loyalty_members m on m.id = c.member_id and m.left_at is null
    join public.branches b on b.restaurant_id = m.restaurant_id and b.id = _branch_id
    where c.status = 'waiting' and c.created_at > now() - interval '3 hours');
end $$;
--> statement-breakpoint
create function public.list_menu_options(_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_restaurant_permission('menu.manage', 'menu-management',
    (select restaurant_id from public.menu_items where id = _item_id));
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'name', name, 'extra', extra_price,
    'ingredientId', ingredient_id, 'quantity', quantity) order by position), '[]')
    from public.menu_item_options where menu_item_id = _item_id);
end $$;
--> statement-breakpoint
-- Replaces all the choices of one dish. A choice keeps its id, so a tablet with the menu open can still sell it.
create function public.save_menu_options(_item_id uuid, _options jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _item public.menu_items; _before jsonb;
begin
  select * into _item from public.menu_items where id = _item_id for update;
  perform public.require_restaurant_permission('menu.manage', 'menu-management', _item.restaurant_id);
  if _item.kind = 'combo' or jsonb_typeof(_options) <> 'array' or jsonb_array_length(_options) > 40
    or exists (select 1 from jsonb_to_recordset(_options) as o(label text, name text, extra numeric, "ingredientId" uuid, quantity numeric)
      where coalesce(char_length(btrim(o.label)), 0) not between 1 and 30 or coalesce(char_length(btrim(o.name)), 0) not between 1 and 40
        or not coalesce(o.extra, 0) between 0 and 100000
        or (o."ingredientId" is not null and (not coalesce(o.quantity > 0 and o.quantity <= 100000, false)
          or not exists (select 1 from public.ingredients i where i.id = o."ingredientId" and i.restaurant_id = _item.restaurant_id))))
    or exists (select 1 from jsonb_to_recordset(_options) as o(label text, name text)
      group by lower(btrim(o.label)), lower(btrim(o.name)) having count(*) > 1)
    or exists (select 1 from jsonb_to_recordset(_options) as o(id uuid)
      join public.menu_item_options x on x.id = o.id and x.menu_item_id <> _item_id) then
    raise exception 'options_invalid';
  end if;
  _before := jsonb_build_object('choices', public.list_menu_options(_item_id));
  delete from public.menu_item_options where menu_item_id = _item_id;
  insert into public.menu_item_options (id, menu_item_id, label, name, extra_price, ingredient_id, quantity, position)
    select coalesce(o.id, gen_random_uuid()), _item_id, btrim(o.label), btrim(o.name), coalesce(o.extra, 0), o."ingredientId",
      case when o."ingredientId" is not null then o.quantity end, t.n
    from jsonb_array_elements(_options) with ordinality as t(x, n)
    cross join lateral jsonb_to_record(t.x) as o(id uuid, label text, name text, extra numeric, "ingredientId" uuid, quantity numeric);
  perform public.log_change('menu_item', _item_id, _item.name, public.restaurant_branches(_item.restaurant_id), _before,
    jsonb_build_object('choices', public.list_menu_options(_item_id)));
end $$;
--> statement-breakpoint
revoke execute on function public.pos_resolve_options(uuid, jsonb, boolean) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_option_extra(jsonb) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_option_names(jsonb) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_option_menu(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.list_menu_options(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.list_menu_options(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.save_menu_options(uuid, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.save_menu_options(uuid, jsonb) to authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_claim_accept(uuid, uuid, text, text, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_claim_accept(uuid, uuid, text, text, jsonb) to authenticated;
