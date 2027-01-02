-- Promos on the loyalty card, and phone alerts for them.
alter table public.loyalty_programs add column push_public text;
--> statement-breakpoint
alter table public.loyalty_programs add column push_private text;
--> statement-breakpoint
create table public.loyalty_promos (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id),
  title text not null check (char_length(title) between 3 and 60),
  message text not null check (char_length(message) between 3 and 200),
  photo text check (char_length(photo) <= 400000),
  ends_on date not null,
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  removed_at timestamptz
);
--> statement-breakpoint
-- One row for each phone that allowed alerts.
create table public.loyalty_devices (
  endpoint text primary key,
  member_id uuid not null references public.loyalty_members(id),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create index loyalty_devices_member_idx on public.loyalty_devices (member_id);
--> statement-breakpoint
alter table public.loyalty_promos enable row level security;
--> statement-breakpoint
alter table public.loyalty_devices enable row level security;
--> statement-breakpoint
revoke all on public.loyalty_promos, public.loyalty_devices from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.loyalty_promos, public.loyalty_devices to service_role;
--> statement-breakpoint
create function public.loyalty_restaurant(_branch_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'loyalty', _branch_id);
  return (select restaurant_id from public.branches where id = _branch_id);
end $$;
--> statement-breakpoint
create function public.loyalty_save_promo(_branch_id uuid, _id uuid, _title text, _message text, _photo text, _ends_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  if exists (select 1 from public.loyalty_promos where id = _id) then return; end if;
  if char_length(btrim(coalesce(_title, ''))) not between 3 and 60
    or char_length(btrim(coalesce(_message, ''))) not between 3 and 200 then raise exception 'promo_text'; end if;
  if _photo is not null and (_photo not like 'data:image/jpeg;base64,%' or char_length(_photo) > 400000) then
    raise exception 'promo_photo';
  end if;
  if _ends_on is null or _ends_on < public.manila_today() then raise exception 'date_passed'; end if;
  insert into public.loyalty_promos (id, restaurant_id, title, message, photo, ends_on, created_by)
    values (_id, _restaurant, btrim(_title), btrim(_message), _photo, _ends_on, auth.uid());
end $$;
--> statement-breakpoint
create function public.loyalty_remove_promo(_branch_id uuid, _id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  update public.loyalty_promos set removed_at = now() where id = _id and restaurant_id = _restaurant;
  if not found then raise exception 'not_found'; end if;
end $$;
--> statement-breakpoint
create function public.loyalty_promo_admin(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  return jsonb_build_object(
    'hasKey', exists (select 1 from public.loyalty_programs where restaurant_id = _restaurant and push_public is not null),
    'programSaved', exists (select 1 from public.loyalty_programs where restaurant_id = _restaurant),
    'phones', (select count(*) from public.loyalty_devices d join public.loyalty_members m on m.id = d.member_id
      where m.restaurant_id = _restaurant and m.left_at is null),
    'promos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'message', p.message,
        'photo', p.photo, 'endsOn', p.ends_on, 'sent', p.sent_at is not null, 'active', p.ends_on >= public.manila_today())
        order by p.created_at desc), '[]')
      from (select * from public.loyalty_promos where restaurant_id = _restaurant and removed_at is null
        order by created_at desc limit 20) p));
end $$;
--> statement-breakpoint
create function public.loyalty_promos(_card uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'message', p.message, 'photo', p.photo,
      'endsOn', p.ends_on) order by p.created_at desc), '[]')
  from public.loyalty_members m join public.loyalty_promos p on p.restaurant_id = m.restaurant_id
  where m.card_token = _card and m.left_at is null and p.removed_at is null and p.ends_on >= public.manila_today()
$$;
--> statement-breakpoint
-- The keys that sign the alerts are made once, by the first manager to open the page.
create function public.loyalty_set_push_key(_branch_id uuid, _public text, _private text) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  if char_length(coalesce(_public, '')) <> 87 or char_length(coalesce(_private, '')) <> 43 then
    raise exception 'not_found';
  end if;
  update public.loyalty_programs set push_public = _public, push_private = _private
    where restaurant_id = _restaurant and push_public is null;
end $$;
--> statement-breakpoint
create function public.loyalty_push_key(_card uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.push_public from public.loyalty_members m join public.loyalty_programs p on p.restaurant_id = m.restaurant_id
  where m.card_token = _card and m.left_at is null
$$;
--> statement-breakpoint
create function public.loyalty_subscribe(_card uuid, _endpoint text, _p256dh text, _auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare _member uuid;
begin
  select id into _member from public.loyalty_members where card_token = _card and left_at is null for update;
  if _member is null then raise exception 'card_gone'; end if;
  -- Only the browsers' own alert services, so the server cannot be pointed anywhere else.
  if char_length(coalesce(_endpoint, '')) > 600 or coalesce(_endpoint, '') !~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
    or char_length(coalesce(_p256dh, '')) <> 87 or char_length(coalesce(_auth, '')) <> 22 then
    raise exception 'push_unsupported';
  end if;
  insert into public.loyalty_devices (endpoint, member_id, p256dh, auth) values (_endpoint, _member, _p256dh, _auth)
    on conflict (endpoint) do update set member_id = _member, p256dh = _p256dh, auth = _auth, created_at = now();
  delete from public.loyalty_devices where member_id = _member and endpoint not in
    (select endpoint from public.loyalty_devices where member_id = _member order by created_at desc, endpoint limit 5);
  update public.loyalty_members set promo_ok = true where id = _member;
end $$;
--> statement-breakpoint
create function public.loyalty_unsubscribe(_card uuid, _endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
declare _member uuid;
begin
  select id into _member from public.loyalty_members where card_token = _card and left_at is null;
  delete from public.loyalty_devices where member_id = _member and endpoint = _endpoint;
  update public.loyalty_members set promo_ok = false where id = _member
    and not exists (select 1 from public.loyalty_devices where member_id = _member);
end $$;
--> statement-breakpoint
-- A few phones at a time: the server may only make so many calls in one request.
create function public.loyalty_send_batch(_branch_id uuid, _promo_id uuid, _after text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id); _promo public.loyalty_promos; _program public.loyalty_programs;
begin
  select * into _promo from public.loyalty_promos where id = _promo_id and restaurant_id = _restaurant
    and removed_at is null and ends_on >= public.manila_today();
  if not found then raise exception 'not_found'; end if;
  if _promo.sent_at is not null then raise exception 'already_sent'; end if;
  select * into _program from public.loyalty_programs where restaurant_id = _restaurant;
  if _program.push_public is null then raise exception 'push_not_ready'; end if;
  return jsonb_build_object(
    'vapid', jsonb_build_object('publicKey', _program.push_public, 'privateKey', _program.push_private),
    'promo', jsonb_build_object('title', _promo.title, 'message', _promo.message),
    'targets', (select coalesce(jsonb_agg(to_jsonb(t) order by t.endpoint), '[]') from (
      select d.endpoint, d.p256dh, d.auth, m.card_token as card from public.loyalty_devices d
      join public.loyalty_members m on m.id = d.member_id
      where m.restaurant_id = _restaurant and m.left_at is null and d.endpoint > coalesce(_after, '')
      order by d.endpoint limit 10) t));
end $$;
--> statement-breakpoint
-- Forgets phones that no longer accept alerts, and marks the promo sent after the last batch.
create function public.loyalty_push_done(_branch_id uuid, _promo_id uuid, _gone text[], _finished boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  delete from public.loyalty_devices d using public.loyalty_members m
    where d.member_id = m.id and m.restaurant_id = _restaurant and d.endpoint = any(coalesce(_gone, '{}'));
  if _finished then
    update public.loyalty_promos set sent_at = now() where id = _promo_id and restaurant_id = _restaurant;
  end if;
end $$;
--> statement-breakpoint
-- A deleted card, or a card moved to a new phone, stops alerting the old one.
create function public.loyalty_drop_devices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.card_token is distinct from old.card_token then
    delete from public.loyalty_devices where member_id = new.id;
  end if;
  return new;
end $$;
--> statement-breakpoint
create trigger loyalty_members_devices after update on public.loyalty_members
  for each row execute function public.loyalty_drop_devices();
--> statement-breakpoint
revoke execute on function public.loyalty_restaurant(uuid), public.loyalty_drop_devices() from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_promos(uuid), public.loyalty_push_key(uuid),
  public.loyalty_subscribe(uuid, text, text, text), public.loyalty_unsubscribe(uuid, text) from public;
--> statement-breakpoint
grant execute on function public.loyalty_promos(uuid), public.loyalty_push_key(uuid),
  public.loyalty_subscribe(uuid, text, text, text), public.loyalty_unsubscribe(uuid, text) to anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_save_promo(uuid, uuid, text, text, text, date), public.loyalty_remove_promo(uuid, uuid),
  public.loyalty_promo_admin(uuid), public.loyalty_set_push_key(uuid, text, text),
  public.loyalty_send_batch(uuid, uuid, text), public.loyalty_push_done(uuid, uuid, text[], boolean) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_save_promo(uuid, uuid, text, text, text, date), public.loyalty_remove_promo(uuid, uuid),
  public.loyalty_promo_admin(uuid), public.loyalty_set_push_key(uuid, text, text),
  public.loyalty_send_batch(uuid, uuid, text), public.loyalty_push_done(uuid, uuid, text[], boolean) to authenticated;
