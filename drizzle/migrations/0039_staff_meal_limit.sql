-- One peso limit a day for the meals of all staff. Going over is recorded and flagged, never blocked.
create table public.staff_meal_limits (
  branch_id uuid primary key references public.branches(id),
  daily_limit numeric(12,2) not null
    constraint staff_meal_limits_daily_limit_is_number check (daily_limit not in ('NaN', 'Infinity', '-Infinity'))
    check (daily_limit >= 0)
);
--> statement-breakpoint
alter table public.staff_meal_limits enable row level security;
--> statement-breakpoint
revoke all on public.staff_meal_limits from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.staff_meal_limits to service_role;
--> statement-breakpoint
create function public.staff_meal_over_limit(_branch_id uuid, _date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select l.daily_limit > 0 and l.daily_limit < coalesce((
      select round(sum(coalesce(e.amount, (select -sum(s.value) from public.stock_movements s
          where s.source_key like 'staff:' || m.id || ':%'), 0)), 2)
      from public.staff_meals m left join public.expenses e on e.id = m.expense_id
      where m.branch_id = _branch_id and (m.created_at at time zone 'Asia/Manila')::date = _date
        and m.cancelled_at is null and e.cancelled_at is null), 0)
    from public.staff_meal_limits l where l.branch_id = _branch_id), false)
$$;
--> statement-breakpoint
create function public.set_staff_meal_limit(_branch_id uuid, _amount numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if _amount is null or _amount in ('NaN', 'Infinity') or _amount < 0 or _amount > 1000000
    or _amount <> round(_amount, 2) then
    raise exception 'invalid_input';
  end if;
  insert into public.staff_meal_limits (branch_id, daily_limit) values (_branch_id, _amount)
    on conflict (branch_id) do update set daily_limit = excluded.daily_limit;
  perform public.log_stock_action('updated', 'staff_meal', _branch_id, 'Daily limit', array[_branch_id], null,
    jsonb_build_object('reason', 'Staff meal daily limit', 'amount', _amount));
end $$;
--> statement-breakpoint
create or replace function public.staff_meal_options(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff_meal(_branch_id);
  return jsonb_build_object(
    -- Only yes or no: the cook and cashier do not see costs.
    'overLimit', public.staff_meal_over_limit(_branch_id, public.manila_today()),
    'dishes', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', s.size_id, 'name', public.size_label(s.size_id))
        order by public.size_label(s.size_id)), '[]')
      from public.pos_sellable(_branch_id) s where s.kind <> 'combo'),
    'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'baseUnit', i.base_unit,
        'purchaseUnit', i.purchase_unit, 'unitsPerPurchase', i.units_per_purchase) order by i.name), '[]')
      from public.ingredients i join public.branches b on b.restaurant_id = i.restaurant_id
      where b.id = _branch_id and i.is_active),
    'today', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'who', m.who, 'items', m.items,
        'by', public.person_name(m.created_by), 'at', m.created_at) order by m.created_at desc), '[]')
      from public.staff_meals m left join public.expenses e on e.id = m.expense_id
      where m.branch_id = _branch_id and (m.created_at at time zone 'Asia/Manila')::date = public.manila_today()
        and m.cancelled_at is null and e.cancelled_at is null));
end $$;
--> statement-breakpoint
create or replace function public.staff_meal_report(_branch_id uuid, _date date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  return (
    with meals as (
      select m.id, m.kind, m.who, m.items, m.created_by, m.created_at,
        (m.created_at at time zone 'Asia/Manila')::date as day,
        m.cancelled_at is not null or e.cancelled_at is not null as cancelled,
        coalesce(e.amount, (select -sum(s.value) from public.stock_movements s
          where s.source_key like 'staff:' || m.id || ':%'), 0) as cost
      from public.staff_meals m left join public.expenses e on e.id = m.expense_id
      where m.branch_id = _branch_id
        and date_trunc('month', (m.created_at at time zone 'Asia/Manila')) = date_trunc('month', _date::timestamp)
    )
    select jsonb_build_object(
      'limit', coalesce((select daily_limit from public.staff_meal_limits where branch_id = _branch_id), 0),
      'total', (select coalesce(round(sum(cost), 2), 0) from meals where not cancelled),
      'day', (select coalesce(round(sum(cost), 2), 0) from meals where not cancelled and day = _date),
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'who', who, 'items', items,
          'cost', round(cost, 2), 'cancelled', cancelled, 'by', public.person_name(created_by), 'at', created_at)
        order by created_at desc), '[]') from meals)));
end $$;
--> statement-breakpoint
revoke execute on function public.staff_meal_over_limit(uuid, date) from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.set_staff_meal_limit(uuid, numeric) from public, anon;
--> statement-breakpoint
grant execute on function public.set_staff_meal_limit(uuid, numeric) to authenticated;
