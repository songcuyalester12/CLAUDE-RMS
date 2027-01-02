-- Several free items to choose from, instead of one.
alter table public.loyalty_programs add column reward_size_ids uuid[] not null default '{}';
--> statement-breakpoint
update public.loyalty_programs set reward_size_ids = array[reward_size_id] where reward_size_id is not null;
--> statement-breakpoint
alter table public.loyalty_programs drop column reward_size_id;
--> statement-breakpoint
create function public.loyalty_reward_names(_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.size_label(x) order by public.size_label(x)), '[]')
  from public.loyalty_programs p cross join unnest(p.reward_size_ids) x where p.restaurant_id = _restaurant_id
$$;
--> statement-breakpoint
create or replace function public.loyalty_view(_member_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'code', 'RRMS:' || m.id,
    'restaurant', t.name, 'stamps', greatest(public.loyalty_balance(m.id), 0),
    'needed', p.stamps_needed, 'minimum', p.min_amount,
    'rewards', public.loyalty_reward_names(m.restaurant_id), 'promoOk', m.promo_ok)
  from public.loyalty_members m
  join public.restaurants t on t.id = m.restaurant_id
  join public.loyalty_programs p on p.restaurant_id = m.restaurant_id
  where m.id = _member_id
$$;
--> statement-breakpoint
create or replace function public.loyalty_join_info(_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _program public.loyalty_programs;
begin
  select * into _program from public.loyalty_programs where join_token = _token;
  if not found then raise exception 'loyalty_off'; end if;
  return jsonb_build_object('restaurant', (select name from public.restaurants where id = _program.restaurant_id),
    'needed', _program.stamps_needed, 'minimum', _program.min_amount,
    'rewards', public.loyalty_reward_names(_program.restaurant_id));
end $$;
--> statement-breakpoint
create or replace function public.loyalty_order(_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders; _program public.loyalty_programs; _member uuid;
begin
  select * into _order from public.pos_orders where id = _order_id;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  select p.* into _program from public.loyalty_programs p join public.branches b on b.restaurant_id = p.restaurant_id
    where b.id = _order.branch_id;
  select member_id into _member from public.loyalty_stamps where order_id = _order_id;
  return jsonb_build_object('on', _program.join_token is not null,
    'member', public.loyalty_view(_member),
    'rewardUsed', exists (select 1 from public.loyalty_rewards r join public.pos_order_lines l on l.id = r.line_id
      where l.order_id = _order_id and l.cancelled_at is null),
    -- One button for each different free item on the order.
    'eligible', (select coalesce(jsonb_agg(jsonb_build_object('lineId', x.id, 'name', public.size_label(x.size_id),
        'price', x.price) order by public.size_label(x.size_id), x.price), '[]')
      from (select distinct on (l.size_id, l.price) l.id, l.size_id, l.price from public.pos_order_lines l
        where l.order_id = _order_id and l.cancelled_at is null and l.price > 0
          and l.size_id = any(_program.reward_size_ids)
        order by l.size_id, l.price, l.seq) x));
end $$;
--> statement-breakpoint
drop function public.loyalty_redeem(uuid, uuid);
--> statement-breakpoint
-- Makes the chosen serving of a free item cost nothing.
create function public.loyalty_redeem(_order_id uuid, _member_id uuid, _line_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _program public.loyalty_programs; _line public.pos_order_lines;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  select p.* into _program from public.loyalty_programs p join public.branches b on b.restaurant_id = p.restaurant_id
    where b.id = _order.branch_id;
  if _program.join_token is null then raise exception 'loyalty_off'; end if;
  perform 1 from public.loyalty_members where id = _member_id and left_at is null
    and restaurant_id = _program.restaurant_id for update;
  if not found then raise exception 'not_found'; end if;
  if public.loyalty_balance(_member_id) < _program.stamps_needed then raise exception 'not_enough_stamps'; end if;
  select l.* into _line from public.pos_order_lines l where l.id = _line_id and l.order_id = _order_id
    and l.size_id = any(_program.reward_size_ids) and l.cancelled_at is null and l.price > 0
    and not exists (select 1 from public.loyalty_rewards r where r.line_id = l.id);
  if not found then raise exception 'reward_not_on_order'; end if;
  -- The regular price too, or a discount would price the line from it again.
  update public.pos_order_lines set price = 0, regular_price = 0 where id = _line.id;
  insert into public.loyalty_rewards (line_id, member_id, stamps_used, price, added_by)
    values (_line.id, _member_id, _program.stamps_needed, _line.price, auth.uid());
  if not exists (select 1 from public.loyalty_stamps where order_id = _order_id) then
    perform public.loyalty_attach(_order_id, _member_id);
  end if;
  perform public.log_stock_action('updated', 'pos_order', _order_id, _order.reference, array[_order.branch_id], null,
    jsonb_build_object('reason', 'Loyalty reward', 'amount', _line.price));
end $$;
--> statement-breakpoint
create or replace function public.loyalty_admin(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _restaurant uuid; _program public.loyalty_programs;
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  select restaurant_id into _restaurant from public.branches where id = _branch_id;
  select * into _program from public.loyalty_programs where restaurant_id = _restaurant;
  return jsonb_build_object('joinToken', _program.join_token,
    'minimum', coalesce(_program.min_amount, 200), 'needed', coalesce(_program.stamps_needed, 10),
    'rewardSizeIds', to_jsonb(coalesce(_program.reward_size_ids, '{}')),
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', s.size_id, 'name', public.size_label(s.size_id))
        order by s.name, s.size_name), '[]') from public.pos_sellable(_branch_id) s),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'mobile', m.mobile,
        'stamps', greatest(public.loyalty_balance(m.id), 0), 'joined', (m.created_at at time zone 'Asia/Manila')::date,
        'promoOk', m.promo_ok) order by m.created_at desc), '[]')
      from public.loyalty_members m where m.restaurant_id = _restaurant and m.left_at is null));
end $$;
--> statement-breakpoint
drop function public.loyalty_save(uuid, boolean, numeric, int, uuid);
--> statement-breakpoint
create function public.loyalty_save(_branch_id uuid, _on boolean, _minimum numeric, _needed int, _reward_size_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid; _token uuid; _ids uuid[];
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  select restaurant_id into _restaurant from public.branches where id = _branch_id;
  if _minimum is null or _minimum in ('NaN', 'Infinity') or _minimum < 0 or _minimum > 100000
    or _needed is null or _needed not between 1 and 30 then raise exception 'amount_invalid'; end if;
  select coalesce(array_agg(distinct x), '{}') into _ids from unnest(_reward_size_ids) x where x is not null;
  if _on and cardinality(_ids) = 0 then raise exception 'reward_required'; end if;
  if cardinality(_ids) > 20 then raise exception 'too_many_rewards'; end if;
  if exists (select 1 from unnest(_ids) x where not exists (select 1 from public.menu_item_sizes s
    join public.menu_items i on i.id = s.menu_item_id where s.id = x and i.restaurant_id = _restaurant)) then
    raise exception 'not_found';
  end if;
  insert into public.loyalty_programs as p (restaurant_id, join_token, min_amount, stamps_needed, reward_size_ids)
    values (_restaurant, case when _on then gen_random_uuid() end, _minimum, _needed, _ids)
    on conflict (restaurant_id) do update set join_token = case when _on then coalesce(p.join_token, gen_random_uuid()) end,
      min_amount = _minimum, stamps_needed = _needed, reward_size_ids = _ids
    returning join_token into _token;
  return _token;
end $$;
--> statement-breakpoint
revoke execute on function public.loyalty_reward_names(uuid) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_redeem(uuid, uuid, uuid), public.loyalty_save(uuid, boolean, numeric, int, uuid[]) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_redeem(uuid, uuid, uuid), public.loyalty_save(uuid, boolean, numeric, int, uuid[]) to authenticated;
