-- New values are only ever compared as text below, because a value added in a transaction cannot be used in it.
alter type public.ingredient_category add value IF NOT EXISTS 'prepared' before 'packaging';
alter type public.stock_movement_type add value IF NOT EXISTS 'production' after 'receiving';

create type public.menu_item_kind as enum ('dish', 'add_on', 'combo');
create type public.menu_status as enum ('active', 'unavailable', 'inactive');
create type public.menu_price_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.recipe_kind as enum ('menu', 'batch');
create type public.recipe_status as enum ('draft', 'pending', 'approved', 'replaced', 'rejected', 'cancelled');
create type public.production_status as enum ('pending', 'posted', 'rejected', 'reversed');
-- When a finished batch needs approval before it changes stock.
create type public.production_rule as enum ('difference', 'always', 'never');

alter table public.restaurant_settings
  add column portion_tolerance_pct numeric(5,2) not null default 5 check (portion_tolerance_pct between 0 and 100),
  add column yield_tolerance_pct numeric(5,2) not null default 5 check (yield_tolerance_pct between 0 and 100),
  add column production_rule public.production_rule not null default 'difference';
grant update (portion_tolerance_pct, yield_tolerance_pct, production_rule) on public.restaurant_settings to authenticated;

-- ---------------------------------------------------------------- menu

create table public.menu_categories (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index menu_categories_name_key on public.menu_categories (restaurant_id, lower(btrim(name)));

create table public.menu_items (
  id uuid primary key,
  restaurant_id uuid not null references public.restaurants(id),
  code text not null,
  kind public.menu_item_kind not null,
  category_id uuid not null references public.menu_categories(id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  image_path text,
  -- Null follows the restaurant's own target.
  target_food_cost_pct numeric(5,2) check (target_food_cost_pct > 0 and target_food_cost_pct <= 100),
  dine_in boolean not null,
  takeout boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, code),
  check (dine_in or takeout)
);
create unique index menu_items_name_key on public.menu_items (restaurant_id, lower(btrim(name)));
create index menu_items_category_idx on public.menu_items (category_id);

create table public.menu_item_branches (
  menu_item_id uuid not null references public.menu_items(id),
  branch_id uuid not null references public.branches(id),
  status public.menu_status not null,
  primary key (menu_item_id, branch_id)
);
create index menu_item_branches_branch_idx on public.menu_item_branches (branch_id);

-- Every item has at least one size. Prices belong to sizes; how much a size uses is part of the approved recipe.
create table public.menu_item_sizes (
  id uuid primary key,
  menu_item_id uuid not null references public.menu_items(id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  position int not null,
  is_active boolean not null default true
);
create unique index menu_item_sizes_name_key on public.menu_item_sizes (menu_item_id, lower(btrim(name))) where is_active;

create table public.menu_item_add_ons (
  menu_item_id uuid not null references public.menu_items(id),
  add_on_id uuid not null references public.menu_items(id),
  primary key (menu_item_id, add_on_id)
);
create index menu_item_add_ons_add_on_idx on public.menu_item_add_ons (add_on_id);

create table public.menu_combo_items (
  combo_id uuid not null references public.menu_items(id),
  size_id uuid not null references public.menu_item_sizes(id),
  quantity numeric(8,2) not null check (quantity > 0),
  primary key (combo_id, size_id)
);
create index menu_combo_items_size_idx on public.menu_combo_items (size_id);

-- A price is never overwritten: the newest approved request is the price, and the older ones are its history.
create table public.menu_price_requests (
  id uuid primary key,
  number bigint not null unique default public.next_document_number('menu_price'),
  reference text not null generated always as ('MP-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  menu_item_id uuid not null references public.menu_items(id),
  branch_id uuid not null references public.branches(id),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status public.menu_price_status not null default 'pending',
  requested_by uuid not null references public.employee_profiles(id),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500)
);
create unique index menu_price_requests_one_pending on public.menu_price_requests (menu_item_id, branch_id) where status = 'pending';
create index menu_price_requests_item_idx on public.menu_price_requests (menu_item_id, branch_id, reviewed_at desc);
create index menu_price_requests_branch_idx on public.menu_price_requests (branch_id);
create index menu_price_requests_requested_by_idx on public.menu_price_requests (requested_by);
create index menu_price_requests_reviewed_by_idx on public.menu_price_requests (reviewed_by);

create table public.menu_price_lines (
  request_id uuid not null references public.menu_price_requests(id),
  size_id uuid not null references public.menu_item_sizes(id),
  price numeric(12,2) not null check (price > 0),
  previous_price numeric(12,2),
  primary key (request_id, size_id)
);
create index menu_price_lines_size_idx on public.menu_price_lines (size_id);

-- ---------------------------------------------------------------- recipes

-- What a recipe is for: a menu item, or a prepared item (an ingredient the kitchen makes itself).
create table public.recipes (
  id uuid primary key,
  number bigint not null unique default public.next_document_number('recipe'),
  reference text not null generated always as ('RCP-' || lpad(number::text, greatest(4, length(number::text)), '0')) stored,
  restaurant_id uuid not null references public.restaurants(id),
  kind public.recipe_kind not null,
  menu_item_id uuid unique references public.menu_items(id),
  output_ingredient_id uuid unique references public.ingredients(id),
  created_at timestamptz not null default now(),
  check ((kind = 'menu') = (menu_item_id is not null) and (kind = 'batch') = (output_ingredient_id is not null))
);
create index recipes_restaurant_idx on public.recipes (restaurant_id);

create table public.recipe_versions (
  id uuid primary key,
  recipe_id uuid not null references public.recipes(id),
  version int not null,
  status public.recipe_status not null default 'draft',
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- Menu recipes: how many standard servings the whole recipe makes.
  servings numeric(12,4) check (servings > 0),
  serving_size numeric(14,4) check (serving_size > 0),
  serving_unit public.stock_unit,
  -- How many standard servings each menu size uses: {"<size id>": 1.5}
  sizes jsonb not null default '{}',
  -- Batch recipes: how much finished product one batch should give.
  output_quantity numeric(16,4) check (output_quantity > 0),
  output_unit public.stock_unit,
  output_base numeric(16,4) check (output_base > 0),
  cooking_yield_pct numeric(6,2) not null default 100 check (cooking_yield_pct > 0 and cooking_yield_pct <= 1000),
  -- Menu recipes: how far a portion may be from the standard. Batch recipes: how far a batch may be from its recipe.
  tolerance_pct numeric(5,2) not null check (tolerance_pct between 0 and 100),
  instructions text check (char_length(instructions) <= 8000),
  change_note text check (char_length(change_note) <= 500),
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  -- In use from approved_at until replaced_at. A sale uses the version in use at its own time.
  approved_at timestamptz,
  replaced_at timestamptz,
  unique (recipe_id, version)
);
create unique index recipe_versions_one_approved on public.recipe_versions (recipe_id) where status = 'approved';
create unique index recipe_versions_one_open on public.recipe_versions (recipe_id) where status in ('draft', 'pending');
create index recipe_versions_created_by_idx on public.recipe_versions (created_by);
create index recipe_versions_reviewed_by_idx on public.recipe_versions (reviewed_by);

create table public.recipe_lines (
  version_id uuid not null references public.recipe_versions(id),
  ingredient_id uuid not null references public.ingredients(id),
  position int not null,
  -- What goes into the pot, after peeling and trimming.
  quantity numeric(16,4) not null check (quantity > 0),
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null check (unit_factor > 0),
  loss_pct numeric(5,2) not null default 0 check (loss_pct >= 0 and loss_pct < 100),
  -- What leaves stock, in the ingredient's base unit, with the preparation loss added back.
  base_quantity numeric(18,6) not null check (base_quantity > 0),
  -- Packaging counts once per item sold, not per recipe.
  is_packaging boolean not null default false,
  takeout_only boolean not null default false,
  primary key (version_id, ingredient_id)
);
create index recipe_lines_ingredient_idx on public.recipe_lines (ingredient_id);

-- What an approved version cost on the day it was approved. Never updated.
create table public.recipe_cost_snapshots (
  version_id uuid not null references public.recipe_versions(id),
  branch_id uuid not null references public.branches(id),
  taken_at timestamptz not null default now(),
  -- Per standard serving, or per base unit of a prepared item. Null when a cost was missing.
  food_cost numeric(18,6),
  packaging_dine_in numeric(18,6),
  packaging_takeout numeric(18,6),
  missing text[] not null,
  -- [{"ingredient_id", "unit_cost"}] per base unit.
  lines jsonb not null,
  primary key (version_id, branch_id)
);
create index recipe_cost_snapshots_branch_idx on public.recipe_cost_snapshots (branch_id);

-- ---------------------------------------------------------------- production batches

create table public.production_batches (
  id uuid primary key,
  number bigint not null unique default public.next_document_number('production_batch'),
  reference text not null generated always as ('PB-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  version_id uuid not null references public.recipe_versions(id),
  output_ingredient_id uuid not null references public.ingredients(id),
  -- How many times the recipe was made.
  batches numeric(10,4) not null check (batches > 0),
  -- In the output's base unit.
  expected_quantity numeric(16,4) not null,
  actual_quantity numeric(16,4) not null check (actual_quantity > 0),
  entered_quantity numeric(16,4) not null,
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null,
  storage_location_id uuid not null,
  expiry_date date,
  remarks text check (char_length(remarks) <= 500),
  issues jsonb not null default '[]',
  -- Confidential. Cost of everything used, taken from the ledger when posted.
  input_cost numeric(18,4),
  status public.production_status not null default 'pending',
  produced_by uuid not null references public.employee_profiles(id),
  produced_at timestamptz not null default now(),
  reviewed_by uuid references public.employee_profiles(id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 500),
  reversed_by uuid references public.employee_profiles(id),
  reversed_at timestamptz,
  reversal_reason text check (char_length(reversal_reason) <= 500),
  foreign key (storage_location_id, branch_id) references public.storage_locations (id, branch_id)
);
create index production_batches_branch_idx on public.production_batches (branch_id, produced_at desc);
create index production_batches_version_idx on public.production_batches (version_id);
create index production_batches_output_idx on public.production_batches (output_ingredient_id);
create index production_batches_location_idx on public.production_batches (storage_location_id, branch_id);
create index production_batches_produced_by_idx on public.production_batches (produced_by);
create index production_batches_reviewed_by_idx on public.production_batches (reviewed_by);
create index production_batches_reversed_by_idx on public.production_batches (reversed_by);

create table public.production_lines (
  batch_id uuid not null references public.production_batches(id),
  ingredient_id uuid not null references public.ingredients(id),
  expected_quantity numeric(16,4) not null,
  used_quantity numeric(16,4) not null check (used_quantity >= 0),
  entered_quantity numeric(16,4) not null,
  unit public.stock_unit not null,
  unit_factor numeric(14,6) not null,
  storage_location_id uuid references public.storage_locations(id),
  -- Confidential: per base unit, from the ledger.
  unit_cost numeric(18,6),
  primary key (batch_id, ingredient_id),
  check (used_quantity = 0 or storage_location_id is not null)
);
create index production_lines_ingredient_idx on public.production_lines (ingredient_id);
create index production_lines_location_idx on public.production_lines (storage_location_id);

-- ---------------------------------------------------------------- portion checks

create table public.portion_checks (
  id uuid primary key,
  number bigint not null unique default public.next_document_number('portion_check'),
  reference text not null generated always as ('PC-' || lpad(number::text, greatest(6, length(number::text)), '0')) stored,
  branch_id uuid not null references public.branches(id),
  version_id uuid not null references public.recipe_versions(id),
  size_id uuid not null references public.menu_item_sizes(id),
  standard_quantity numeric(14,4) not null check (standard_quantity > 0),
  actual_quantity numeric(14,4) not null check (actual_quantity > 0),
  unit public.stock_unit not null,
  tolerance_pct numeric(5,2) not null,
  variance_pct numeric(10,2) not null generated always as (round((actual_quantity - standard_quantity) / standard_quantity * 100, 2)) stored,
  is_outside boolean not null generated always as (abs(actual_quantity - standard_quantity) > standard_quantity * tolerance_pct / 100) stored,
  -- Confidential. Food cost of the standard portion at that moment. Null when a cost was missing.
  standard_cost numeric(18,6),
  reason text check (char_length(reason) <= 500),
  responsible_id uuid not null references public.employee_profiles(id),
  checked_by uuid not null references public.employee_profiles(id),
  checked_at timestamptz not null default now(),
  voided_by uuid references public.employee_profiles(id),
  voided_at timestamptz,
  void_reason text check (char_length(void_reason) <= 500)
);
create index portion_checks_branch_idx on public.portion_checks (branch_id, checked_at desc);
create index portion_checks_version_idx on public.portion_checks (version_id);
create index portion_checks_size_idx on public.portion_checks (size_id);
create index portion_checks_responsible_idx on public.portion_checks (responsible_id);
create index portion_checks_checked_by_idx on public.portion_checks (checked_by);
create index portion_checks_voided_by_idx on public.portion_checks (voided_by);

-- ---------------------------------------------------------------- closed tables

-- Recipes, costs and prices are confidential, so nobody reads or writes these tables directly. Every screen goes through
-- the functions below, which check the person, the branch and the module.
do $$
declare _table text;
begin
  foreach _table in array array['menu_categories', 'menu_items', 'menu_item_branches', 'menu_item_sizes', 'menu_item_add_ons', 'menu_combo_items',
    'menu_price_requests', 'menu_price_lines', 'recipes', 'recipe_versions', 'recipe_lines', 'recipe_cost_snapshots', 'production_batches',
    'production_lines', 'portion_checks'] loop
    execute format('revoke all on public.%I from anon, authenticated, service_role', _table);
    execute format('grant select on public.%I to service_role', _table);
    execute format('alter table public.%I enable row level security', _table);
  end loop;
end $$;

-- ---------------------------------------------------------------- who may do what

create function public.require_restaurant_permission(_permission text, _module text, _restaurant_id uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_do(_permission) or not public.can_use_module(_module)
    or _restaurant_id is null or _restaurant_id not in (select public.my_restaurant_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;

-- Nobody approves their own work, except the owner.
create function public.can_review_work(_permission text, _made_by uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_do(_permission) and (_made_by <> auth.uid() or public.my_role() = 'owner')
$$;

create function public.require_review(_permission text, _module text, _branch_id uuid, _made_by uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission(_permission, _module, _branch_id);
  if not public.can_review_work(_permission, _made_by) then raise exception 'own_request' using errcode = '42501'; end if;
end $$;

create function public.restaurant_branches(_restaurant_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id order by created_at, name), '{}') from public.branches where restaurant_id = _restaurant_id
$$;

create function public.person_name(_id uuid) returns text
language sql stable security definer set search_path = '' as $$ select full_name from public.employee_profiles where id = _id $$;

-- ---------------------------------------------------------------- menu: categories and items

create function public.save_menu_category(_id uuid, _restaurant_id uuid, _name text, _is_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _before public.menu_categories;
begin
  select * into _before from public.menu_categories where id = _id for update;
  _restaurant_id := coalesce(_before.restaurant_id, _restaurant_id);
  perform public.require_restaurant_permission('menu.manage', 'menu-management', _restaurant_id);
  if not _is_active and exists (select 1 from public.menu_items i join public.menu_item_branches b on b.menu_item_id = i.id
    where i.category_id = _id and b.status <> 'inactive') then raise exception 'category_in_use'; end if;
  insert into public.menu_categories (id, restaurant_id, name, is_active) values (_id, _restaurant_id, btrim(_name), _is_active)
    on conflict (id) do update set name = excluded.name, is_active = excluded.is_active;
  perform public.log_change('menu_category', _id, btrim(_name), public.restaurant_branches(_restaurant_id),
    case when _before.id is not null then jsonb_build_object('name', _before.name, 'is_active', _before.is_active) end,
    jsonb_build_object('name', btrim(_name), 'is_active', _is_active));
end $$;

-- "Halo-halo, Large", or just "Halo-halo" when the item has one size.
create function public.size_label(_size_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select i.name || case when (select count(*) from public.menu_item_sizes o where o.menu_item_id = i.id and o.is_active) > 1 then ', ' || s.name else '' end
  from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id where s.id = _size_id
$$;

create function public.menu_item_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', i.code, 'name', i.name, 'menu_kind', i.kind, 'menu_category', c.name, 'description', i.description,
    'photo', i.image_path is not null, 'target_food_cost_pct', i.target_food_cost_pct, 'dine_in', i.dine_in, 'takeout', i.takeout,
    'sizes', (select jsonb_agg(s.name order by s.position) from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active),
    'menu_status', (select coalesce(jsonb_agg(b.name || ': ' || m.status order by b.name), '[]') from public.menu_item_branches m
      join public.branches b on b.id = m.branch_id where m.menu_item_id = i.id),
    'add_ons', (select coalesce(jsonb_agg(a.name order by a.name), '[]') from public.menu_item_add_ons x join public.menu_items a on a.id = x.add_on_id
      where x.menu_item_id = i.id),
    'combo_items', (select coalesce(jsonb_agg(trim_scale(x.quantity) || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
      from public.menu_combo_items x where x.combo_id = i.id))
  from public.menu_items i join public.menu_categories c on c.id = i.category_id where i.id = _id
$$;

create function public.menu_image_uploaded(_path text, _restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select _path like _restaurant_id || '/%' and exists (select 1 from storage.objects o where o.bucket_id = 'menu-images' and o.name = _path)
$$;

-- _details: {"restaurant_id", "kind", "category_id", "name", "description", "image_path", "target_food_cost_pct", "dine_in", "takeout"}
-- _sizes: [{"id", "name"}] in order; a size left out is retired. _branches: [{"branch_id", "status"}].
-- _combo: [{"size_id", "quantity"}], for combos only. Prices are set separately, because they need approval.
create function public.save_menu_item(_id uuid, _details jsonb, _sizes jsonb, _branches jsonb, _add_on_ids uuid[], _combo jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  _current public.menu_items; _before jsonb; _restaurant_id uuid; _kind public.menu_item_kind; _row record; _position int := 0; _kept uuid[] := '{}';
  _image text := nullif(_details ->> 'image_path', '');
begin
  select * into _current from public.menu_items where id = _id for update;
  _restaurant_id := coalesce(_current.restaurant_id, (_details ->> 'restaurant_id')::uuid);
  _kind := coalesce(_current.kind, (_details ->> 'kind')::public.menu_item_kind);
  perform public.require_restaurant_permission('menu.manage', 'menu-management', _restaurant_id);
  if not exists (select 1 from public.menu_categories c where c.id = (_details ->> 'category_id')::uuid and c.restaurant_id = _restaurant_id) then
    raise exception 'category_required';
  end if;
  if not coalesce((_details ->> 'dine_in')::boolean, false) and not coalesce((_details ->> 'takeout')::boolean, false) then raise exception 'service_required'; end if;
  if _image is not null and _image is distinct from _current.image_path and not public.menu_image_uploaded(_image, _restaurant_id) then
    raise exception 'document_missing';
  end if;

  if _current.id is null then
    -- Menu items are never deleted, so the next number is the count plus one.
    perform pg_advisory_xact_lock(hashtextextended('menu-code:' || _restaurant_id, 0));
    insert into public.menu_items (id, restaurant_id, code, kind, category_id, name, description, image_path, target_food_cost_pct, dine_in, takeout)
      select _id, _restaurant_id, 'MENU-' || lpad((count(*) + 1)::text, greatest(4, length((count(*) + 1)::text)), '0'), _kind,
        (_details ->> 'category_id')::uuid, btrim(_details ->> 'name'), nullif(btrim(_details ->> 'description'), ''), _image,
        (_details ->> 'target_food_cost_pct')::numeric, (_details ->> 'dine_in')::boolean, (_details ->> 'takeout')::boolean
      from public.menu_items where restaurant_id = _restaurant_id;
  else
    _before := public.menu_item_snapshot(_id);
    update public.menu_items set category_id = (_details ->> 'category_id')::uuid, name = btrim(_details ->> 'name'),
      description = nullif(btrim(_details ->> 'description'), ''), image_path = _image, target_food_cost_pct = (_details ->> 'target_food_cost_pct')::numeric,
      dine_in = (_details ->> 'dine_in')::boolean, takeout = (_details ->> 'takeout')::boolean, updated_at = now() where id = _id;
  end if;

  _kept := array(select s.id from jsonb_to_recordset(_sizes) as s(id uuid));
  if cardinality(_kept) = 0 then raise exception 'size_required'; end if;
  if exists (select 1 from public.menu_combo_items c join public.menu_item_sizes s on s.id = c.size_id
    where s.menu_item_id = _id and s.is_active and not s.id = any(_kept)) then raise exception 'size_in_combo'; end if;
  update public.menu_item_sizes set is_active = false where menu_item_id = _id and not id = any(_kept);
  for _row in select * from jsonb_to_recordset(_sizes) as s(id uuid, name text) loop
    if exists (select 1 from public.menu_item_sizes where id = _row.id and menu_item_id <> _id) then raise exception 'not_found'; end if;
    insert into public.menu_item_sizes (id, menu_item_id, name, position) values (_row.id, _id, btrim(_row.name), _position)
      on conflict (id) do update set name = excluded.name, position = excluded.position, is_active = true;
    _position := _position + 1;
  end loop;

  for _row in select * from jsonb_to_recordset(_branches) as b(branch_id uuid, status public.menu_status) loop
    if _row.branch_id not in (select public.my_branch_ids()) or not exists (select 1 from public.branches where id = _row.branch_id and restaurant_id = _restaurant_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    insert into public.menu_item_branches (menu_item_id, branch_id, status) values (_id, _row.branch_id, _row.status)
      on conflict (menu_item_id, branch_id) do update set status = excluded.status;
  end loop;

  delete from public.menu_item_add_ons where menu_item_id = _id;
  if _kind = 'dish' then
    if exists (select 1 from unnest(_add_on_ids) as x(id) where not exists (
      select 1 from public.menu_items a where a.id = x.id and a.kind = 'add_on' and a.restaurant_id = _restaurant_id)) then raise exception 'not_found'; end if;
    insert into public.menu_item_add_ons (menu_item_id, add_on_id) select distinct _id, unnest(_add_on_ids);
  end if;
  delete from public.menu_combo_items where combo_id = _id;
  if _kind = 'combo' then
    -- A combo holds dishes and add-ons, never another combo, so it can never contain itself.
    if exists (select 1 from jsonb_to_recordset(_combo) as c(size_id uuid) where not exists (
      select 1 from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id
      where s.id = c.size_id and s.is_active and i.kind <> 'combo' and i.restaurant_id = _restaurant_id)) then raise exception 'combo_item'; end if;
    insert into public.menu_combo_items (combo_id, size_id, quantity)
      select _id, c.size_id, sum(c.quantity) from jsonb_to_recordset(_combo) as c(size_id uuid, quantity numeric) group by c.size_id;
    if not found then raise exception 'items_required'; end if;
  end if;

  perform public.log_change('menu_item', _id, btrim(_details ->> 'name'), public.restaurant_branches(_restaurant_id), _before, public.menu_item_snapshot(_id));
  return (select code from public.menu_items where id = _id);
end $$;

create function public.set_menu_status(_id uuid, _branch_id uuid, _status public.menu_status) returns void
language plpgsql security definer set search_path = '' as $$
declare _item public.menu_items; _before public.menu_status;
begin
  perform public.require_purchase_permission('menu.manage', 'menu-management', _branch_id);
  select i.* into _item from public.menu_items i join public.branches b on b.restaurant_id = i.restaurant_id where i.id = _id and b.id = _branch_id for update of i;
  if not found then raise exception 'not_found'; end if;
  select status into _before from public.menu_item_branches where menu_item_id = _id and branch_id = _branch_id;
  if _before = _status then return; end if;
  insert into public.menu_item_branches (menu_item_id, branch_id, status) values (_id, _branch_id, _status)
    on conflict (menu_item_id, branch_id) do update set status = excluded.status;
  perform public.log_stock_action('updated', 'menu_item', _id, _item.name, array[_branch_id],
    jsonb_build_object('menu_status', coalesce(_before, 'inactive')), jsonb_build_object('menu_status', _status));
end $$;

-- ---------------------------------------------------------------- menu: selling prices

create function public.menu_price(_size_id uuid, _branch_id uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select l.price from public.menu_price_lines l join public.menu_price_requests r on r.id = l.request_id
  where l.size_id = _size_id and r.branch_id = _branch_id and r.status = 'approved' order by r.reviewed_at desc, r.number desc limit 1
$$;

create function public.menu_price_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('menu_item', i.name, 'requested_by', public.person_name(r.requested_by), 'reason', r.reason,
    'selling_prices', (select jsonb_agg(public.size_label(l.size_id) || ': ' || coalesce('₱' || to_char(l.previous_price, 'FM999,999,990.00'), 'no price')
      || ' to ₱' || to_char(l.price, 'FM999,999,990.00') order by s.position)
      from public.menu_price_lines l join public.menu_item_sizes s on s.id = l.size_id where l.request_id = r.id)))
  from public.menu_price_requests r join public.menu_items i on i.id = r.menu_item_id where r.id = _id
$$;

create function public.decide_menu_prices(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.menu_price_requests;
begin
  -- The clock, not the start of the transaction, so the later of two approvals is the price.
  update public.menu_price_requests set status = case when _approve then 'approved' else 'rejected' end::public.menu_price_status,
    reviewed_by = auth.uid(), reviewed_at = clock_timestamp(), review_note = nullif(btrim(_note), '') where id = _id returning * into _request;
  perform public.log_stock_action(_request.status::text, 'menu_price', _id, _request.reference, array[_request.branch_id], null,
    public.menu_price_snapshot(_id) || jsonb_strip_nulls(jsonb_build_object('review_note', _request.review_note)));
end $$;

-- _prices: [{"size_id", "price"}]. Unchanged prices are left out. _id comes from the open form, so sending twice makes one request.
create function public.request_menu_prices(_id uuid, _menu_item_id uuid, _branch_id uuid, _reason text, _prices jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _count int;
begin
  perform public.require_purchase_permission('menu.manage', 'menu-management', _branch_id);
  if exists (select 1 from public.menu_price_requests where id = _id and requested_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.menu_price_requests where id = _id);
  end if;
  perform 1 from public.menu_items i join public.branches b on b.restaurant_id = i.restaurant_id where i.id = _menu_item_id and b.id = _branch_id for update of i;
  if not found then raise exception 'not_found'; end if;
  perform public.require_reason(_reason);
  if exists (select 1 from public.menu_price_requests where menu_item_id = _menu_item_id and branch_id = _branch_id and status = 'pending') then
    raise exception 'price_waiting' using errcode = '23505';
  end if;
  if exists (select 1 from jsonb_to_recordset(_prices) as p(size_id uuid, price numeric)
    where coalesce(p.price, 0) <= 0 or p.price <> round(p.price, 2)) then raise exception 'amount_required'; end if;
  if exists (select 1 from jsonb_to_recordset(_prices) as p(size_id uuid) where not exists (
    select 1 from public.menu_item_sizes s where s.id = p.size_id and s.menu_item_id = _menu_item_id and s.is_active)) then raise exception 'not_found'; end if;
  insert into public.menu_price_requests (id, menu_item_id, branch_id, reason, requested_by) values (_id, _menu_item_id, _branch_id, btrim(_reason), auth.uid());
  insert into public.menu_price_lines (request_id, size_id, price, previous_price)
    select _id, p.size_id, p.price, public.menu_price(p.size_id, _branch_id) from jsonb_to_recordset(_prices) as p(size_id uuid, price numeric)
    where p.price is distinct from public.menu_price(p.size_id, _branch_id);
  get diagnostics _count = row_count;
  if _count = 0 then raise exception 'price_unchanged'; end if;
  perform public.log_stock_action('submitted', 'menu_price', _id, (select reference from public.menu_price_requests where id = _id), array[_branch_id],
    null, public.menu_price_snapshot(_id));
  if public.my_role() = 'owner' then perform public.decide_menu_prices(_id, true, null); end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.menu_price_requests where id = _id);
end $$;

create function public.review_menu_prices(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.menu_price_requests;
begin
  select * into _request from public.menu_price_requests where id = _id for update;
  perform public.require_review('menu.approve', 'menu-management', _request.branch_id, _request.requested_by);
  if _request.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not _approve then perform public.require_reason(_note); end if;
  perform public.decide_menu_prices(_id, _approve, _note);
end $$;

create function public.cancel_menu_prices(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _request public.menu_price_requests;
begin
  select * into _request from public.menu_price_requests where id = _id for update;
  perform public.require_purchase_permission('menu.manage', 'menu-management', _request.branch_id);
  if _request.requested_by <> auth.uid() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if _request.status <> 'pending' then raise exception 'already_reviewed'; end if;
  update public.menu_price_requests set status = 'cancelled' where id = _id;
  perform public.log_stock_action('cancelled', 'menu_price', _id, _request.reference, array[_request.branch_id], null, null);
end $$;

-- ---------------------------------------------------------------- costs

-- What one base unit of every ingredient costs in a branch today: the weighted average of its stock, or its last known cost.
-- A prepared item that is out of stock costs what its approved recipe costs today, so price changes reach every dish at once.
-- Ingredients without a cost are left out: they are missing, never free.
create function public.current_costs(_branch_id uuid) returns table (item_id uuid, unit_cost numeric, estimated boolean)
language plpgsql stable security definer set search_path = '' as $$
declare _costs jsonb; _open uuid[]; _ready uuid[]; _estimated uuid[] := '{}'; _item uuid; _cost numeric;
begin
  with stock as materialized (
    select m.ingredient_id, sum(m.quantity) as quantity, sum(m.value) as value from public.stock_movements m where m.branch_id = _branch_id group by m.ingredient_id
  ), costs as (
    select s.ingredient_id, s.quantity, case when s.quantity > 0 then s.value / s.quantity else (
      select l.unit_cost from public.stock_movements l where l.ingredient_id = s.ingredient_id and l.branch_id = _branch_id order by l.id desc limit 1) end as cost
    from stock s
  )
  select coalesce((select jsonb_object_agg(c.ingredient_id, c.cost) from costs c where c.cost > 0), '{}'),
    array(select r.output_ingredient_id from public.recipes r
      join public.branches b on b.restaurant_id = r.restaurant_id and b.id = _branch_id
      join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved'
      where r.kind = 'batch' and not exists (select 1 from costs c where c.ingredient_id = r.output_ingredient_id and c.quantity > 0))
    into _costs, _open;
  -- Prepared items can be made from other prepared items, so work from the simplest one up.
  while cardinality(_open) > 0 loop
    _ready := array(select o.id from unnest(_open) as o(id) where not exists (
      select 1 from public.recipes r join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved'
      join public.recipe_lines l on l.version_id = v.id where r.output_ingredient_id = o.id and l.ingredient_id = any(_open)));
    exit when cardinality(_ready) = 0;
    foreach _item in array _ready loop
      select case when bool_and(_costs ? l.ingredient_id::text) then sum(l.base_quantity * (_costs ->> l.ingredient_id::text)::numeric) / v.output_base end into _cost
        from public.recipes r join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved'
        join public.recipe_lines l on l.version_id = v.id where r.output_ingredient_id = _item group by v.output_base;
      if _cost > 0 then
        _costs := _costs || jsonb_build_object(_item, _cost);
        _estimated := _estimated || _item;
      end if;
    end loop;
    _open := array(select unnest(_open) except select unnest(_ready));
  end loop;
  return query select c.key::uuid, c.value::numeric, c.key::uuid = any(_estimated) from jsonb_each_text(_costs) c;
end $$;

-- Cost of recipes in a branch today: every approved one, or only _version_id. Food is per standard serving, or per base unit of a
-- prepared item. Packaging is per item sold. A recipe with a missing cost has no cost at all, and says what is missing.
create function public.version_costs(_branch_id uuid, _version_id uuid default null)
returns table (version_id uuid, food numeric, packaging_dine_in numeric, packaging_takeout numeric, missing text[], estimated boolean)
language sql stable security definer set search_path = '' as $$
  with costs as materialized (select * from public.current_costs(_branch_id))
  select v.id,
    case when bool_and(c.unit_cost is not null) filter (where not l.is_packaging)
      then sum(l.base_quantity * c.unit_cost) filter (where not l.is_packaging) / coalesce(v.output_base, v.servings) end,
    case when coalesce(bool_and(c.unit_cost is not null) filter (where l.is_packaging and not l.takeout_only), true)
      then coalesce(sum(l.base_quantity * c.unit_cost) filter (where l.is_packaging and not l.takeout_only), 0) end,
    case when coalesce(bool_and(c.unit_cost is not null) filter (where l.is_packaging), true)
      then coalesce(sum(l.base_quantity * c.unit_cost) filter (where l.is_packaging), 0) end,
    coalesce(array_agg(i.name order by i.name) filter (where c.unit_cost is null), '{}'), coalesce(bool_or(c.estimated), false)
  from public.recipe_versions v join public.recipes r on r.id = v.recipe_id
  join public.branches b on b.id = _branch_id and b.restaurant_id = r.restaurant_id
  join public.recipe_lines l on l.version_id = v.id join public.ingredients i on i.id = l.ingredient_id
  left join costs c on c.item_id = l.ingredient_id
  where case when _version_id is null then v.status = 'approved' else v.id = _version_id end
  group by v.id
$$;

-- For the point of sale, later. What selling one item takes from stock, by the recipe that was approved at that moment.
-- Prepared items are taken as they are: their raw ingredients already left stock when the batch was made.
-- Post each row with post_stock_movement and a source key such as "sale:<sale line>:<ingredient>". The key makes a second
-- deduction impossible, and a cancellation or refund is the reversal of those same movements.
create function public.menu_item_usage(_size_id uuid, _takeout boolean, _at timestamptz default clock_timestamp())
returns table (version_id uuid, item_id uuid, quantity numeric)
language plpgsql stable security definer set search_path = '' as $$
declare _part record; _version record;
begin
  for _part in
    select s.id, s.menu_item_id, 1::numeric as amount from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id
      where s.id = _size_id and i.kind <> 'combo'
    union all
    select s.id, s.menu_item_id, c.quantity from public.menu_item_sizes o join public.menu_combo_items c on c.combo_id = o.menu_item_id
      join public.menu_item_sizes s on s.id = c.size_id where o.id = _size_id
  loop
    select v.id, v.servings, (v.sizes ->> _part.id::text)::numeric as portion into _version
      from public.recipes r join public.recipe_versions v on v.recipe_id = r.id
      where r.menu_item_id = _part.menu_item_id and v.approved_at <= _at and (v.replaced_at is null or v.replaced_at > _at);
    if not found or _version.portion is null then raise exception 'no_recipe' using detail = public.size_label(_part.id); end if;
    return query select _version.id, l.ingredient_id,
        round(_part.amount * case when l.is_packaging then l.base_quantity else l.base_quantity / _version.servings * _version.portion end, 6)
      from public.recipe_lines l where l.version_id = _version.id and (not l.takeout_only or _takeout);
  end loop;
end $$;

-- ---------------------------------------------------------------- recipes

create function public.recipe_subject(_recipe_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(m.name, i.name) from public.recipes r left join public.menu_items m on m.id = r.menu_item_id
  left join public.ingredients i on i.id = r.output_ingredient_id where r.id = _recipe_id
$$;

create function public.recipe_snapshot(_version_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'recipe_name', v.name, 'recipe_for', public.recipe_subject(v.recipe_id), 'recipe_version', v.version, 'servings', trim_scale(v.servings),
    'serving_size', trim_scale(v.serving_size) || ' ' || v.serving_unit, 'makes', trim_scale(v.output_quantity) || ' ' || v.output_unit,
    'cooking_yield_pct', trim_scale(v.cooking_yield_pct), 'tolerance_pct', trim_scale(v.tolerance_pct),
    'size_servings', (select jsonb_agg(s.name || ': ' || trim_scale((v.sizes ->> s.id::text)::numeric) order by s.position)
      from public.menu_item_sizes s where v.sizes ? s.id::text and (select count(*) from jsonb_object_keys(v.sizes)) > 1),
    'ingredients', (select jsonb_agg(i.name || ': ' || trim_scale(l.quantity) || ' ' || l.unit || case when l.loss_pct > 0 then ', ' || trim_scale(l.loss_pct) || '% lost' else '' end order by l.position)
      from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = v.id and not l.is_packaging),
    'packaging', (select jsonb_agg(i.name || ': ' || trim_scale(l.quantity) || ' ' || l.unit || case when l.takeout_only then ', takeout only' else '' end order by l.position)
      from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = v.id and l.is_packaging),
    'instructions', v.instructions, 'reason', v.change_note, 'made_by', public.person_name(v.created_by)))
  from public.recipe_versions v where v.id = _version_id
$$;

-- True when making this prepared item would need the item itself, directly or through other prepared items.
create function public.recipe_loops(_version_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive used(id) as (
    select l.ingredient_id from public.recipe_lines l where l.version_id = _version_id
    union
    select l.ingredient_id from used u join public.recipes r on r.output_ingredient_id = u.id
      join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved' join public.recipe_lines l on l.version_id = v.id
  )
  select exists (select 1 from used u join public.recipes r on r.output_ingredient_id = u.id
    join public.recipe_versions v on v.recipe_id = r.id where v.id = _version_id)
$$;

create function public.decide_recipe(_version_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _version public.recipe_versions; _recipe public.recipes; _line record; _branch uuid; _before jsonb; _after jsonb; _old jsonb; _new jsonb;
begin
  select r.* into _recipe from public.recipes r join public.recipe_versions v on v.recipe_id = r.id where v.id = _version_id;
  if _approve then
    -- One approval at a time per restaurant, so two recipes cannot be approved into a circle at the same moment.
    perform pg_advisory_xact_lock(hashtextextended('recipe-approval:' || _recipe.restaurant_id, 0));
    if public.recipe_loops(_version_id) then raise exception 'recipe_loop'; end if;
    for _line in select l.*, i.name, i.is_active from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = _version_id for share of i loop
      if not _line.is_active then raise exception 'ingredient_inactive' using detail = _line.name; end if;
      if _line.unit_factor is distinct from public.unit_factor(_line.ingredient_id, _line.unit) then raise exception 'conversion_changed' using detail = _line.name; end if;
    end loop;
    select public.recipe_snapshot(v.id) into _before from public.recipe_versions v where v.recipe_id = _recipe.id and v.status = 'approved';
    update public.recipe_versions set status = 'replaced', replaced_at = now() where recipe_id = _recipe.id and status = 'approved';
  end if;
  update public.recipe_versions set status = case when _approve then 'approved' else 'rejected' end::public.recipe_status, reviewed_by = auth.uid(),
    reviewed_at = now(), approved_at = case when _approve then now() end, review_note = nullif(btrim(_note), '') where id = _version_id returning * into _version;
  if _approve then
    foreach _branch in array public.restaurant_branches(_recipe.restaurant_id) loop
      insert into public.recipe_cost_snapshots (version_id, branch_id, food_cost, packaging_dine_in, packaging_takeout, missing, lines)
        select c.version_id, _branch, c.food, c.packaging_dine_in, c.packaging_takeout, c.missing,
          (select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'unit_cost', x.unit_cost) order by l.position)
            from public.recipe_lines l left join public.current_costs(_branch) x on x.item_id = l.ingredient_id where l.version_id = _version_id)
        from public.version_costs(_branch, _version_id) c;
    end loop;
  end if;
  _after := public.recipe_snapshot(_version_id);
  if _before is null then _new := _after;
  else
    select jsonb_object_agg(k.key, _before -> k.key), jsonb_object_agg(k.key, _after -> k.key) into _old, _new
      from (select jsonb_object_keys(_before || _after) as key) k where _before -> k.key is distinct from _after -> k.key;
  end if;
  perform public.log_stock_action(_version.status::text, 'recipe', _recipe.id, _recipe.reference || ', version ' || _version.version,
    public.restaurant_branches(_recipe.restaurant_id), _old, _new || jsonb_strip_nulls(jsonb_build_object('review_note', _version.review_note)));
end $$;

-- Saves a draft, or sends it for approval. An approved version never changes: saving over it is a new version.
-- _details: {"restaurant_id", "kind", "menu_item_id", "output_ingredient_id", "name", "servings", "serving_size", "serving_unit", "sizes",
--   "output_quantity", "output_unit", "cooking_yield_pct", "tolerance_pct", "instructions", "change_note"}
-- _lines: [{"ingredient_id", "quantity", "unit", "loss_pct", "is_packaging", "takeout_only"}] in order.
create function public.save_recipe(_version_id uuid, _recipe_id uuid, _details jsonb, _lines jsonb, _submit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _recipe public.recipes; _version public.recipe_versions; _new public.recipe_versions; _restaurant_id uuid; _line record; _item public.ingredients;
  _factor numeric; _position int := 0; _seen uuid[] := '{}'; _reference text; _settings public.restaurant_settings;
begin
  select * into _recipe from public.recipes where id = _recipe_id for update;
  _restaurant_id := coalesce(_recipe.restaurant_id, (_details ->> 'restaurant_id')::uuid);
  perform public.require_restaurant_permission('recipes.manage', 'recipe-management', _restaurant_id);
  select * into _version from public.recipe_versions where id = _version_id for update;
  if _version.id is not null then
    if _version.recipe_id <> _recipe_id or (_version.created_by <> auth.uid() and public.my_role() <> 'owner') then raise exception 'not_allowed' using errcode = '42501'; end if;
    if _version.status <> 'draft' then
      return jsonb_build_object('reference', _recipe.reference, 'version', _version.version, 'status', _version.status);
    end if;
  end if;
  select * into _settings from public.restaurant_settings where restaurant_id = _restaurant_id;

  if _recipe.id is null then
    if _details ->> 'kind' = 'menu' then
      if not exists (select 1 from public.menu_items i where i.id = (_details ->> 'menu_item_id')::uuid and i.restaurant_id = _restaurant_id and i.kind <> 'combo') then
        raise exception 'not_found';
      end if;
      if exists (select 1 from public.recipes where menu_item_id = (_details ->> 'menu_item_id')::uuid) then raise exception 'has_recipe' using errcode = '23505'; end if;
      insert into public.recipes (id, restaurant_id, kind, menu_item_id) values (_recipe_id, _restaurant_id, 'menu', (_details ->> 'menu_item_id')::uuid) returning * into _recipe;
    else
      if not exists (select 1 from public.ingredients i where i.id = (_details ->> 'output_ingredient_id')::uuid and i.restaurant_id = _restaurant_id
        and i.is_active and i.category::text = 'prepared') then raise exception 'not_prepared'; end if;
      if exists (select 1 from public.recipes where output_ingredient_id = (_details ->> 'output_ingredient_id')::uuid) then raise exception 'has_recipe' using errcode = '23505'; end if;
      insert into public.recipes (id, restaurant_id, kind, output_ingredient_id) values (_recipe_id, _restaurant_id, 'batch', (_details ->> 'output_ingredient_id')::uuid) returning * into _recipe;
    end if;
  end if;
  if exists (select 1 from public.recipe_versions where recipe_id = _recipe_id and status in ('draft', 'pending') and id <> _version_id) then
    raise exception 'recipe_open' using errcode = '23505';
  end if;

  _new.name := btrim(coalesce(_details ->> 'name', ''));
  if _new.name = '' then raise exception 'name_required'; end if;
  _new.serving_size := (_details ->> 'serving_size')::numeric;
  _new.serving_unit := (_details ->> 'serving_unit')::public.stock_unit;
  if _recipe.kind = 'menu' then
    _new.servings := (_details ->> 'servings')::numeric;
    -- Only sizes of this item count, and an item with one size is one standard serving.
    select coalesce(jsonb_object_agg(s.id, (_details -> 'sizes' ->> s.id::text)::numeric) filter (where (_details -> 'sizes' ->> s.id::text)::numeric > 0), '{}') into _new.sizes
      from public.menu_item_sizes s where s.menu_item_id = _recipe.menu_item_id and s.is_active;
  else
    _new.sizes := '{}';
    _new.output_quantity := (_details ->> 'output_quantity')::numeric;
    _new.output_unit := (_details ->> 'output_unit')::public.stock_unit;
    if _new.output_quantity is not null then
      _factor := public.unit_factor(_recipe.output_ingredient_id, _new.output_unit);
      if _factor is null then raise exception 'unit_not_allowed' using detail = public.recipe_subject(_recipe_id); end if;
      _new.output_base := round(_new.output_quantity * _factor, 4);
      if _new.serving_size is not null and public.unit_factor(_recipe.output_ingredient_id, _new.serving_unit) is null then
        raise exception 'unit_not_allowed' using detail = public.recipe_subject(_recipe_id);
      end if;
    end if;
  end if;

  insert into public.recipe_versions (id, recipe_id, version, name, servings, serving_size, serving_unit, sizes, output_quantity, output_unit, output_base,
      cooking_yield_pct, tolerance_pct, instructions, change_note, created_by)
    values (_version_id, _recipe_id, coalesce(_version.version, (select coalesce(max(version), 0) + 1 from public.recipe_versions where recipe_id = _recipe_id)),
      _new.name, _new.servings, _new.serving_size, case when _new.serving_size is not null then _new.serving_unit end, _new.sizes, _new.output_quantity,
      case when _new.output_quantity is not null then _new.output_unit end, _new.output_base, coalesce((_details ->> 'cooking_yield_pct')::numeric, 100),
      coalesce((_details ->> 'tolerance_pct')::numeric, case when _recipe.kind = 'menu' then _settings.portion_tolerance_pct else _settings.yield_tolerance_pct end),
      nullif(btrim(_details ->> 'instructions'), ''), nullif(btrim(_details ->> 'change_note'), ''), auth.uid())
    on conflict (id) do update set name = excluded.name, servings = excluded.servings, serving_size = excluded.serving_size, serving_unit = excluded.serving_unit,
      sizes = excluded.sizes, output_quantity = excluded.output_quantity, output_unit = excluded.output_unit, output_base = excluded.output_base,
      cooking_yield_pct = excluded.cooking_yield_pct, tolerance_pct = excluded.tolerance_pct, instructions = excluded.instructions, change_note = excluded.change_note;

  delete from public.recipe_lines where version_id = _version_id;
  for _line in select * from jsonb_to_recordset(_lines) as l(ingredient_id uuid, quantity numeric, unit public.stock_unit, loss_pct numeric, is_packaging boolean, takeout_only boolean) loop
    select * into _item from public.ingredients where id = _line.ingredient_id and restaurant_id = _restaurant_id for share;
    if not found then raise exception 'not_found'; end if;
    if not _item.is_active then raise exception 'ingredient_inactive' using detail = _item.name; end if;
    if _item.id = any(_seen) then raise exception 'item_repeated' using detail = _item.name; end if;
    _seen := _seen || _item.id;
    _factor := public.unit_factor(_item.id, _line.unit);
    if _factor is null then raise exception 'unit_not_allowed' using detail = _item.name; end if;
    if round(coalesce(_line.quantity, 0), 4) <= 0 then raise exception 'quantity_required' using detail = _item.name; end if;
    if coalesce(_line.loss_pct, 0) < 0 or coalesce(_line.loss_pct, 0) >= 100 then raise exception 'loss_invalid' using detail = _item.name; end if;
    insert into public.recipe_lines (version_id, ingredient_id, position, quantity, unit, unit_factor, loss_pct, base_quantity, is_packaging, takeout_only)
      values (_version_id, _item.id, _position, round(_line.quantity, 4), _line.unit, _factor, round(coalesce(_line.loss_pct, 0), 2),
        round(round(_line.quantity, 4) * _factor / (1 - round(coalesce(_line.loss_pct, 0), 2) / 100), 6),
        coalesce(_line.is_packaging, false) and _recipe.kind = 'menu', coalesce(_line.is_packaging and _line.takeout_only, false) and _recipe.kind = 'menu');
    _position := _position + 1;
  end loop;
  if _recipe.output_ingredient_id = any(_seen) or public.recipe_loops(_version_id) then raise exception 'recipe_loop'; end if;

  if _submit then
    select * into _new from public.recipe_versions where id = _version_id;
    if not exists (select 1 from public.recipe_lines where version_id = _version_id and not is_packaging) then raise exception 'items_required'; end if;
    if _recipe.kind = 'menu' then
      if _new.servings is null or _new.serving_size is null or _new.serving_unit is null then raise exception 'servings_required'; end if;
      if exists (select 1 from public.menu_item_sizes s where s.menu_item_id = _recipe.menu_item_id and s.is_active and not _new.sizes ? s.id::text) then
        raise exception 'size_servings';
      end if;
    elsif _new.output_quantity is null then raise exception 'output_required'; end if;
    if _new.version > 1 then perform public.require_reason(_new.change_note); end if;
    update public.recipe_versions set status = 'pending', submitted_at = now() where id = _version_id;
    perform public.log_stock_action('submitted', 'recipe', _recipe_id, _recipe.reference || ', version ' || _new.version, public.restaurant_branches(_restaurant_id),
      null, public.recipe_snapshot(_version_id));
    if public.my_role() = 'owner' then perform public.decide_recipe(_version_id, true, null); end if;
  end if;
  return (select jsonb_build_object('reference', _recipe.reference, 'version', version, 'status', status) from public.recipe_versions where id = _version_id);
end $$;

create function public.review_recipe(_version_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _version public.recipe_versions; _recipe public.recipes;
begin
  select r.* into _recipe from public.recipes r where r.id = (select recipe_id from public.recipe_versions where id = _version_id) for update;
  select * into _version from public.recipe_versions where id = _version_id for update;
  perform public.require_restaurant_permission('recipes.approve', 'recipe-management', _recipe.restaurant_id);
  if not public.can_review_work('recipes.approve', _version.created_by) then raise exception 'own_request' using errcode = '42501'; end if;
  if _version.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not _approve then perform public.require_reason(_note); end if;
  perform public.decide_recipe(_version_id, _approve, _note);
end $$;

create function public.cancel_recipe_version(_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _version public.recipe_versions; _recipe public.recipes;
begin
  select * into _version from public.recipe_versions where id = _version_id for update;
  select * into _recipe from public.recipes where id = _version.recipe_id;
  perform public.require_restaurant_permission('recipes.manage', 'recipe-management', _recipe.restaurant_id);
  if _version.created_by <> auth.uid() and public.my_role() <> 'owner' then raise exception 'not_allowed' using errcode = '42501'; end if;
  if _version.status not in ('draft', 'pending') then raise exception 'already_reviewed'; end if;
  update public.recipe_versions set status = 'cancelled' where id = _version_id;
  perform public.log_stock_action('cancelled', 'recipe', _recipe.id, _recipe.reference || ', version ' || _version.version, public.restaurant_branches(_recipe.restaurant_id), null, null);
end $$;

-- ---------------------------------------------------------------- production batches

create function public.production_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'prepared_item', o.name, 'recipe_version', v.version, 'batches', trim_scale(p.batches),
    'expected_quantity', trim_scale(p.expected_quantity) || ' ' || o.base_unit, 'actual_quantity', trim_scale(p.actual_quantity) || ' ' || o.base_unit,
    'yield_pct', trim_scale(round(p.actual_quantity / p.expected_quantity * 100, 2)), 'batch_cost', round(p.input_cost, 2),
    'produced_by', public.person_name(p.produced_by), 'reason', p.remarks,
    'ingredients_used', (select jsonb_agg(i.name || ': ' || trim_scale(l.used_quantity) || ' ' || i.base_unit
        || case when l.used_quantity <> l.expected_quantity then ', recipe says ' || trim_scale(l.expected_quantity) || ' ' || i.base_unit else '' end order by i.name)
      from public.production_lines l join public.ingredients i on i.id = l.ingredient_id where l.batch_id = p.id)))
  from public.production_batches p join public.ingredients o on o.id = p.output_ingredient_id join public.recipe_versions v on v.id = p.version_id where p.id = _id
$$;

-- Takes the ingredients out of stock and puts the finished item in, at exactly what the ingredients cost.
create function public.post_production(_id uuid, _approved_by uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _batch public.production_batches; _line record; _output public.ingredients; _reason text; _movement bigint; _cost numeric := 0;
begin
  select * into _batch from public.production_batches where id = _id;
  select * into _output from public.ingredients where id = _batch.output_ingredient_id;
  _reason := _batch.reference || ', ' || _output.name;
  -- Always lock in the same order, so two batches can never wait for each other.
  insert into public.ingredient_branches (ingredient_id, branch_id)
    select x.id, _batch.branch_id from (select ingredient_id as id from public.production_lines where batch_id = _id union select _output.id) x order by x.id on conflict do nothing;
  perform 1 from public.ingredient_branches b where b.branch_id = _batch.branch_id
    and (b.ingredient_id = _output.id or b.ingredient_id in (select ingredient_id from public.production_lines where batch_id = _id)) order by b.ingredient_id for update;

  for _line in select l.*, i.name from public.production_lines l join public.ingredients i on i.id = l.ingredient_id where l.batch_id = _id and l.used_quantity > 0 order by l.ingredient_id loop
    if _line.unit_factor is distinct from public.unit_factor(_line.ingredient_id, _line.unit) then raise exception 'conversion_changed' using detail = _line.name; end if;
    _movement := public.post_stock_movement('production:' || _id || ':' || _line.ingredient_id, 'consumption', _batch.branch_id, _line.storage_location_id,
      _line.ingredient_id, -_line.entered_quantity, _line.unit, null, _reason, _batch.produced_by, _approved_by);
    update public.production_lines set unit_cost = (select m.unit_cost from public.stock_movements m where m.id = _movement) where batch_id = _id and ingredient_id = _line.ingredient_id;
    _cost := _cost - (select m.value from public.stock_movements m where m.id = _movement);
  end loop;
  if _batch.unit_factor is distinct from public.unit_factor(_output.id, _batch.unit) then raise exception 'conversion_changed' using detail = _output.name; end if;
  perform public.post_stock_movement('production:' || _id || ':output', 'production', _batch.branch_id, _batch.storage_location_id, _output.id,
    _batch.entered_quantity, _batch.unit, _cost / _batch.entered_quantity, _reason, _batch.produced_by, _approved_by);
  update public.production_batches set status = 'posted', input_cost = _cost, reviewed_by = _approved_by,
    reviewed_at = case when _approved_by is not null then now() end, review_note = nullif(btrim(_note), '') where id = _id;
  perform public.log_stock_action('posted', 'production_batch', _id, _batch.reference, array[_batch.branch_id], null,
    public.production_snapshot(_id) || jsonb_strip_nulls(jsonb_build_object('review_note', nullif(btrim(_note), ''))));
end $$;

-- _lines: [{"ingredient_id", "quantity", "unit", "storage_location_id"}], one for every ingredient of the recipe; 0 when it was not used.
-- _id comes from the open form: sending it twice returns the first result, so one batch changes stock once.
create function public.record_production(
  _id uuid, _recipe_id uuid, _branch_id uuid, _batches numeric, _actual_quantity numeric, _unit public.stock_unit, _location_id uuid,
  _expiry_date date, _remarks text, _lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  _version public.recipe_versions; _output public.ingredients; _factor numeric; _needed record; _given record; _used numeric; _expected numeric; _actual numeric;
  _issues jsonb := '[]'; _rule public.production_rule;
begin
  perform public.require_purchase_permission('production.record', 'recipe-management', _branch_id);
  if exists (select 1 from public.production_batches where id = _id and produced_by = auth.uid()) then
    return (select jsonb_build_object('reference', reference, 'status', status) from public.production_batches where id = _id);
  end if;
  select v.* into _version from public.recipe_versions v join public.recipes r on r.id = v.recipe_id join public.branches b on b.restaurant_id = r.restaurant_id
    where r.id = _recipe_id and r.kind = 'batch' and v.status = 'approved' and b.id = _branch_id for share of v;
  if not found then raise exception 'recipe_not_approved'; end if;
  select i.* into _output from public.ingredients i join public.recipes r on r.output_ingredient_id = i.id where r.id = _recipe_id;
  select t.production_rule into _rule from public.restaurant_settings t where t.restaurant_id = _output.restaurant_id;
  if coalesce(_batches, 0) <= 0 then raise exception 'batches_required'; end if;
  _factor := public.unit_factor(_output.id, _unit);
  if _factor is null then raise exception 'unit_not_allowed' using detail = _output.name; end if;
  _actual := round(_actual_quantity * _factor, 4);
  if coalesce(_actual, 0) <= 0 then raise exception 'quantity_required' using detail = _output.name; end if;
  if not exists (select 1 from public.storage_locations l where l.id = _location_id and l.branch_id = _branch_id and l.is_active) then
    raise exception 'location_unavailable' using detail = _output.name;
  end if;
  if _expiry_date < public.manila_today() then raise exception 'expired' using detail = _output.name; end if;
  _expected := round(_version.output_base * _batches, 4);

  insert into public.production_batches (id, branch_id, version_id, output_ingredient_id, batches, expected_quantity, actual_quantity, entered_quantity, unit,
      unit_factor, storage_location_id, expiry_date, remarks, produced_by)
    values (_id, _branch_id, _version.id, _output.id, _batches, _expected, _actual, round(_actual_quantity, 4), _unit, _factor, _location_id, _expiry_date,
      nullif(btrim(_remarks), ''), auth.uid());
  if exists (select 1 from jsonb_to_recordset(_lines) as l(ingredient_id uuid) where not exists (
    select 1 from public.recipe_lines r where r.version_id = _version.id and r.ingredient_id = l.ingredient_id)) then raise exception 'not_in_recipe'; end if;

  if abs(_actual - _expected) > _expected * _version.tolerance_pct / 100 then
    _issues := _issues || jsonb_build_object('code', 'yield', 'item', _output.name, 'expected', _expected, 'actual', _actual, 'unit', _output.base_unit);
  end if;
  for _needed in select l.*, i.name, i.base_unit from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = _version.id order by l.position loop
    select * into _given from jsonb_to_recordset(_lines) as l(ingredient_id uuid, quantity numeric, unit public.stock_unit, storage_location_id uuid)
      where l.ingredient_id = _needed.ingredient_id;
    if not found or _given.quantity is null or _given.quantity < 0 then raise exception 'used_required' using detail = _needed.name; end if;
    _factor := public.unit_factor(_needed.ingredient_id, _given.unit);
    if _factor is null then raise exception 'unit_not_allowed' using detail = _needed.name; end if;
    _used := round(_given.quantity * _factor, 4);
    if _used > 0 and not exists (select 1 from public.storage_locations l where l.id = _given.storage_location_id and l.branch_id = _branch_id and l.is_active) then
      raise exception 'location_unavailable' using detail = _needed.name;
    end if;
    insert into public.production_lines (batch_id, ingredient_id, expected_quantity, used_quantity, entered_quantity, unit, unit_factor, storage_location_id)
      values (_id, _needed.ingredient_id, round(_needed.base_quantity * _batches, 4), _used, round(_given.quantity, 4), _given.unit, _factor,
        case when _used > 0 then _given.storage_location_id end);
    if abs(_used - _needed.base_quantity * _batches) > _needed.base_quantity * _batches * _version.tolerance_pct / 100 + 0.0001 then
      _issues := _issues || jsonb_build_object('code', 'used', 'item', _needed.name, 'expected', round(_needed.base_quantity * _batches, 4), 'actual', _used, 'unit', _needed.base_unit);
    end if;
  end loop;
  if not exists (select 1 from public.production_lines where batch_id = _id and used_quantity > 0) then raise exception 'items_required'; end if;
  if _issues <> '[]' then perform public.require_reason(_remarks); end if;
  update public.production_batches set issues = _issues where id = _id;

  if public.my_role() = 'owner' then perform public.post_production(_id, auth.uid(), null);
  elsif _rule = 'never' or (_rule = 'difference' and _issues = '[]') then perform public.post_production(_id, null, null);
  else
    perform public.log_stock_action('submitted', 'production_batch', _id, (select reference from public.production_batches where id = _id), array[_branch_id], null, public.production_snapshot(_id));
  end if;
  return (select jsonb_build_object('reference', reference, 'status', status) from public.production_batches where id = _id);
end $$;

create function public.review_production(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _batch public.production_batches;
begin
  select * into _batch from public.production_batches where id = _id for update;
  perform public.require_review('production.approve', 'recipe-management', _batch.branch_id, _batch.produced_by);
  if _batch.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if _approve then perform public.post_production(_id, auth.uid(), _note);
  else
    perform public.require_reason(_note);
    update public.production_batches set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = btrim(_note) where id = _id;
    perform public.log_stock_action('rejected', 'production_batch', _id, _batch.reference, array[_batch.branch_id], null,
      public.production_snapshot(_id) || jsonb_build_object('review_note', btrim(_note)));
  end if;
end $$;

-- Takes the finished item back out and returns the ingredients. Only possible while the finished item is still in stock.
create function public.reverse_production(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _batch public.production_batches; _movement public.stock_movements;
begin
  select * into _batch from public.production_batches where id = _id for update;
  perform public.require_review('production.approve', 'recipe-management', _batch.branch_id, _batch.produced_by);
  if _batch.status <> 'posted' then raise exception 'cannot_reverse'; end if;
  perform public.require_reason(_reason);
  perform 1 from public.ingredient_branches b where b.branch_id = _batch.branch_id
    and (b.ingredient_id = _batch.output_ingredient_id or b.ingredient_id in (select ingredient_id from public.production_lines where batch_id = _id)) order by b.ingredient_id for update;
  for _movement in select m.* from public.stock_movements m
    where m.source_key in (select 'production:' || _id || ':output' union all select 'production:' || _id || ':' || l.ingredient_id from public.production_lines l where l.batch_id = _id)
    order by m.quantity > 0 desc, m.ingredient_id loop
    perform public.post_stock_movement('production-reversal:' || _movement.id, 'reversal', _movement.branch_id, _movement.storage_location_id, _movement.ingredient_id,
      null, _movement.unit, null, _batch.reference || ' reversed: ' || left(btrim(_reason), 440), auth.uid(), auth.uid(), _movement.id);
  end loop;
  update public.production_batches set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = btrim(_reason) where id = _id;
  perform public.log_stock_action('reversed', 'production_batch', _id, _batch.reference, array[_batch.branch_id], null,
    public.production_snapshot(_id) || jsonb_build_object('reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- portion checks

create function public.portion_snapshot(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('menu_item', public.size_label(c.size_id), 'standard_portion', trim_scale(c.standard_quantity) || ' ' || c.unit,
    'actual_portion', trim_scale(c.actual_quantity) || ' ' || c.unit, 'variance_pct', trim_scale(c.variance_pct), 'responsible', public.person_name(c.responsible_id), 'reason', c.reason))
  from public.portion_checks c where c.id = _id
$$;

-- Active people of a branch, to say who served the portion.
create function public.list_branch_staff(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('portions.record', 'recipe-management', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]')
    from public.employee_profiles p join public.user_roles r on r.user_id = p.id
    where p.is_active and (r.role = 'owner' or exists (select 1 from public.user_branch_assignments a where a.user_id = p.id and a.branch_id = _branch_id)));
end $$;

create function public.record_portion_check(_id uuid, _branch_id uuid, _size_id uuid, _actual numeric, _responsible_id uuid, _reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _version public.recipe_versions; _portion numeric; _food numeric;
begin
  perform public.require_purchase_permission('portions.record', 'recipe-management', _branch_id);
  if not exists (select 1 from public.portion_checks where id = _id and checked_by = auth.uid()) then
    select v.* into _version from public.menu_item_sizes s join public.recipes r on r.menu_item_id = s.menu_item_id
      join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved' join public.branches b on b.restaurant_id = r.restaurant_id
      where s.id = _size_id and s.is_active and b.id = _branch_id;
    _portion := (_version.sizes ->> _size_id::text)::numeric;
    if _portion is null then raise exception 'no_recipe'; end if;
    if round(coalesce(_actual, 0), 4) <= 0 then raise exception 'portion_required'; end if;
    if not exists (select 1 from jsonb_to_recordset(public.list_branch_staff(_branch_id)) as p(id uuid) where p.id = _responsible_id) then raise exception 'person_required'; end if;
    select c.food into _food from public.version_costs(_branch_id, _version.id) c;
    insert into public.portion_checks (id, branch_id, version_id, size_id, standard_quantity, actual_quantity, unit, tolerance_pct, standard_cost, reason, responsible_id, checked_by)
      values (_id, _branch_id, _version.id, _size_id, round(_version.serving_size * _portion, 4), round(_actual, 4), _version.serving_unit, _version.tolerance_pct,
        _food * _portion, nullif(btrim(_reason), ''), _responsible_id, auth.uid());
    if (select is_outside and reason is null from public.portion_checks where id = _id) then raise exception 'reason_required'; end if;
    perform public.log_stock_action('created', 'portion_check', _id, (select reference from public.portion_checks where id = _id), array[_branch_id], null, public.portion_snapshot(_id));
  end if;
  return (select jsonb_build_object('reference', reference, 'isOutside', is_outside, 'variancePct', variance_pct) from public.portion_checks where id = _id);
end $$;

-- For a wrong measurement. It stays on record but no longer counts.
create function public.void_portion_check(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _check public.portion_checks;
begin
  select * into _check from public.portion_checks where id = _id for update;
  perform public.require_review('portions.void', 'recipe-management', _check.branch_id, _check.checked_by);
  if _check.voided_at is not null then raise exception 'already_reviewed'; end if;
  perform public.require_reason(_reason);
  update public.portion_checks set voided_by = auth.uid(), voided_at = now(), void_reason = btrim(_reason) where id = _id;
  perform public.log_stock_action('voided', 'portion_check', _id, _check.reference, array[_check.branch_id], null, public.portion_snapshot(_id) || jsonb_build_object('reason', btrim(_reason)));
end $$;

-- ---------------------------------------------------------------- what the screens read

create function public.list_menu() returns jsonb
language sql stable security definer set search_path = '' as $$
  with allowed as (select t.id from public.restaurants t where t.id in (select public.my_restaurant_ids())
    and (public.can_use_module('menu-management') or public.can_use_module('recipe-management') or public.can_use_module('food-costing')))
  select jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'restaurantId', c.restaurant_id, 'name', c.name, 'isActive', c.is_active) order by c.name), '[]')
      from public.menu_categories c where c.restaurant_id in (select id from allowed)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'restaurantId', i.restaurant_id, 'code', i.code, 'kind', i.kind, 'categoryId', i.category_id, 'category', c.name, 'name', i.name,
        'description', i.description, 'imagePath', i.image_path, 'ownTargetPct', i.target_food_cost_pct,
        'targetPct', coalesce(i.target_food_cost_pct, t.target_food_cost_pct), 'dineIn', i.dine_in, 'takeout', i.takeout,
        'sizes', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.position) from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active),
        'branches', (select coalesce(jsonb_agg(jsonb_build_object('branchId', b.id, 'status', coalesce(m.status, 'inactive'),
            'priceWaiting', exists (select 1 from public.menu_price_requests q where q.menu_item_id = i.id and q.branch_id = b.id and q.status = 'pending'),
            'prices', (select coalesce(jsonb_object_agg(s.id, public.menu_price(s.id, b.id)), '{}') from public.menu_item_sizes s where s.menu_item_id = i.id and s.is_active)
          ) order by b.created_at, b.name), '[]')
          from public.branches b left join public.menu_item_branches m on m.branch_id = b.id and m.menu_item_id = i.id
          where b.restaurant_id = i.restaurant_id and b.id in (select public.my_branch_ids())),
        'addOnIds', (select coalesce(jsonb_agg(x.add_on_id), '[]') from public.menu_item_add_ons x where x.menu_item_id = i.id),
        'combo', (select coalesce(jsonb_agg(jsonb_build_object('sizeId', x.size_id, 'label', public.size_label(x.size_id), 'quantity', x.quantity) order by public.size_label(x.size_id)), '[]')
          from public.menu_combo_items x where x.combo_id = i.id),
        'recipe', (select jsonb_build_object('id', r.id, 'reference', r.reference, 'isApproved', exists (
            select 1 from public.recipe_versions v where v.recipe_id = r.id and v.status = 'approved')) from public.recipes r where r.menu_item_id = i.id)
      ) order by i.name), '[]')
      from public.menu_items i join public.menu_categories c on c.id = i.category_id join public.restaurant_settings t on t.restaurant_id = i.restaurant_id
      where i.restaurant_id in (select id from allowed)))
$$;

create function public.get_menu_item_history(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.document_history(array[i.id]) from public.menu_items i
  where i.id = _id and i.restaurant_id in (select public.my_restaurant_ids()) and public.can_use_module('menu-management')
$$;

-- Everything waiting, then the newest decisions. With an item, that item's whole price history.
create function public.list_menu_prices(_menu_item_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.status <> 'pending', x."requestedAt" desc), '[]') from (
    select r.id, r.reference, r.menu_item_id as "itemId", i.name as "item", r.branch_id as "branchId", r.reason, r.status,
      p.full_name as "requestedBy", r.requested_at as "requestedAt", public.person_name(r.reviewed_by) as "reviewedBy", r.reviewed_at as "reviewedAt", r.review_note as "reviewNote",
      r.status = 'pending' and public.can_review_work('menu.approve', r.requested_by) as "canReview", r.status = 'pending' and r.requested_by = auth.uid() as "canCancel",
      (select jsonb_agg(jsonb_build_object('sizeId', l.size_id, 'size', s.name, 'price', l.price, 'previous', l.previous_price) order by s.position)
        from public.menu_price_lines l join public.menu_item_sizes s on s.id = l.size_id where l.request_id = r.id) as "lines"
    from public.menu_price_requests r join public.menu_items i on i.id = r.menu_item_id join public.employee_profiles p on p.id = r.requested_by
    where (select public.can_use_module('menu-management')) and r.branch_id in (select public.my_branch_ids()) and (_menu_item_id is null or r.menu_item_id = _menu_item_id)
    order by r.status <> 'pending', r.requested_at desc limit 200) x
$$;

-- People who only cook see approved recipes. Drafts and requests are for those who write recipes.
create function public.list_recipes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'reference', r.reference, 'restaurantId', r.restaurant_id, 'kind', r.kind, 'menuItemId', r.menu_item_id, 'outputId', r.output_ingredient_id,
    'subject', coalesce(m.name, i.name), 'outputBaseUnit', i.base_unit,
    'current', case when v.id is not null then jsonb_build_object('versionId', v.id, 'version', v.version, 'name', v.name, 'approvedAt', v.approved_at, 'servings', v.servings,
      'servingSize', v.serving_size, 'servingUnit', v.serving_unit, 'sizes', v.sizes, 'tolerancePct', v.tolerance_pct, 'outputQuantity', v.output_quantity, 'outputUnit', v.output_unit) end,
    'open', case when (select public.can_do('recipes.manage')) then (select jsonb_build_object('versionId', o.id, 'version', o.version, 'status', o.status)
      from public.recipe_versions o where o.recipe_id = r.id and o.status in ('draft', 'pending')) end
  ) order by coalesce(m.name, i.name)), '[]')
  from public.recipes r left join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved'
  left join public.menu_items m on m.id = r.menu_item_id left join public.ingredients i on i.id = r.output_ingredient_id
  where r.restaurant_id in (select public.my_restaurant_ids())
    and ((select public.can_use_module('recipe-management')) or (select public.can_use_module('food-costing')) or (select public.can_use_module('menu-management')))
    and (v.id is not null or (select public.can_do('recipes.manage')))
$$;

create function public.get_recipe(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'reference', r.reference, 'restaurantId', r.restaurant_id, 'kind', r.kind, 'menuItemId', r.menu_item_id, 'outputId', r.output_ingredient_id,
    'subject', public.recipe_subject(r.id), 'outputBaseUnit', (select i.base_unit from public.ingredients i where i.id = r.output_ingredient_id),
    'sizes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.position), '[]') from public.menu_item_sizes s where s.menu_item_id = r.menu_item_id and s.is_active),
    'usedIn', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'subject', public.recipe_subject(u.id)) order by public.recipe_subject(u.id)), '[]')
      from public.recipes u join public.recipe_versions v on v.recipe_id = u.id and v.status = 'approved' join public.recipe_lines l on l.version_id = v.id
      where l.ingredient_id = r.output_ingredient_id),
    'canManage', public.can_do('recipes.manage'),
    'history', case when public.can_do('recipes.manage') then public.document_history(array[r.id]) else '[]' end,
    'versions', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', v.id, 'version', v.version, 'status', v.status, 'name', v.name, 'servings', v.servings, 'servingSize', v.serving_size, 'servingUnit', v.serving_unit,
        'sizes', v.sizes, 'outputQuantity', v.output_quantity, 'outputUnit', v.output_unit, 'outputBase', v.output_base, 'cookingYieldPct', v.cooking_yield_pct,
        'tolerancePct', v.tolerance_pct, 'instructions', v.instructions, 'changeNote', v.change_note, 'createdBy', public.person_name(v.created_by),
        'submittedAt', v.submitted_at, 'reviewedBy', public.person_name(v.reviewed_by), 'reviewNote', v.review_note, 'approvedAt', v.approved_at, 'replacedAt', v.replaced_at,
        'canReview', v.status = 'pending' and public.can_review_work('recipes.approve', v.created_by),
        'canEdit', v.status = 'draft' and public.can_do('recipes.manage') and (v.created_by = auth.uid() or public.my_role() = 'owner'),
        'canCancel', v.status in ('draft', 'pending') and public.can_do('recipes.manage') and (v.created_by = auth.uid() or public.my_role() = 'owner'),
        'costWhenApproved', case when public.can_do('costing.view') then (select jsonb_agg(jsonb_build_object('branchId', s.branch_id, 'food', s.food_cost,
            'packagingDineIn', s.packaging_dine_in, 'packagingTakeout', s.packaging_takeout, 'missing', to_jsonb(s.missing),
            'unitCosts', (select jsonb_object_agg(x ->> 'ingredient_id', x -> 'unit_cost') from jsonb_array_elements(s.lines) x)))
          from public.recipe_cost_snapshots s where s.version_id = v.id and s.branch_id in (select public.my_branch_ids())) end,
        'lines', (select coalesce(jsonb_agg(jsonb_build_object('ingredientId', i.id, 'name', i.name, 'code', i.code, 'baseUnit', i.base_unit, 'quantity', l.quantity, 'unit', l.unit,
            'lossPct', l.loss_pct, 'baseQuantity', l.base_quantity, 'isPackaging', l.is_packaging, 'takeoutOnly', l.takeout_only, 'isActive', i.is_active,
            'recipeId', (select b.id from public.recipes b join public.recipe_versions w on w.recipe_id = b.id and w.status = 'approved' where b.output_ingredient_id = i.id)) order by l.position), '[]')
          from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = v.id)
      ) order by v.version desc), '[]')
      from public.recipe_versions v where v.recipe_id = r.id and (v.status = 'approved' or public.can_do('recipes.manage'))))
  from public.recipes r
  where r.id = _id and r.restaurant_id in (select public.my_restaurant_ids()) and public.can_use_module('recipe-management')
    and (public.can_do('recipes.manage') or exists (select 1 from public.recipe_versions v where v.recipe_id = r.id and v.status = 'approved'))
$$;

-- Today's cost of every ingredient, for people who may see costs.
create function public.list_ingredient_costs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('branchId', b.id, 'ingredientId', c.item_id, 'unitCost', c.unit_cost, 'estimated', c.estimated)), '[]')
  from public.branches b cross join lateral public.current_costs(b.id) c
  where b.id in (select public.my_branch_ids()) and (select public.can_do('costing.view'))
    and ((select public.can_use_module('recipe-management')) or (select public.can_use_module('food-costing')))
$$;

create function public.get_production_plan(_recipe_id uuid, _branch_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'recipeId', r.id, 'reference', r.reference, 'version', v.version, 'instructions', v.instructions, 'outputBase', v.output_base, 'outputQuantity', v.output_quantity,
    'outputUnit', v.output_unit, 'tolerancePct', v.tolerance_pct,
    'output', jsonb_build_object('name', o.name, 'baseUnit', o.base_unit, 'purchaseUnit', o.purchase_unit, 'unitsPerPurchase', o.units_per_purchase,
      'locationId', (select s.storage_location_id from public.ingredient_branches s where s.ingredient_id = o.id and s.branch_id = _branch_id)),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.created_at), '[]') from public.storage_locations l where l.branch_id = _branch_id and l.is_active),
    'lines', (select jsonb_agg(jsonb_build_object('ingredientId', i.id, 'name', i.name, 'baseUnit', i.base_unit, 'purchaseUnit', i.purchase_unit, 'unitsPerPurchase', i.units_per_purchase,
        'unit', l.unit, 'quantity', l.base_quantity / l.unit_factor, 'baseQuantity', l.base_quantity, 'stock', public.visible_stock(i.id, _branch_id),
        'locationId', (select s.storage_location_id from public.ingredient_branches s where s.ingredient_id = i.id and s.branch_id = _branch_id)) order by l.position)
      from public.recipe_lines l join public.ingredients i on i.id = l.ingredient_id where l.version_id = v.id))
  from public.recipes r join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved' join public.ingredients o on o.id = r.output_ingredient_id
  join public.branches b on b.id = _branch_id and b.restaurant_id = r.restaurant_id
  where r.id = _recipe_id and public.can_use_module('recipe-management') and public.can_do('production.record') and _branch_id in (select public.my_branch_ids())
$$;

create function public.list_production_batches() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.number desc), '[]') from (
    select p.id, p.number, p.reference, p.branch_id as "branchId", o.name as "item", o.base_unit as "unit", p.expected_quantity as "expected", p.actual_quantity as "actual",
      p.status, p.issues, public.person_name(p.produced_by) as "producedBy", p.produced_at as "producedAt",
      case when public.can_do('costing.view') then p.input_cost end as "cost"
    from public.production_batches p join public.ingredients o on o.id = p.output_ingredient_id
    where (select public.can_use_module('recipe-management')) and p.branch_id in (select public.my_branch_ids()) order by p.number desc limit 300) x
$$;

create function public.get_production_batch(_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'reference', p.reference, 'branchId', p.branch_id, 'recipeId', v.recipe_id, 'recipeReference', r.reference, 'version', v.version, 'item', o.name, 'unit', o.base_unit,
    'batches', p.batches, 'expected', p.expected_quantity, 'actual', p.actual_quantity, 'tolerancePct', v.tolerance_pct, 'location', l.name, 'expiryDate', p.expiry_date,
    'servingBase', v.serving_size * public.unit_factor(o.id, v.serving_unit), 'servingSize', v.serving_size, 'servingUnit', v.serving_unit,
    'remarks', p.remarks, 'issues', p.issues, 'status', p.status, 'producedBy', public.person_name(p.produced_by), 'producedAt', p.produced_at,
    'reviewedBy', public.person_name(p.reviewed_by), 'reviewedAt', p.reviewed_at, 'reviewNote', p.review_note,
    'reversedBy', public.person_name(p.reversed_by), 'reversedAt', p.reversed_at, 'reversalReason', p.reversal_reason,
    'cost', case when public.can_do('costing.view') then p.input_cost end,
    'canReview', p.status = 'pending' and public.can_review_work('production.approve', p.produced_by),
    'canReverse', p.status = 'posted' and public.can_review_work('production.approve', p.produced_by),
    'movement', (select m.reference from public.stock_movements m where m.source_key = 'production:' || p.id || ':output'),
    'lines', (select jsonb_agg(jsonb_build_object('ingredientId', i.id, 'name', i.name, 'unit', i.base_unit, 'expected', n.expected_quantity, 'used', n.used_quantity, 'location', s.name,
        'unitCost', case when public.can_do('costing.view') then n.unit_cost end) order by i.name)
      from public.production_lines n join public.ingredients i on i.id = n.ingredient_id left join public.storage_locations s on s.id = n.storage_location_id where n.batch_id = p.id))
  from public.production_batches p join public.recipe_versions v on v.id = p.version_id join public.recipes r on r.id = v.recipe_id
  join public.ingredients o on o.id = p.output_ingredient_id join public.storage_locations l on l.id = p.storage_location_id
  where p.id = _id and p.branch_id in (select public.my_branch_ids()) and public.can_use_module('recipe-management')
$$;

-- What needs attention from the last 7 days: the same item or person giving too much 3 times or more, or one portion more than
-- twice as far off as allowed.
create function public.portion_alerts(_branch_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recent as materialized (
    select c.*, public.size_label(c.size_id) as item, public.person_name(c.responsible_id) as person from public.portion_checks c
    where c.voided_at is null and c.checked_at >= now() - interval '7 days' and c.branch_id in (select public.my_branch_ids()) and (_branch_id is null or c.branch_id = _branch_id)
  ), over as (select * from recent where is_outside and variance_pct > 0)
  select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'name', a.name, 'branchId', a.branch_id, 'times', a.times, 'pct', a.pct) order by a.times desc, a.pct desc), '[]') from (
    select 'item' as kind, item as name, branch_id, count(*) as times, round(avg(variance_pct), 1) as pct from over group by size_id, item, branch_id having count(*) >= 3
    union all select 'person', person, branch_id, count(*), round(avg(variance_pct), 1) from over group by responsible_id, person, branch_id having count(*) >= 3
    union all select 'far', item, branch_id, 1, variance_pct from recent where abs(variance_pct) > tolerance_pct * 2) a
$$;

create function public.list_portion_checks(_branch_id uuid, _from date, _to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.can_use_module('recipe-management') then jsonb_build_object(
    'alerts', case when public.can_do('portions.void') then public.portion_alerts(_branch_id) else '[]' end,
    'checks', (select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x."checkedAt" desc), '[]') from (
      select c.id, c.reference, c.branch_id as "branchId", public.size_label(c.size_id) as "item", c.standard_quantity as "standard", c.actual_quantity as "actual", c.unit,
        c.tolerance_pct as "tolerancePct", c.variance_pct as "variancePct", c.is_outside as "isOutside",
        case when public.can_do('costing.view') then c.standard_cost * (c.actual_quantity - c.standard_quantity) / c.standard_quantity end as "costVariance",
        c.reason, public.person_name(c.responsible_id) as "responsible", public.person_name(c.checked_by) as "checkedBy", c.checked_at as "checkedAt",
        c.voided_at is not null as "isVoid", c.void_reason as "voidReason", c.voided_at is null and public.can_review_work('portions.void', c.checked_by) as "canVoid"
      from public.portion_checks c where c.branch_id in (select public.my_branch_ids()) and (_branch_id is null or c.branch_id = _branch_id)
        -- Whoever may not review sees only the checks they made.
        and (c.checked_by = auth.uid() or (select public.can_do('portions.void')))
        and c.checked_at >= _from::timestamp at time zone 'Asia/Manila' and c.checked_at < (_to + 1)::timestamp at time zone 'Asia/Manila'
      order by c.checked_at desc limit 500) x)) else jsonb_build_object('alerts', '[]'::jsonb, 'checks', '[]'::jsonb) end
$$;

-- Recipes and batches waiting for a decision.
create function public.list_recipe_approvals() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x."madeAt"), '[]') from (
    select 'recipe' as kind, r.id, v.id as "decisionId", r.reference || ', version ' || v.version as reference, null::uuid as "branchId", r.restaurant_id as "restaurantId",
      public.recipe_subject(r.id) as title, coalesce(v.change_note, 'New recipe') as note, public.person_name(v.created_by) as "madeBy", v.submitted_at as "madeAt",
      public.can_review_work('recipes.approve', v.created_by) as "canReview"
    from public.recipe_versions v join public.recipes r on r.id = v.recipe_id
    where v.status = 'pending' and r.restaurant_id in (select public.my_restaurant_ids()) and (select public.can_do('recipes.manage'))
    union all
    select 'batch', p.id, p.id, p.reference, p.branch_id, o.restaurant_id, o.name,
      trim_scale(p.actual_quantity) || ' of ' || trim_scale(p.expected_quantity) || ' ' || o.base_unit || ' expected', public.person_name(p.produced_by), p.produced_at,
      public.can_review_work('production.approve', p.produced_by)
    from public.production_batches p join public.ingredients o on o.id = p.output_ingredient_id
    where p.status = 'pending' and p.branch_id in (select public.my_branch_ids()) and ((select public.can_do('production.approve')) or p.produced_by = auth.uid())) x
  where (select public.can_use_module('recipe-management'))
$$;

create function public.count_recipe_approvals() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from jsonb_array_elements(public.list_recipe_approvals()) x where (x ->> 'canReview')::boolean
$$;

create function public.count_price_approvals() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.menu_price_requests r where r.status = 'pending' and public.can_use_module('menu-management')
    and r.branch_id in (select public.my_branch_ids()) and public.can_review_work('menu.approve', r.requested_by)
$$;

-- ---------------------------------------------------------------- food costing

-- Cost and price of every size of every menu item, per branch, at today's ingredient costs. Standard costs only: nothing here is a sale.
create function public.list_menu_costs() returns jsonb
language sql stable security definer set search_path = '' as $$
  with scope as materialized (
    select b.id, b.restaurant_id from public.branches b
    where b.id in (select public.my_branch_ids()) and b.is_active and (select public.can_do('costing.view'))
      and ((select public.can_use_module('food-costing')) or (select public.can_use_module('menu-management')))
  ), costs as materialized (select b.id as branch_id, c.* from scope b cross join lateral public.version_costs(b.id) c),
  sizes as materialized (
    select s.id, s.menu_item_id, i.kind, i.name, b.id as branch_id from public.menu_item_sizes s join public.menu_items i on i.id = s.menu_item_id
    join scope b on b.restaurant_id = i.restaurant_id where s.is_active
  ), single as materialized (
    select s.id, s.branch_id, c.food * (v.sizes ->> s.id::text)::numeric as food, c.packaging_dine_in, c.packaging_takeout, c.missing, coalesce(c.estimated, false) as estimated,
      case when v.id is null or not v.sizes ? s.id::text then array[s.name] else '{}'::text[] end as no_recipe
    from sizes s left join public.recipes r on r.menu_item_id = s.menu_item_id left join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved'
    left join costs c on c.version_id = v.id and c.branch_id = s.branch_id where s.kind <> 'combo'
  ), parts as (
    select s.id, s.branch_id, 1::numeric as amount, p.food, p.packaging_dine_in, p.packaging_takeout, p.missing, p.estimated, p.no_recipe
      from sizes s join single p on p.id = s.id and p.branch_id = s.branch_id
    union all
    select s.id, s.branch_id, x.quantity, p.food, p.packaging_dine_in, p.packaging_takeout, p.missing, p.estimated, p.no_recipe
      from sizes s join public.menu_combo_items x on x.combo_id = s.menu_item_id join single p on p.id = x.size_id and p.branch_id = s.branch_id where s.kind = 'combo'
  ), totals as (
    select id, branch_id,
      case when bool_and(food is not null) then sum(food * amount) end as food,
      case when bool_and(packaging_dine_in is not null) then sum(packaging_dine_in * amount) end as packaging_dine_in,
      case when bool_and(packaging_takeout is not null) then sum(packaging_takeout * amount) end as packaging_takeout,
      bool_or(estimated) as estimated, jsonb_agg(to_jsonb(missing)) as missing, jsonb_agg(to_jsonb(no_recipe)) as no_recipe
    from parts group by id, branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('itemId', s.menu_item_id, 'sizeId', s.id, 'branchId', s.branch_id, 'price', public.menu_price(s.id, s.branch_id),
    'food', t.food, 'packagingDineIn', t.packaging_dine_in, 'packagingTakeout', t.packaging_takeout, 'estimated', t.estimated,
    'missing', (select coalesce(jsonb_agg(distinct n), '[]') from jsonb_array_elements(t.missing) m, jsonb_array_elements_text(case when jsonb_typeof(m) = 'array' then m else '[]' end) n),
    'noRecipe', (select coalesce(jsonb_agg(distinct n), '[]') from jsonb_array_elements(t.no_recipe) m, jsonb_array_elements_text(m) n))), '[]')
  from sizes s left join totals t on t.id = s.id and t.branch_id = s.branch_id
$$;

-- What changed in a period: ingredient price increases with the menu items they reach, batches away from their recipe, and portions
-- away from their standard. From recorded deliveries, batches and checks only.
create function public.food_cost_events(_branch_id uuid, _from date, _to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recursive scope as materialized (
    select b.id, b.restaurant_id, s.price_alert_pct from public.branches b join public.restaurant_settings s on s.restaurant_id = b.restaurant_id
    where b.id in (select public.my_branch_ids()) and (_branch_id is null or b.id = _branch_id)
      and (select public.can_do('costing.view')) and (select public.can_use_module('food-costing'))
  ), period as (select _from::timestamp at time zone 'Asia/Manila' as start, (_to + 1)::timestamp at time zone 'Asia/Manila' as finish),
  -- Everything one serving uses, down to the raw ingredients inside prepared items.
  usage(menu_item_id, ingredient_id, quantity) as (
    select r.menu_item_id, l.ingredient_id, case when l.is_packaging then l.base_quantity else l.base_quantity / v.servings end
      from public.recipes r join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved' join public.recipe_lines l on l.version_id = v.id
      where r.kind = 'menu' and r.restaurant_id in (select restaurant_id from scope)
    union all
    select u.menu_item_id, l.ingredient_id, u.quantity * l.base_quantity / v.output_base
      from usage u join public.recipes r on r.output_ingredient_id = u.ingredient_id
      join public.recipe_versions v on v.recipe_id = r.id and v.status = 'approved' join public.recipe_lines l on l.version_id = v.id
  ), rises as (
    select distinct on (p.branch_id, p.ingredient_id) p.*, c.price_alert_pct from public.purchase_prices p join scope c on c.id = p.branch_id, period d
    where p.received_at >= d.start and p.received_at < d.finish order by p.branch_id, p.ingredient_id, p.received_at desc
  )
  select jsonb_build_object(
    'priceIncreases', (select coalesce(jsonb_agg(jsonb_build_object('receiptId', p.receipt_id, 'branchId', p.branch_id, 'ingredient', i.name, 'unit', i.base_unit,
        'price', p.price, 'previous', p.previous, 'at', p.received_at, 'isAlert', p.price > p.previous * (1 + p.price_alert_pct / 100),
        'affected', (select coalesce(jsonb_agg(jsonb_build_object('itemId', x.menu_item_id, 'name', x.name, 'effect', x.effect) order by x.effect desc), '[]') from (
          select u.menu_item_id, m.name, sum(u.quantity) * (p.price - p.previous) as effect from usage u join public.menu_items m on m.id = u.menu_item_id
          where u.ingredient_id = p.ingredient_id group by u.menu_item_id, m.name) x)) order by p.price / p.previous desc), '[]')
      from rises p join public.ingredients i on i.id = p.ingredient_id where p.previous > 0 and p.price > p.previous * 1.0001),
    'batches', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'branchId', x.branch_id, 'item', o.name, 'unit', o.base_unit, 'expected', x.expected_quantity,
        'actual', x.actual_quantity, 'cost', x.input_cost, 'status', x.status, 'at', x.produced_at) order by x.produced_at desc), '[]')
      from (select p.* from public.production_batches p, period d where p.branch_id in (select id from scope) and p.status in ('pending', 'posted') and p.produced_at >= d.start and p.produced_at < d.finish
        and exists (select 1 from jsonb_array_elements(p.issues) e where e ->> 'code' = 'yield') order by p.produced_at desc limit 20) x join public.ingredients o on o.id = x.output_ingredient_id),
    'portions', (select coalesce(jsonb_agg(jsonb_build_object('itemId', s.menu_item_id, 'name', x.name, 'branchId', x.branch_id, 'checks', x.checks, 'outside', x.outside, 'averagePct', x.average, 'cost', x.cost)
        order by x.outside desc, x.average desc), '[]') from (
        select c.size_id, c.branch_id, public.size_label(c.size_id) as name, count(*) as checks, count(*) filter (where c.is_outside) as outside, round(avg(c.variance_pct), 1) as average,
          sum(c.standard_cost * (c.actual_quantity - c.standard_quantity) / c.standard_quantity) as cost
        from public.portion_checks c, period d where c.voided_at is null and c.branch_id in (select id from scope) and c.checked_at >= d.start and c.checked_at < d.finish
        group by c.size_id, c.branch_id having count(*) filter (where c.is_outside) > 0) x join public.menu_item_sizes s on s.id = x.size_id),
    'alerts', case when exists (select 1 from scope) then public.portion_alerts(_branch_id) else '[]' end)
$$;

-- ---------------------------------------------------------------- existing inventory rules that now meet recipes

-- Same as before, except that finished batches count as received.
create or replace function public.inventory_overview(_branch_id uuid default null, _location_id uuid default null, _from timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with locations as materialized (
    select l.id, l.branch_id, l.name, l.id in (select public.my_stock_location_ids()) as visible
    from public.storage_locations l
    where (select public.can_use_module('inventory')) and l.branch_id in (select public.my_branch_ids())
  ), scope as materialized (
    select b.id, b.restaurant_id,
      exists (select 1 from locations l where l.branch_id = b.id and not l.visible) as counting,
      exists (select 1 from locations l where l.branch_id = b.id and not l.visible and (_location_id is null or l.id = _location_id)) as hidden
    from public.branches b
    where (select public.can_use_module('inventory')) and b.id in (select public.my_branch_ids())
      and (case when _branch_id is null then b.is_active else b.id = _branch_id end)
      and (_location_id is null or b.id in (select l.branch_id from locations l where l.id = _location_id))
  ), places as materialized (
    select m.branch_id, m.ingredient_id, m.storage_location_id,
      sum(m.quantity) as on_hand, sum(m.value) as value,
      coalesce(sum(m.quantity) filter (where m.occurred_at < _from or m.counts_as = 'opening_balance'), 0) as opening,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as::text in ('receiving', 'production', 'transfer_in')), 0) as received,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as in ('transfer_out', 'consumption', 'wastage')), 0) as released,
      coalesce(sum(m.quantity) filter (where (_from is null or m.occurred_at >= _from) and m.counts_as in ('adjustment', 'count_adjustment')), 0) as adjusted
    from public.stock_movements m where m.branch_id in (select id from scope)
    group by m.branch_id, m.ingredient_id, m.storage_location_id
  ), totals as (
    select branch_id, ingredient_id, sum(on_hand) as on_hand,
      case when sum(on_hand) > 0 then sum(value) / sum(on_hand) else public.average_cost(ingredient_id, branch_id) end as average_cost
    from places group by branch_id, ingredient_id
  ), shown as (
    select p.branch_id, p.ingredient_id, sum(p.on_hand) as on_hand, sum(p.opening) as opening, sum(p.received) as received,
      sum(p.released) as released, sum(p.adjusted) as adjusted,
      coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'quantity', p.on_hand) order by l.name) filter (where p.on_hand <> 0), '[]') as places
    from places p join locations l on l.id = p.storage_location_id and l.visible
    where _location_id is null or p.storage_location_id = _location_id
    group by p.branch_id, p.ingredient_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredientId', i.id, 'code', i.code, 'name', i.name, 'category', i.category, 'unit', i.base_unit, 'branchId', s.id,
    'minimum', coalesce(b.minimum_stock, 0),
    'amounts', case when not s.hidden then jsonb_build_object(
      'opening', coalesce(w.opening, 0), 'received', coalesce(w.received, 0), 'released', abs(coalesce(w.released, 0)),
      'adjusted', coalesce(w.adjusted, 0), 'current', coalesce(w.on_hand, 0), 'places', coalesce(w.places, '[]')) end,
    'averageCost', case when (select public.can_do('inventory.view_costs')) then t.average_cost end,
    'value', case when not s.hidden and (select public.can_do('inventory.view_costs')) then coalesce(w.on_hand * t.average_cost, 0) end,
    'status', case when s.counting then 'counting' when coalesce(t.on_hand, 0) <= 0 then 'out'
      when b.minimum_stock > 0 and t.on_hand <= b.minimum_stock then 'low' else 'ok' end
  ) order by i.name, s.id), '[]')
  from scope s
  join public.ingredients i on i.restaurant_id = s.restaurant_id and i.is_active
  left join public.ingredient_branches b on b.ingredient_id = i.id and b.branch_id = s.id
  left join totals t on t.ingredient_id = i.id and t.branch_id = s.id
  left join shown w on w.ingredient_id = i.id and w.branch_id = s.id
  where _location_id is null or b.storage_location_id = _location_id or w.ingredient_id is not null
$$;

-- Deliveries and batches are reversed as a whole. Reversing one of their stock entries alone would leave the rest behind.
create or replace function public.protect_receipt_movements() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _key text;
begin
  select source_key into _key from public.stock_movements where id = new.reverses_id;
  if _key like 'receipt:%' then raise exception 'reverse_delivery'; end if;
  if _key like 'production:%' then raise exception 'reverse_batch'; end if;
  return new;
end $$;

create function public.protect_recipe_ingredients() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.base_unit is distinct from old.base_unit and (exists (select 1 from public.recipe_lines where ingredient_id = new.id)
    or exists (select 1 from public.recipes where output_ingredient_id = new.id)) then raise exception 'base_unit_locked'; end if;
  if old.is_active and not new.is_active and exists (select 1 from public.recipe_lines l join public.recipe_versions v on v.id = l.version_id
    where l.ingredient_id = new.id and v.status in ('pending', 'approved')) then raise exception 'ingredient_in_recipe'; end if;
  if new.category is distinct from old.category and exists (select 1 from public.recipes where output_ingredient_id = new.id) then raise exception 'has_batch_recipe'; end if;
  return new;
end $$;
create trigger ingredients_protect_recipes before update on public.ingredients for each row execute function public.protect_recipe_ingredients();

-- ---------------------------------------------------------------- history never changes

-- Once decided, a recipe version can only be marked as replaced.
create function public.protect_recipe_version() returns trigger
language plpgsql set search_path = '' as $$
declare _open text[] := array['status', 'replaced_at'];
begin
  if old.status::text in ('replaced', 'rejected', 'cancelled')
    or (old.status::text = 'approved' and (new.status::text <> 'replaced' or to_jsonb(new) - _open is distinct from to_jsonb(old) - _open)) then
    raise exception 'ledger_is_permanent' using errcode = '42501';
  end if;
  return null;
end $$;
create trigger recipe_versions_permanent after update on public.recipe_versions for each row execute function public.protect_recipe_version();

create function public.protect_recipe_line() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.recipe_versions where id = coalesce(new.version_id, old.version_id) and status <> 'draft') then
    raise exception 'ledger_is_permanent' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger recipe_lines_permanent before insert or update or delete on public.recipe_lines for each row execute function public.protect_recipe_line();

create function public.protect_menu_price() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status::text <> 'pending' then raise exception 'ledger_is_permanent' using errcode = '42501'; end if;
  return new;
end $$;
create trigger menu_price_requests_permanent before update on public.menu_price_requests for each row execute function public.protect_menu_price();

create function public.protect_production_line() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select status::text from public.production_batches where id = old.batch_id) <> 'pending' then raise exception 'ledger_is_permanent' using errcode = '42501'; end if;
  return new;
end $$;
create trigger production_lines_permanent before update on public.production_lines for each row execute function public.protect_production_line();
create trigger production_batches_permanent after update on public.production_batches for each row execute function public.protect_posted_record();

create function public.protect_portion_check() returns trigger
language plpgsql set search_path = '' as $$
declare _open text[] := array['voided_by', 'voided_at', 'void_reason'];
begin
  if old.voided_at is not null or to_jsonb(new) - _open is distinct from to_jsonb(old) - _open then raise exception 'ledger_is_permanent' using errcode = '42501'; end if;
  return null;
end $$;
create trigger portion_checks_permanent after update on public.portion_checks for each row execute function public.protect_portion_check();

create trigger menu_price_lines_permanent before update on public.menu_price_lines for each row execute function public.forbid_ledger_change();
create trigger recipe_cost_snapshots_permanent before update on public.recipe_cost_snapshots for each row execute function public.forbid_ledger_change();

do $$
declare _table text;
begin
  foreach _table in array array['menu_items', 'menu_item_sizes', 'menu_price_requests', 'menu_price_lines', 'recipes', 'recipe_versions', 'recipe_cost_snapshots',
    'production_batches', 'production_lines', 'portion_checks'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function public.forbid_ledger_change()', _table || '_no_delete', _table);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.forbid_ledger_change()', _table || '_no_truncate', _table);
  end loop;
end $$;

-- ---------------------------------------------------------------- menu photos

-- Kept under <restaurant id>/<file>. A new photo is a new file, so nothing is ever overwritten.
create policy "Add menu photos of assigned restaurants" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and (storage.foldername(name))[1] in (select r::text from public.my_restaurant_ids() r)
    and (select public.can_do('menu.manage')) and (select public.can_use_module('menu-management')));
create policy "Read menu photos of assigned restaurants" on storage.objects for select to authenticated
  using (bucket_id = 'menu-images' and (storage.foldername(name))[1] in (select r::text from public.my_restaurant_ids() r));

-- ---------------------------------------------------------------- who may call what

do $$
declare
  _function record;
  _callable text[] := array['save_menu_category', 'save_menu_item', 'set_menu_status', 'request_menu_prices', 'review_menu_prices', 'cancel_menu_prices',
    'save_recipe', 'review_recipe', 'cancel_recipe_version', 'record_production', 'review_production', 'reverse_production', 'list_branch_staff',
    'record_portion_check', 'void_portion_check', 'list_menu', 'get_menu_item_history', 'list_menu_prices', 'list_recipes', 'get_recipe', 'list_ingredient_costs',
    'get_production_plan', 'list_production_batches', 'get_production_batch', 'list_portion_checks', 'list_recipe_approvals', 'count_recipe_approvals',
    'count_price_approvals', 'list_menu_costs', 'food_cost_events', 'inventory_overview'];
  _internal text[] := array['require_restaurant_permission', 'can_review_work', 'require_review', 'restaurant_branches', 'person_name', 'size_label',
    'menu_item_snapshot', 'menu_image_uploaded', 'menu_price', 'menu_price_snapshot', 'decide_menu_prices', 'current_costs', 'version_costs', 'menu_item_usage',
    'recipe_subject', 'recipe_snapshot', 'recipe_loops', 'decide_recipe', 'production_snapshot', 'post_production', 'portion_snapshot', 'portion_alerts',
    'protect_receipt_movements', 'protect_recipe_ingredients', 'protect_recipe_version', 'protect_recipe_line', 'protect_menu_price', 'protect_production_line', 'protect_portion_check'];
begin
  for _function in
    select p.oid::regprocedure as signature, p.proname::text as name from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname::text = any(_callable || _internal)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', _function.signature);
    if _function.name = any(_callable) then
      execute format('grant execute on function %s to authenticated', _function.signature);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- starting rows

insert into public.role_permissions (role, permission)
select unnest(string_to_array(p.roles, ','))::public.app_role, p.permission from (values
  ('menu.manage', 'owner,administrator,manager'),
  ('menu.approve', 'owner,manager'),
  ('recipes.manage', 'owner,administrator,manager'),
  ('recipes.approve', 'owner,manager'),
  ('production.record', 'owner,administrator,manager,kitchen'),
  ('production.approve', 'owner,manager'),
  ('portions.record', 'owner,administrator,manager,kitchen'),
  ('portions.void', 'owner,manager'),
  ('costing.view', 'owner,administrator,manager')
) as p(permission, roles);
