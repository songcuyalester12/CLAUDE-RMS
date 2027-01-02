-- Customers open their card again with their mobile number and a 4-digit PIN.
alter table public.loyalty_members add column pin_hash text, add column pin_tries int not null default 0,
  add column pin_locked_until timestamptz;
--> statement-breakpoint
create function public.loyalty_pin_hash(_member_id uuid, _pin text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(_pin, '') !~ '^[0-9]{4}$' then raise exception 'pin_invalid'; end if;
  if _pin in ('1234', '4321') or _pin ~ '^(.)\1{3}$' then raise exception 'pin_weak'; end if;
  return encode(sha256(convert_to(_member_id::text || ':' || _pin, 'UTF8')), 'hex');
end $$;
--> statement-breakpoint
drop function public.loyalty_join(uuid, uuid, text, text, boolean, boolean);
--> statement-breakpoint
-- The PIN may be left out, so that a phone with the older page can still join.
create function public.loyalty_join(_token uuid, _card uuid, _name text, _mobile text, _consent boolean, _promo boolean, _pin text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare _program public.loyalty_programs; _number text := public.loyalty_mobile(_mobile); _id uuid := gen_random_uuid();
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
  insert into public.loyalty_members (id, restaurant_id, name, mobile, card_token, promo_ok, pin_hash)
    values (_id, _program.restaurant_id, btrim(_name), _number, _card, coalesce(_promo, false),
      case when _pin is not null then public.loyalty_pin_hash(_id, _pin) end);
end $$;
--> statement-breakpoint
create or replace function public.loyalty_card(_card uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _member public.loyalty_members;
begin
  select * into _member from public.loyalty_members where card_token = _card and left_at is null;
  if not found then raise exception 'card_gone'; end if;
  return public.loyalty_view(_member.id) || jsonb_build_object('hasPin', _member.pin_hash is not null);
end $$;
--> statement-breakpoint
-- Answers instead of raising an error, because an error would undo the count of wrong tries.
create function public.loyalty_login(_token uuid, _mobile text, _pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _program public.loyalty_programs; _member public.loyalty_members; _tries int;
begin
  select * into _program from public.loyalty_programs where join_token = _token;
  if not found then raise exception 'loyalty_off'; end if;
  select * into _member from public.loyalty_members where restaurant_id = _program.restaurant_id
    and mobile = public.loyalty_mobile(_mobile) and left_at is null for update;
  if not found or _member.pin_hash is null then return jsonb_build_object('error', 'pin_wrong'); end if;
  if _member.pin_tries >= 15 then return jsonb_build_object('error', 'pin_blocked'); end if;
  if _member.pin_locked_until > now() then return jsonb_build_object('error', 'pin_locked'); end if;
  if _member.pin_hash = encode(sha256(convert_to(_member.id::text || ':' || coalesce(_pin, ''), 'UTF8')), 'hex') then
    update public.loyalty_members set pin_tries = 0, pin_locked_until = null where id = _member.id;
    return jsonb_build_object('card', _member.card_token);
  end if;
  _tries := _member.pin_tries + 1;
  update public.loyalty_members set pin_tries = _tries,
    pin_locked_until = case when _tries % 5 = 0 then now() + interval '15 minutes' end where id = _member.id;
  return jsonb_build_object('error', case when _tries % 5 = 0 then 'pin_locked' else 'pin_wrong' end);
end $$;
--> statement-breakpoint
-- Whoever has the card open may create or change its PIN.
create function public.loyalty_set_pin(_card uuid, _pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  select id into _id from public.loyalty_members where card_token = _card and left_at is null for update;
  if _id is null then raise exception 'card_gone'; end if;
  update public.loyalty_members set pin_hash = public.loyalty_pin_hash(_id, _pin), pin_tries = 0, pin_locked_until = null
    where id = _id;
end $$;
--> statement-breakpoint
-- A new card QR from the counter also removes the old PIN.
create or replace function public.loyalty_reissue(_branch_id uuid, _member_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _token uuid := gen_random_uuid();
begin
  perform public.loyalty_member_of(_branch_id, _member_id);
  update public.loyalty_members set card_token = _token, pin_hash = null, pin_tries = 0, pin_locked_until = null
    where id = _member_id;
  return _token;
end $$;
--> statement-breakpoint
revoke execute on function public.loyalty_pin_hash(uuid, text) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_join(uuid, uuid, text, text, boolean, boolean, text),
  public.loyalty_login(uuid, text, text), public.loyalty_set_pin(uuid, text) from public;
--> statement-breakpoint
grant execute on function public.loyalty_join(uuid, uuid, text, text, boolean, boolean, text),
  public.loyalty_login(uuid, text, text), public.loyalty_set_pin(uuid, text) to anon, authenticated;
