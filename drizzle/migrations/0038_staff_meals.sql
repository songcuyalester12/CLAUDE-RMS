-- Food for the staff. It is never a sale, but it must show in the stock and the expenses.
insert into public.role_permissions (role, permission)
  select r::public.app_role, 'staff_meal.record' from unnest(array['owner', 'manager', 'cashier', 'kitchen']) r
  on conflict do nothing;
--> statement-breakpoint
create table public.staff_meals (
  id uuid primary key,
  branch_id uuid not null references public.branches(id),
  kind text not null check (kind in ('menu', 'ingredients', 'money')),
  who text not null check (char_length(who) between 2 and 100),
  items jsonb not null default '[]',
  expense_id uuid references public.expenses(id),
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.employee_profiles(id)
);
--> statement-breakpoint
create index staff_meals_branch_idx on public.staff_meals (branch_id, created_at);
--> statement-breakpoint
alter table public.staff_meals enable row level security;
--> statement-breakpoint
revoke all on public.staff_meals from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.staff_meals to service_role;
--> statement-breakpoint
create function public.require_staff_meal(_branch_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_do('staff_meal.record')
    or not (public.can_use_module('point-of-sale') or public.can_use_module('kitchen-screen'))
    or _branch_id is null or _branch_id not in (select public.my_branch_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;
--> statement-breakpoint
create function public.record_staff_meal(
  _id uuid, _branch_id uuid, _kind text, _who text, _lines jsonb, _amount numeric, _method text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _name text := btrim(coalesce(_who, '')); _items jsonb := '[]'; _needs jsonb := '[]'; _expense uuid;
  _line record; _need record; _place record; _item public.ingredients; _restaurant uuid; _factor numeric; _left numeric; _take numeric;
begin
  perform public.require_staff_meal(_branch_id);
  -- A second tap or a retry must not take the food twice.
  perform pg_advisory_xact_lock(hashtextextended(_id::text, 0));
  if exists (select 1 from public.staff_meals where id = _id) then return; end if;
  if char_length(_name) not between 2 and 100 then raise exception 'invalid_input'; end if;
  select restaurant_id into _restaurant from public.branches where id = _branch_id;

  if _kind = 'money' then
    if _amount is null or _amount in ('NaN', 'Infinity') or _amount <= 0 or _amount <> round(_amount, 2)
      or coalesce(_method, '') not in ('cash', 'gcash', 'bank', 'card') then
      raise exception 'invalid_input';
    end if;
    _expense := gen_random_uuid();
    insert into public.expenses (id, branch_id, spent_on, category, amount, method, note, created_by)
      values (_expense, _branch_id, public.manila_today(), 'other', _amount, _method, 'Staff meal: ' || _name, auth.uid());
  elsif _kind in ('menu', 'ingredients') then
    if coalesce(jsonb_array_length(_lines), 0) not between 1 and 30 then raise exception 'items_required'; end if;
    if _kind = 'menu' then
      for _line in select l.size_id, l.quantity from jsonb_to_recordset(_lines) as l(size_id uuid, quantity int) loop
        if coalesce(_line.quantity, 0) not between 1 and 200 then raise exception 'invalid_input'; end if;
        perform 1 from public.pos_sellable(_branch_id) s where s.size_id = _line.size_id and s.kind <> 'combo';
        if not found then raise exception 'not_sellable'; end if;
        _needs := _needs || coalesce((select jsonb_agg(jsonb_build_object('item', u.item_id, 'quantity', u.quantity * _line.quantity))
          from public.menu_item_usage(_line.size_id, false, clock_timestamp()) u), '[]');
        _items := _items || to_jsonb(_line.quantity || ' x ' || public.size_label(_line.size_id));
      end loop;
    else
      for _line in select l.ingredient_id, l.quantity, l.unit
        from jsonb_to_recordset(_lines) as l(ingredient_id uuid, quantity numeric, unit public.stock_unit) loop
        select * into _item from public.ingredients where id = _line.ingredient_id and restaurant_id = _restaurant;
        if not found then raise exception 'not_found'; end if;
        _factor := public.unit_factor(_item.id, _line.unit);
        if _factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
        if _line.quantity is null or _line.quantity in ('NaN', 'Infinity') or round(_line.quantity * _factor, 4) <= 0 then
          raise exception 'quantity_required' using detail = _item.name;
        end if;
        _needs := _needs || jsonb_build_array(jsonb_build_object('item', _item.id, 'quantity', _line.quantity * _factor));
        _items := _items || to_jsonb(trim_scale(_line.quantity)::text || ' ' || _line.unit::text || ' ' || _item.name);
      end loop;
    end if;

    -- Lock in the same order as a sale, so the two can never wait for each other.
    insert into public.ingredient_branches (ingredient_id, branch_id)
      select distinct n.item, _branch_id from jsonb_to_recordset(_needs) as n(item uuid) on conflict do nothing;
    perform 1 from public.ingredient_branches where branch_id = _branch_id
      and ingredient_id in (select n.item from jsonb_to_recordset(_needs) as n(item uuid)) order by ingredient_id for update;
    if exists (select 1 from (select x.item, round(sum(x.quantity), 4) as quantity
        from jsonb_to_recordset(_needs) as x(item uuid, quantity numeric) group by x.item) n
        where n.quantity > coalesce(public.pos_on_hand(_branch_id, n.item), 0)) then
      raise exception 'not_enough_stock';
    end if;

    for _need in select x.item, round(sum(x.quantity), 4) as quantity, i.base_unit
      from jsonb_to_recordset(_needs) as x(item uuid, quantity numeric) join public.ingredients i on i.id = x.item
      group by x.item, i.base_unit having round(sum(x.quantity), 4) > 0 order by x.item loop
      _left := _need.quantity;
      for _place in select l.id, coalesce((select sum(m.quantity) from public.stock_movements m
          where m.storage_location_id = l.id and m.ingredient_id = _need.item), 0) as here
        from public.storage_locations l where l.branch_id = _branch_id and l.is_active order by l.name loop
        _take := least(_place.here, _left);
        if _take <= 0 then continue; end if;
        perform public.post_stock_movement('staff:' || _id || ':' || _need.item || ':' || _place.id, 'consumption',
          _branch_id, _place.id, _need.item, -_take, _need.base_unit, null, 'Staff meal: ' || _name, auth.uid(), null);
        _left := _left - _take;
      end loop;
    end loop;
  else
    raise exception 'invalid_input';
  end if;

  insert into public.staff_meals (id, branch_id, kind, who, items, expense_id, created_by)
    values (_id, _branch_id, _kind, _name, _items, _expense, auth.uid());
  perform public.log_stock_action('created', 'staff_meal', _id, _name, array[_branch_id], null,
    jsonb_strip_nulls(jsonb_build_object('reason', 'Staff meal', 'amount', _amount)));
end $$;
--> statement-breakpoint
-- What the recording screen needs. No prices or costs: the cook and cashier use it.
create function public.staff_meal_options(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff_meal(_branch_id);
  return jsonb_build_object(
    'dishes', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', s.size_id, 'name', public.size_label(s.size_id))
        order by public.size_label(s.size_id)), '[]')
      from public.pos_sellable(_branch_id) s where s.kind <> 'combo'),
    'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'baseUnit', i.base_unit,
        'purchaseUnit', i.purchase_unit, 'unitsPerPurchase', i.units_per_purchase) order by i.name), '[]')
      from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
      where b.id = _branch_id and i.is_active),
    'today', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'who', m.who, 'items', m.items,
        'by', public.person_name(m.created_by), 'at', m.created_at) order by m.created_at desc), '[]')
      from public.staff_meals m left join public.expenses e on e.id = m.expense_id
      where m.branch_id = _branch_id and (m.created_at at time zone 'Asia/Manila')::date = public.manila_today()
        and m.cancelled_at is null and e.cancelled_at is null));
end $$;
--> statement-breakpoint
-- The month of the given day, with what each meal cost.
create function public.staff_meal_report(_branch_id uuid, _date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return (
    with meals as (
      select m.id, m.kind, m.who, m.items, m.created_by, m.created_at,
        (m.created_at at time zone 'Asia/Manila')::date as day,
        m.cancelled_at is not null or e.cancelled_at is not null as cancelled,
        coalesce(e.amount, (select -sum(s.value) from public.stock_movements s
          where s.source_key like 'staff:' || m.id || ':%'), 0) as cost
      from public.staff_meals m left join public.expenses e on e.id = m.expense_id
      where m.branch_id = _branch_id
        and date_trunc('month', (m.created_at at time zone 'Asia/Manila')) = date_trunc('month', _date::timestamp)
    )
    select jsonb_build_object(
      'total', (select coalesce(round(sum(cost), 2), 0) from meals where not cancelled),
      'day', (select coalesce(round(sum(cost), 2), 0) from meals where not cancelled and day = _date),
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'who', who, 'items', items,
          'cost', round(cost, 2), 'cancelled', cancelled, 'by', public.person_name(created_by), 'at', created_at)
        order by created_at desc), '[]') from meals)));
end $$;
--> statement-breakpoint
create function public.cancel_staff_meal(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _meal public.staff_meals; _move record;
begin
  select * into _meal from public.staff_meals where id = _id for update;
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _meal.branch_id);
  if _meal.cancelled_at is not null then return; end if;
  for _move in select * from public.stock_movements where source_key like 'staff:' || _id || ':%' order by ingredient_id, id loop
    perform public.post_stock_movement('staff-undo:' || _move.id, 'reversal', _move.branch_id, _move.storage_location_id,
      _move.ingredient_id, null, _move.unit, null, 'Staff meal cancelled', auth.uid(), null, _move.id);
  end loop;
  update public.expenses set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = 'Staff meal cancelled'
    where id = _meal.expense_id and cancelled_at is null;
  update public.staff_meals set cancelled_at = now(), cancelled_by = auth.uid() where id = _id;
  perform public.log_stock_action('updated', 'staff_meal', _id, _meal.who, array[_meal.branch_id], null,
    jsonb_build_object('reason', 'Staff meal cancelled'));
end $$;
--> statement-breakpoint
revoke execute on function public.require_staff_meal(uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.record_staff_meal(uuid, uuid, text, text, jsonb, numeric, text),
  public.staff_meal_options(uuid), public.staff_meal_report(uuid, date), public.cancel_staff_meal(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.record_staff_meal(uuid, uuid, text, text, jsonb, numeric, text),
  public.staff_meal_options(uuid), public.staff_meal_report(uuid, date), public.cancel_staff_meal(uuid) to authenticated;
