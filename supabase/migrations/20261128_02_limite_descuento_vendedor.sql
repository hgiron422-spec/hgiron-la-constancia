-- Descuento máximo por vendedor.
-- Dentro del límite que fija el administrador, el descuento se aprueba solo.
-- Si pasa el límite (o el vendedor no tiene límite), queda pendiente de aprobación como hoy.

begin;

create table if not exists public.lc_seller_discount_limits (
  seller_id bigint primary key references public.perfiles(id) on delete cascade,
  max_percent numeric(5,2) not null default 0 check (max_percent >= 0 and max_percent <= 100),
  max_amount numeric(12,2) check (max_amount is null or max_amount >= 0),
  updated_by bigint references public.perfiles(id),
  updated_at timestamptz not null default now()
);
alter table public.lc_seller_discount_limits enable row level security;
drop policy if exists lc_read on public.lc_seller_discount_limits;
create policy lc_read on public.lc_seller_discount_limits for select to authenticated
  using ((select public.lc_actor_role()) = 'admin' or seller_id = (select public.lc_actor_id()));
revoke insert, update, delete on public.lc_seller_discount_limits from anon, authenticated;
grant select on public.lc_seller_discount_limits to authenticated;

create or replace function public.lc_set_seller_discount_limit(p_seller_id bigint, p_max_percent numeric, p_max_amount numeric)
returns bigint
language plpgsql security definer set search_path to ''
as $$
begin
  perform public.lc_write_roles(array['admin']);
  if not exists (select 1 from public.perfiles where id = p_seller_id and roll = 'vendedor') then
    raise exception using message='Salesperson not found', errcode='22023';
  end if;
  if p_max_percent is null or p_max_percent < 0 or p_max_percent > 100 or round(p_max_percent,2) <> p_max_percent
     or (p_max_amount is not null and (p_max_amount < 0 or p_max_amount >= 10000000000 or round(p_max_amount,2) <> p_max_amount)) then
    raise exception using message='Invalid discount limit', errcode='22023';
  end if;
  insert into public.lc_seller_discount_limits(seller_id, max_percent, max_amount, updated_by, updated_at)
  values (p_seller_id, p_max_percent, p_max_amount, public.lc_actor_id(), now())
  on conflict (seller_id) do update set max_percent = excluded.max_percent, max_amount = excluded.max_amount,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return p_seller_id;
end $$;
revoke all on function public.lc_set_seller_discount_limit(bigint,numeric,numeric) from public, anon;
grant execute on function public.lc_set_seller_discount_limit(bigint,numeric,numeric) to authenticated;

-- Misma validación de antes; ahora aprueba sola si está dentro del límite del vendedor.
create or replace function public.lc_request_discount(p_order_id bigint, p_amount numeric, p_reason text)
returns bigint
language plpgsql security definer set search_path to ''
as $$
declare order_row public.lc_orders%rowtype; result bigint; actor bigint := public.lc_actor_id();
        lim public.lc_seller_discount_limits%rowtype; paid numeric;
begin
  if not public.lc_can_read_order(p_order_id) then raise exception using message='Not authorized', errcode='42501'; end if;
  select * into order_row from public.lc_orders where id = p_order_id for update;
  if p_amount is null or p_amount <= 0 or p_amount > order_row.subtotal or round(p_amount,2) <> p_amount or order_row.status <> 'pending' then
    raise exception 'Invalid discount amount or order status';
  end if;
  insert into public.lc_discount_requests(order_id, requested_by, amount, reason)
  values (p_order_id, actor, p_amount, btrim(p_reason)) returning id into result;

  if public.lc_actor_role() = 'vendedor' then
    select * into lim from public.lc_seller_discount_limits where seller_id = actor;
    if found
       and p_amount <= round(order_row.subtotal * lim.max_percent / 100, 2)
       and (lim.max_amount is null or p_amount <= lim.max_amount)
       and not exists (select 1 from public.lc_discount_requests d where d.order_id = p_order_id and d.id <> result and d.status = 'pending') then
      select coalesce(sum(amount),0) into paid from public.lc_payments where order_id = p_order_id and status in ('pending','verified');
      if order_row.subtotal - p_amount - order_row.product_credit >= paid then
        update public.lc_orders set discount = p_amount where id = p_order_id;
        update public.lc_discount_requests set status = 'approved', reviewed_by = actor, reviewed_at = now() where id = result;
      end if;
    end if;
  end if;
  return result;
end $$;

commit;
