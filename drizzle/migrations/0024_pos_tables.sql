-- Tables with names, advance bookings, and a table that stays busy until the customer leaves.
create table public.pos_tables (
  id uuid primary key,
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  position serial,
  removed_at timestamptz
);
--> statement-breakpoint
create unique index pos_tables_name on public.pos_tables (branch_id, lower(name)) where removed_at is null;
--> statement-breakpoint
create table public.pos_reservations (
  id uuid primary key,
  table_id uuid not null references public.pos_tables(id),
  name text not null check (char_length(name) between 1 and 60),
  phone text check (char_length(phone) <= 30),
  guests int not null check (guests between 1 and 200),
  at timestamptz not null,
  note text check (char_length(note) <= 200),
  status text not null default 'booked' check (status in ('booked', 'arrived', 'cancelled')),
  left_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.pos_tables enable row level security;
--> statement-breakpoint
alter table public.pos_reservations enable row level security;
--> statement-breakpoint
revoke all on public.pos_tables, public.pos_reservations from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.pos_tables, public.pos_reservations to service_role;
--> statement-breakpoint
alter table public.pos_orders add column left_at timestamptz;
--> statement-breakpoint
-- Everyone who had already paid is taken to have gone.
update public.pos_orders set left_at = now() where status = 'paid';
--> statement-breakpoint
-- The numbered tables already set up keep their numbers as names.
insert into public.pos_tables (id, branch_id, name)
  select gen_random_uuid(), s.branch_id, n::text from public.pos_settings s, generate_series(1, s.table_count) n;
--> statement-breakpoint
-- Someone is at the table: an unpaid order with dishes, a paid one not yet gone, or a booking that arrived.
create function public.pos_table_seated(_branch_id uuid, _name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pos_orders o where o.branch_id = _branch_id and o.order_type = 'dine_in'
      and o.table_no = _name and (o.status = 'paid' and o.left_at is null
        or o.status = 'open' and exists (select 1 from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null)))
    or exists (select 1 from public.pos_reservations r join public.pos_tables t on t.id = r.table_id
      where t.branch_id = _branch_id and t.name = _name and t.removed_at is null and r.status = 'arrived' and r.left_at is null)
$$;
--> statement-breakpoint
-- A booking holds its table from two hours before, and for the rest of the evening if nobody cancels it.
create function public.pos_booking_held(_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select now() >= _at - interval '2 hours' and now() < _at + interval '12 hours'
$$;
--> statement-breakpoint
create function public.guard_reserved_table() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.order_type = 'dine_in' and (tg_op = 'INSERT' or new.table_no is distinct from old.table_no)
    and exists (select 1 from public.pos_reservations r join public.pos_tables t on t.id = r.table_id
      where t.branch_id = new.branch_id and t.name = new.table_no and t.removed_at is null
        and r.status = 'booked' and public.pos_booking_held(r.at))
    -- People already at the table may still order, or split their bill.
    and not public.pos_table_seated(new.branch_id, new.table_no) then
    raise exception 'table_reserved';
  end if;
  return new;
end $$;
--> statement-breakpoint
create trigger pos_orders_reserved before insert or update of table_no on public.pos_orders
  for each row execute function public.guard_reserved_table();
--> statement-breakpoint
create or replace function public.pos_setup(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return jsonb_build_object(
    'tableCount', (select count(*) from public.pos_tables where branch_id = _branch_id and removed_at is null),
    -- Only a manager may see the customers' ordering link.
    'qrToken', case when public.can_do('pos.manage') then (select qr_token from public.pos_settings where branch_id = _branch_id) end);
end $$;
--> statement-breakpoint
drop function public.set_pos_table_count(uuid, int);
--> statement-breakpoint
create function public.pos_floor(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return jsonb_build_object(
    'tables', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
        'seated', public.pos_table_seated(_branch_id, t.name),
        'booking', (select jsonb_build_object('id', r.id, 'name', r.name, 'phone', r.phone, 'guests', r.guests,
            'at', r.at, 'note', r.note, 'held', public.pos_booking_held(r.at))
          from public.pos_reservations r where r.table_id = t.id and r.status = 'booked'
            and r.at > now() - interval '12 hours' order by r.at limit 1)) order by t.position), '[]')
      from public.pos_tables t where t.branch_id = _branch_id and t.removed_at is null),
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tableName', t.name, 'name', r.name,
        'phone', r.phone, 'guests', r.guests, 'at', r.at, 'note', r.note) order by r.at), '[]')
      from public.pos_reservations r join public.pos_tables t on t.id = r.table_id
      where t.branch_id = _branch_id and r.status = 'booked' and r.at > now() - interval '12 hours'));
end $$;
--> statement-breakpoint
create function public.pos_table_name(_branch_id uuid, _id uuid, _name text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare _clean text := btrim(coalesce(_name, ''));
begin
  if char_length(_clean) not between 1 and 20 then raise exception 'table_name'; end if;
  if exists (select 1 from public.pos_tables where branch_id = _branch_id and removed_at is null
    and lower(name) = lower(_clean) and id <> _id) then raise exception 'table_name_taken'; end if;
  return _clean;
end $$;
--> statement-breakpoint
create function public.add_pos_table(_branch_id uuid, _id uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if exists (select 1 from public.pos_tables where id = _id) then return; end if;
  if (select count(*) from public.pos_tables where branch_id = _branch_id and removed_at is null) >= 100 then
    raise exception 'table_range';
  end if;
  insert into public.pos_tables (id, branch_id, name)
    values (_id, _branch_id, public.pos_table_name(_branch_id, _id, _name));
end $$;
--> statement-breakpoint
create function public.rename_pos_table(_id uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
declare _table public.pos_tables; _new text;
begin
  select * into _table from public.pos_tables where id = _id and removed_at is null for update;
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _table.branch_id);
  _new := public.pos_table_name(_table.branch_id, _id, _name);
  update public.pos_tables set name = _new where id = _id;
  -- Whoever is sitting there moves with the name.
  update public.pos_orders set table_no = _new where branch_id = _table.branch_id and table_no = _table.name
    and (status = 'open' or status = 'paid' and left_at is null);
end $$;
--> statement-breakpoint
create function public.remove_pos_table(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _table public.pos_tables;
begin
  select * into _table from public.pos_tables where id = _id and removed_at is null for update;
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _table.branch_id);
  if public.pos_table_seated(_table.branch_id, _table.name) or exists (select 1 from public.pos_reservations
    where table_id = _id and status = 'booked' and at > now() - interval '12 hours') then
    raise exception 'table_in_use';
  end if;
  update public.pos_tables set removed_at = now() where id = _id;
end $$;
--> statement-breakpoint
create function public.book_pos_table(_id uuid, _table_id uuid, _name text, _phone text, _guests int, _at timestamptz, _note text)
returns void language plpgsql security definer set search_path = '' as $$
declare _table public.pos_tables;
begin
  -- Locked so that two people cannot book the same hour.
  select * into _table from public.pos_tables where id = _table_id and removed_at is null for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _table.branch_id);
  if exists (select 1 from public.pos_reservations where id = _id) then return; end if;
  if coalesce(btrim(_name), '') = '' then raise exception 'customer_required'; end if;
  if _guests is null or _guests not between 1 and 200 then raise exception 'guest_count'; end if;
  if _at is null or _at < now() - interval '15 minutes' or _at > now() + interval '1 year' then raise exception 'booking_past'; end if;
  if exists (select 1 from public.pos_reservations where table_id = _table_id and status = 'booked'
    and at > _at - interval '2 hours' and at < _at + interval '2 hours') then raise exception 'table_booked'; end if;
  insert into public.pos_reservations (id, table_id, name, phone, guests, at, note, created_by)
    values (_id, _table_id, left(btrim(_name), 60), nullif(left(btrim(_phone), 30), ''), _guests, _at,
      nullif(left(btrim(_note), 200), ''), auth.uid());
end $$;
--> statement-breakpoint
create function public.cancel_pos_booking(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _branch uuid;
begin
  select t.branch_id into _branch from public.pos_reservations r join public.pos_tables t on t.id = r.table_id where r.id = _id;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch);
  update public.pos_reservations set status = 'cancelled' where id = _id and status = 'booked';
  if not found then raise exception 'already_reviewed'; end if;
end $$;
--> statement-breakpoint
create function public.seat_pos_booking(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _table public.pos_tables;
begin
  select t.* into _table from public.pos_reservations r join public.pos_tables t on t.id = r.table_id
    where r.id = _id for update of t;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _table.branch_id);
  if public.pos_table_seated(_table.branch_id, _table.name) then raise exception 'table_busy'; end if;
  update public.pos_reservations set status = 'arrived' where id = _id and status = 'booked';
  if not found then raise exception 'already_reviewed'; end if;
end $$;
--> statement-breakpoint
create function public.pos_customer_left(_branch_id uuid, _table text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  if exists (select 1 from public.pos_orders o where o.branch_id = _branch_id and o.order_type = 'dine_in'
    and o.table_no = _table and o.status = 'open'
    and exists (select 1 from public.pos_order_lines l where l.order_id = o.id and l.cancelled_at is null)) then
    raise exception 'table_unpaid';
  end if;
  update public.pos_orders set left_at = now() where branch_id = _branch_id and order_type = 'dine_in'
    and table_no = _table and status = 'paid' and left_at is null;
  update public.pos_reservations r set left_at = now() from public.pos_tables t
    where t.id = r.table_id and t.branch_id = _branch_id and t.name = _table and r.status = 'arrived' and r.left_at is null;
end $$;
--> statement-breakpoint
revoke execute on function public.pos_table_seated(uuid, text) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_booking_held(timestamptz) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.guard_reserved_table() from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_table_name(uuid, uuid, text) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_floor(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_floor(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.add_pos_table(uuid, uuid, text) from public, anon;
--> statement-breakpoint
grant execute on function public.add_pos_table(uuid, uuid, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.rename_pos_table(uuid, text) from public, anon;
--> statement-breakpoint
grant execute on function public.rename_pos_table(uuid, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.remove_pos_table(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.remove_pos_table(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.book_pos_table(uuid, uuid, text, text, int, timestamptz, text) from public, anon;
--> statement-breakpoint
grant execute on function public.book_pos_table(uuid, uuid, text, text, int, timestamptz, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.cancel_pos_booking(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.cancel_pos_booking(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.seat_pos_booking(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.seat_pos_booking(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.pos_customer_left(uuid, text) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_customer_left(uuid, text) to authenticated;
