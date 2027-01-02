-- A note the cashier types for the whole order. The kitchen sees it too.
alter table public.pos_orders add column note text check (char_length(note) <= 200);
--> statement-breakpoint
create function public.set_pos_order_note(_id uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
declare _order public.pos_orders; _clean text := nullif(btrim(_note), '');
begin
  select * into _order from public.pos_orders where id = _id for update;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  if _order.id is null then raise exception 'not_found'; end if;
  if _order.status <> 'open' then raise exception 'order_closed'; end if;
  if char_length(_clean) > 200 then raise exception 'note_too_long'; end if;
  update public.pos_orders set note = _clean where id = _id;
end $$;
--> statement-breakpoint
create function public.pos_order_note(_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _order public.pos_orders;
begin
  select * into _order from public.pos_orders where id = _id;
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _order.branch_id);
  return to_jsonb(_order.note);
end $$;
--> statement-breakpoint
revoke execute on function public.set_pos_order_note(uuid, text) from public, anon;
--> statement-breakpoint
grant execute on function public.set_pos_order_note(uuid, text) to authenticated;
--> statement-breakpoint
revoke execute on function public.pos_order_note(uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.pos_order_note(uuid) to authenticated;
--> statement-breakpoint
create or replace function public.kitchen_board(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.kitchen', 'kitchen-screen', _branch_id);
  return (
    with made as (
      select l.*, o.reference, o.order_type, o.table_no, c.station, public.size_label(l.size_id) as label
      from public.pos_order_lines l join public.pos_orders o on o.id = l.order_id
      join public.menu_item_sizes s on s.id = l.size_id join public.menu_items i on i.id = s.menu_item_id
      join public.menu_categories c on c.id = i.category_id
      where l.branch_id = _branch_id and c.station <> 'none' and l.sent_at > now() - interval '24 hours'
    )
    select jsonb_build_object(
      'tickets', (select coalesce(jsonb_agg(t.ticket order by t.since, t.reference), '[]') from (
        select m.reference, min(m.sent_at) filter (where m.ready_at is null) as since,
          jsonb_build_object('orderId', m.order_id, 'reference', m.reference, 'orderType', m.order_type, 'tableNo', m.table_no,
            'note', (select n.note from public.pos_orders n where n.id = m.order_id),
            'lines', jsonb_agg(jsonb_build_object('id', m.id, 'name', m.label, 'station', m.station, 'note', m.note,
              'forDish', (select public.size_label(p.size_id) from public.pos_order_lines p where p.id = m.parent_id), 'sentAt', m.sent_at,
              'ready', m.ready_at is not null, 'cancelled', m.cancelled_at is not null,
              'cancelAsked', exists (select 1 from public.pos_cancellations x where x.status = 'pending' and m.id = any(x.line_ids)),
              'parts', (select coalesce(jsonb_agg(x.quantity || ' x ' || public.size_label(x.size_id) order by public.size_label(x.size_id)), '[]')
              from public.pos_line_parts(m.size_id, m.is_combo, m.choices) x where m.is_combo)
            ) order by m.seq)) as ticket
        from made m
        -- A cancelled dish that was already made has nothing left to tell the cook.
        where m.cancelled_at is null or m.ready_at is null
        group by m.order_id, m.reference, m.order_type, m.table_no
        having bool_or(m.ready_at is null)) t),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.label, 'reference', r.reference,
          'tableNo', r.table_no) order by r.ready_at desc), '[]') from (
        select * from made where ready_by is not null and cancelled_at is null order by ready_at desc limit 5) r),
      'today', (select jsonb_build_object('count', count(*),
          'averageMinutes', round(avg(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1),
          'longestMinutes', round(max(extract(epoch from l.ready_at - l.sent_at) / 60)::numeric, 1))
        from public.pos_order_lines l where l.branch_id = _branch_id and l.ready_by is not null and l.cancelled_at is null
          and (l.ready_at at time zone 'Asia/Manila')::date = public.manila_today())
    ));
end $$;
