-- Shifts: one cash drawer per branch, counted when a cashier hands it over.
create table public.pos_shifts (
  id uuid primary key,
  branch_id uuid not null references public.branches(id),
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  opening_cash numeric(12,2) not null check (opening_cash >= 0),
  closed_by uuid,
  closed_at timestamptz,
  expected_cash numeric(12,2),
  counted_cash numeric(12,2) check (counted_cash >= 0),
  note text
);
create unique index pos_shifts_one_open on public.pos_shifts (branch_id) where closed_at is null;
create table public.pos_cash_outs (
  id uuid primary key,
  shift_id uuid not null references public.pos_shifts(id),
  amount numeric(12,2) not null check (amount > 0),
  reason text not null,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index pos_cash_outs_shift_idx on public.pos_cash_outs (shift_id);
alter table public.pos_payments add column shift_id uuid references public.pos_shifts(id);
create index pos_payments_shift_idx on public.pos_payments (shift_id);
alter table public.pos_cancellations add column shift_id uuid references public.pos_shifts(id);
alter table public.pos_shifts enable row level security;
alter table public.pos_cash_outs enable row level security;
revoke all on public.pos_shifts, public.pos_cash_outs from anon, authenticated, service_role;
grant select on public.pos_shifts, public.pos_cash_outs to service_role;
alter table public.pos_shifts add constraint pos_shifts_opening_cash_is_number check (opening_cash not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_shifts add constraint pos_shifts_expected_cash_is_number check (expected_cash not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_shifts add constraint pos_shifts_counted_cash_is_number check (counted_cash not in ('NaN', 'Infinity', '-Infinity'));
alter table public.pos_cash_outs add constraint pos_cash_outs_amount_is_number check (amount not in ('NaN', 'Infinity', '-Infinity'));

-- Money can only move through an open shift: every payment and refund is counted in one.
create function public.pos_open_shift_id(_branch_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  select id into _id from public.pos_shifts where branch_id = _branch_id and closed_at is null for share;
  if _id is null then raise exception 'shift_required'; end if;
  return _id;
end $$;

create function public.pos_payment_in_shift() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.shift_id := public.pos_open_shift_id(new.branch_id);
  return new;
end $$;
create trigger pos_payments_shift before insert on public.pos_payments for each row execute function public.pos_payment_in_shift();

create function public.pos_refund_in_shift() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status = 'pending' and new.refund_amount > 0 then
    new.shift_id := public.pos_open_shift_id(new.branch_id);
  end if;
  return new;
end $$;
create trigger pos_cancellations_shift before update on public.pos_cancellations for each row execute function public.pos_refund_in_shift();

create function public.pos_money(_amount numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if _amount is null or _amount in ('NaN', 'Infinity', '-Infinity') or _amount < 0 or _amount <> round(_amount, 2)
    or _amount >= 10000000000 then raise exception 'amount_required'; end if;
  return _amount;
end $$;

create function public.pos_shift_summary(_shift_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'openedBy', public.person_name(s.opened_by), 'openedAt', s.opened_at,
    'closedBy', public.person_name(s.closed_by), 'closedAt', s.closed_at, 'openingCash', s.opening_cash,
    'cashSales', m.sales, 'refunds', m.refunds, 'cashOut', m.outs,
    'expected', coalesce(s.expected_cash, s.opening_cash + m.sales - m.refunds - m.outs),
    'counted', s.counted_cash, 'difference', s.counted_cash - s.expected_cash, 'note', s.note,
    'outs', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'amount', o.amount, 'reason', o.reason,
      'at', o.created_at) order by o.created_at), '[]') from public.pos_cash_outs o where o.shift_id = s.id))
  from public.pos_shifts s, lateral (select
    (select coalesce(sum(amount), 0) from public.pos_payments where shift_id = s.id and method = 'cash') as sales,
    (select coalesce(sum(refund_amount), 0) from public.pos_cancellations where shift_id = s.id) as refunds,
    (select coalesce(sum(amount), 0) from public.pos_cash_outs where shift_id = s.id) as outs) m
  where s.id = _shift_id
$$;

create function public.get_pos_shift(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  return (select public.pos_shift_summary(id) from public.pos_shifts where branch_id = _branch_id and closed_at is null);
end $$;

create function public.open_pos_shift(_id uuid, _branch_id uuid, _opening numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _branch_id);
  -- The same tap sent twice opens one shift.
  if exists (select 1 from public.pos_shifts where id = _id and opened_by = auth.uid()) then return; end if;
  if exists (select 1 from public.pos_shifts where branch_id = _branch_id and closed_at is null) then
    raise exception 'shift_open';
  end if;
  insert into public.pos_shifts (id, branch_id, opened_by, opening_cash)
    values (_id, _branch_id, auth.uid(), public.pos_money(_opening));
end $$;

create function public.add_pos_cash_out(_id uuid, _shift_id uuid, _amount numeric, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _shift public.pos_shifts;
begin
  select * into _shift from public.pos_shifts where id = _shift_id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _shift.branch_id);
  if exists (select 1 from public.pos_cash_outs where id = _id and created_by = auth.uid()) then return; end if;
  if _shift.closed_at is not null then raise exception 'shift_closed'; end if;
  if public.pos_money(_amount) = 0 then raise exception 'amount_required'; end if;
  if _amount > (public.pos_shift_summary(_shift_id) ->> 'expected')::numeric then raise exception 'cash_out_too_big'; end if;
  insert into public.pos_cash_outs (id, shift_id, amount, reason, created_by)
    values (_id, _shift_id, _amount, public.require_reason(_reason), auth.uid());
end $$;

create function public.close_pos_shift(_id uuid, _counted numeric, _seen_expected numeric, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _shift public.pos_shifts; _expected numeric;
begin
  select * into _shift from public.pos_shifts where id = _id for update;
  perform public.require_purchase_permission('pos.pay', 'point-of-sale', _shift.branch_id);
  if _shift.closed_at is not null then
    if _shift.closed_by = auth.uid() then return; end if;
    raise exception 'shift_closed';
  end if;
  _expected := (public.pos_shift_summary(_id) ->> 'expected')::numeric;
  -- A payment may have come in while the drawer was being counted.
  if _seen_expected is distinct from _expected then raise exception 'shift_changed'; end if;
  if public.pos_money(_counted) <> _expected then perform public.require_reason(_note); end if;
  update public.pos_shifts set closed_by = auth.uid(), closed_at = now(), expected_cash = _expected,
    counted_cash = _counted, note = nullif(btrim(_note), '') where id = _id;
end $$;

create function public.pos_daily_report(_branch_id uuid, _date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return (
    with paid as (
      select id, total, discount, service_charge from public.pos_orders
      where branch_id = _branch_id and (paid_at at time zone 'Asia/Manila')::date = _date
    ), money as (select p.method, p.amount from public.pos_payments p join paid o on o.id = p.order_id),
    cancels as (
      select c.*, o.reference from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id
      where c.branch_id = _branch_id and c.status = 'approved' and (c.reviewed_at at time zone 'Asia/Manila')::date = _date
    ), outs as (
      select o.* from public.pos_cash_outs o join public.pos_shifts s on s.id = o.shift_id
      where s.branch_id = _branch_id and (o.created_at at time zone 'Asia/Manila')::date = _date
    )
    select jsonb_build_object(
      'orders', (select count(*) from paid),
      'sales', (select coalesce(sum(total), 0) from paid),
      'discount', (select coalesce(sum(discount), 0) from paid),
      'serviceCharge', (select coalesce(sum(service_charge), 0) from paid),
      'cash', (select coalesce(sum(amount), 0) from money where method = 'cash'),
      'gcash', (select coalesce(sum(amount), 0) from money where method = 'gcash'),
      'maya', (select coalesce(sum(amount), 0) from money where method = 'maya'),
      'qrph', (select coalesce(sum(amount), 0) from money where method = 'qrph'),
      'card', (select coalesce(sum(amount), 0) from money where method = 'card'),
      'refunds', (select coalesce(sum(refund_amount), 0) from cancels),
      'cashOut', (select coalesce(sum(amount), 0) from outs),
      'cancellations', (select coalesce(jsonb_agg(jsonb_build_object('reference', c.reference, 'reason', c.reason,
        'refund', c.refund_amount, 'items', (select jsonb_agg(public.size_label(l.size_id) order by l.seq)
          from public.pos_order_lines l where l.id = any(c.line_ids))) order by c.reviewed_at), '[]') from cancels c),
      'cashOuts', (select coalesce(jsonb_agg(jsonb_build_object('amount', amount, 'reason', reason,
        'by', public.person_name(created_by), 'at', created_at) order by created_at), '[]') from outs),
      'shifts', (select coalesce(jsonb_agg(public.pos_shift_summary(id) order by opened_at), '[]') from public.pos_shifts
        where branch_id = _branch_id and ((opened_at at time zone 'Asia/Manila')::date = _date
          or (closed_at at time zone 'Asia/Manila')::date = _date))));
end $$;

revoke execute on function public.get_pos_shift(uuid) from public, anon;
grant execute on function public.get_pos_shift(uuid) to authenticated;
revoke execute on function public.open_pos_shift(uuid, uuid, numeric) from public, anon;
grant execute on function public.open_pos_shift(uuid, uuid, numeric) to authenticated;
revoke execute on function public.add_pos_cash_out(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.add_pos_cash_out(uuid, uuid, numeric, text) to authenticated;
revoke execute on function public.close_pos_shift(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.close_pos_shift(uuid, numeric, numeric, text) to authenticated;
revoke execute on function public.pos_daily_report(uuid, date) from public, anon;
grant execute on function public.pos_daily_report(uuid, date) to authenticated;
revoke execute on function public.pos_open_shift_id(uuid) from public, anon, authenticated;
revoke execute on function public.pos_payment_in_shift() from public, anon, authenticated;
revoke execute on function public.pos_refund_in_shift() from public, anon, authenticated;
revoke execute on function public.pos_money(numeric) from public, anon, authenticated;
revoke execute on function public.pos_shift_summary(uuid) from public, anon, authenticated;
