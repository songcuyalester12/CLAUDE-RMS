-- Who may use the point of sale, and promo prices.
insert into public.role_modules (role, module_id) values ('waiter', 'point-of-sale') on conflict do nothing;
insert into public.role_permissions (role, permission)
select unnest(string_to_array(p.roles, ','))::public.app_role, p.permission from (values
  ('pos.order', 'owner,manager,cashier,waiter'),
  ('pos.pay', 'owner,manager,cashier'),
  ('pos.manage', 'owner,manager')
) as p(permission, roles) on conflict do nothing;

alter table public.menu_price_lines add column regular_price numeric(12,2);
alter table public.menu_price_lines add constraint menu_price_lines_regular_price_is_number check (regular_price not in ('NaN', 'Infinity', '-Infinity'));

create function public.menu_regular_price(_size_id uuid, _branch_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select l.regular_price from public.menu_price_lines l join public.menu_price_requests r on r.id = l.request_id
  where l.size_id = _size_id and r.branch_id = _branch_id and r.status = 'approved' order by r.reviewed_at desc, r.number desc limit 1
$$;

create or replace function public.request_menu_prices(_id uuid, _menu_item_id uuid, _branch_id uuid, _reason text, _prices jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _count int;
begin
  perform public.require_purchase_permission('menu.manage', 'menu-management', _branch_id);
  if exists (select 1 from public.menu_price_requests where id = _id and requested_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.menu_price_requests where id = _id);
  end if;
  perform 1 from public.menu_items i join public.branches b on b.restaurant_id = i.restaurant_id where i.id = _menu_item_id and b.id = _branch_id for update of i;
  if not found then raise exception 'not_found'; end if;
  perform public.require_reason(_reason);
  if exists (select 1 from public.menu_price_requests where menu_item_id = _menu_item_id and branch_id = _branch_id and status = 'pending') then
    raise exception 'price_waiting' using errcode = '23505';
  end if;
  if exists (select 1 from jsonb_to_recordset(_prices) as p(size_id uuid, price numeric)
    where coalesce(p.price, 0) <= 0 or p.price <> round(p.price, 2)) then raise exception 'amount_required'; end if;
  if exists (select 1 from jsonb_to_recordset(_prices) as p(size_id uuid) where not exists (
    select 1 from public.menu_item_sizes s where s.id = p.size_id and s.menu_item_id = _menu_item_id and s.is_active)) then raise exception 'not_found'; end if;
  -- A regular price marks a promo: seniors and PWDs get whichever of the promo or their discount is lower.
  if exists (select 1 from jsonb_to_recordset(_prices) as p(regular_price numeric) where p.regular_price is not null)
    and exists (select 1 from public.menu_items where id = _menu_item_id and kind = 'combo') then raise exception 'not_allowed_for_combo'; end if;
  if exists (select 1 from jsonb_to_recordset(_prices) as p(price numeric, regular_price numeric)
    where p.regular_price is not null and (p.regular_price <= p.price or p.regular_price <> round(p.regular_price, 2)
      or p.regular_price in ('NaN', 'Infinity'))) then raise exception 'regular_price_low'; end if;
  insert into public.menu_price_requests (id, menu_item_id, branch_id, reason, requested_by) values (_id, _menu_item_id, _branch_id, btrim(_reason), auth.uid());
  insert into public.menu_price_lines (request_id, size_id, price, previous_price, regular_price)
    select _id, p.size_id, p.price, public.menu_price(p.size_id, _branch_id), p.regular_price
    from jsonb_to_recordset(_prices) as p(size_id uuid, price numeric, regular_price numeric)
    where p.price is distinct from public.menu_price(p.size_id, _branch_id)
      or p.regular_price is distinct from public.menu_regular_price(p.size_id, _branch_id);
  get diagnostics _count = row_count;
  if _count = 0 then raise exception 'price_unchanged'; end if;
  perform public.log_stock_action('submitted', 'menu_price', _id, (select reference from public.menu_price_requests where id = _id), array[_branch_id],
    null, public.menu_price_snapshot(_id));
  if public.my_role() = 'owner' then perform public.decide_menu_prices(_id, true, null); end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.menu_price_requests where id = _id);
end $$;

create or replace function public.menu_price_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('menu_item', i.name, 'requested_by', public.person_name(r.requested_by), 'reason', r.reason,
    'selling_prices', (select jsonb_agg(public.size_label(l.size_id) || ': ' || coalesce('₱' || to_char(l.previous_price, 'FM999,999,990.00'), 'no price')
      || ' to ₱' || to_char(l.price, 'FM999,999,990.00')
      || coalesce(' (promo, regular ₱' || to_char(l.regular_price, 'FM999,999,990.00') || ')', '') order by s.position)
      from public.menu_price_lines l join public.menu_item_sizes s on s.id = l.size_id where l.request_id = r.id)))
  from public.menu_price_requests r join public.menu_items i on i.id = r.menu_item_id where r.id = _id
$$;

create or replace function public.list_menu() returns jsonb
language sql stable security definer set search_path = '' as $$
  with allowed as (select t.id from public.restaurants t where t.id in (select public.my_restaurant_ids())
    and (public.can_use_module('menu-management') or public.can_use_module('recipe-management') or public.can_use_module('food-costing')))
  select jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'restaurantId', c.restaurant_id, 'name', c.name, 'isActive', c.is_active) order by c.name), '[]')
      from public.menu_categories c where c.restaurant_id in (select id from allowed)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'restaurantId', i.restaurant_id, 'code', i.code, 'kind', i.kind, 'categoryId', i.category_id, 'category', c.name, 'name', i.name,
        'description', i.description, 'imagePath', i.image_path, 'ownTargetPct', i.target_food_cost_pct,
        'targetPct', coalesce(i.target_food_cost_pct, t.target_food_cost_pct), 'dineIn', i.dine_in, 'takeout', i.takeout,
        'sizes', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.position) from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active),
        'branches', (select coalesce(jsonb_agg(jsonb_build_object('branchId', b.id, 'status', coalesce(m.status, 'inactive'),
            'priceWaiting', exists (select 1 from public.menu_price_requests q where q.menu_item_id = i.id and q.branch_id = b.id and q.status = 'pending'),
            'prices', (select coalesce(jsonb_object_agg(s.id, public.menu_price(s.id, b.id)), '{}') from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active),
            'regularPrices', (select coalesce(jsonb_object_agg(s.id, public.menu_regular_price(s.id, b.id)), '{}') from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active)
          ) order by b.created_at, b.name), '[]')
          from public.branches b left join public.menu_item_branches m on m.branch_id = b.id and m.menu_item_id = i.id
          where b.restaurant_id = i.restaurant_id and b.id in (select public.my_branch_ids())),
        'addOnIds', (select coalesce(jsonb_agg(x.add_on_id), '[]') from public.menu_item_add_ons x where x.menu_item_id = i.id),
        'combo', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', x.size_id, 'label', public.size_label(x.size_id), 'quantity', x.quantity) order by public.size_label(x.size_id)), '[]')
          from public.menu_combo_items x where x.combo_id = i.id),
        'recipe', (select jsonb_build_object('id', r.id, 'reference', r.reference, 'isApproved', exists (
            select 1 from public.recipe_versions v where v.recipe_id = r.id and v.status = 'approved')) from public.recipes r where r.menu_item_id = i.id)
      ) order by i.name), '[]')
      from public.menu_items i join public.menu_categories c on c.id = i.category_id join public.restaurant_settings t on t.restaurant_id = i.restaurant_id
      where i.restaurant_id in (select id from allowed)))
$$;

create or replace function public.list_menu_prices(_menu_item_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.status <> 'pending', x."requestedAt" desc), '[]') from (
    select r.id, r.reference, r.menu_item_id as "itemId", i.name as "item", r.branch_id as "branchId", r.reason, r.status,
      p.full_name as "requestedBy", r.requested_at as "requestedAt", public.person_name(r.reviewed_by) as "reviewedBy", r.reviewed_at as "reviewedAt", r.review_note as "reviewNote",
      r.status = 'pending' and public.can_review_work('menu.approve', r.requested_by) as "canReview", r.status = 'pending' and r.requested_by = auth.uid() as "canCancel",
      (select jsonb_agg(jsonb_build_object('sizeId', l.size_id, 'size', s.name, 'price', l.price, 'previous', l.previous_price, 'regularPrice', l.regular_price) order by s.position)
        from public.menu_price_lines l join public.menu_item_sizes s on s.id = l.size_id where l.request_id = r.id) as "lines"
    from public.menu_price_requests r join public.menu_items i on i.id = r.menu_item_id join public.employee_profiles p on p.id = r.requested_by
    where (select public.can_use_module('menu-management')) and r.branch_id in (select public.my_branch_ids()) and (_menu_item_id is null or r.menu_item_id = _menu_item_id)
    order by r.status <> 'pending', r.requested_at desc limit 200) x
$$;
revoke execute on function public.menu_regular_price(uuid, uuid) from public, anon, authenticated;
