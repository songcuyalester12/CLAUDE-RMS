-- Virtual loyalty card: customers, stamps and rewards. Nobody reads these tables directly.
create table public.loyalty_programs (
  restaurant_id uuid primary key references public.restaurants(id),
  join_token uuid unique,
  min_amount numeric(12,2) not null default 200 constraint loyalty_programs_min_amount_is_number check (min_amount not in ('NaN', 'Infinity', '-Infinity') and min_amount >= 0),
  stamps_needed int not null default 10 check (stamps_needed between 1 and 30),
  reward_size_id uuid references public.menu_item_sizes(id)
);
--> statement-breakpoint
create table public.loyalty_members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id),
  name text not null,
  mobile text,
  card_token uuid unique,
  promo_ok boolean not null default false,
  created_at timestamptz not null default now(),
  left_at timestamptz
);
--> statement-breakpoint
create unique index loyalty_members_mobile_idx on public.loyalty_members (restaurant_id, mobile) where left_at is null;
--> statement-breakpoint
create table public.loyalty_stamps (
  order_id uuid primary key references public.pos_orders(id) on delete cascade,
  member_id uuid not null references public.loyalty_members(id),
  min_amount numeric(12,2) not null constraint loyalty_stamps_min_amount_is_number check (min_amount not in ('NaN', 'Infinity', '-Infinity')),
  added_by uuid not null references public.employee_profiles(id),
  added_at timestamptz not null default now()
);
--> statement-breakpoint
create index loyalty_stamps_member_idx on public.loyalty_stamps (member_id);
--> statement-breakpoint
-- No reference to the order line: an unsent line can still be removed, and then the reward stops counting.
create table public.loyalty_rewards (
  line_id uuid primary key,
  member_id uuid not null references public.loyalty_members(id),
  stamps_used int not null,
  price numeric(12,2) not null constraint loyalty_rewards_price_is_number check (price not in ('NaN', 'Infinity', '-Infinity')),
  added_by uuid not null references public.employee_profiles(id),
  added_at timestamptz not null default now()
);
--> statement-breakpoint
create index loyalty_rewards_member_idx on public.loyalty_rewards (member_id);
--> statement-breakpoint
alter table public.loyalty_programs enable row level security;
--> statement-breakpoint
alter table public.loyalty_members enable row level security;
--> statement-breakpoint
alter table public.loyalty_stamps enable row level security;
--> statement-breakpoint
alter table public.loyalty_rewards enable row level security;
--> statement-breakpoint
revoke all on public.loyalty_programs, public.loyalty_members, public.loyalty_stamps, public.loyalty_rewards from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.loyalty_programs, public.loyalty_members, public.loyalty_stamps, public.loyalty_rewards to service_role;
--> statement-breakpoint
insert into public.role_modules (role, module_id)
select unnest(string_to_array('owner,administrator,manager', ','))::public.app_role, 'loyalty' on conflict do nothing;
--> statement-breakpoint
create function public.loyalty_mobile(_text text) returns text
language sql immutable set search_path = '' as $$
  select case when d ~ '^639[0-9]{9}$' then '0' || substr(d, 3) when d ~ '^9[0-9]{9}$' then '0' || d
    when d ~ '^09[0-9]{9}$' then d end
  from (select regexp_replace(coalesce(_text, ''), '[^0-9]', '', 'g') as d) x
$$;
--> statement-breakpoint
-- Worked out each time, so a cancelled or refunded sale corrects the card by itself.
create function public.loyalty_balance(_member_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select (
    (select count(*) from public.loyalty_stamps s join public.pos_orders o on o.id = s.order_id
      where s.member_id = _member_id and o.status = 'paid' and o.total - o.refund_amount >= s.min_amount)
    - (select coalesce(sum(r.stamps_used), 0) from public.loyalty_rewards r
      join public.pos_order_lines l on l.id = r.line_id join public.pos_orders o on o.id = l.order_id
      where r.member_id = _member_id and l.cancelled_at is null and o.status <> 'cancelled')
  )::int
$$;
--> statement-breakpoint
create function public.loyalty_view(_member_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'code', 'RRMS:' || m.id,
    'restaurant', t.name, 'stamps', greatest(public.loyalty_balance(m.id), 0),
    'needed', p.stamps_needed, 'minimum', p.min_amount,
    'reward', (select public.size_label(p.reward_size_id)), 'promoOk', m.promo_ok)
  from public.loyalty_members m
  join public.restaurants t on t.id = m.restaurant_id
  join public.loyalty_programs p on p.restaurant_id = m.restaurant_id
  where m.id = _member_id
$$;
--> statement-breakpoint
create function public.loyalty_join_info(_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _program public.loyalty_programs;
begin
  select * into _program from public.loyalty_programs where join_token = _token;
  if not found then raise exception 'loyalty_off'; end if;
  return jsonb_build_object('restaurant', (select name from public.restaurants where id = _program.restaurant_id),
    'needed', _program.stamps_needed, 'minimum', _program.min_amount,
    'reward', public.size_label(_program.reward_size_id));
end $$;
--> statement-breakpoint
-- The phone makes the card token, so pressing Join twice makes one card.
create function public.loyalty_join(_token uuid, _card uuid, _name text, _mobile text, _consent boolean, _promo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _program public.loyalty_programs; _number text := public.loyalty_mobile(_mobile);
begin
  select * into _program from public.loyalty_programs where join_token = _token for update;
  if not found then raise exception 'loyalty_off'; end if;
  if exists (select 1 from public.loyalty_members where card_token = _card) then return; end if;
  if _consent is not true then raise exception 'consent_required'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 2 and 60 then raise exception 'name_required'; end if;
  if _number is null then raise exception 'mobile_invalid'; end if;
  if exists (select 1 from public.loyalty_members where restaurant_id = _program.restaurant_id
    and mobile = _number and left_at is null) then raise exception 'mobile_taken'; end if;
  if (select count(*) from public.loyalty_members where restaurant_id = _program.restaurant_id
    and created_at > now() - interval '1 hour') >= 60 then raise exception 'join_busy'; end if;
  insert into public.loyalty_members (restaurant_id, name, mobile, card_token, promo_ok)
    values (_program.restaurant_id, btrim(_name), _number, _card, coalesce(_promo, false));
end $$;
--> statement-breakpoint
create function public.loyalty_card(_card uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _id uuid;
begin
  select id into _id from public.loyalty_members where card_token = _card and left_at is null;
  if _id is null then raise exception 'card_gone'; end if;
  return public.loyalty_view(_id);
end $$;
--> statement-breakpoint
create function public.loyalty_forget(_member_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.loyalty_members set name = 'Removed', mobile = null, card_token = null, promo_ok = false, left_at = now()
  where id = _member_id and left_at is null
$$;
--> statement-breakpoint
create function public.loyalty_leave(_card uuid) returns void
language sql security definer set search_path = '' as $$
  select public.loyalty_forget(id) from public.loyalty_members where card_token = _card
$$;
--> statement-breakpoint
create function public.loyalty_find(_branch_id uuid, _text text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _id uuid; _code text := lower(btrim(coalesce(_text, '')));
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  select m.id into _id from public.loyalty_members m join public.branches b on b.restaurant_id = m.restaurant_id
    where b.id = _branch_id and m.left_at is null
      and (m.mobile = public.loyalty_mobile(_text) or 'rrms:' || m.id = _code);
  return public.loyalty_view(_id);
end $$;
--> statement-breakpoint
create function public.loyalty_order(_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders; _program public.loyalty_programs; _member uuid; _amount numeric;
begin
  select * into _order from public.pos_orders where id = _order_id;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  select p.* into _program from public.loyalty_programs p join public.branches b on b.restaurant_id = p.restaurant_id
    where b.id = _order.branch_id;
  select member_id into _member from public.loyalty_stamps where order_id = _order_id;
  return jsonb_build_object('on', _program.join_token is not null,
    'member', public.loyalty_view(_member),
    'rewardUsed', exists (select 1 from public.loyalty_rewards r join public.pos_order_lines l on l.id = r.line_id
      where l.order_id = _order_id and l.cancelled_at is null));
end $$;
--> statement-breakpoint
-- The card that earns this order's stamp. A null card takes it off again, only before payment.
create function public.loyalty_attach(_order_id uuid, _member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _program public.loyalty_programs; _current uuid;
begin
  select * into _order from public.pos_orders where id = _order_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _order.branch_id);
  select p.* into _program from public.loyalty_programs p join public.branches b on b.restaurant_id = p.restaurant_id
    where b.id = _order.branch_id;
  if _program.join_token is null then raise exception 'loyalty_off'; end if;
  select member_id into _current from public.loyalty_stamps where order_id = _order_id;
  if _current is not distinct from _member_id then return; end if;
  if _order.status = 'cancelled' then raise exception 'order_closed'; end if;
  if _order.status = 'paid' then
    if _current is not null then raise exception 'already_stamped'; end if;
    if (_order.paid_at at time zone 'Asia/Manila')::date <> public.manila_today() then raise exception 'too_late'; end if;
  end if;
  if _member_id is null then
    delete from public.loyalty_stamps where order_id = _order_id;
    return;
  end if;
  if not exists (select 1 from public.loyalty_members where id = _member_id and left_at is null
    and restaurant_id = _program.restaurant_id) then raise exception 'not_found'; end if;
  insert into public.loyalty_stamps (order_id, member_id, min_amount, added_by)
    values (_order_id, _member_id, _program.min_amount, auth.uid())
    on conflict (order_id) do update set member_id = excluded.member_id, added_by = excluded.added_by, added_at = now();
end $$;
--> statement-breakpoint
-- Makes one serving of the free item, already on the order, cost nothing.
create function public.loyalty_redeem(_order_id uuid, _member_id uuid) returns void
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
  select l.* into _line from public.pos_order_lines l where l.order_id = _order_id and l.size_id = _program.reward_size_id
    and l.cancelled_at is null and l.price > 0
    and not exists (select 1 from public.loyalty_rewards r where r.line_id = l.id)
    order by l.seq limit 1;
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
create function public.loyalty_admin(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _restaurant uuid; _program public.loyalty_programs;
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  select restaurant_id into _restaurant from public.branches where id = _branch_id;
  select * into _program from public.loyalty_programs where restaurant_id = _restaurant;
  return jsonb_build_object('joinToken', _program.join_token,
    'minimum', coalesce(_program.min_amount, 200), 'needed', coalesce(_program.stamps_needed, 10),
    'rewardSizeId', _program.reward_size_id,
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', s.size_id, 'name', public.size_label(s.size_id))
        order by s.name, s.size_name), '[]') from public.pos_sellable(_branch_id) s),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'mobile', m.mobile,
        'stamps', greatest(public.loyalty_balance(m.id), 0), 'joined', (m.created_at at time zone 'Asia/Manila')::date,
        'promoOk', m.promo_ok) order by m.created_at desc), '[]')
      from public.loyalty_members m where m.restaurant_id = _restaurant and m.left_at is null));
end $$;
--> statement-breakpoint
-- Returns the code for the store's sign-up link, or null when the card is off.
create function public.loyalty_save(_branch_id uuid, _on boolean, _minimum numeric, _needed int, _reward_size_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid; _token uuid;
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  select restaurant_id into _restaurant from public.branches where id = _branch_id;
  if _minimum is null or _minimum in ('NaN', 'Infinity') or _minimum < 0 or _minimum > 100000
    or _needed is null or _needed not between 1 and 30 then raise exception 'amount_invalid'; end if;
  if _on and _reward_size_id is null then raise exception 'reward_required'; end if;
  if _reward_size_id is not null and not exists (select 1 from public.menu_item_sizes s
    join public.menu_items i on i.id = s.menu_item_id where s.id = _reward_size_id and i.restaurant_id = _restaurant) then
    raise exception 'not_found';
  end if;
  insert into public.loyalty_programs as p (restaurant_id, join_token, min_amount, stamps_needed, reward_size_id)
    values (_restaurant, case when _on then gen_random_uuid() end, _minimum, _needed, _reward_size_id)
    on conflict (restaurant_id) do update set join_token = case when _on then coalesce(p.join_token, gen_random_uuid()) end,
      min_amount = _minimum, stamps_needed = _needed, reward_size_id = _reward_size_id
    returning join_token into _token;
  return _token;
end $$;
--> statement-breakpoint
create function public.loyalty_member_of(_branch_id uuid, _member_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  if not exists (select 1 from public.loyalty_members m join public.branches b on b.restaurant_id = m.restaurant_id
    where b.id = _branch_id and m.id = _member_id and m.left_at is null) then raise exception 'not_found'; end if;
end $$;
--> statement-breakpoint
-- For a customer with a new phone. The old card stops working.
create function public.loyalty_reissue(_branch_id uuid, _member_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _token uuid := gen_random_uuid();
begin
  perform public.loyalty_member_of(_branch_id, _member_id);
  update public.loyalty_members set card_token = _token where id = _member_id;
  return _token;
end $$;
--> statement-breakpoint
create function public.loyalty_remove(_branch_id uuid, _member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.loyalty_member_of(_branch_id, _member_id);
  perform public.loyalty_forget(_member_id);
end $$;
--> statement-breakpoint
revoke execute on function public.loyalty_mobile(text), public.loyalty_balance(uuid), public.loyalty_view(uuid),
  public.loyalty_forget(uuid), public.loyalty_member_of(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
-- The four calls below are all that a customer, without a login, can make.
revoke execute on function public.loyalty_join_info(uuid), public.loyalty_join(uuid, uuid, text, text, boolean, boolean),
  public.loyalty_card(uuid), public.loyalty_leave(uuid) from public;
--> statement-breakpoint
grant execute on function public.loyalty_join_info(uuid), public.loyalty_join(uuid, uuid, text, text, boolean, boolean),
  public.loyalty_card(uuid), public.loyalty_leave(uuid) to anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_find(uuid, text), public.loyalty_order(uuid), public.loyalty_attach(uuid, uuid),
  public.loyalty_redeem(uuid, uuid), public.loyalty_admin(uuid), public.loyalty_save(uuid, boolean, numeric, int, uuid),
  public.loyalty_reissue(uuid, uuid), public.loyalty_remove(uuid, uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_find(uuid, text), public.loyalty_order(uuid), public.loyalty_attach(uuid, uuid),
  public.loyalty_redeem(uuid, uuid), public.loyalty_admin(uuid), public.loyalty_save(uuid, boolean, numeric, int, uuid),
  public.loyalty_reissue(uuid, uuid), public.loyalty_remove(uuid, uuid) to authenticated;
