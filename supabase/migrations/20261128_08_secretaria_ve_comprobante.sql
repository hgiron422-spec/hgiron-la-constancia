-- La secretaria ve la foto del comprobante en el historial de pagos de cada factura.
begin;
CREATE OR REPLACE FUNCTION public.lc_secretary_invoices(p_order_id bigint DEFAULT NULL::bigint, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 perform public.lc_write_roles(array['secretaria']);
 if p_limit is null or p_limit not between 1 and 100
    or (p_order_id is not null and (p_order_id<1 or p_before_id is not null))
    or (p_before_id is not null and p_before_id<1) then
  raise exception 'Invalid invoice query' using errcode='22023';
 end if;
 select coalesce(pg_catalog.jsonb_agg(
  pg_catalog.jsonb_build_object(
   'id',o.id::text,'invoice_number',o.invoice_number::text,'created_at',o.created_at,'due_date',o.due_date,'status',o.status,'delivery_mode',o.delivery_mode,
   'subtotal',o.subtotal,'discount',o.discount,'total',o.total,'customer_name',c."Nombre_cliente",
   'credits',coalesce(r.credits,0),'paid_verified',coalesce(p.verified,0),'paid_pending',coalesce(p.pending,0)
  ) || case when p_order_id is not null then pg_catalog.jsonb_build_object(
   'product_credit',o.product_credit,'product_credit_lines',o.product_credit_lines,
   'customer_address',c."Direccion_cliente",'customer_phone',c."Telefono_cliente",
   'items',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'product_name',i.product_name,'quantity',i.quantity,'unit_price',i.unit_price,'measured_weights',i.measured_weights) order by i.product_id)
     from public.lc_order_items i where i.order_id=o.id),'[]'::jsonb),
   'payments',coalesce(p.details,'[]'::jsonb)
  ) else '{}'::jsonb end order by o.id desc
 ),'[]'::jsonb) into result
 from (select * from public.lc_orders src
       where (p_order_id is null or src.id=p_order_id) and (p_before_id is null or src.id<p_before_id)
       order by src.id desc limit p_limit) o
 join public."Clientes" c on c.id=o.customer_id
 left join lateral (select sum(credit_amount) as credits from public.lc_returns where order_id=o.id) r on true
 left join lateral (select sum(amount) filter(where status='verified') as verified,
    sum(amount) filter(where status='pending') as pending,
    pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id',id::text,'amount',amount,
      'method',method,'reference',reference,'status',status,'recorded_at',recorded_at,'receipt_path',receipt_path) order by id desc)
      filter(where p_order_id is not null) as details
    from public.lc_payments where order_id=o.id) p on true;
 return result;
end $function$;
commit;
