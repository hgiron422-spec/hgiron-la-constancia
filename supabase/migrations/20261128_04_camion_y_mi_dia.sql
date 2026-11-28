-- Inventario del camión por vendedor, ruta del día y cierre de producto.
-- Todo es nuevo; no cambia datos existentes.
--
-- Flujo:
--  1. En la mañana, admin / secretaria / bodega carga el camión del vendedor (lc_truck_set_load).
--  2. Cada pedido "entrega hoy" del vendedor descuenta del camión. Si no alcanza, el pedido no se crea.
--  3. Al final del día el vendedor (o el admin) cuenta lo que regresa y cierra (lc_truck_close):
--     salió - vendido - regresó = diferencia, y queda guardado.

begin;

create table if not exists public.lc_truck_loads (
  seller_id bigint not null references public.perfiles(id),
  business_day date not null,
  product_id bigint not null references public.lc_products(id),
  quantity numeric(12,3) not null check (quantity >= 0 and quantity < 1000000),
  loaded_by bigint references public.perfiles(id),
  loaded_at timestamptz not null default now(),
  primary key (seller_id, business_day, product_id)
);

create table if not exists public.lc_truck_closes (
  seller_id bigint not null references public.perfiles(id),
  business_day date not null,
  closed_by bigint references public.perfiles(id),
  closed_at timestamptz not null default now(),
  notes text check (notes is null or length(notes) <= 1000),
  lines jsonb not null default '[]'::jsonb,
  total_difference numeric(12,3) not null default 0,
  primary key (seller_id, business_day)
);

alter table public.lc_truck_loads enable row level security;
alter table public.lc_truck_closes enable row level security;
drop policy if exists lc_read on public.lc_truck_loads;
create policy lc_read on public.lc_truck_loads for select to authenticated
  using ((select public.lc_actor_role()) in ('admin','secretaria','bodega') or seller_id = (select public.lc_actor_id()));
drop policy if exists lc_read on public.lc_truck_closes;
create policy lc_read on public.lc_truck_closes for select to authenticated
  using ((select public.lc_actor_role()) in ('admin','secretaria','bodega') or seller_id = (select public.lc_actor_id()));
revoke insert, update, delete on public.lc_truck_loads, public.lc_truck_closes from anon, authenticated;
grant select on public.lc_truck_loads, public.lc_truck_closes to authenticated;

create or replace function lc_internal.ny_today() returns date
language sql stable set search_path to '' as $$ select (now() at time zone 'America/New_York')::date $$;

-- Lo vendido "entrega hoy" por un vendedor en un día, por producto.
create or replace function lc_internal.truck_sold(p_seller_id bigint, p_day date)
returns table(product_id bigint, sold numeric)
language sql stable security definer set search_path to '' as $$
  select i.product_id, sum(i.quantity)
  from public.lc_orders o join public.lc_order_items i on i.order_id = o.id
  where o.created_by = p_seller_id and o.delivery_mode = 'same_day' and o.status <> 'cancelled'
    and o.created_at >= (p_day::timestamp at time zone 'America/New_York')
    and o.created_at <  ((p_day + 1)::timestamp at time zone 'America/New_York')
  group by i.product_id
$$;
revoke all on function lc_internal.truck_sold(bigint,date) from public, anon, authenticated;

-- Renglones del camión: cargado, vendido, queda (y lo regresado si ya cerró).
create or replace function lc_internal.truck_lines(p_seller_id bigint, p_day date)
returns jsonb
language sql stable security definer set search_path to '' as $$
  with ids as (
    select product_id from public.lc_truck_loads where seller_id = p_seller_id and business_day = p_day
    union select product_id from lc_internal.truck_sold(p_seller_id, p_day)
  ), closed as (
    select l from public.lc_truck_closes c, jsonb_array_elements(c.lines) l
    where c.seller_id = p_seller_id and c.business_day = p_day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', p.id::text, 'name', p.name,
      'loaded', coalesce(tl.quantity, 0), 'sold', coalesce(s.sold, 0),
      'remaining', coalesce(tl.quantity, 0) - coalesce(s.sold, 0),
      'returned', (select (c.l->>'returned')::numeric from closed c where c.l->>'product_id' = p.id::text),
      'difference', (select (c.l->>'difference')::numeric from closed c where c.l->>'product_id' = p.id::text)
    ) order by p.name), '[]'::jsonb)
  from ids join public.lc_products p on p.id = ids.product_id
  left join public.lc_truck_loads tl on tl.seller_id = p_seller_id and tl.business_day = p_day and tl.product_id = p.id
  left join lc_internal.truck_sold(p_seller_id, p_day) s on s.product_id = p.id
$$;
revoke all on function lc_internal.truck_lines(bigint,date) from public, anon, authenticated;

-- Cargar (o corregir) el camión de un vendedor para un día. Reemplaza la carga de ese día.
create or replace function public.lc_truck_set_load(p_seller_id bigint, p_day date, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare item jsonb; pid bigint; qty numeric; actor bigint := public.lc_actor_id();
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
  -- No dejar la carga por debajo de lo ya vendido.
  if exists (select 1 from lc_internal.truck_sold(p_seller_id, p_day) s
             left join public.lc_truck_loads l on l.seller_id = p_seller_id and l.business_day = p_day and l.product_id = s.product_id
             where coalesce(l.quantity,0) < s.sold) then
    raise exception using message='Load is below what was already sold', errcode='P0032';
  end if;
  return lc_internal.truck_lines(p_seller_id, p_day);
end $$;
revoke all on function public.lc_truck_set_load(bigint,date,jsonb) from public, anon;
grant execute on function public.lc_truck_set_load(bigint,date,jsonb) to authenticated;

-- Cada venta "entrega hoy" descuenta del camión: si el vendedor tiene carga hoy y no alcanza, no se vende.
create or replace function lc_internal.enforce_truck_stock()
returns trigger
language plpgsql security definer set search_path to '' as $$
declare d date := (new.created_at at time zone 'America/New_York')::date; short text;
begin
  if new.delivery_mode is distinct from 'same_day' then return new; end if;
  if not exists (select 1 from public.lc_truck_loads where seller_id = new.created_by and business_day = d) then
    return new; -- vendedor sin carga registrada hoy: no se controla
  end if;
  if exists (select 1 from public.lc_truck_closes where seller_id = new.created_by and business_day = d) then
    raise exception using errcode='P0031', message='Truck day already closed';
  end if;
  select string_agg(p.name, ', ' order by p.name) into short
  from lc_internal.truck_sold(new.created_by, d) s
  join public.lc_products p on p.id = s.product_id
  left join public.lc_truck_loads l on l.seller_id = new.created_by and l.business_day = d and l.product_id = s.product_id
  where s.sold > coalesce(l.quantity, 0)
    and s.product_id in (select product_id from public.lc_order_items where order_id = new.id);
  if short is not null then
    raise exception using errcode='P0030', message='Not enough product on the truck', detail=short;
  end if;
  return new;
end $$;
revoke all on function lc_internal.enforce_truck_stock() from public, anon, authenticated;
drop trigger if exists lc_enforce_truck_stock on public.lc_orders;
create trigger lc_enforce_truck_stock after update of delivery_mode on public.lc_orders
  for each row when (new.delivery_mode = 'same_day' and old.delivery_mode is distinct from 'same_day')
  execute function lc_internal.enforce_truck_stock();

-- Cierre del camión: el vendedor (o admin) indica lo que regresa de cada producto.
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
    select (e->>'returned') into ret from jsonb_array_elements(coalesce(p_returns,'[]'::jsonb)) e where e->>'product_id' = r.pid::text limit 1;
    if ret is null then ret := 0; end if;
    if ret < 0 or ret >= 1000000 or round(ret,3) <> ret then raise exception using message='Invalid returned quantity', errcode='22023'; end if;
    lines := lines || jsonb_build_object('product_id', r.pid::text, 'name', r.nm, 'loaded', r.loaded, 'sold', r.sold,
                                         'returned', ret, 'difference', r.loaded - r.sold - ret);
    total := total + abs(r.loaded - r.sold - ret);
    ret := null;
  end loop;
  insert into public.lc_truck_closes(seller_id, business_day, closed_by, notes, lines, total_difference)
  values (seller, p_day, public.lc_actor_id(), nullif(btrim(coalesce(p_notes,'')),''), lines, total);
  return jsonb_build_object('lines', lines, 'total_difference', total);
end $$;
revoke all on function public.lc_truck_close(date,jsonb,text,bigint) from public, anon;
grant execute on function public.lc_truck_close(date,jsonb,text,bigint) to authenticated;

-- Todo el día de un vendedor: ruta de hoy, camión, ventas, cobros y cierres.
create or replace function public.lc_my_day(p_day date default null, p_seller_id bigint default null)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare role text := public.lc_actor_role(); seller bigint; d date := coalesce(p_day, lc_internal.ny_today());
        dow int; day_start timestamptz; day_end timestamptz; result jsonb;
begin
  if role = 'vendedor' then seller := public.lc_actor_id();
  elsif role in ('admin','secretaria','bodega') then seller := p_seller_id;
  else raise exception using message='Not authorized', errcode='42501'; end if;
  if seller is null or not exists (select 1 from public.perfiles where id = seller and roll = 'vendedor') then
    raise exception using message='Salesperson not found', errcode='22023';
  end if;
  dow := extract(isodow from d)::int;
  day_start := d::timestamp at time zone 'America/New_York';
  day_end := (d + 1)::timestamp at time zone 'America/New_York';

  with cust as (
    select c.id, c."Nombre_cliente" nombre, c."Telefono_cliente" telefono, c."Direccion_cliente" direccion,
           c.tipo_pago, c.notas, lr.latitude, lr.longitude, sr.name ruta, m.visit_position parada,
           case when m.customer_id is not null then sr.vendor_id else coalesce(c."Vendedor_id", lr.vendor_id) end vendor,
           coalesce(lr.weekday, array_position(array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'], c."Dia_visita")) weekday
    from public."Clientes" c
    left join public.lc_routes lr on lr.customer_id = c.id
    left join public.lc_sales_route_members m on m.customer_id = c.id
    left join public.lc_sales_routes sr on sr.id = m.route_id
  ), mine as (
    select * from cust where vendor = seller
  ), today as (
    select * from mine where weekday = dow
  ), bal as (
    select i.customer_id, sum(i.balance) filter (where i.balance > 0) saldo,
           sum(i.balance) filter (where i.balance > 0 and i.due_date < d) vencido
    from lc_internal.open_invoices(null) i where i.customer_id in (select id from today) group by i.customer_id
  ), vis as (
    select distinct on (v.customer_id) v.customer_id, v.order_placed, v.visited_at
    from public.lc_visits v where v.recorded_by = seller and v.visited_at >= day_start and v.visited_at < day_end
    order by v.customer_id, v.visited_at desc
  ), ord as (
    select o.customer_id, count(*) n, sum(o.total) total
    from public.lc_orders o where o.created_by = seller and o.status <> 'cancelled' and o.created_at >= day_start and o.created_at < day_end
    group by o.customer_id
  )
  select jsonb_build_object(
    'day', d, 'weekday', dow,
    'seller', jsonb_build_object('id', seller::text, 'name', (
        select coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'),''), split_part(u.email,'@',1))
        from public.perfiles p join auth.users u on u.id = p.usuario_id where p.id = seller)),
    'route', coalesce((select jsonb_agg(jsonb_build_object(
        'customer_id', t.id::text, 'nombre', t.nombre, 'telefono', t.telefono, 'direccion', t.direccion,
        'tipo_pago', t.tipo_pago, 'notas', t.notas, 'ruta', t.ruta, 'parada', t.parada,
        'latitude', t.latitude, 'longitude', t.longitude,
        'saldo', coalesce(b.saldo,0), 'vencido', coalesce(b.vencido,0),
        'visited', v.customer_id is not null or o.customer_id is not null,
        'sold', coalesce(v.order_placed,false) or o.customer_id is not null,
        'order_total', coalesce(o.total,0))
        order by t.parada nulls last, t.nombre)
      from today t left join bal b on b.customer_id = t.id left join vis v on v.customer_id = t.id left join ord o on o.customer_id = t.id), '[]'::jsonb),
    'unscheduled', coalesce((select jsonb_agg(jsonb_build_object('customer_id', x.id::text, 'nombre', x.nombre,
        'telefono', x.telefono, 'direccion', x.direccion, 'ruta', x.ruta) order by x.nombre)
      from mine x where x.weekday is null), '[]'::jsonb),
    'week_counts', (select jsonb_object_agg(w, (select count(*) from mine x where x.weekday = w)) from generate_series(1,7) w),
    'truck', lc_internal.truck_lines(seller, d),
    'truck_loaded', exists (select 1 from public.lc_truck_loads where seller_id = seller and business_day = d),
    'truck_close', (select to_jsonb(c) - 'lines' from public.lc_truck_closes c where c.seller_id = seller and c.business_day = d),
    'sales', jsonb_build_object(
        'orders', (select count(*) from public.lc_orders o where o.created_by = seller and o.status <> 'cancelled' and o.created_at >= day_start and o.created_at < day_end),
        'total', (select coalesce(sum(o.total),0) from public.lc_orders o where o.created_by = seller and o.status <> 'cancelled' and o.created_at >= day_start and o.created_at < day_end),
        'credit', (select coalesce(sum(o.total),0) from public.lc_orders o join public."Clientes" c on c.id = o.customer_id
                   where o.created_by = seller and o.status <> 'cancelled' and c.tipo_pago = 'credito' and o.created_at >= day_start and o.created_at < day_end),
        'discounts', (select coalesce(sum(o.discount),0) from public.lc_orders o where o.created_by = seller and o.status <> 'cancelled' and o.created_at >= day_start and o.created_at < day_end)),
    'payments', (select jsonb_build_object(
        'cash', coalesce(sum(amount) filter (where method='cash'),0),
        'check', coalesce(sum(amount) filter (where method='check'),0),
        'zelle', coalesce(sum(amount) filter (where method='zelle'),0),
        'count', count(*))
      from public.lc_payments where recorded_by = seller and status <> 'rejected' and recorded_at >= day_start and recorded_at < day_end),
    'cash_close', (select to_jsonb(c) from public.lc_daily_closes c where c.seller_id = seller and c.business_day = d)
  ) into result;
  return result;
end $$;
revoke all on function public.lc_my_day(date,bigint) from public, anon;
grant execute on function public.lc_my_day(date,bigint) to authenticated;

-- Planificador semanal: clientes de un vendedor con su día de visita (admin).
create or replace function public.lc_week_plan(p_seller_id bigint)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin']);
  return coalesce((select jsonb_agg(jsonb_build_object('customer_id', c.id::text, 'nombre', c."Nombre_cliente",
      'direccion', c."Direccion_cliente", 'ruta', sr.name, 'parada', m.visit_position,
      'weekday', coalesce(lr.weekday, array_position(array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'], c."Dia_visita")))
      order by m.visit_position nulls last, c."Nombre_cliente")
    from public."Clientes" c
    left join public.lc_routes lr on lr.customer_id = c.id
    left join public.lc_sales_route_members m on m.customer_id = c.id
    left join public.lc_sales_routes sr on sr.id = m.route_id
    where (case when m.customer_id is not null then sr.vendor_id else coalesce(c."Vendedor_id", lr.vendor_id) end) = p_seller_id), '[]'::jsonb);
end $$;
revoke all on function public.lc_week_plan(bigint) from public, anon;
grant execute on function public.lc_week_plan(bigint) to authenticated;

-- Cambiar el día de visita de un cliente (admin). p_weekday null = sin día fijo.
create or replace function public.lc_set_customer_weekday(p_customer_id bigint, p_weekday int)
returns bigint
language plpgsql security definer set search_path to '' as $$
declare vend bigint;
begin
  perform public.lc_write_roles(array['admin']);
  if p_weekday is not null and p_weekday not between 1 and 7 then
    raise exception using message='Invalid weekday', errcode='22023';
  end if;
  select case when m.customer_id is not null then sr.vendor_id else coalesce(c."Vendedor_id", lr.vendor_id) end into vend
  from public."Clientes" c
  left join public.lc_routes lr on lr.customer_id = c.id
  left join public.lc_sales_route_members m on m.customer_id = c.id
  left join public.lc_sales_routes sr on sr.id = m.route_id
  where c.id = p_customer_id;
  if not found then raise exception using message='Customer not found', errcode='22023'; end if;
  insert into public.lc_routes(customer_id, vendor_id, weekday) values (p_customer_id, vend, p_weekday)
  on conflict (customer_id) do update set weekday = excluded.weekday, vendor_id = coalesce(public.lc_routes.vendor_id, excluded.vendor_id);
  update public."Clientes" set "Dia_visita" = (array['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'])[p_weekday]
  where id = p_customer_id;
  return p_customer_id;
end $$;
revoke all on function public.lc_set_customer_weekday(bigint,int) from public, anon;
grant execute on function public.lc_set_customer_weekday(bigint,int) to authenticated;

-- Reporte del día de todos los vendedores (admin, secretaria, bodega).
create or replace function public.lc_sellers_day(p_day date default null)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare d date := coalesce(p_day, lc_internal.ny_today()); s record; out jsonb := '[]'::jsonb; day jsonb;
begin
  perform public.lc_write_roles(array['admin','secretaria','bodega']);
  for s in select id from public.perfiles where roll = 'vendedor' order by id loop
    day := public.lc_my_day(d, s.id);
    out := out || jsonb_build_array(day - 'route' - 'unscheduled' || jsonb_build_object(
      'stops', jsonb_array_length(day->'route'),
      'visited', (select count(*) from jsonb_array_elements(day->'route') x where (x->>'visited')::boolean),
      'with_sale', (select count(*) from jsonb_array_elements(day->'route') x where (x->>'sold')::boolean)));
  end loop;
  return jsonb_build_object('day', d, 'sellers', out);
end $$;
revoke all on function public.lc_sellers_day(date) from public, anon;
grant execute on function public.lc_sellers_day(date) to authenticated;

commit;
