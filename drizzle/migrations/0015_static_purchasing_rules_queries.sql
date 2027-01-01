-- Same checks and audit entry as before, with plain queries instead of run-time EXECUTE.
-- CREATE OR REPLACE keeps the existing grants: signed-in employees only, and the body accepts only the owner.
create or replace function public.save_purchasing_rules(_restaurant_id uuid, _price_alert_pct numeric, _quantity_tolerance_pct numeric, _price_tolerance_pct numeric, _limits jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _before jsonb; _after jsonb;
begin
  if public.my_role() is distinct from 'owner' or not exists (select 1 from public.restaurants where id = _restaurant_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The settings trigger logs these three.
  update public.restaurant_settings set price_alert_pct = _price_alert_pct, quantity_tolerance_pct = _quantity_tolerance_pct,
    price_tolerance_pct = _price_tolerance_pct where restaurant_id = _restaurant_id;
  select coalesce(jsonb_agg(l.role || ', ' || l.purpose || ': ' || coalesce('₱' || to_char(l.max_amount, 'FM999,999,990.00'), 'no limit') order by l.purpose, l.role), '[]')
    into _before from public.approval_limits l where l.restaurant_id = _restaurant_id;
  delete from public.approval_limits where restaurant_id = _restaurant_id;
  insert into public.approval_limits (restaurant_id, role, purpose, max_amount)
    select _restaurant_id, l.role, l.purpose, l.max_amount from jsonb_to_recordset(_limits) as l(role public.app_role, purpose public.approval_purpose, max_amount numeric);
  select coalesce(jsonb_agg(l.role || ', ' || l.purpose || ': ' || coalesce('₱' || to_char(l.max_amount, 'FM999,999,990.00'), 'no limit') order by l.purpose, l.role), '[]')
    into _after from public.approval_limits l where l.restaurant_id = _restaurant_id;
  if _before <> _after then
    perform public.log_stock_action('updated', 'settings', _restaurant_id, (select name from public.restaurants where id = _restaurant_id),
      array(select id from public.branches where restaurant_id = _restaurant_id), jsonb_build_object('approval_limits', _before), jsonb_build_object('approval_limits', _after));
  end if;
end $$;
