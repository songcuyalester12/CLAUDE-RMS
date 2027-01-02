-- The owner or manager counts the real money for a day and compares it with the system.
-- Every save is kept, so an earlier count can never be quietly replaced.
create table public.pos_day_checks (
  branch_id uuid not null references public.branches(id),
  day date not null,
  method text not null check (method in ('cash', 'gcash', 'maya', 'qrph', 'card')),
  expected numeric(12,2) not null
    constraint pos_day_checks_expected_is_number check (expected not in ('NaN', 'Infinity', '-Infinity')),
  actual numeric(12,2) not null check (actual >= 0)
    constraint pos_day_checks_actual_is_number check (actual not in ('NaN', 'Infinity', '-Infinity')),
  reason text,
  checked_by uuid not null references public.employee_profiles(id),
  saved_at timestamptz not null default now(),
  primary key (branch_id, day, saved_at, method)
);
--> statement-breakpoint
alter table public.pos_day_checks enable row level security;
--> statement-breakpoint
revoke all on public.pos_day_checks from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.pos_day_checks to service_role;
--> statement-breakpoint
-- What should be there. Refunds and cash taken out both come from the cash drawer.
create function public.pos_day_expected(_branch_id uuid, _date date)
returns table (method text, seq int, amount numeric)
language sql stable security definer set search_path = '' as $$
  select m.method, m.seq::int,
    coalesce((select sum(p.amount) from public.pos_payments p join public.pos_orders o on o.id = p.order_id
      where o.branch_id = _branch_id and (o.paid_at at time zone 'Asia/Manila')::date = _date and p.method = m.method), 0)
    - case when m.method = 'cash' then
        coalesce((select sum(c.refund_amount) from public.pos_cancellations c where c.branch_id = _branch_id
          and c.status = 'approved' and (c.reviewed_at at time zone 'Asia/Manila')::date = _date), 0)
        + coalesce((select sum(x.amount) from public.pos_cash_outs x join public.pos_shifts s on s.id = x.shift_id
          where s.branch_id = _branch_id and (x.created_at at time zone 'Asia/Manila')::date = _date), 0)
      else 0 end
  from unnest(array['cash', 'gcash', 'maya', 'qrph', 'card']) with ordinality m(method, seq)
$$;
--> statement-breakpoint
create function public.pos_day_check(_branch_id uuid, _date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _saved timestamptz;
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  select max(saved_at) into _saved from public.pos_day_checks where branch_id = _branch_id and day = _date;
  return jsonb_build_object(
    'lines', (select jsonb_agg(jsonb_build_object('method', e.method, 'expected', e.amount,
        'actual', c.actual, 'reason', c.reason) order by e.seq)
      from public.pos_day_expected(_branch_id, _date) e
      left join public.pos_day_checks c on c.branch_id = _branch_id and c.day = _date and c.saved_at = _saved
        and c.method = e.method),
    'checkedBy', (select public.person_name(checked_by) from public.pos_day_checks
      where branch_id = _branch_id and day = _date and saved_at = _saved limit 1),
    'checkedAt', _saved,
    'changed', exists (select 1 from public.pos_day_checks c join public.pos_day_expected(_branch_id, _date) e using (method)
      where c.branch_id = _branch_id and c.day = _date and c.saved_at = _saved and c.expected <> e.amount),
    -- The newest count of each of the last 31 checked days.
    'history', (select coalesce(jsonb_agg(jsonb_build_object('date', h.day, 'difference', h.difference,
          'by', public.person_name(h.checked_by), 'reasons', h.reasons,
          'changed', exists (select 1 from public.pos_day_checks c join public.pos_day_expected(_branch_id, h.day) e using (method)
            where c.branch_id = _branch_id and c.day = h.day and c.saved_at = h.saved_at and c.expected <> e.amount))
        order by h.day desc), '[]')
      from (select c.day, c.saved_at, c.checked_by, sum(c.actual - c.expected) as difference,
          coalesce(jsonb_agg(distinct c.reason) filter (where c.reason is not null), '[]') as reasons
        from public.pos_day_checks c
        where c.branch_id = _branch_id and c.saved_at = (select max(x.saved_at) from public.pos_day_checks x
          where x.branch_id = c.branch_id and x.day = c.day)
        group by c.day, c.saved_at, c.checked_by order by c.day desc limit 31) h));
end $$;
--> statement-breakpoint
create function public.save_pos_day_check(_branch_id uuid, _date date, _lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _date is null or _date > public.manila_today() then raise exception 'invalid_date'; end if;
  if (select count(*) from public.pos_day_expected(_branch_id, _date) e
      join jsonb_to_recordset(_lines) as l(method text, actual numeric) on l.method = e.method
      where l.actual >= 0 and l.actual not in ('NaN', 'Infinity') and l.actual = round(l.actual, 2)) <> 5
    or jsonb_array_length(_lines) <> 5 then
    raise exception 'invalid_input';
  end if;
  -- A sale made while the money was being counted must not be compared with the old total.
  if exists (select 1 from public.pos_day_expected(_branch_id, _date) e
      join jsonb_to_recordset(_lines) as l(method text, expected numeric) on l.method = e.method
      where l.expected is distinct from e.amount) then
    raise exception 'totals_changed';
  end if;
  if exists (select 1 from jsonb_to_recordset(_lines) as l(expected numeric, actual numeric, reason text)
      where l.actual <> l.expected and char_length(btrim(coalesce(l.reason, ''))) < 3) then
    raise exception 'reason_required';
  end if;
  insert into public.pos_day_checks (branch_id, day, method, expected, actual, reason, checked_by)
    select _branch_id, _date, l.method, l.expected, l.actual,
      case when l.actual <> l.expected then left(btrim(l.reason), 200) end, auth.uid()
    from jsonb_to_recordset(_lines) as l(method text, expected numeric, actual numeric, reason text);
  perform public.log_stock_action('updated', 'pos_day_check', _branch_id, _date::text, array[_branch_id], null,
    jsonb_build_object('reason', 'Daily cash check',
      'amount', (select sum(l.actual - l.expected) from jsonb_to_recordset(_lines) as l(expected numeric, actual numeric))));
end $$;
--> statement-breakpoint
revoke execute on function public.pos_day_expected(uuid, date) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.pos_day_check(uuid, date), public.save_pos_day_check(uuid, date, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_day_check(uuid, date), public.save_pos_day_check(uuid, date, jsonb) to authenticated;
