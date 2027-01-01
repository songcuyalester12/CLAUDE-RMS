create type public.app_role as enum ('owner', 'administrator', 'manager', 'cashier', 'purchasing', 'inventory', 'kitchen');
create type public.tax_registration as enum ('vat', 'non-vat');

-- ---------------------------------------------------------------- tables

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index restaurants_name_key on public.restaurants (lower(btrim(name)));

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  address text check (char_length(address) <= 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index branches_restaurant_name_key on public.branches (restaurant_id, lower(btrim(name)));

create table public.restaurant_settings (
  restaurant_id uuid primary key references public.restaurants(id),
  tax_registration public.tax_registration not null default 'non-vat',
  vat_rate_pct numeric(5,2) not null default 12 check (vat_rate_pct >= 0 and vat_rate_pct <= 100),
  target_food_cost_pct numeric(5,2) not null default 32 check (target_food_cost_pct > 0 and target_food_cost_pct <= 100),
  wastage_limit_pct numeric(5,2) not null default 2 check (wastage_limit_pct >= 0 and wastage_limit_pct <= 100),
  updated_at timestamptz not null default now()
);

create table public.employee_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  username text unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid primary key references public.employee_profiles(id) on delete cascade,
  role public.app_role not null
);

create table public.user_branch_assignments (
  user_id uuid not null references public.employee_profiles(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  created_at timestamptz not null default now(),
  primary key (user_id, branch_id)
);
create index user_branch_assignments_branch_id_idx on public.user_branch_assignments (branch_id);

create table public.role_modules (
  role public.app_role not null,
  module_id text not null,
  primary key (role, module_id)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null,
  actor_role public.app_role,
  restaurant_id uuid references public.restaurants(id),
  branch_ids uuid[] not null default '{}',
  location text,
  action text not null,
  entity text not null,
  entity_id uuid,
  entity_label text,
  old_values jsonb,
  new_values jsonb
);
create index audit_logs_restaurant_id_idx on public.audit_logs (restaurant_id);
create index audit_logs_branch_ids_idx on public.audit_logs using gin (branch_ids);

-- Emails allowed to become the owner. No one using the app can read or change it.
create table public.owner_invitations (
  email text primary key check (email = lower(email)),
  full_name text not null,
  accepted_at timestamptz
);

-- ---------------------------------------------------------------- grants

revoke all on public.restaurants, public.branches, public.restaurant_settings, public.employee_profiles,
  public.user_roles, public.user_branch_assignments, public.role_modules, public.audit_logs,
  public.owner_invitations from anon, authenticated, service_role;

grant select on public.restaurants, public.branches, public.restaurant_settings, public.employee_profiles,
  public.user_roles, public.user_branch_assignments, public.role_modules, public.audit_logs to authenticated, service_role;
grant insert (name) on public.restaurants to authenticated;
grant update (name, is_active) on public.restaurants to authenticated;
grant insert (restaurant_id, name, address) on public.branches to authenticated;
grant update (name, address, is_active) on public.branches to authenticated;
grant update (tax_registration, vat_rate_pct, target_food_cost_pct, wastage_limit_pct) on public.restaurant_settings to authenticated;
grant select on public.owner_invitations to service_role;

-- ---------------------------------------------------------------- who am I, what may I reach

-- Null while an account is deactivated or still on a temporary password, which closes every policy.
create function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select r.role
  from public.employee_profiles p
  join public.user_roles r on r.user_id = p.id
  where p.id = auth.uid() and p.is_active and not p.must_change_password
$$;

-- The owner reaches every branch; everyone else only active branches assigned to them.
create function public.my_branch_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select b.id from public.branches b where public.my_role() = 'owner'
  union
  select b.id
  from public.user_branch_assignments a
  join public.branches b on b.id = a.branch_id and b.is_active
  join public.restaurants t on t.id = b.restaurant_id and t.is_active
  where a.user_id = auth.uid() and public.my_role() is not null
$$;

create function public.my_restaurant_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select t.id from public.restaurants t where public.my_role() = 'owner'
  union
  select b.restaurant_id from public.branches b where b.id in (select public.my_branch_ids())
$$;

-- For future module tables: branch_id in (select my_branch_ids()) and (select can_use_module('inventory'))
create function public.can_use_module(_module_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_modules m where m.role = public.my_role() and m.module_id = _module_id
  )
$$;

create function public.visible_employee_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.employee_profiles p where public.my_role() = 'owner'
  union
  select a.user_id
  from public.user_branch_assignments a
  join public.user_roles r on r.user_id = a.user_id and r.role <> 'owner'
  where public.my_role() = 'administrator' and a.branch_id in (select public.my_branch_ids())
$$;

create function public.can_manage_employee(_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case public.my_role()
      when 'owner' then r.role <> 'owner'
      when 'administrator' then
        r.role not in ('owner', 'administrator')
        and r.user_id in (select public.visible_employee_ids())
        and not exists (
          select 1
          from public.user_branch_assignments a
          join public.branches b on b.id = a.branch_id and b.is_active
          join public.restaurants t on t.id = b.restaurant_id and t.is_active
          where a.user_id = r.user_id and a.branch_id not in (select public.my_branch_ids())
        )
      else false
    end
    from public.user_roles r where r.user_id = _user_id
  ), false)
$$;

-- May the caller give someone this role in these branches? Nobody can hand out the owner role.
create function public.can_grant_access(_role public.app_role, _branch_ids uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    case public.my_role()
      when 'owner' then _role <> 'owner'
      when 'administrator' then _role not in ('owner', 'administrator')
      else false
    end
    and cardinality(_branch_ids) > 0
    and not exists (
      select 1 from unnest(_branch_ids) as wanted(id)
      where wanted.id is null or wanted.id not in (select public.my_branch_ids())
    ), false)
$$;

-- ---------------------------------------------------------------- row level security

alter table public.restaurants enable row level security;
alter table public.branches enable row level security;
alter table public.restaurant_settings enable row level security;
alter table public.employee_profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.user_branch_assignments enable row level security;
alter table public.role_modules enable row level security;
alter table public.audit_logs enable row level security;
alter table public.owner_invitations enable row level security;

create policy "Read assigned restaurants" on public.restaurants for select to authenticated
  using (id in (select public.my_restaurant_ids()));
create policy "Owner adds restaurants" on public.restaurants for insert to authenticated
  with check ((select public.my_role()) = 'owner');
create policy "Owner edits restaurants" on public.restaurants for update to authenticated
  using ((select public.my_role()) = 'owner') with check ((select public.my_role()) = 'owner');

create policy "Read assigned branches" on public.branches for select to authenticated
  using (id in (select public.my_branch_ids()));
create policy "Owner adds branches" on public.branches for insert to authenticated
  with check ((select public.my_role()) = 'owner');
create policy "Owner edits branches" on public.branches for update to authenticated
  using ((select public.my_role()) = 'owner') with check ((select public.my_role()) = 'owner');

create policy "Read settings of assigned restaurants" on public.restaurant_settings for select to authenticated
  using (restaurant_id in (select public.my_restaurant_ids()));
create policy "Owner edits settings" on public.restaurant_settings for update to authenticated
  using ((select public.my_role()) = 'owner') with check ((select public.my_role()) = 'owner');

create policy "Read own or managed profiles" on public.employee_profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select public.visible_employee_ids()));
create policy "Read own or managed roles" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or user_id in (select public.visible_employee_ids()));
create policy "Read own or managed assignments" on public.user_branch_assignments for select to authenticated
  using (user_id = (select auth.uid()) or user_id in (select public.visible_employee_ids()));

create policy "Employees read role permissions" on public.role_modules for select to authenticated
  using ((select public.my_role()) is not null);

create policy "Owner and administrators read audit logs" on public.audit_logs for select to authenticated
  using (
    (select public.my_role()) = 'owner'
    or ((select public.my_role()) = 'administrator' and branch_ids && (select array(select public.my_branch_ids())))
  );

-- ---------------------------------------------------------------- audit trail

create function public.branch_labels(_branch_ids uuid[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(t.name || ', ' || b.name order by t.name, b.name), '{}')
  from public.branches b join public.restaurants t on t.id = b.restaurant_id
  where b.id = any(_branch_ids)
$$;

create function public.write_audit_log(
  _actor_id uuid, _action text, _entity text, _entity_id uuid, _entity_label text,
  _restaurant_id uuid, _branch_ids uuid[], _location text, _old jsonb, _new jsonb
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs
    (actor_id, actor_name, actor_role, restaurant_id, branch_ids, location, action, entity, entity_id, entity_label, old_values, new_values)
  values (
    _actor_id,
    coalesce((select full_name from public.employee_profiles where id = _actor_id), 'System'),
    (select role from public.user_roles where user_id = _actor_id),
    _restaurant_id, coalesce(_branch_ids, '{}'), _location, _action, _entity, _entity_id, _entity_label, _old, _new
  )
$$;

create function public.audit_location_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  _row jsonb := to_jsonb(new);
  _restaurant_id uuid := coalesce(_row ->> 'restaurant_id', _row ->> 'id')::uuid;
  _restaurant_name text;
  _branch_ids uuid[];
  _old jsonb;
  _new jsonb := _row - array['id', 'restaurant_id', 'created_at', 'updated_at'];
  _action text := 'created';
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, n.value) into _new
    from jsonb_each(_new) n where to_jsonb(old) -> n.key is distinct from n.value;
    if _new is null then return new; end if;
    select jsonb_object_agg(k, to_jsonb(old) -> k) into _old from jsonb_object_keys(_new) k;
    _action := case
      when _new -> 'is_active' = 'true'::jsonb then 'reactivated'
      when _new -> 'is_active' = 'false'::jsonb then 'deactivated'
      else 'updated' end;
  end if;

  select name into _restaurant_name from public.restaurants where id = _restaurant_id;
  if tg_table_name = 'branches' then
    _branch_ids := array[(_row ->> 'id')::uuid];
  else
    _branch_ids := array(select id from public.branches where restaurant_id = _restaurant_id);
  end if;

  perform public.write_audit_log(
    auth.uid(), _action,
    case tg_table_name when 'restaurants' then 'restaurant' when 'branches' then 'branch' else 'settings' end,
    coalesce(_row ->> 'id', _row ->> 'restaurant_id')::uuid,
    coalesce(_row ->> 'name', _restaurant_name),
    _restaurant_id, _branch_ids,
    case when tg_table_name = 'branches' then _restaurant_name || ', ' || (_row ->> 'name') else _restaurant_name end,
    _old, _new
  );
  return new;
end $$;

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create function public.create_restaurant_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin insert into public.restaurant_settings (restaurant_id) values (new.id); return new; end $$;

-- ---------------------------------------------------------------- employees (the only way to change them)

create function public.employee_snapshot(_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'full_name', p.full_name,
    'role', r.role,
    'branches', to_jsonb(public.branch_labels(array(select branch_id from public.user_branch_assignments where user_id = _user_id)))
  )
  from public.employee_profiles p join public.user_roles r on r.user_id = p.id where p.id = _user_id
$$;

create function public.log_employee_change(_actor_id uuid, _action text, _user_id uuid, _extra_branch_ids uuid[], _old jsonb, _new jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _branch_ids uuid[] := array(
    select branch_id from public.user_branch_assignments where user_id = _user_id
    union select unnest(_extra_branch_ids));
  _restaurants uuid[] := array(select distinct restaurant_id from public.branches where id = any(_branch_ids));
begin
  perform public.write_audit_log(
    _actor_id, _action, 'employee', _user_id,
    (select full_name from public.employee_profiles where id = _user_id),
    case when cardinality(_restaurants) = 1 then _restaurants[1] end,
    _branch_ids,
    array_to_string(public.branch_labels(_branch_ids), '; '),
    _old, _new);
end $$;

create function public.register_employee(_user_id uuid, _full_name text, _username text, _role public.app_role, _branch_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_grant_access(_role, _branch_ids) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.employee_profiles (id, full_name, username, must_change_password)
    values (_user_id, btrim(_full_name), _username, true);
  insert into public.user_roles (user_id, role) values (_user_id, _role);
  insert into public.user_branch_assignments (user_id, branch_id) select distinct _user_id, unnest(_branch_ids);
  perform public.log_employee_change(auth.uid(), 'created', _user_id, '{}', null,
    public.employee_snapshot(_user_id) || jsonb_build_object('username', _username));
end $$;

create function public.update_employee(_user_id uuid, _full_name text, _role public.app_role, _branch_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _before jsonb; _after jsonb; _old jsonb; _new jsonb; _previous uuid[];
begin
  if not public.can_manage_employee(_user_id) or not public.can_grant_access(_role, _branch_ids) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  _before := public.employee_snapshot(_user_id);
  _previous := array(select branch_id from public.user_branch_assignments where user_id = _user_id);
  update public.employee_profiles set full_name = btrim(_full_name) where id = _user_id;
  update public.user_roles set role = _role where user_id = _user_id;
  delete from public.user_branch_assignments
    where user_id = _user_id and branch_id <> all(_branch_ids) and branch_id in (select public.my_branch_ids());
  insert into public.user_branch_assignments (user_id, branch_id)
    select distinct _user_id, unnest(_branch_ids) on conflict do nothing;
  _after := public.employee_snapshot(_user_id);
  select jsonb_object_agg(a.key, _before -> a.key), jsonb_object_agg(a.key, a.value) into _old, _new
    from jsonb_each(_after) a where _before -> a.key is distinct from a.value;
  if _new is not null then
    perform public.log_employee_change(auth.uid(), 'updated', _user_id, _previous, _old, _new);
  end if;
end $$;

create function public.set_employee_active(_user_id uuid, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_employee(_user_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.employee_profiles set is_active = _is_active where id = _user_id and is_active <> _is_active;
  if found then
    perform public.log_employee_change(auth.uid(), case when _is_active then 'reactivated' else 'deactivated' end,
      _user_id, '{}', jsonb_build_object('is_active', not _is_active), jsonb_build_object('is_active', _is_active));
  end if;
end $$;

-- Called before the server sets a temporary password. The password itself is never stored or logged here.
create function public.begin_password_reset(_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_employee(_user_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.employee_profiles set must_change_password = true where id = _user_id;
  perform public.log_employee_change(auth.uid(), 'password_reset', _user_id, '{}', null, null);
end $$;

-- Server only: runs after the employee's own new password has been saved.
create function public.finish_password_change(_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.employee_profiles set must_change_password = false where id = _user_id;
  perform public.log_employee_change(_user_id, 'password_changed', _user_id, '{}', null, null);
end $$;

create function public.list_employees() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'fullName', p.full_name, 'username', p.username, 'role', r.role,
    'isActive', p.is_active, 'mustChangePassword', p.must_change_password,
    'branchIds', to_jsonb(array(
      select a.branch_id from public.user_branch_assignments a
      where a.user_id = p.id and a.branch_id in (select public.my_branch_ids()))),
    'canManage', public.can_manage_employee(p.id)
  ) order by p.is_active desc, p.full_name), '[]')
  from public.employee_profiles p join public.user_roles r on r.user_id = p.id
  where p.id in (select public.visible_employee_ids())
$$;

create function public.create_restaurant(_name text, _branch_name text, _address text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.restaurants (name) values (btrim(_name)) returning id into _id;
  insert into public.branches (restaurant_id, name, address) values (_id, btrim(_branch_name), nullif(btrim(_address), ''));
  return _id;
end $$;

-- Everything the app needs to know about the person signed in. Null when there is no employee record.
create function public.get_my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'userId', p.id, 'fullName', p.full_name, 'username', p.username,
    'isActive', p.is_active, 'mustChangePassword', p.must_change_password, 'role', r.role,
    'permissions', (select coalesce(jsonb_object_agg(m.module_id, m.roles), '{}')
      from (select module_id, jsonb_agg(role order by role) as roles from public.role_modules group by module_id) m
      where public.my_role() is not null),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'isActive', b.is_active and t.is_active,
        'restaurantId', t.id, 'restaurantName', t.name,
        'tax', jsonb_build_object('registration', s.tax_registration, 'vatRatePct', s.vat_rate_pct),
        'targetFoodCostPct', s.target_food_cost_pct, 'wastageLimitPct', s.wastage_limit_pct
      ) order by t.created_at, t.name, b.created_at, b.name), '[]')
      from public.branches b
      join public.restaurants t on t.id = b.restaurant_id
      join public.restaurant_settings s on s.restaurant_id = t.id
      where b.id in (select public.my_branch_ids()))
  )
  from public.employee_profiles p join public.user_roles r on r.user_id = p.id
  where p.id = auth.uid()
$$;

-- ---------------------------------------------------------------- owner account

create function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _name text;
begin
  if new.email_confirmed_at is null then return new; end if;
  update public.owner_invitations set accepted_at = now()
    where email = lower(new.email) and accepted_at is null returning full_name into _name;
  if _name is not null then
    insert into public.employee_profiles (id, full_name) values (new.id, _name);
    insert into public.user_roles (user_id, role) values (new.id, 'owner');
  end if;
  return new;
end $$;
create trigger rrms_on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------- who may call what

revoke execute on all functions in schema public from public, anon, authenticated, service_role;
grant execute on function
  public.my_role(), public.my_branch_ids(), public.my_restaurant_ids(), public.can_use_module(text),
  public.visible_employee_ids(), public.can_manage_employee(uuid), public.can_grant_access(public.app_role, uuid[]),
  public.register_employee(uuid, text, text, public.app_role, uuid[]),
  public.update_employee(uuid, text, public.app_role, uuid[]),
  public.set_employee_active(uuid, boolean), public.begin_password_reset(uuid),
  public.list_employees(), public.create_restaurant(text, text, text), public.get_my_access()
  to authenticated;
grant execute on function public.finish_password_change(uuid) to service_role;

-- ---------------------------------------------------------------- starting rows

insert into public.restaurants (id, name, created_at) values
  ('5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a01', 'Brunch2Dinner Foodhub', now()),
  ('5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a02', 'Ricardo''s Cuisine', now() + interval '1 second');
insert into public.restaurant_settings (restaurant_id, tax_registration) values
  ('5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a01', 'non-vat'),
  ('5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a02', 'non-vat');
insert into public.branches (id, restaurant_id, name) values
  ('8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b01', '5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a01', 'Main Branch'),
  ('8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b02', '5b1f6a52-0c1e-4c53-9a3e-6f2d8b7c1a02', 'Main Branch');

insert into public.role_modules (role, module_id)
select r.role::public.app_role, m.module_id from (values
  ('dashboard', 'manager'), ('point-of-sale', 'manager,cashier'), ('menu-management', 'manager'),
  ('inventory', 'manager,purchasing,inventory'), ('purchasing', 'manager,purchasing'),
  ('suppliers', 'manager,purchasing'), ('stock-receiving', 'manager,purchasing,inventory'),
  ('stock-transfers', 'manager,inventory'), ('recipe-management', 'manager,kitchen'),
  ('food-costing', 'manager'), ('wastage', 'manager,inventory,kitchen'),
  ('employee-meals', 'manager,cashier,kitchen'), ('expenses', 'manager'),
  ('cash-reconciliation', 'manager,cashier'), ('reports', 'manager'),
  ('employee-management', ''), ('audit-logs', ''), ('settings', '')
) as m(module_id, staff)
cross join lateral unnest(string_to_array('owner,administrator' || case when m.staff = '' then '' else ',' || m.staff end, ',')) as r(role);

-- Created last so the starting rows above are not logged as someone's action.
create trigger restaurants_settings after insert on public.restaurants for each row execute function public.create_restaurant_settings();
create trigger restaurants_touch before update on public.restaurants for each row execute function public.touch_updated_at();
create trigger branches_touch before update on public.branches for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.restaurant_settings for each row execute function public.touch_updated_at();
create trigger profiles_touch before update on public.employee_profiles for each row execute function public.touch_updated_at();
create trigger restaurants_audit after insert or update on public.restaurants for each row execute function public.audit_location_change();
create trigger branches_audit after insert or update on public.branches for each row execute function public.audit_location_change();
create trigger settings_audit after update on public.restaurant_settings for each row execute function public.audit_location_change();