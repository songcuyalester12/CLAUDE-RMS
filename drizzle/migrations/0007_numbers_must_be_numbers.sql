-- Postgres lets 'NaN' into numeric columns, and NaN slips past checks like "quantity <= 0".
-- One NaN in the permanent stock ledger spoils the quantity, value and average cost for good,
-- so every numeric column refuses it. "not valid" checks new rows without failing on old ones.
do $$
declare _column record;
begin
  for _column in
    select c.relname as table_name, a.attname as column_name
    from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and a.atttypid = 'numeric'::regtype and a.attnum > 0 and not a.attisdropped
  loop
    execute format('alter table public.%I add constraint %I check (%I not in (''NaN'', ''Infinity'', ''-Infinity'')) not valid',
      _column.table_name, _column.table_name || '_' || _column.column_name || '_is_number', _column.column_name);
  end loop;
end $$;
