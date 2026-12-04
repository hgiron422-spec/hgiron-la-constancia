-- Interruptor: todos los vendedores ven (y le venden a) todos los clientes.
-- Encendido (valor 'true'): cualquier vendedor ve todos los clientes, sus pedidos, saldos y precios.
-- Apagado: cada vendedor ve solo los clientes asignados a él (por ruta o por cliente).

begin;

create or replace function public.lc_can_read_customer(p_customer_id bigint)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select coalesce(public.lc_actor_role()='admin' or (
  public.lc_actor_role()='vendedor' and (
    exists (select 1 from public.lc_settings s where s.key='sellers_see_all_customers' and s.value='true')
    or exists (
      select 1 from public."Clientes" c
      left join public.lc_sales_route_members m on m.customer_id=c.id
      left join public.lc_sales_routes r on r.id=m.route_id
      where c.id=p_customer_id and
        (case when m.customer_id is not null then r.vendor_id else c."Vendedor_id" end)=public.lc_actor_id()
    ))),false)
$function$;

create or replace function public.lc_set_setting(p_key text, p_value text)
returns text
language plpgsql security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin']);
  if p_key not in ('bank_name','bank_url','sellers_see_all_customers') then raise exception using message='Unknown setting', errcode='22023'; end if;
  if p_key = 'bank_url' and nullif(btrim(p_value),'') is not null and btrim(p_value) !~ '^https://[^\s]+$' then
    raise exception using message='The bank link must start with https://', errcode='22023';
  end if;
  if p_key = 'sellers_see_all_customers' and coalesce(p_value,'') not in ('true','false') then
    raise exception using message='Use true or false', errcode='22023';
  end if;
  insert into public.lc_settings(key, value, updated_by, updated_at) values (p_key, nullif(btrim(p_value),''), public.lc_actor_id(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return p_key;
end $$;

-- Encendido por ahora, como pidió el dueño.
insert into public.lc_settings(key, value, updated_at) values ('sellers_see_all_customers', 'true', now())
on conflict (key) do update set value = 'true', updated_at = now();

commit;
