-- Sending an order to the kitchen takes its ingredients off stock. A shortage never blocks the sale.
create table public.pos_warnings (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.branches(id),
  order_id uuid not null references public.pos_orders(id),
  line_id uuid not null,
  ingredient_id uuid references public.ingredients(id),
  size_id uuid references public.menu_item_sizes(id), -- the dish inside a bundle that has no recipe
  kind text not null check (kind in ('shortage', 'no_recipe', 'inactive', 'not_returned')),
  quantity numeric(16,4),
  created_at timestamptz not null default now(),
  checked_by uuid references public.employee_profiles(id),
  checked_at timestamptz,
  voided boolean not null default false
);
create index pos_warnings_open_idx on public.pos_warnings (branch_id) where checked_at is null and not voided;
alter table public.pos_warnings add constraint pos_warnings_quantity_is_number check (quantity not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_warnings enable row level security;
revoke all on public.pos_warnings from anon, authenticated, service_role;
grant select on public.pos_warnings to service_role;

create function public.send_pos_order(_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _order public.pos_orders; _line record; _part record; _need record; _place record;
  _needs jsonb := '[]'; _sent int := 0; _before bigint; _left numeric; _take numeric;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if _order.status = 'cancelled' then raise exception 'order_closed'; end if;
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
          from public.menu_item_usage(_part.size_id, _order.order_type = 'takeout', clock_timestamp()) u), '[]');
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
revoke execute on function public.send_pos_order(uuid) from public, anon;
grant execute on function public.send_pos_order(uuid) to authenticated;
