-- Units and sales of every item, by cashier, for the dashboard's "Items sold" box.
create function public.items_sold(_from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.can_use_module('dashboard'), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- One month at the most.
  if _from is null or _to is null or _to - _from not between 0 and 30 then raise exception 'date_range'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'cashierId', s.paid_by,
      'cashier', coalesce(e.full_name, 'Unknown'), 'category', s.category, 'item', s.item,
      'quantity', s.quantity, 'sales', s.sales) order by s.item, e.full_name), '[]')
    from (
      select o.branch_id, o.paid_by, c.name as category, public.size_label(l.size_id) as item,
        count(*) as quantity, coalesce(sum(l.amount), 0) as sales
      from public.pos_orders o
      join public.pos_order_lines l on l.order_id = o.id and l.cancelled_at is null
      join public.menu_item_sizes z on z.id = l.size_id
      join public.menu_items i on i.id = z.menu_item_id
      join public.menu_categories c on c.id = i.category_id
      where o.status = 'paid' and o.branch_id in (select public.my_branch_ids())
        and (o.paid_at at time zone 'Asia/Manila')::date between _from and _to
      group by o.branch_id, o.paid_by, c.name, l.size_id
    ) s left join public.employee_profiles e on e.id = s.paid_by);
end $$;
--> statement-breakpoint
revoke execute on function public.items_sold(date, date) from public, anon;
--> statement-breakpoint
grant execute on function public.items_sold(date, date) to authenticated;
