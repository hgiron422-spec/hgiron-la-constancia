-- El camión se conecta con el inventario de bodega.
-- * Cargar el camión saca producto de bodega (lotes vigentes, el que vence primero sale primero).
-- * Bajar la carga o cerrar el día con producto que regresa lo devuelve a bodega.
-- * Productos sin lotes en bodega (no controlados) se cargan sin descontar.

begin;

alter table public.lc_inventory_movements drop constraint if exists lc_inventory_movements_reason_check;
alter table public.lc_inventory_movements add constraint lc_inventory_movements_reason_check
  check (reason = any (array['receive','transfer','dispatch','write_off','truck_load','truck_return']));

alter table public.lc_truck_closes add column if not exists returned_to_warehouse boolean not null default false;

-- Saca (p_qty > 0) o devuelve (p_qty < 0) producto de bodega para un camión.
create or replace function lc_internal.truck_warehouse_move(p_product_id bigint, p_qty numeric, p_actor bigint)
returns void
language plpgsql security definer set search_path to '' as $$
declare need numeric := p_qty; lot record; take numeric; avail numeric; pname text; target bigint;
begin
  if p_qty = 0 or not exists (select 1 from public.lc_lots where product_id = p_product_id) then return; end if;
  if p_qty > 0 then
    select coalesce(sum(dispatch_qty - reserved_qty),0) into avail from public.lc_lots
      where product_id = p_product_id and expires_on >= lc_internal.ny_today() and dispatch_qty > reserved_qty;
    if avail < p_qty then
      select name into pname from public.lc_products where id = p_product_id;
      raise exception using errcode='P0033', message='Not enough stock in warehouse',
        detail = pname || ': ' || trim(to_char(avail, 'FM999999990.###'));
    end if;
    for lot in select id, dispatch_qty - reserved_qty a from public.lc_lots
               where product_id = p_product_id and expires_on >= lc_internal.ny_today() and dispatch_qty > reserved_qty
               order by expires_on, id for update loop
      exit when need <= 0;
      take := least(need, lot.a);
      update public.lc_lots set dispatch_qty = dispatch_qty - take where id = lot.id;
      insert into public.lc_inventory_movements(lot_id, recorded_by, reason, production_delta, dispatch_delta)
      values (lot.id, p_actor, 'truck_load', 0, -take);
      need := need - take;
    end loop;
  else
    -- Devolver al lote vigente que vence más tarde (o al más reciente si todos vencieron).
    select id into target from public.lc_lots where product_id = p_product_id
      order by (expires_on >= lc_internal.ny_today()) desc, expires_on desc, id desc limit 1 for update;
    update public.lc_lots set dispatch_qty = dispatch_qty + (-p_qty) where id = target;
    insert into public.lc_inventory_movements(lot_id, recorded_by, reason, production_delta, dispatch_delta)
    values (target, p_actor, 'truck_return', 0, -p_qty);
  end if;
end $$;
revoke all on function lc_internal.truck_warehouse_move(bigint,numeric,bigint) from public, anon, authenticated;

-- Misma carga de antes, ahora moviendo bodega por la diferencia.
create or replace function public.lc_truck_set_load(p_seller_id bigint, p_day date, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare item jsonb; pid bigint; qty numeric; actor bigint := public.lc_actor_id(); r record; old jsonb;
begin
  perform public.lc_write_roles(array['admin','secretaria','bodega']);
  if not exists (select 1 from public.perfiles where id = p_seller_id and roll = 'vendedor') then
    raise exception using message='Salesperson not found', errcode='22023';
  end if;
  if p_day is null or p_day < lc_internal.ny_today() - 7 or p_day > lc_internal.ny_today() + 7 then
    raise exception using message='Invalid day', errcode='22023';
  end if;
  if exists (select 1 from public.lc_truck_closes where seller_id = p_seller_id and business_day = p_day) then
    raise exception using message='Truck day already closed', errcode='P0031';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception using message='Invalid items', errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lc-truck/'||p_seller_id||'/'||p_day,0));
  select coalesce(jsonb_object_agg(product_id::text, quantity), '{}'::jsonb) into old
    from public.lc_truck_loads where seller_id = p_seller_id and business_day = p_day;
  delete from public.lc_truck_loads where seller_id = p_seller_id and business_day = p_day;
  for item in select value from jsonb_array_elements(p_items) loop
    if coalesce(item->>'product_id','') !~ '^[1-9][0-9]{0,17}$'
       or coalesce(item->>'quantity','') !~ '^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$' then
      raise exception using message='Invalid product or quantity', errcode='22023';
    end if;
    pid := (item->>'product_id')::bigint; qty := (item->>'quantity')::numeric;
    if not exists (select 1 from public.lc_products where id = pid) then
      raise exception using message='Product not found', errcode='22023';
    end if;
    if qty > 0 then
      insert into public.lc_truck_loads(seller_id, business_day, product_id, quantity, loaded_by)
      values (p_seller_id, p_day, pid, qty, actor)
      on conflict (seller_id, business_day, product_id) do update set quantity = excluded.quantity, loaded_by = excluded.loaded_by, loaded_at = now();
    end if;
  end loop;
  if exists (select 1 from lc_internal.truck_sold(p_seller_id, p_day) s
             left join public.lc_truck_loads l on l.seller_id = p_seller_id and l.business_day = p_day and l.product_id = s.product_id
             where coalesce(l.quantity,0) < s.sold) then
    raise exception using message='Load is below what was already sold', errcode='P0032';
  end if;
  -- Mover bodega solo por la diferencia con la carga anterior.
  for r in select coalesce(n.product_id, o.product_id) pid, coalesce(n.quantity,0) - coalesce(o.quantity,0) delta
           from (select product_id, quantity from public.lc_truck_loads where seller_id = p_seller_id and business_day = p_day) n
           full join (select key::bigint product_id, value::numeric quantity from jsonb_each_text(old)) o on o.product_id = n.product_id loop
    if r.delta <> 0 then perform lc_internal.truck_warehouse_move(r.pid, r.delta, actor); end if;
  end loop;
  return lc_internal.truck_lines(p_seller_id, p_day);
end $$;

-- Cierre: además de guardar diferencias, lo que regresa vuelve a bodega.
create or replace function public.lc_truck_close(p_day date, p_returns jsonb, p_notes text default '', p_seller_id bigint default null)
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare role text := public.lc_actor_role(); seller bigint; lines jsonb := '[]'::jsonb; r record; ret numeric; total numeric := 0;
begin
  if role = 'vendedor' then seller := public.lc_actor_id();
  elsif role = 'admin' then seller := p_seller_id;
  else raise exception using message='Not authorized', errcode='42501'; end if;
  if seller is null or p_day is null or p_day > lc_internal.ny_today() then
    raise exception using message='Invalid close', errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lc-truck/'||seller||'/'||p_day,0));
  if exists (select 1 from public.lc_truck_closes where seller_id = seller and business_day = p_day) then
    raise exception using message='Truck day already closed', errcode='P0031';
  end if;
  if jsonb_typeof(coalesce(p_returns,'[]'::jsonb)) <> 'array' then raise exception using message='Invalid returns', errcode='22023'; end if;
  for r in select (x->>'product_id')::bigint pid, (x->>'name') nm, (x->>'loaded')::numeric loaded, (x->>'sold')::numeric sold
           from jsonb_array_elements(lc_internal.truck_lines(seller, p_day)) x loop
    ret := null;
    select (e->>'returned')::numeric into ret from jsonb_array_elements(coalesce(p_returns,'[]'::jsonb)) e where e->>'product_id' = r.pid::text limit 1;
    if ret is null then ret := 0; end if;
    if ret < 0 or ret >= 1000000 or round(ret,3) <> ret then raise exception using message='Invalid returned quantity', errcode='22023'; end if;
    lines := lines || jsonb_build_object('product_id', r.pid::text, 'name', r.nm, 'loaded', r.loaded, 'sold', r.sold,
                                         'returned', ret, 'difference', r.loaded - r.sold - ret);
    total := total + abs(r.loaded - r.sold - ret);
    if ret > 0 then perform lc_internal.truck_warehouse_move(r.pid, -ret, public.lc_actor_id()); end if;
  end loop;
  insert into public.lc_truck_closes(seller_id, business_day, closed_by, notes, lines, total_difference, returned_to_warehouse)
  values (seller, p_day, public.lc_actor_id(), nullif(btrim(coalesce(p_notes,'')),''), lines, total, true);
  return jsonb_build_object('lines', lines, 'total_difference', total);
end $$;

-- Existencia de bodega por producto (para mostrar al cargar el camión).
create or replace function public.lc_warehouse_stock()
returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when coalesce(public.lc_actor_role(),'') in ('admin','secretaria','bodega') then
    coalesce((select jsonb_object_agg(product_id::text, available) from (
      select product_id, sum(greatest(dispatch_qty - reserved_qty, 0)) filter (where expires_on >= lc_internal.ny_today()) available
      from public.lc_lots group by product_id) s), '{}'::jsonb)
  else null end
$$;
revoke all on function public.lc_warehouse_stock() from public, anon;
grant execute on function public.lc_warehouse_stock() to authenticated;

commit;
