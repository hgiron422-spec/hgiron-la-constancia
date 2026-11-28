-- Crédito a 30 días y cuentas por cobrar.
-- Todo es nuevo: no cambia ni borra datos existentes.
-- Los clientes existentes quedan como "credito" sin límite, que es como funciona hoy
-- (cada pedido ya vence a los 30 días).

begin;

alter table public."Clientes"
  add column if not exists tipo_pago text not null default 'credito',
  add column if not exists limite_credito numeric(12,2),
  add column if not exists notas text;

do $$ begin
  alter table public."Clientes" add constraint clientes_tipo_pago_check check (tipo_pago in ('contado','credito'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public."Clientes" add constraint clientes_limite_credito_check check (limite_credito is null or limite_credito >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public."Clientes" add constraint clientes_notas_check check (notas is null or length(notas) <= 1000);
exception when duplicate_object then null; end $$;

-- Saldo abierto de cada factura: total - créditos por devolución - pagos (pendientes o verificados).
create or replace function lc_internal.open_invoices(p_customer_id bigint default null)
returns table(order_id bigint, customer_id bigint, invoice_number bigint, created_at timestamptz,
              due_date date, total numeric, balance numeric)
language sql stable security definer set search_path to ''
as $$
  select o.id, o.customer_id, o.invoice_number, o.created_at, o.due_date, o.total,
         o.total
           - coalesce((select sum(r.credit_amount) from public.lc_returns r where r.order_id=o.id),0)
           - coalesce((select sum(p.amount) from public.lc_payments p where p.order_id=o.id and p.status in ('pending','verified')),0)
  from public.lc_orders o
  where o.status <> 'cancelled'
    and (p_customer_id is null or o.customer_id = p_customer_id)
$$;
revoke all on function lc_internal.open_invoices(bigint) from public, anon, authenticated;

-- Bloqueo de ventas: cliente de crédito con facturas vencidas o sobre su límite.
-- El administrador puede vender de todos modos.
create or replace function lc_internal.enforce_customer_credit()
returns trigger
language plpgsql security definer set search_path to ''
as $$
declare c record; owed numeric; overdue int; today date := (now() at time zone 'America/New_York')::date;
begin
  if coalesce(public.lc_actor_role(),'') = 'admin' then return new; end if;
  select tipo_pago, limite_credito into c from public."Clientes" where id = new.customer_id;
  if not found or c.tipo_pago <> 'credito' then return new; end if;
  select coalesce(sum(balance),0), count(*) filter (where due_date < today and balance > 0)
    into owed, overdue
    from lc_internal.open_invoices(new.customer_id) where balance > 0;
  if overdue > 0 then
    raise exception using errcode='P0020', message='Customer has overdue invoices';
  end if;
  if c.limite_credito is not null and owed + (new.subtotal - coalesce(new.discount,0)) > c.limite_credito then
    raise exception using errcode='P0021', message='Credit limit exceeded';
  end if;
  return new;
end $$;
revoke all on function lc_internal.enforce_customer_credit() from public, anon, authenticated;

drop trigger if exists lc_enforce_customer_credit on public.lc_orders;
create trigger lc_enforce_customer_credit before insert on public.lc_orders
  for each row execute function lc_internal.enforce_customer_credit();

-- Estado de crédito de un cliente (para ver antes de vender).
create or replace function public.lc_customer_credit(p_customer_id bigint)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
declare c record; today date := (now() at time zone 'America/New_York')::date; result jsonb;
begin
  if not (public.lc_can_read_customer(p_customer_id) or coalesce(public.lc_actor_role() = 'secretaria', false)) then
    raise exception using message='Not authorized', errcode='42501';
  end if;
  select id, tipo_pago, limite_credito, notas into c from public."Clientes" where id = p_customer_id;
  if not found then raise exception using message='Customer not found', errcode='22023'; end if;
  select jsonb_build_object(
    'customer_id', c.id::text,
    'tipo_pago', c.tipo_pago,
    'limite_credito', c.limite_credito,
    'notas', c.notas,
    'saldo', coalesce(sum(i.balance) filter (where i.balance > 0), 0),
    'vencido', coalesce(sum(i.balance) filter (where i.balance > 0 and i.due_date < today), 0),
    'facturas_abiertas', count(*) filter (where i.balance > 0),
    'facturas_vencidas', count(*) filter (where i.balance > 0 and i.due_date < today),
    'disponible', case when c.limite_credito is null then null
                  else greatest(c.limite_credito - coalesce(sum(i.balance) filter (where i.balance > 0), 0), 0) end,
    'bloqueado', c.tipo_pago = 'credito' and (
        count(*) filter (where i.balance > 0 and i.due_date < today) > 0
        or (c.limite_credito is not null and coalesce(sum(i.balance) filter (where i.balance > 0), 0) >= c.limite_credito))
  ) into result
  from lc_internal.open_invoices(p_customer_id) i;
  return result;
end $$;
revoke all on function public.lc_customer_credit(bigint) from public, anon;
grant execute on function public.lc_customer_credit(bigint) to authenticated;

-- Cambiar contado/crédito, límite y notas (solo administrador).
create or replace function public.lc_set_customer_credit(p_customer_id bigint, p_tipo_pago text, p_limite_credito numeric, p_notas text)
returns bigint
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.lc_write_roles(array['admin']);
  if p_tipo_pago is null or p_tipo_pago not in ('contado','credito') then
    raise exception using message='Invalid payment type', errcode='22023';
  end if;
  if p_limite_credito is not null and (p_limite_credito < 0 or p_limite_credito >= 10000000000 or round(p_limite_credito,2) <> p_limite_credito) then
    raise exception using message='Invalid credit limit', errcode='22023';
  end if;
  update public."Clientes"
     set tipo_pago = p_tipo_pago,
         limite_credito = case when p_tipo_pago = 'credito' then p_limite_credito else null end,
         notas = nullif(btrim(coalesce(p_notas,'')),'')
   where id = p_customer_id;
  if not found then raise exception using message='Customer not found', errcode='22023'; end if;
  return p_customer_id;
end $$;
revoke all on function public.lc_set_customer_credit(bigint,text,numeric,text) from public, anon;
grant execute on function public.lc_set_customer_credit(bigint,text,numeric,text) to authenticated;

-- Cuentas por cobrar: un renglón por cliente con saldo.
-- Admin y secretaria ven todos; el vendedor solo sus clientes.
create or replace function public.lc_receivables()
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
declare role text := public.lc_actor_role(); today date := (now() at time zone 'America/New_York')::date; result jsonb;
begin
  if role is null or role not in ('admin','secretaria','vendedor') then
    raise exception using message='Not authorized', errcode='42501';
  end if;
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.vencido desc, x.saldo desc), '[]'::jsonb) into result
  from (
    select c.id::text as customer_id, c."Nombre_cliente" as nombre, c."Telefono_cliente" as telefono,
           c.tipo_pago, c.limite_credito,
           coalesce(rv.vendor_id, c."Vendedor_id")::text as vendedor_id,
           (select u.email from public.perfiles pf join auth.users u on u.id = pf.usuario_id
             where pf.id = coalesce(rv.vendor_id, c."Vendedor_id")) as vendedor,
           sum(i.balance) as saldo,
           coalesce(sum(i.balance) filter (where i.due_date < today), 0) as vencido,
           coalesce(sum(i.balance) filter (where i.due_date between today and today + 6), 0) as vence_semana,
           count(*) as facturas,
           min((i.created_at at time zone 'America/New_York')::date) as desde,
           min(i.due_date) as primer_vencimiento,
           greatest(today - min(i.due_date), 0) as dias_vencido
    from lc_internal.open_invoices(null) i
    join public."Clientes" c on c.id = i.customer_id
    left join public.lc_sales_route_members m on m.customer_id = c.id
    left join public.lc_sales_routes rv on rv.id = m.route_id
    where i.balance > 0
      and (role in ('admin','secretaria') or public.lc_can_read_customer(c.id))
    group by c.id, rv.vendor_id
  ) x;
  return result;
end $$;
revoke all on function public.lc_receivables() from public, anon;
grant execute on function public.lc_receivables() to authenticated;

-- Estado de cuenta de un cliente: facturas y pagos.
create or replace function public.lc_customer_statement(p_customer_id bigint)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
declare c record; today date := (now() at time zone 'America/New_York')::date;
begin
  if not (public.lc_can_read_customer(p_customer_id) or coalesce(public.lc_actor_role() = 'secretaria', false)) then
    raise exception using message='Not authorized', errcode='42501';
  end if;
  select * into c from public."Clientes" where id = p_customer_id;
  if not found then raise exception using message='Customer not found', errcode='22023'; end if;
  return jsonb_build_object(
    'customer', jsonb_build_object('id', c.id::text, 'nombre', c."Nombre_cliente", 'telefono', c."Telefono_cliente",
                                   'direccion', c."Direccion_cliente", 'tipo_pago', c.tipo_pago,
                                   'limite_credito', c.limite_credito, 'notas', c.notas),
    'fecha', today,
    'facturas', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', i.order_id::text, 'factura', i.invoice_number::text,
        'fecha', (i.created_at at time zone 'America/New_York')::date, 'vence', i.due_date,
        'total', i.total, 'saldo', i.balance, 'vencida', i.balance > 0 and i.due_date < today)
        order by i.created_at)
      from lc_internal.open_invoices(p_customer_id) i), '[]'::jsonb),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object(
        'fecha', (p.recorded_at at time zone 'America/New_York')::date, 'factura', o.invoice_number::text,
        'metodo', p.method, 'referencia', p.reference, 'monto', p.amount, 'estado', p.status)
        order by p.recorded_at)
      from public.lc_payments p join public.lc_orders o on o.id = p.order_id
      where o.customer_id = p_customer_id and o.status <> 'cancelled'), '[]'::jsonb)
  );
end $$;
revoke all on function public.lc_customer_statement(bigint) from public, anon;
grant execute on function public.lc_customer_statement(bigint) to authenticated;

commit;
