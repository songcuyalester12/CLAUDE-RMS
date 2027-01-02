-- Each store's own Facebook page, linked from the customer pages. Only the owner changes it.
alter table public.restaurants add column facebook_url text;
--> statement-breakpoint
create function public.loyalty_save_facebook(_branch_id uuid, _url text) returns void
language plpgsql security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id); _link text := btrim(coalesce(_url, ''));
begin
  if public.my_role() is distinct from 'owner' then raise exception 'not_allowed' using errcode = '42501'; end if;
  if _link <> '' then
    if _link !~* '^https?://' then _link := 'https://' || _link; end if;
    _link := regexp_replace(_link, '^http://', 'https://', 'i');
    if char_length(_link) > 300
      or _link !~* '^https://((www|m|web)\.)?(facebook\.com|fb\.com|fb\.me)/[^[:space:]]+$' then
      raise exception 'facebook_invalid';
    end if;
  end if;
  update public.restaurants set facebook_url = nullif(_link, '') where id = _restaurant;
end $$;
--> statement-breakpoint
create function public.loyalty_facebook_settings(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _restaurant uuid := public.loyalty_restaurant(_branch_id);
begin
  return jsonb_build_object('canEdit', public.my_role() is not distinct from 'owner',
    'url', (select facebook_url from public.restaurants where id = _restaurant));
end $$;
--> statement-breakpoint
-- Takes the store's sign-up code or a customer's card code.
create function public.loyalty_facebook(_token uuid) returns text
language sql stable security definer set search_path = '' as $$
  select r.facebook_url from public.restaurants r
  where r.id in (
    select restaurant_id from public.loyalty_programs where join_token = _token
    union
    select restaurant_id from public.loyalty_members where card_token = _token and left_at is null)
$$;
--> statement-breakpoint
revoke execute on function public.loyalty_facebook(uuid) from public;
--> statement-breakpoint
grant execute on function public.loyalty_facebook(uuid) to anon, authenticated;
--> statement-breakpoint
revoke execute on function public.loyalty_save_facebook(uuid, text), public.loyalty_facebook_settings(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.loyalty_save_facebook(uuid, text), public.loyalty_facebook_settings(uuid) to authenticated;
