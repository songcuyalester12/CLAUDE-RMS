-- Bundles in which the customer chooses the flavor. Senior and PWD discounts never apply to a bundle.
create table public.menu_combo_choices (
  id uuid primary key default gen_random_uuid(),
  combo_id uuid not null references public.menu_items (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  picks int not null check (picks between 1 and 20),
  per_pick numeric not null default 1 check (per_pick > 0 and per_pick <= 100),
  position int not null
);
--> statement-breakpoint
alter table public.menu_combo_choices add constraint menu_combo_choices_per_pick_is_number check (per_pick not in ('NaN', 'Infinity', '-Infinity'));
--> statement-breakpoint
create index menu_combo_choices_combo_idx on public.menu_combo_choices (combo_id);
--> statement-breakpoint
create table public.menu_combo_choice_options (
  choice_id uuid not null references public.menu_combo_choices (id) on delete cascade,
  size_id uuid not null references public.menu_item_sizes (id),
  primary key (choice_id, size_id)
);
--> statement-breakpoint
create index menu_combo_choice_options_size_idx on public.menu_combo_choice_options (size_id);
--> statement-breakpoint
alter table public.menu_combo_choices enable row level security;
--> statement-breakpoint
revoke all on public.menu_combo_choices from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.menu_combo_choices to service_role;
--> statement-breakpoint
alter table public.menu_combo_choice_options enable row level security;
--> statement-breakpoint
revoke all on public.menu_combo_choice_options from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.menu_combo_choice_options to service_role;
--> statement-breakpoint
alter table public.pos_order_lines add column choices jsonb not null default '[]';
--> statement-breakpoint
-- What one serving is made of: the dish itself, or a bundle's fixed dishes and the flavors chosen.
create function public.pos_line_parts(_size_id uuid, _is_combo boolean, _choices jsonb) returns table (size_id uuid, quantity numeric)
language sql stable security definer set search_path = '' as $$
  select p.size_id, trim_scale(sum(p.quantity)) from (
    select _size_id as size_id, 1::numeric as quantity where not _is_combo
    union all
    select c.size_id, c.quantity from public.menu_item_sizes z join public.menu_combo_items c on c.combo_id = z.menu_item_id
      where _is_combo and z.id = _size_id
    union all
    select x.size_id, x.quantity from jsonb_to_recordset(_choices) as x(size_id uuid, quantity numeric) where _is_combo
  ) p group by p.size_id
$$;
--> statement-breakpoint
-- "6 x Buffalo wings", for the order, the bill and the customer's request.
create function public.pos_chosen_names(_choices jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(trim_scale(c.quantity) || ' x ' || public.size_label(c.size_id) order by public.size_label(c.size_id)), '[]')
  from (select x.size_id, sum(x.quantity) as quantity
    from jsonb_to_recordset(_choices) as x(size_id uuid, quantity numeric) group by x.size_id) c
$$;
--> statement-breakpoint
-- Checks the flavors picked for one serving and returns them with how much each pick takes.
create function public.pos_resolve_choices(_branch_id uuid, _size_id uuid, _picks jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _combo uuid; _given jsonb := coalesce(_picks, '[]');
begin
  select menu_item_id into _combo from public.menu_item_sizes where id = _size_id;
  if exists (select 1 from jsonb_to_recordset(_given) as p(choice_id uuid, size_id uuid) where not exists (
      select 1 from public.menu_combo_choices c join public.menu_combo_choice_options o on o.choice_id = c.id
      where c.combo_id = _combo and c.id = p.choice_id and o.size_id = p.size_id))
    or exists (select 1 from public.menu_combo_choices c where c.combo_id = _combo and c.picks <>
      (select count(*) from jsonb_to_recordset(_given) as p(choice_id uuid) where p.choice_id = c.id)) then
    raise exception 'choose_flavor';
  end if;
  if exists (select 1 from jsonb_to_recordset(_given) as p(size_id uuid)
    join public.pos_sold_out o on o.branch_id = _branch_id and o.size_id = p.size_id) then raise exception 'sold_out'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('choice_id', c.id, 'size_id', p.size_id, 'quantity', c.per_pick)
      order by c.position, public.size_label(p.size_id)), '[]')
    from jsonb_to_recordset(_given) as p(choice_id uuid, size_id uuid) join public.menu_combo_choices c on c.id = p.choice_id);
end $$;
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
  return _fixed;
end $$;
--> statement-breakpoint
-- The flavors to offer for a bundle, without saying how much stock there is.
create function public.pos_choice_menu(_branch_id uuid, _size_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'picks', c.picks, 'perPick', c.per_pick,
    'options', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', o.size_id, 'name', public.size_label(o.size_id),
        'soldOut', exists (select 1 from public.pos_sold_out x where x.branch_id = _branch_id and x.size_id = o.size_id)
          or coalesce(public.pos_left(_branch_id, o.size_id, false) < c.per_pick, false)) order by public.size_label(o.size_id)), '[]')
      from public.menu_combo_choice_options o where o.choice_id = c.id)) order by c.position), '[]')
  from public.menu_item_sizes z join public.menu_combo_choices c on c.combo_id = z.menu_item_id where z.id = _size_id
$$;
--> statement-breakpoint
create or replace function public.pos_sellable(_branch_id uuid) returns table (
  size_id uuid, item_id uuid, name text, size_name text, category text, kind public.menu_item_kind,
  price numeric, regular_price numeric, dine_in boolean, takeout boolean
) language sql stable security definer set search_path = '' as $$
  select s.id, i.id, i.name, s.name, c.name, i.kind, public.menu_price(s.id, _branch_id),
    case when i.kind = 'combo' then
      coalesce((select sum(public.menu_price(x.size_id, _branch_id) * x.quantity) from public.menu_combo_items x where x.combo_id = i.id), 0)
      -- A choice counts at its cheapest flavor.
      + coalesce((select sum(c.picks * c.per_pick * (select min(public.menu_price(o.size_id, _branch_id))
          from public.menu_combo_choice_options o where o.choice_id = c.id))
        from public.menu_combo_choices c where c.combo_id = i.id), 0)
    else public.menu_regular_price(s.id, _branch_id) end,
    i.dine_in, i.takeout
  from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id join public.menu_categories c on c.id = i.category_id
  join public.menu_item_branches b on b.menu_item_id = i.id and b.branch_id = _branch_id and b.status = 'active'
  where s.is_active and public.menu_price(s.id, _branch_id) is not null
    and (i.kind <> 'combo' or not exists (select 1 from public.menu_combo_items x
      where x.combo_id = i.id and public.menu_price(x.size_id, _branch_id) is null))
    and (i.kind <> 'combo' or not exists (select 1 from public.menu_combo_choices c where c.combo_id = i.id
      and not exists (select 1 from public.menu_combo_choice_options o where o.choice_id = c.id
        and public.menu_price(o.size_id, _branch_id) is not null)))
$$;
--> statement-breakpoint
create or replace function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout, 'choices', public.pos_choice_menu(_branch_id, m.size_id),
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
  for _line in select * from jsonb_to_recordset(_lines) as l(id uuid, size_id uuid, note text, parent_id uuid, choices jsonb) loop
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
    insert into public.pos_order_lines (id, order_id, branch_id, size_id, price, regular_price, is_combo, note, parent_id, choices)
      values (_line.id, _id, _branch_id, _line.size_id, _item.price, _item.regular_price, _item.kind = 'combo',
        nullif(btrim(_line.note), ''), _line.parent_id,
        public.pos_resolve_choices(_branch_id, _line.size_id, _line.choices));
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
        case when m.holder is not null and not l.is_combo then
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
        from public.pos_line_parts(l.size_id, l.is_combo, l.choices) x where l.is_combo), 'ready', l.ready_by is not null, 'amount', l.amount, 'applied', l.applied) order by l.seq), '[]')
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
            'lines', jsonb_agg(jsonb_build_object('id', m.id, 'name', m.label, 'station', m.station, 'note', m.note,
              'forDish', (select public.size_label(p.size_id) from public.pos_order_lines p where p.id = m.parent_id), 'sentAt', m.sent_at,
              'ready', m.ready_at is not null, 'cancelled', m.cancelled_at is not null,
              'cancelAsked', exists (select 1 from public.pos_cancellations x where x.status = 'pending' and m.id = any(x.line_ids)),
              'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
              from public.pos_line_parts(m.size_id, m.is_combo, m.choices) x where m.is_combo)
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
create or replace function public.public_menu(_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _branch uuid;
begin
  select branch_id into _branch from public.pos_settings where qr_token = _token;
  if _branch is null then raise exception 'qr_off'; end if;
  return jsonb_build_object(
    'branch', (select name from public.branches where id = _branch),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'name', m.name, 'sizeName', m.size_name,
        'category', m.category, 'price', m.price, 'choices', public.pos_choice_menu(_branch, m.size_id),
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
  if (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting') >= 30
    or (select count(*) from public.pos_requests where branch_id = _branch and status = 'waiting' and table_no = btrim(_table_no)) >= 3 then
    raise exception 'too_many_waiting';
  end if;
  -- Only the expected keys are kept.
  insert into public.pos_requests (id, branch_id, table_no, lines)
    select _id, _branch, btrim(_table_no), jsonb_agg(jsonb_build_object('size_id', l.size_id, 'quantity', l.quantity,
      'note', nullif(btrim(l.note), ''), 'choices', public.pos_resolve_choices(_branch, l.size_id, l.choices)))
    from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int, note text, choices jsonb);
end $$;
--> statement-breakpoint
create or replace function public.pos_requests_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tableNo', r.table_no, 'at', r.created_at,
      'items', (select jsonb_agg((l.quantity || ' x ' || public.size_label(l.size_id))
        || coalesce(' [' || (select string_agg(n, ', ') from jsonb_array_elements_text(public.pos_chosen_names(l.choices)) n) || ']', '')
        || coalesce(' (' || l.note || ')', ''))
        from jsonb_to_recordset(r.lines) as l(size_id uuid, quantity int, note text, choices jsonb))) order by r.created_at), '[]')
    from public.pos_requests r where r.branch_id = _branch_id and r.status = 'waiting' and r.created_at > now() - interval '12 hours');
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
    (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'size_id', l.size_id, 'note', l.note, 'choices', l.choices))
      from jsonb_to_recordset(_request.lines) as l(size_id uuid, quantity int, note text, choices jsonb), generate_series(1, l.quantity)),
    '{}');
  update public.pos_requests set status = 'accepted', order_id = _order, reviewed_by = auth.uid() where id = _id;
  return _order;
end $$;
--> statement-breakpoint
create or replace function public.save_menu_item(_id uuid, _details jsonb, _sizes jsonb, _branches jsonb, _add_on_ids uuid[], _combo jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  _current public.menu_items; _before jsonb; _restaurant_id uuid; _kind public.menu_item_kind; _row record; _position int := 0; _kept uuid[] := '{}';
  _image text := nullif(_details ->> 'image_path', '');
  _choice record; _choice_id uuid;
begin
  select * into _current from public.menu_items where id = _id for update;
  _restaurant_id := coalesce(_current.restaurant_id, (_details ->> 'restaurant_id')::uuid);
  _kind := coalesce(_current.kind, (_details ->> 'kind')::public.menu_item_kind);
  perform public.require_restaurant_permission('menu.manage', 'menu-management', _restaurant_id);
  -- A dish that was loaded as a single item can be turned into a bundle, unless it sits inside another one.
  if _current.kind = 'dish' and _details ->> 'kind' = 'combo' then
    if exists (select 1 from public.menu_item_sizes s where s.menu_item_id = _id and (
      exists (select 1 from public.menu_combo_items c where c.size_id = s.id)
      or exists (select 1 from public.menu_combo_choice_options o where o.size_id = s.id))) then raise exception 'combo_item'; end if;
    _kind := 'combo';
  end if;
  if not exists (select 1 from public.menu_categories c where c.id = (_details ->> 'category_id')::uuid and c.restaurant_id = _restaurant_id) then
    raise exception 'category_required';
  end if;
  if not coalesce((_details ->> 'dine_in')::boolean, false) and not coalesce((_details ->> 'takeout')::boolean, false) then raise exception 'service_required'; end if;
  if _image is not null and _image is distinct from _current.image_path and not public.menu_image_uploaded(_image, _restaurant_id) then
    raise exception 'document_missing';
  end if;

  if _current.id is null then
    -- Menu items are never deleted, so the next number is the count plus one.
    perform pg_advisory_xact_lock(hashtextextended('menu-code:' || _restaurant_id, 0));
    insert into public.menu_items (id, restaurant_id, code, kind, category_id, name, description, image_path, target_food_cost_pct, dine_in, takeout)
      select _id, _restaurant_id, 'MENU-' || lpad((count(*) + 1)::text, greatest(4, length((count(*) + 1)::text)), '0'), _kind,
        (_details ->> 'category_id')::uuid, btrim(_details ->> 'name'), nullif(btrim(_details ->> 'description'), ''), _image,
        (_details ->> 'target_food_cost_pct')::numeric, (_details ->> 'dine_in')::boolean, (_details ->> 'takeout')::boolean
      from public.menu_items where restaurant_id = _restaurant_id;
  else
    _before := public.menu_item_snapshot(_id);
    update public.menu_items set kind = _kind, category_id = (_details ->> 'category_id')::uuid, name = btrim(_details ->> 'name'),
      description = nullif(btrim(_details ->> 'description'), ''), image_path = _image, target_food_cost_pct = (_details ->> 'target_food_cost_pct')::numeric,
      dine_in = (_details ->> 'dine_in')::boolean, takeout = (_details ->> 'takeout')::boolean, updated_at = now() where id = _id;
  end if;

  _kept := array(select s.id from jsonb_to_recordset(_sizes) as s(id uuid));
  if cardinality(_kept) = 0 then raise exception 'size_required'; end if;
  if exists (select 1 from public.menu_combo_items c join public.menu_item_sizes s on s.id = c.size_id
    where s.menu_item_id = _id and s.is_active and not s.id = any(_kept))
    or exists (select 1 from public.menu_combo_choice_options o join public.menu_item_sizes s on s.id = o.size_id
    where s.menu_item_id = _id and s.is_active and not s.id = any(_kept)) then raise exception 'size_in_combo'; end if;
  update public.menu_item_sizes set is_active = false where menu_item_id = _id and not id = any(_kept);
  for _row in select * from jsonb_to_recordset(_sizes) as s(id uuid, name text) loop
    if exists (select 1 from public.menu_item_sizes where id = _row.id and menu_item_id <> _id) then raise exception 'not_found'; end if;
    insert into public.menu_item_sizes (id, menu_item_id, name, position) values (_row.id, _id, btrim(_row.name), _position)
      on conflict (id) do update set name = excluded.name, position = excluded.position, is_active = true;
    _position := _position + 1;
  end loop;

  for _row in select * from jsonb_to_recordset(_branches) as b(branch_id uuid, status public.menu_status) loop
    if _row.branch_id not in (select public.my_branch_ids()) or not exists (select 1 from public.branches where id = _row.branch_id and restaurant_id = _restaurant_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    insert into public.menu_item_branches (menu_item_id, branch_id, status) values (_id, _row.branch_id, _row.status)
      on conflict (menu_item_id, branch_id) do update set status = excluded.status;
  end loop;

  delete from public.menu_item_add_ons where menu_item_id = _id;
  if _kind = 'dish' then
    if exists (select 1 from unnest(_add_on_ids) as x(id) where not exists (
      select 1 from public.menu_items a where a.id = x.id and a.kind = 'add_on' and a.restaurant_id = _restaurant_id)) then raise exception 'not_found'; end if;
    insert into public.menu_item_add_ons (menu_item_id, add_on_id) select distinct _id, unnest(_add_on_ids);
  end if;
  delete from public.menu_combo_items where combo_id = _id;
  if _kind = 'combo' then
    -- A combo holds dishes and add-ons, never another combo, so it can never contain itself.
    if exists (select 1 from jsonb_to_recordset(_combo) as c(size_id uuid) where not exists (
      select 1 from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id
      where s.id = c.size_id and s.is_active and i.kind <> 'combo' and i.restaurant_id = _restaurant_id)) then raise exception 'combo_item'; end if;
    insert into public.menu_combo_items (combo_id, size_id, quantity)
      select _id, c.size_id, sum(c.quantity) from jsonb_to_recordset(_combo) as c(size_id uuid, quantity numeric) group by c.size_id;
    -- Left as they are when the caller does not send them.
    if _details ? 'choices' then
      delete from public.menu_combo_choices where combo_id = _id;
      _position := 0;
      for _choice in select * from jsonb_to_recordset(_details -> 'choices') as c(label text, picks int, per_pick numeric, size_ids uuid[]) loop
        if coalesce(cardinality(_choice.size_ids), 0) = 0 or coalesce(btrim(_choice.label), '') = ''
          or coalesce(_choice.picks, 0) not between 1 and 20 or not coalesce(_choice.per_pick > 0 and _choice.per_pick <= 100, false)
          or exists (select 1 from unnest(_choice.size_ids) as x(id) where not exists (
            select 1 from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id
            where s.id = x.id and s.is_active and i.kind <> 'combo' and i.restaurant_id = _restaurant_id)) then
          raise exception 'choice_options';
        end if;
        insert into public.menu_combo_choices (combo_id, label, picks, per_pick, position)
          values (_id, btrim(_choice.label), _choice.picks, _choice.per_pick, _position) returning id into _choice_id;
        insert into public.menu_combo_choice_options (choice_id, size_id) select distinct _choice_id, unnest(_choice.size_ids);
        _position := _position + 1;
      end loop;
    end if;
    if not exists (select 1 from public.menu_combo_items where combo_id = _id)
      and not exists (select 1 from public.menu_combo_choices where combo_id = _id) then raise exception 'items_required'; end if;
  else
    delete from public.menu_combo_choices where combo_id = _id;
  end if;

  perform public.log_change('menu_item', _id, btrim(_details ->> 'name'), public.restaurant_branches(_restaurant_id), _before, public.menu_item_snapshot(_id));
  return (select code from public.menu_items where id = _id);
end $$;
--> statement-breakpoint
create function public.list_bundle_choices(_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_restaurant_permission('menu.manage', 'menu-management',
    (select restaurant_id from public.menu_items where id = _item_id));
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'picks', c.picks, 'perPick', c.per_pick,
      'sizeIds', (select coalesce(jsonb_agg(o.size_id order by public.size_label(o.size_id)), '[]')
        from public.menu_combo_choice_options o where o.choice_id = c.id)) order by c.position), '[]')
    from public.menu_combo_choices c where c.combo_id = _item_id);
end $$;
--> statement-breakpoint
revoke execute on function public.pos_line_parts(uuid, boolean, jsonb) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_chosen_names(jsonb) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_resolve_choices(uuid, uuid, jsonb) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_choice_menu(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.list_bundle_choices(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.list_bundle_choices(uuid) to authenticated;
