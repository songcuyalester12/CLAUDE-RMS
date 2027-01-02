-- The cashier screen can show each dish's photo.
create or replace function public.pos_menu(_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_purchase_permission('pos.order', 'point-of-sale', _branch_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('sizeId', m.size_id, 'itemId', m.item_id, 'name', m.name,
    'sizeName', m.size_name, 'imagePath', (select i.image_path from public.menu_items i where i.id = m.item_id),
    'category', m.category, 'kind', m.kind, 'price', m.price, 'regularPrice', m.regular_price,
    'dineIn', m.dine_in, 'takeout', m.takeout, 'choices', public.pos_choice_menu(_branch_id, m.size_id),
    'left', public.pos_left(_branch_id, m.size_id, false), 'leftTakeout', public.pos_left(_branch_id, m.size_id, true),
    'soldOut', exists (select 1 from public.pos_sold_out o where o.branch_id = _branch_id and o.size_id = m.size_id)) order by m.category, m.name, m.size_name), '[]')
    from public.pos_sellable(_branch_id) m);
end $$;
