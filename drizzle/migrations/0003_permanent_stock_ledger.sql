-- Posted movements are permanent for everyone, server code included. Corrections are reversal movements.
create function public.forbid_ledger_change() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'ledger_is_permanent' using errcode = '42501'; end $$;
revoke execute on function public.forbid_ledger_change() from public, anon, authenticated, service_role;

create trigger stock_movements_permanent before update or delete on public.stock_movements
  for each row execute function public.forbid_ledger_change();
create trigger stock_movements_no_truncate before truncate on public.stock_movements
  for each statement execute function public.forbid_ledger_change();

-- Nothing has been recorded yet, so real numbering starts at 1.
alter table public.stock_movements alter column id restart;
alter table public.stock_requests alter column number restart;
alter table public.stock_counts alter column number restart;
