-- Which category buttons the POS shows, and in what order. One choice per branch.
create table public.pos_category_layouts (
  branch_id uuid primary key references public.branches (id) on delete cascade,
  categories jsonb not null check (jsonb_typeof(categories) = 'array')
);
--> statement-breakpoint
alter table public.pos_category_layouts enable row level security;
--> statement-breakpoint
revoke all on public.pos_category_layouts from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.pos_category_layouts to service_role;
--> statement-breakpoint
create function public.pos_category_layout(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return coalesce((select l.categories from public.pos_category_layouts l where l.branch_id = _branch_id), '[]');
end $$;
--> statement-breakpoint
create function public.set_pos_category_layout(_branch_id uuid, _categories jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'point-of-sale', _branch_id);
  if jsonb_typeof(_categories) is distinct from 'array' or jsonb_array_length(_categories) > 200 then
    raise exception 'invalid_layout';
  end if;
  insert into public.pos_category_layouts (branch_id, categories) values (_branch_id, _categories)
  on conflict (branch_id) do update set categories = excluded.categories;
end $$;
--> statement-breakpoint
revoke execute on function public.pos_category_layout(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_category_layout(uuid) to authenticated;
--> statement-breakpoint
revoke execute on function public.set_pos_category_layout(uuid, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.set_pos_category_layout(uuid, jsonb) to authenticated;
