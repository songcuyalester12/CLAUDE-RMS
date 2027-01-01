-- Apply this file on its own: a new role cannot be used in the transaction that adds it.
alter type public.app_role add value if not exists 'waiter';
