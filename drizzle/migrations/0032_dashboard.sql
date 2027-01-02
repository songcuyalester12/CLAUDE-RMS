-- The dashboard's figures, added up from the real records. Days are Manila days.
create function public.dashboard_data(_from date, _to date, _top_from date, _top_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  _branches uuid[];
  _pay boolean := coalesce(public.can_use_module('payroll') and public.can_do('payroll.manage'), false);
  _records jsonb; _top jsonb; _pending jsonb; _alerts jsonb;
begin
  if not coalesce(public.can_use_module('dashboard'), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if _from is null or _to is null or _top_from is null or _top_to is null or _to - _from not between 0 and 400 then
    raise exception 'date_range';
  end if;
  select coalesce(array_agg(id), '{}') into _branches from public.branches
    where is_active and id in (select public.my_branch_ids());

  with facts as (
    select branch_id, (paid_at at time zone 'Asia/Manila')::date as day, 'gross' as kind,
        total + coalesce(discount, 0) as amount from public.pos_orders where paid_at is not null
    union all
    select branch_id, (paid_at at time zone 'Asia/Manila')::date, 'discounts', coalesce(discount, 0)
      from public.pos_orders where paid_at is not null
    union all
    select branch_id, (paid_at at time zone 'Asia/Manila')::date, 'taxes', coalesce(vat, 0)
      from public.pos_orders where paid_at is not null
    union all
    select c.branch_id, (c.reviewed_at at time zone 'Asia/Manila')::date, 'refunds', c.refund_amount
      from public.pos_cancellations c where c.status = 'approved'
    union all
    -- The tax inside money given back is not owed any more.
    select c.branch_id, (c.reviewed_at at time zone 'Asia/Manila')::date, 'taxes',
        -round(c.refund_amount * coalesce(o.vat, 0) / o.total, 2)
      from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id
      where c.status = 'approved' and c.refund_amount > 0 and o.total > 0
    union all
    select c.branch_id, (c.reviewed_at at time zone 'Asia/Manila')::date,
        case when o.status = 'cancelled' then 'cancelled' else 'voided' end, 1
      from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id where c.status = 'approved'
    union all
    select c.branch_id, (c.reviewed_at at time zone 'Asia/Manila')::date, 'voidedValue', coalesce(sum(l.amount), 0)
      from public.pos_cancellations c join public.pos_orders o on o.id = c.order_id and o.status <> 'cancelled'
      join public.pos_order_lines l on l.id = any(c.line_ids)
      where c.status = 'approved' group by c.id
    union all
    -- What was cooked and sold. A batch's inputs and output cancel out, so nothing counts twice.
    select branch_id, (occurred_at at time zone 'Asia/Manila')::date, 'ingredients', -value
      from public.stock_movements where counts_as::text in ('consumption', 'production', 'wastage')
    union all
    select branch_id, (occurred_at at time zone 'Asia/Manila')::date, 'wastage', -value
      from public.stock_movements where counts_as = 'wastage'
    union all
    select branch_id, (occurred_at at time zone 'Asia/Manila')::date, 'missingCost', -value
      from public.stock_movements where counts_as = 'count_adjustment' and value < 0
    union all
    select branch_id, (occurred_at at time zone 'Asia/Manila')::date, 'missingItems', 1
      from public.stock_movements where counts_as = 'count_adjustment' and value < 0
    union all
    select branch_id, (closed_at at time zone 'Asia/Manila')::date, 'cashShortage', expected_cash - counted_cash
      from public.pos_shifts where closed_at is not null and counted_cash < expected_cash
    union all
    select branch_id, spent_on, case category
        when 'rent' then 'rent' when 'salaries' then 'payroll' when 'supplies' then 'supplies'
        when 'electricity' then 'utilities' when 'water' then 'utilities' when 'internet' then 'utilities'
        when 'gas' then 'utilities' else 'other' end, amount
      from public.expenses where cancelled_at is null
    union all
    select branch_id, (paid_at at time zone 'Asia/Manila')::date, 'payroll', gross + additions
      from public.payroll_payslips where voided_at is null and _pay
  ), days as (
    select branch_id, day,
      coalesce(sum(amount) filter (where kind = 'gross'), 0) as gross,
      coalesce(sum(amount) filter (where kind = 'discounts'), 0) as discounts,
      coalesce(sum(amount) filter (where kind = 'refunds'), 0) as refunds,
      coalesce(sum(amount) filter (where kind = 'taxes'), 0) as taxes,
      coalesce(sum(amount) filter (where kind = 'ingredients'), 0) as ingredients,
      coalesce(sum(amount) filter (where kind = 'payroll'), 0) as payroll,
      coalesce(sum(amount) filter (where kind = 'rent'), 0) as rent,
      coalesce(sum(amount) filter (where kind = 'utilities'), 0) as utilities,
      coalesce(sum(amount) filter (where kind = 'supplies'), 0) as supplies,
      coalesce(sum(amount) filter (where kind = 'other'), 0) as other,
      coalesce(sum(amount) filter (where kind = 'wastage'), 0) as wastage,
      coalesce(sum(amount) filter (where kind = 'cashShortage'), 0) as cash_shortage,
      coalesce(sum(amount) filter (where kind = 'missingItems'), 0) as missing_items,
      coalesce(sum(amount) filter (where kind = 'missingCost'), 0) as missing_cost,
      coalesce(sum(amount) filter (where kind = 'cancelled'), 0) as cancelled,
      coalesce(sum(amount) filter (where kind = 'voided'), 0) as voided,
      coalesce(sum(amount) filter (where kind = 'voidedValue'), 0) as voided_value
    from facts where branch_id = any(_branches) and day between _from and _to group by branch_id, day
  )
  select coalesce(jsonb_agg(jsonb_build_object('branchId', branch_id, 'day', day, 'grossSales', gross,
      'discounts', discounts, 'refunds', refunds, 'taxes', taxes,
      'expenses', jsonb_build_object('ingredients', ingredients, 'payroll', payroll, 'rent', rent,
        'utilities', utilities, 'supplies', supplies, 'other', other),
      'wastageCost', wastage, 'cashShortage', cash_shortage, 'inventoryDiscrepancyItems', missing_items,
      'inventoryDiscrepancyCost', missing_cost, 'cancelledCount', cancelled, 'voidedCount', voided,
      'voidedValue', voided_value) order by day, branch_id), '[]') into _records from days;

  select coalesce(jsonb_agg(jsonb_build_object('branchId', branch_id, 'name', public.size_label(size_id),
      'quantity', quantity, 'sales', sales) order by quantity desc, sales desc), '[]') into _top
  from (
    select o.branch_id, l.size_id, count(*) as quantity, coalesce(sum(l.amount), 0) as sales
    from public.pos_orders o join public.pos_order_lines l on l.order_id = o.id and l.cancelled_at is null
    where o.branch_id = any(_branches) and o.status = 'paid'
      and (o.paid_at at time zone 'Asia/Manila')::date between _top_from and _top_to
    group by o.branch_id, l.size_id) sold;

  select coalesce(jsonb_agg(jsonb_build_object('branchId', branch_id, 'count', count, 'amount', amount)), '[]') into _pending
  from (select branch_id, count(*) as count, sum(total) as amount from public.purchase_requests
    where status = 'pending' and branch_id = any(_branches) group by branch_id) waiting;

  with stock as (
    select b.branch_id, i.name, i.base_unit, b.minimum_stock, coalesce(sum(m.quantity), 0) as on_hand
    from public.ingredient_branches b join public.ingredients i on i.id = b.ingredient_id and i.is_active
    left join public.stock_movements m on m.ingredient_id = b.ingredient_id and m.branch_id = b.branch_id
    where b.branch_id = any(_branches) and b.minimum_stock > 0
    group by b.branch_id, i.id, b.minimum_stock
  ), found as (
    select 1 as rank, branch_id, 'urgent' as level, 'Low stock' as kind,
        name || ' is down to ' || trim_scale(on_hand) || ' ' || base_unit::text
          || '. Reorder at ' || trim_scale(minimum_stock) || ' ' || base_unit::text || '.' as detail,
        'Now' as moment, 'inventory' as module
      from stock where on_hand <= minimum_stock
    union all
    select 2, branch_id, 'urgent', 'Cash short',
        'The drawer was short by ₱' || to_char(expected_cash - counted_cash, 'FM999,999,990.00') || ' at closing.',
        to_char(closed_at at time zone 'Asia/Manila', 'FMMonth FMDD'), 'point-of-sale'
      from public.pos_shifts where branch_id = any(_branches) and counted_cash < expected_cash
        and (closed_at at time zone 'Asia/Manila')::date > _to - 7
    union all
    select 3, branch_id, 'warning', 'Cancellations waiting', count(*) || ' cancellation(s) need a manager''s answer.',
        'Now', 'point-of-sale'
      from public.pos_cancellations where branch_id = any(_branches) and status = 'pending' group by branch_id
    union all
    select 4, branch_id, 'warning', 'Stock warnings from sales', count(*) || ' sale(s) need a stock check.',
        'Now', 'point-of-sale'
      from public.pos_warnings where branch_id = any(_branches) and checked_by is null and not voided group by branch_id
    union all
    select 5, branch_id, 'info', 'Purchase requests waiting', count(*) || ' request(s) need approval.',
        'Now', 'purchasing'
      from public.purchase_requests where branch_id = any(_branches) and status = 'pending' group by branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', rank || '-' || row_number, 'branchId', branch_id, 'level', level,
      'kind', kind, 'detail', detail, 'when', moment, 'moduleId', module) order by rank, row_number), '[]') into _alerts
  from (select *, row_number() over (order by rank, detail) from found order by rank, detail limit 30) listed;

  return jsonb_build_object('records', _records, 'topItems', _top, 'pending', _pending, 'alerts', _alerts,
    'payrollHidden', not _pay);
end $$;
--> statement-breakpoint
revoke execute on function public.dashboard_data(date, date, date, date) from public, anon;
--> statement-breakpoint
grant execute on function public.dashboard_data(date, date, date, date) to authenticated;
