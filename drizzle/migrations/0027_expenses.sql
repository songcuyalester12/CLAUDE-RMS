-- Expenses outside ingredient purchases. A wrong entry is cancelled with a reason, never erased.
create table public.expenses (
  id uuid primary key,
  branch_id uuid not null references public.branches(id),
  spent_on date not null,
  category text not null check (category in ('rent', 'electricity', 'water', 'internet', 'gas', 'salaries', 'repairs', 'supplies', 'other')),
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'gcash', 'bank', 'card')),
  note text not null check (char_length(note) between 3 and 200),
  receipt_path text,
  created_by uuid not null references public.employee_profiles(id),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.employee_profiles(id),
  cancel_reason text
);
--> statement-breakpoint
alter table public.expenses add constraint expenses_amount_is_number check (amount not in ('NaN', 'Infinity', '-Infinity'));
--> statement-breakpoint
create index expenses_branch_day_idx on public.expenses (branch_id, spent_on);
--> statement-breakpoint
alter table public.expenses enable row level security;
--> statement-breakpoint
revoke all on public.expenses from anon, authenticated, service_role;
--> statement-breakpoint
grant select on public.expenses to service_role;
--> statement-breakpoint
create function public.save_expense(_id uuid, _branch_id uuid, _spent_on date, _category text, _amount numeric,
  _method text, _note text, _receipt_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'expenses', _branch_id);
  -- _id comes from the open form, so sending it twice records the expense once.
  if exists (select 1 from public.expenses where id = _id) then return; end if;
  if _spent_on is null or _spent_on > public.manila_today() then raise exception 'expense_date'; end if;
  if public.pos_money(_amount) = 0 then raise exception 'amount_required'; end if;
  if _receipt_path is not null and not public.document_uploaded(_receipt_path, _branch_id) then
    raise exception 'receipt_missing';
  end if;
  insert into public.expenses (id, branch_id, spent_on, category, amount, method, note, receipt_path, created_by)
    values (_id, _branch_id, _spent_on, _category, _amount, _method, public.require_reason(_note), _receipt_path, auth.uid());
end $$;
--> statement-breakpoint
create function public.cancel_expense(_id uuid, _reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare _expense public.expenses;
begin
  select * into _expense from public.expenses where id = _id for update;
  perform public.require_purchase_permission('pos.manage', 'expenses', _expense.branch_id);
  if _expense.cancelled_at is not null then return; end if;
  update public.expenses set cancelled_at = now(), cancelled_by = auth.uid(),
    cancel_reason = public.require_reason(_reason) where id = _id;
end $$;
--> statement-breakpoint
create function public.list_expenses(_branch_id uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.manage', 'expenses', _branch_id);
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'date_range'; end if;
  return jsonb_build_object(
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'spentOn', spent_on, 'category', category,
        'amount', amount, 'method', method, 'note', note, 'receiptPath', receipt_path, 'by', public.person_name(created_by),
        'cancelled', cancel_reason) order by spent_on desc, created_at desc), '[]')
      from public.expenses where branch_id = _branch_id and spent_on between _from and _to),
    'drawer', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'at', o.created_at, 'amount', o.amount,
        'reason', o.reason, 'by', public.person_name(o.created_by)) order by o.created_at desc), '[]')
      from public.pos_cash_outs o join public.pos_shifts s on s.id = o.shift_id
      where s.branch_id = _branch_id and (o.created_at at time zone 'Asia/Manila')::date between _from and _to));
end $$;
--> statement-breakpoint
revoke execute on function public.save_expense(uuid, uuid, date, text, numeric, text, text, text) from public, anon;
--> statement-breakpoint
grant execute on function public.save_expense(uuid, uuid, date, text, numeric, text, text, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.cancel_expense(uuid, text) from public, anon;
--> statement-breakpoint
grant execute on function public.cancel_expense(uuid, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.list_expenses(uuid, date, date) from public, anon;
--> statement-breakpoint
grant execute on function public.list_expenses(uuid, date, date) to authenticated;
