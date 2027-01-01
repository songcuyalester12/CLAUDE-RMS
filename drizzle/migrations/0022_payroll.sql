-- Weekly salary: an end time for each person, hourly rates, approvals, holidays and paid weeks.
alter table public.attendance_staff add column end_time time;

create table public.payroll_rates (
  employee_id uuid primary key references public.employee_profiles(id) on delete cascade,
  hourly_rate numeric(10,2) not null check (hourly_rate > 0),
  constraint payroll_rates_hourly_rate_is_number check (hourly_rate <> 'NaN')
);
create table public.payroll_settings (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  overtime_pct numeric(6,2) not null, regular_holiday_pct numeric(6,2) not null,
  special_day_pct numeric(6,2) not null, holiday_overtime_pct numeric(6,2) not null, night_pct numeric(6,2) not null,
  constraint payroll_settings_overtime_pct_is_number check (overtime_pct <> 'NaN'),
  constraint payroll_settings_regular_holiday_pct_is_number check (regular_holiday_pct <> 'NaN'),
  constraint payroll_settings_special_day_pct_is_number check (special_day_pct <> 'NaN'),
  constraint payroll_settings_holiday_overtime_pct_is_number check (holiday_overtime_pct <> 'NaN'),
  constraint payroll_settings_night_pct_is_number check (night_pct <> 'NaN')
);
create table public.payroll_holidays (
  branch_id uuid not null references public.branches(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('regular', 'special')),
  primary key (branch_id, day)
);
create table public.attendance_approvals (
  employee_id uuid not null references public.employee_profiles(id),
  branch_id uuid not null references public.branches(id),
  day date not null,
  early_out boolean not null,
  overtime boolean not null,
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  primary key (employee_id, branch_id, day)
);
create table public.payroll_payslips (
  id uuid primary key,
  employee_id uuid not null references public.employee_profiles(id),
  branch_id uuid not null references public.branches(id),
  week_start date not null,
  gross numeric(12,2) not null,
  additions numeric(12,2) not null,
  deductions jsonb not null,
  net numeric(12,2) not null,
  details jsonb not null,
  paid_by uuid not null,
  paid_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  constraint payroll_payslips_gross_is_number check (gross <> 'NaN'),
  constraint payroll_payslips_additions_is_number check (additions <> 'NaN'),
  constraint payroll_payslips_net_is_number check (net <> 'NaN')
);
create unique index payroll_payslips_once_idx on public.payroll_payslips (employee_id, branch_id, week_start)
  where voided_at is null;

alter table public.payroll_rates enable row level security;
alter table public.payroll_settings enable row level security;
alter table public.payroll_holidays enable row level security;
alter table public.attendance_approvals enable row level security;
alter table public.payroll_payslips enable row level security;
revoke all on public.payroll_rates, public.payroll_settings, public.payroll_holidays, public.attendance_approvals,
  public.payroll_payslips from anon, authenticated, service_role;
grant select on public.payroll_rates, public.payroll_settings, public.payroll_holidays, public.attendance_approvals,
  public.payroll_payslips to service_role;

insert into public.role_modules (role, module_id) values ('owner', 'payroll') on conflict do nothing;
insert into public.role_permissions (role, permission) values ('owner', 'payroll.manage') on conflict do nothing;

create function public.week_is_paid(_employee_id uuid, _branch_id uuid, _day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payroll_payslips p where p.employee_id = _employee_id
    and p.branch_id = _branch_id and p.voided_at is null and _day between p.week_start and p.week_start + 6)
$$;

-- Corrections carry a reason; taps and photo clean-up do not, and are never blocked.
create function public.guard_paid_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.edit_reason is not null and (public.week_is_paid(new.employee_id, new.branch_id, (new.at at time zone 'Asia/Manila')::date)
    or (tg_op = 'UPDATE' and public.week_is_paid(old.employee_id, old.branch_id, (old.at at time zone 'Asia/Manila')::date))) then
    raise exception 'week_paid';
  end if;
  return new;
end $$;
create trigger attendance_paid_guard before insert or update of at, removed_at, edit_reason on public.attendance_events
  for each row execute function public.guard_paid_attendance();

create function public.attendance_approve(_branch_id uuid, _employee_id uuid, _day date, _early_out boolean, _overtime boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_attendance_edit(_branch_id, _employee_id);
  if _day is null or _early_out is null or _overtime is null then raise exception 'not_found'; end if;
  if public.week_is_paid(_employee_id, _branch_id, _day) then raise exception 'week_paid'; end if;
  insert into public.attendance_approvals (employee_id, branch_id, day, early_out, overtime, approved_by)
    values (_employee_id, _branch_id, _day, _early_out, _overtime, auth.uid())
    on conflict (employee_id, branch_id, day) do update set early_out = excluded.early_out,
      overtime = excluded.overtime, approved_by = excluded.approved_by, approved_at = now();
end $$;

drop function public.set_attendance_staff(uuid, uuid, text, text);
create function public.set_attendance_staff(_branch_id uuid, _employee_id uuid, _start text, _end text, _pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare _salt text := gen_random_uuid()::text;
begin
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _branch_id);
  if not exists (select 1 from public.attendance_branch_staff(_branch_id) where employee_id = _employee_id) then
    raise exception 'not_found';
  end if;
  if _pin is not null and _pin !~ '^[0-9]{4}$' then raise exception 'pin_format'; end if;
  insert into public.attendance_staff (employee_id) values (_employee_id) on conflict do nothing;
  update public.attendance_staff set start_time = nullif(_start, '')::time, end_time = nullif(_end, '')::time
    where employee_id = _employee_id;
  if _pin is not null then
    update public.attendance_staff set pin_salt = _salt,
      pin_hash = encode(sha256(convert_to(_salt || _pin, 'UTF8')), 'hex'), failed = 0, locked_until = null
      where employee_id = _employee_id;
  end if;
end $$;

create or replace function public.attendance_report(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('attendance.manage', 'time-clock', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', s.employee_id, 'name', s.name,
      'startTime', to_char(a.start_time, 'HH24:MI'), 'endTime', to_char(a.end_time, 'HH24:MI'),
      'hasPin', a.pin_hash is not null) order by s.name, s.employee_id), '[]')
      from public.attendance_branch_staff(_branch_id) s left join public.attendance_staff a on a.employee_id = s.employee_id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'employeeId', e.employee_id,
      'name', public.person_name(e.employee_id), 'kind', e.kind, 'at', e.at, 'hasPhoto', e.photo is not null,
      'editReason', e.edit_reason) order by e.at, e.id), '[]')
      from public.attendance_events e where e.branch_id = _branch_id and e.removed_at is null
        and (e.at at time zone 'Asia/Manila')::date between _from and _to + 1),
    'approvals', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', p.employee_id, 'day', p.day,
      'earlyOut', p.early_out, 'overtime', p.overtime)), '[]')
      from public.attendance_approvals p where p.branch_id = _branch_id and p.day between _from and _to));
end $$;

create function public.payroll_week(_branch_id uuid, _week_start date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('payroll.manage', 'payroll', _branch_id);
  if _week_start is null or extract(isodow from _week_start) <> 1 then raise exception 'week_start'; end if;
  return jsonb_build_object(
    -- Also anyone who worked that week and has since left.
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', s.id, 'name', public.person_name(s.id),
      'startTime', to_char(a.start_time, 'HH24:MI'), 'endTime', to_char(a.end_time, 'HH24:MI'), 'rate', r.hourly_rate)
      order by public.person_name(s.id), s.id), '[]')
      from (select employee_id as id from public.attendance_branch_staff(_branch_id)
        union select e.employee_id from public.attendance_events e where e.branch_id = _branch_id and e.removed_at is null
          and (e.at at time zone 'Asia/Manila')::date between _week_start and _week_start + 6) s
      left join public.attendance_staff a on a.employee_id = s.id
      left join public.payroll_rates r on r.employee_id = s.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'employeeId', e.employee_id,
      'name', public.person_name(e.employee_id), 'kind', e.kind, 'at', e.at, 'hasPhoto', false,
      'editReason', e.edit_reason) order by e.at, e.id), '[]')
      from public.attendance_events e where e.branch_id = _branch_id and e.removed_at is null
        and (e.at at time zone 'Asia/Manila')::date between _week_start and _week_start + 7),
    'approvals', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', p.employee_id, 'day', p.day,
      'earlyOut', p.early_out, 'overtime', p.overtime)), '[]')
      from public.attendance_approvals p where p.branch_id = _branch_id and p.day between _week_start and _week_start + 6),
    'holidays', (select coalesce(jsonb_agg(jsonb_build_object('day', h.day, 'kind', h.kind) order by h.day), '[]')
      from public.payroll_holidays h where h.branch_id = _branch_id and h.day between _week_start and _week_start + 6),
    'settings', coalesce((select jsonb_build_object('overtimePct', c.overtime_pct, 'regularHolidayPct', c.regular_holiday_pct,
        'specialDayPct', c.special_day_pct, 'holidayOvertimePct', c.holiday_overtime_pct, 'nightPct', c.night_pct)
        from public.payroll_settings c where c.branch_id = _branch_id),
      '{"overtimePct": 125, "regularHolidayPct": 200, "specialDayPct": 130, "holidayOvertimePct": 130, "nightPct": 10}'),
    'payslips', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'employeeId', p.employee_id,
      'gross', p.gross, 'additions', p.additions, 'deductions', p.deductions, 'net', p.net, 'details', p.details,
      'paidAt', p.paid_at)), '[]')
      from public.payroll_payslips p where p.branch_id = _branch_id and p.week_start = _week_start and p.voided_at is null));
end $$;

create function public.set_pay_rate(_branch_id uuid, _employee_id uuid, _rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('payroll.manage', 'payroll', _branch_id);
  if not exists (select 1 from public.attendance_branch_staff(_branch_id) where employee_id = _employee_id) then
    raise exception 'not_found';
  end if;
  if _rate is null or not _rate between 0.01 and 100000 then raise exception 'amount_invalid'; end if;
  insert into public.payroll_rates (employee_id, hourly_rate) values (_employee_id, _rate)
    on conflict (employee_id) do update set hourly_rate = excluded.hourly_rate;
end $$;

create function public.set_pay_settings(_branch_id uuid, _overtime numeric, _regular numeric, _special numeric,
  _holiday_overtime numeric, _night numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('payroll.manage', 'payroll', _branch_id);
  if not coalesce(_overtime between 100 and 500 and _regular between 100 and 500 and _special between 100 and 500
    and _holiday_overtime between 100 and 500 and _night between 0 and 100, false) then
    raise exception 'amount_invalid';
  end if;
  insert into public.payroll_settings values (_branch_id, _overtime, _regular, _special, _holiday_overtime, _night)
    on conflict (branch_id) do update set overtime_pct = excluded.overtime_pct,
      regular_holiday_pct = excluded.regular_holiday_pct, special_day_pct = excluded.special_day_pct,
      holiday_overtime_pct = excluded.holiday_overtime_pct, night_pct = excluded.night_pct;
end $$;

create function public.set_pay_holiday(_branch_id uuid, _day date, _kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('payroll.manage', 'payroll', _branch_id);
  if _day is null then raise exception 'not_found'; end if;
  if _kind is null then
    delete from public.payroll_holidays where branch_id = _branch_id and day = _day;
  else
    insert into public.payroll_holidays (branch_id, day, kind) values (_branch_id, _day, _kind)
      on conflict (branch_id, day) do update set kind = excluded.kind;
  end if;
end $$;

create function public.pay_week(_id uuid, _branch_id uuid, _employee_id uuid, _week_start date, _gross numeric,
  _additions numeric, _deductions jsonb, _details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _taken numeric; _bad boolean;
begin
  perform public.require_purchase_permission('payroll.manage', 'payroll', _branch_id);
  if _week_start is null or extract(isodow from _week_start) <> 1 then raise exception 'week_start'; end if;
  if _week_start + 6 > public.manila_today() then raise exception 'week_not_over'; end if;
  if exists (select 1 from public.payroll_payslips where id = _id) then return; end if;
  select coalesce(sum(d.value::numeric), 0),
    coalesce(bool_or(d.key not in ('cashAdvance', 'sss', 'philhealth', 'pagibig', 'other')
      or not d.value::numeric between 0 and 10000000), false)
    into _taken, _bad from jsonb_each_text(_deductions) d;
  if _bad or not coalesce(_gross between 0 and 10000000 and _additions between 0 and 10000000, false) then
    raise exception 'amount_invalid';
  end if;
  if _gross + _additions - _taken < 0 then raise exception 'net_negative'; end if;
  if public.week_is_paid(_employee_id, _branch_id, _week_start) then raise exception 'week_paid'; end if;
  insert into public.payroll_payslips (id, employee_id, branch_id, week_start, gross, additions, deductions, net, details, paid_by)
    values (_id, _employee_id, _branch_id, _week_start, _gross, _additions, _deductions,
      _gross + _additions - _taken, _details, auth.uid());
end $$;

create function public.void_payslip(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _slip public.payroll_payslips;
begin
  select * into _slip from public.payroll_payslips where id = _id and voided_at is null for update;
  perform public.require_purchase_permission('payroll.manage', 'payroll', _slip.branch_id);
  update public.payroll_payslips set voided_at = now(), voided_by = auth.uid(),
    void_reason = public.require_reason(_reason) where id = _id;
end $$;

revoke execute on function public.attendance_approve(uuid, uuid, date, boolean, boolean) from public, anon;
grant execute on function public.attendance_approve(uuid, uuid, date, boolean, boolean) to authenticated;
revoke execute on function public.set_attendance_staff(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.set_attendance_staff(uuid, uuid, text, text, text) to authenticated;
revoke execute on function public.payroll_week(uuid, date) from public, anon;
grant execute on function public.payroll_week(uuid, date) to authenticated;
revoke execute on function public.set_pay_rate(uuid, uuid, numeric) from public, anon;
grant execute on function public.set_pay_rate(uuid, uuid, numeric) to authenticated;
revoke execute on function public.set_pay_settings(uuid, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.set_pay_settings(uuid, numeric, numeric, numeric, numeric, numeric) to authenticated;
revoke execute on function public.set_pay_holiday(uuid, date, text) from public, anon;
grant execute on function public.set_pay_holiday(uuid, date, text) to authenticated;
revoke execute on function public.pay_week(uuid, uuid, uuid, date, numeric, numeric, jsonb, jsonb) from public, anon;
grant execute on function public.pay_week(uuid, uuid, uuid, date, numeric, numeric, jsonb, jsonb) to authenticated;
revoke execute on function public.void_payslip(uuid, text) from public, anon;
grant execute on function public.void_payslip(uuid, text) to authenticated;
revoke execute on function public.week_is_paid(uuid, uuid, date) from public, anon, authenticated;
revoke execute on function public.guard_paid_attendance() from public, anon, authenticated;
