-- Staff time in and out on a shared device: a PIN for each person, and a photo at time in.
create table public.attendance_staff (
  employee_id uuid primary key references public.employee_profiles(id) on delete cascade,
  start_time time,
  pin_salt text,
  pin_hash text,
  failed int not null default 0,
  locked_until timestamptz
);
create table public.attendance_events (
  id uuid primary key,
  employee_id uuid not null references public.employee_profiles(id),
  branch_id uuid not null references public.branches(id),
  kind text not null check (kind in ('in', 'break_out', 'break_in', 'out')),
  at timestamptz not null default now(),
  photo text check (char_length(photo) <= 80000),
  recorded_by uuid not null,
  original_at timestamptz,
  edited_by uuid,
  edit_reason text,
  removed_at timestamptz
);
create index attendance_events_person_idx on public.attendance_events (employee_id, at);
create index attendance_events_branch_idx on public.attendance_events (branch_id, at);
alter table public.attendance_staff enable row level security;
alter table public.attendance_events enable row level security;
revoke all on public.attendance_staff, public.attendance_events from anon, authenticated, service_role;
grant select on public.attendance_staff, public.attendance_events to service_role;

insert into public.role_modules (role, module_id)
  select r::public.app_role, 'time-clock' from unnest(array['owner', 'manager', 'cashier']) r on conflict do nothing;
insert into public.role_permissions (role, permission)
select unnest(string_to_array(p.roles, ','))::public.app_role, p.permission from (values
  ('attendance.clock', 'owner,manager,cashier'),
  ('attendance.manage', 'owner,manager')
) as p(permission, roles) on conflict do nothing;

create function public.attendance_branch_staff(_branch_id uuid) returns table (employee_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name from public.employee_profiles p
  join public.user_branch_assignments a on a.user_id = p.id
  where a.branch_id = _branch_id and p.is_active order by p.full_name, p.id
$$;

-- 'out', 'in' or 'break'. Someone who forgot to time out can start again after 18 hours.
create function public.attendance_state(_employee_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when e.at < now() - interval '18 hours' or e.kind = 'out' then 'out'
    when e.kind = 'break_out' then 'break' else 'in' end
    from public.attendance_events e where e.employee_id = _employee_id and e.removed_at is null
    order by e.at desc limit 1), 'out')
$$;

create function public.clock_staff(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('attendance.clock', 'time-clock', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('employeeId', s.employee_id, 'name', s.name,
    'hasPin', a.pin_hash is not null, 'startTime', to_char(a.start_time, 'HH24:MI'),
    'state', public.attendance_state(s.employee_id)) order by s.name, s.employee_id), '[]')
    from public.attendance_branch_staff(_branch_id) s
    left join public.attendance_staff a on a.employee_id = s.employee_id);
end $$;

create function public.set_attendance_staff(_branch_id uuid, _employee_id uuid, _start text, _pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare _salt text := gen_random_uuid()::text;
begin
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _branch_id);
  if not exists (select 1 from public.attendance_branch_staff(_branch_id) where employee_id = _employee_id) then
    raise exception 'not_found';
  end if;
  if _pin is not null and _pin !~ '^[0-9]{4}$' then raise exception 'pin_format'; end if;
  insert into public.attendance_staff (employee_id) values (_employee_id) on conflict do nothing;
  update public.attendance_staff set start_time = nullif(_start, '')::time where employee_id = _employee_id;
  if _pin is not null then
    update public.attendance_staff set pin_salt = _salt,
      pin_hash = encode(sha256(convert_to(_salt || _pin, 'UTF8')), 'hex'), failed = 0, locked_until = null
      where employee_id = _employee_id;
  end if;
end $$;

-- A refusal is returned, not raised: raising would undo the count of wrong PINs.
create function public.clock_punch(_id uuid, _branch_id uuid, _employee_id uuid, _pin text, _kind text, _photo text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _staff public.attendance_staff; _state text;
begin
  perform public.require_purchase_permission('attendance.clock', 'time-clock', _branch_id);
  if not exists (select 1 from public.attendance_branch_staff(_branch_id) where employee_id = _employee_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select * into _staff from public.attendance_staff where employee_id = _employee_id for update;
  if _staff.pin_hash is null then return jsonb_build_object('ok', false, 'error', 'pin_missing'); end if;
  if _staff.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'pin_locked'); end if;
  if _staff.pin_hash is distinct from encode(sha256(convert_to(_staff.pin_salt || coalesce(_pin, ''), 'UTF8')), 'hex') then
    update public.attendance_staff set failed = case when failed >= 4 then 0 else failed + 1 end,
      locked_until = case when failed >= 4 then now() + interval '5 minutes' end where employee_id = _employee_id;
    return jsonb_build_object('ok', false, 'error', 'pin_wrong');
  end if;
  update public.attendance_staff set failed = 0, locked_until = null where employee_id = _employee_id;
  -- The same tap sent twice is recorded once.
  if exists (select 1 from public.attendance_events where id = _id and employee_id = _employee_id) then
    return jsonb_build_object('ok', true);
  end if;
  _state := public.attendance_state(_employee_id);
  if not coalesce((_state = 'out' and _kind = 'in') or (_state = 'in' and _kind in ('break_out', 'out'))
    or (_state = 'break' and _kind = 'break_in'), false) then
    return jsonb_build_object('ok', false, 'error', 'clock_state');
  end if;
  if _kind = 'in' and not coalesce(_photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and char_length(_photo) <= 80000, false) then
    return jsonb_build_object('ok', false, 'error', 'photo_required');
  end if;
  update public.attendance_events set photo = null where photo is not null and at < now() - interval '60 days';
  insert into public.attendance_events (id, employee_id, branch_id, kind, photo, recorded_by)
    values (_id, _employee_id, _branch_id, _kind, case when _kind = 'in' then _photo end, auth.uid());
  return jsonb_build_object('ok', true);
end $$;

-- Nobody but the owner changes their own hours.
create function public.require_attendance_edit(_branch_id uuid, _employee_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _branch_id);
  if _employee_id = auth.uid() and public.my_role() <> 'owner' then raise exception 'own_record'; end if;
end $$;

create function public.attendance_add(_id uuid, _branch_id uuid, _employee_id uuid, _kind text, _at timestamptz, _reason text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_attendance_edit(_branch_id, _employee_id);
  if not exists (select 1 from public.attendance_branch_staff(_branch_id) where employee_id = _employee_id) then
    raise exception 'not_found';
  end if;
  if _at is null or _at > now() + interval '5 minutes' then raise exception 'time_invalid'; end if;
  if exists (select 1 from public.attendance_events where id = _id and recorded_by = auth.uid()) then return; end if;
  insert into public.attendance_events (id, employee_id, branch_id, kind, at, recorded_by, edited_by, edit_reason)
    values (_id, _employee_id, _branch_id, _kind, _at, auth.uid(), auth.uid(), public.require_reason(_reason));
end $$;

create function public.attendance_fix(_id uuid, _at timestamptz, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _event public.attendance_events;
begin
  select * into _event from public.attendance_events where id = _id and removed_at is null for update;
  perform public.require_attendance_edit(_event.branch_id, _event.employee_id);
  if _at is null or _at > now() + interval '5 minutes' then raise exception 'time_invalid'; end if;
  update public.attendance_events set original_at = coalesce(original_at, at), at = _at, edited_by = auth.uid(),
    edit_reason = public.require_reason(_reason) where id = _id;
end $$;

create function public.attendance_remove(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _event public.attendance_events;
begin
  select * into _event from public.attendance_events where id = _id and removed_at is null for update;
  perform public.require_attendance_edit(_event.branch_id, _event.employee_id);
  update public.attendance_events set removed_at = now(), edited_by = auth.uid(),
    edit_reason = public.require_reason(_reason) where id = _id;
end $$;

-- Events from the first day to the day after the last, so that a shift ending past midnight keeps its time out.
create function public.attendance_report(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', s.employee_id, 'name', s.name,
      'startTime', to_char(a.start_time, 'HH24:MI'), 'hasPin', a.pin_hash is not null) order by s.name, s.employee_id), '[]')
      from public.attendance_branch_staff(_branch_id) s left join public.attendance_staff a on a.employee_id = s.employee_id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'employeeId', e.employee_id,
      'name', public.person_name(e.employee_id), 'kind', e.kind, 'at', e.at, 'hasPhoto', e.photo is not null,
      'editReason', e.edit_reason) order by e.at, e.id), '[]')
      from public.attendance_events e where e.branch_id = _branch_id and e.removed_at is null
        and (e.at at time zone 'Asia/Manila')::date between _from and _to + 1));
end $$;

create function public.attendance_photo(_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare _event public.attendance_events;
begin
  select * into _event from public.attendance_events where id = _id;
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _event.branch_id);
  return _event.photo;
end $$;

revoke execute on function public.clock_staff(uuid) from public, anon;
grant execute on function public.clock_staff(uuid) to authenticated;
revoke execute on function public.set_attendance_staff(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_attendance_staff(uuid, uuid, text, text) to authenticated;
revoke execute on function public.clock_punch(uuid, uuid, uuid, text, text, text) from public, anon;
grant execute on function public.clock_punch(uuid, uuid, uuid, text, text, text) to authenticated;
revoke execute on function public.attendance_add(uuid, uuid, uuid, text, timestamptz, text) from public, anon;
grant execute on function public.attendance_add(uuid, uuid, uuid, text, timestamptz, text) to authenticated;
revoke execute on function public.attendance_fix(uuid, timestamptz, text) from public, anon;
grant execute on function public.attendance_fix(uuid, timestamptz, text) to authenticated;
revoke execute on function public.attendance_remove(uuid, text) from public, anon;
grant execute on function public.attendance_remove(uuid, text) to authenticated;
revoke execute on function public.attendance_report(uuid, date, date) from public, anon;
grant execute on function public.attendance_report(uuid, date, date) to authenticated;
revoke execute on function public.attendance_photo(uuid) from public, anon;
grant execute on function public.attendance_photo(uuid) to authenticated;
revoke execute on function public.attendance_branch_staff(uuid) from public, anon, authenticated;
revoke execute on function public.attendance_state(uuid) from public, anon, authenticated;
revoke execute on function public.require_attendance_edit(uuid, uuid) from public, anon, authenticated;
