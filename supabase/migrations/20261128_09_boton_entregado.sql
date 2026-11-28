-- Botón "Entregado": el vendedor marca como entregados sus pedidos "Entrega hoy".
begin;

alter table public.lc_orders add column if not exists delivered_at timestamptz;

create or replace function public.lc_mark_delivered(p_order_id bigint)
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare o public.lc_orders%rowtype; role text := public.lc_actor_role();
begin
  select * into o from public.lc_orders where id = p_order_id for update;
  if not found then raise exception using message='Order not found', errcode='22023'; end if;
  if not (role = 'admin' or (role = 'vendedor' and o.created_by = public.lc_actor_id())) then
    raise exception using message='Not authorized', errcode='42501';
  end if;
  if o.delivery_mode is distinct from 'same_day' then
    raise exception using message='Only same-day orders are delivered by the salesperson', errcode='P0040';
  end if;
  if o.status = 'delivered' then
    return jsonb_build_object('id', o.id::text, 'status', o.status, 'delivered_at', o.delivered_at);
  end if;
  if o.status <> 'pending' then
    raise exception using message='Order cannot be marked delivered', errcode='P0041';
  end if;
  update public.lc_orders set status = 'delivered', delivered_at = now() where id = p_order_id returning * into o;
  return jsonb_build_object('id', o.id::text, 'status', o.status, 'delivered_at', o.delivered_at);
end $$;
revoke all on function public.lc_mark_delivered(bigint) from public, anon;
grant execute on function public.lc_mark_delivered(bigint) to authenticated;

CREATE OR REPLACE FUNCTION public.lc_my_day(p_day date DEFAULT NULL::date, p_seller_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select o.customer_id, count(*) n, sum(o.total) total,
           coalesce(jsonb_agg(jsonb_build_object('id', o.id::text, 'invoice', o.invoice_number::text, 'total', o.total))
             filter (where o.status = 'pending' and o.delivery_mode = 'same_day'), '[]'::jsonb) to_deliver,
           count(*) filter (where o.status = 'delivered') delivered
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
        'order_total', coalesce(o.total,0),
        'to_deliver', coalesce(o.to_deliver,'[]'::jsonb),
        'delivered', coalesce(o.delivered,0) > 0 and jsonb_array_length(coalesce(o.to_deliver,'[]'::jsonb)) = 0)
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
end $function$;

commit;
