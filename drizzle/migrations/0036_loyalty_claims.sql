-- A customer with a full card chooses the free item on their phone; the cashier accepts it.
create table public.loyalty_claims (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.loyalty_members(id),
  size_id uuid not null references public.menu_item_sizes(id),
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  order_id uuid,
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz
);
--> statement-breakpoint
create unique index loyalty_claims_one_waiting_idx on public.loyalty_claims (member_id) where status = 'waiting';
--> statement-breakpoint
alter table public.loyalty_claims enable row level security;
--> statement-breakpoint
revoke all on public.loyalty_claims from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.loyalty_claims to service_role;
--> statement-breakpoint
create function public.loyalty_claim(_card uuid, _size_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _member public.loyalty_members; _program public.loyalty_programs;
begin
  select * into _member from public.loyalty_members where card_token = _card and left_at is null for update;
  if not found then raise exception 'card_gone'; end if;
  select * into _program from public.loyalty_programs where restaurant_id = _member.restaurant_id;
  if _program.join_token is null then raise exception 'loyalty_off'; end if;
  if public.loyalty_balance(_member.id) < _program.stamps_needed then raise exception 'not_enough_stamps'; end if;
  if not coalesce(_size_id = any(_program.reward_size_ids), false) then raise exception 'reward_not_on_order'; end if;
  insert into public.loyalty_claims (member_id, size_id) values (_member.id, _size_id)
    on conflict (member_id) where status = 'waiting' do update set size_id = excluded.size_id, created_at = now();
end $$;
--> statement-breakpoint
create function public.loyalty_claim_cancel(_card uuid) returns void
language sql security definer set search_path = '' as $$
  update public.loyalty_claims c set status = 'cancelled' from public.loyalty_members m
  where m.id = c.member_id and m.card_token = _card and c.status = 'waiting'
$$;
--> statement-breakpoint
create or replace function public.loyalty_card(_card uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _member public.loyalty_members;
begin
  select * into _member from public.loyalty_members where card_token = _card and left_at is null;
  if not found then raise exception 'card_gone'; end if;
  return public.loyalty_view(_member.id) || jsonb_build_object('hasPin', _member.pin_hash is not null,
    'rewardChoices', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', x, 'name', public.size_label(x))
        order by public.size_label(x)), '[]')
      from public.loyalty_programs p cross join unnest(p.reward_size_ids) x where p.restaurant_id = _member.restaurant_id),
    -- A choice nobody accepted is forgotten after three hours.
    'claim', (select public.size_label(c.size_id) from public.loyalty_claims c
      where c.member_id = _member.id and c.status = 'waiting' and c.created_at > now() - interval '3 hours'));
end $$;
--> statement-breakpoint
create function public.loyalty_claims_list(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'member', m.name, 'item', public.size_label(c.size_id),
      'at', c.created_at) order by c.created_at), '[]')
    from public.loyalty_claims c
    join public.loyalty_members m on m.id = c.member_id and m.left_at is null
    join public.branches b on b.restaurant_id = m.restaurant_id and b.id = _branch_id
    where c.status = 'waiting' and c.created_at > now() - interval '3 hours');
end $$;
--> statement-breakpoint
-- Puts the item on the order, makes it free and sends it to the kitchen, which takes the stock.
-- All of it happens, or none of it.
create function public.loyalty_claim_accept(_id uuid, _order_id uuid, _order_type text, _table_no text) returns void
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
    jsonb_build_array(jsonb_build_object('id', _line, 'size_id', _claim.size_id)), '{}');
  perform public.loyalty_redeem(_order_id, _claim.member_id, _line);
  perform public.send_pos_order(_order_id);
  update public.loyalty_claims set status = 'accepted', order_id = _order_id, reviewed_by = auth.uid(), reviewed_at = now()
    where id = _id;
end $$;
--> statement-breakpoint
create function public.loyalty_claim_reject(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _branch uuid;
begin
  select b.id into _branch from public.loyalty_claims c join public.loyalty_members m on m.id = c.member_id
    join public.branches b on b.restaurant_id = m.restaurant_id
    where c.id = _id and b.id in (select public.my_branch_ids()) limit 1;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch);
  update public.loyalty_claims set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
    where id = _id and status = 'waiting';
end $$;
--> statement-breakpoint
revoke execute on function public.loyalty_claim(uuid, uuid), public.loyalty_claim_cancel(uuid) from public;
--> statement-breakpoint
grant execute on function public.loyalty_claim(uuid, uuid), public.loyalty_claim_cancel(uuid) to anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_claims_list(uuid), public.loyalty_claim_accept(uuid, uuid, text, text),
  public.loyalty_claim_reject(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_claims_list(uuid), public.loyalty_claim_accept(uuid, uuid, text, text),
  public.loyalty_claim_reject(uuid) to authenticated;
