-- The restock to-do list: who looks after each item, and what is low or finished.
alter table public.ingredients add column handled_by text not null default 'kitchen' check (handled_by in ('kitchen', 'counter'));
--> statement-breakpoint
-- Nothing is ticked off by hand: the list is worked out from the stock each time.
create function public.restock_list(_branch_id uuid, _station text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if _station is null or _station not in ('kitchen', 'counter') or _branch_id is null
    or _branch_id not in (select public.my_branch_ids())
    or not coalesce(public.can_use_module(case _station when 'kitchen' then 'kitchen-screen' else 'point-of-sale' end), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    with stock as (
      select i.id, i.name, i.base_unit, coalesce(s.minimum_stock, 0) as minimum, public.pos_on_hand(_branch_id, i.id) as here
      from public.ingredients i
      join public.branches b on b.restaurant_id = i.restaurant_id and b.id = _branch_id
      left join public.ingredient_branches s on s.ingredient_id = i.id and s.branch_id = _branch_id
      where i.is_active and i.handled_by = _station
    ), short as (
      select *, case when coalesce(here, 0) <= 0 then 'out' else 'low' end as status from stock
      -- Something never stocked and with no warning level is not being kept.
      where (minimum > 0 and coalesce(here, 0) <= minimum) or (here is not null and here <= 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'unit', x.base_unit,
        'onHand', greatest(coalesce(x.here, 0), 0), 'minimum', x.minimum, 'status', x.status,
        'usedIn', (select coalesce(jsonb_agg(dish order by dish), '[]') from (
          select distinct m.name as dish from public.recipe_lines l
          join public.recipe_versions v on v.id = l.version_id and v.approved_at is not null and v.replaced_at is null
          join public.recipes r on r.id = v.recipe_id join public.menu_items m on m.id = r.menu_item_id
          where l.ingredient_id = x.id order by 1 limit 5) dishes))
      order by x.status desc, x.name), '[]')
    from short x);
end $$;
--> statement-breakpoint
create function public.restock_setup(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'unit', i.base_unit, 'handledBy', i.handled_by,
        'minimum', coalesce(s.minimum_stock, 0), 'onHand', coalesce(public.pos_on_hand(_branch_id, i.id), 0))
      order by i.name), '[]')
    from public.ingredients i
    join public.branches b on b.restaurant_id = i.restaurant_id and b.id = _branch_id
    left join public.ingredient_branches s on s.ingredient_id = i.id and s.branch_id = _branch_id
    where i.is_active);
end $$;
--> statement-breakpoint
create function public.restock_save(_branch_id uuid, _ingredient_id uuid, _station text, _minimum numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare _item public.ingredients; _was numeric;
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _station is null or _station not in ('kitchen', 'counter') then raise exception 'station_invalid'; end if;
  if _minimum is null or _minimum in ('NaN', 'Infinity', '-Infinity') or _minimum < 0 or _minimum >= 1000000000 then
    raise exception 'quantity_required';
  end if;
  select i.* into _item from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
    where i.id = _ingredient_id and b.id = _branch_id for update of i;
  if not found then raise exception 'not_found'; end if;
  select minimum_stock into _was from public.ingredient_branches where ingredient_id = _ingredient_id and branch_id = _branch_id;
  update public.ingredients set handled_by = _station where id = _ingredient_id;
  insert into public.ingredient_branches (ingredient_id, branch_id, minimum_stock) values (_ingredient_id, _branch_id, _minimum)
    on conflict (ingredient_id, branch_id) do update set minimum_stock = excluded.minimum_stock;
  perform public.log_stock_action('updated', 'ingredient', _ingredient_id, _item.name, array[_branch_id],
    jsonb_build_object('handled_by', _item.handled_by, 'minimum_stock', coalesce(_was, 0)),
    jsonb_build_object('handled_by', _station, 'minimum_stock', _minimum));
end $$;
--> statement-breakpoint
revoke execute on function public.restock_list(uuid, text), public.restock_setup(uuid), public.restock_save(uuid, uuid, text, numeric) from public, anon;
--> statement-breakpoint
grant execute on function public.restock_list(uuid, text), public.restock_setup(uuid), public.restock_save(uuid, uuid, text, numeric) to authenticated;
