-- The auth service saves a new account first and confirms its email in a second step.
create trigger rrms_on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_new_auth_user();

with accepted as (
  update public.owner_invitations i set accepted_at = now()
  from auth.users u
  where lower(u.email) = i.email and u.email_confirmed_at is not null and i.accepted_at is null
  returning u.id, i.full_name
), profile as (
  insert into public.employee_profiles (id, full_name) select id, full_name from accepted returning id
)
select count(*) from profile;

insert into public.user_roles (user_id, role)
select p.id, 'owner' from public.employee_profiles p
join auth.users u on u.id = p.id
join public.owner_invitations i on i.email = lower(u.email) and i.accepted_at is not null
on conflict do nothing;