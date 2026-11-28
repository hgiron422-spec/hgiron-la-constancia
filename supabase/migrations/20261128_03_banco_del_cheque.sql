-- Cobros: guardar el banco del cheque (el número va en la referencia).
begin;
alter table public.lc_payments add column if not exists bank text;
do $$ begin
  alter table public.lc_payments add constraint lc_payments_bank_check check (bank is null or length(bank) <= 80);
exception when duplicate_object then null; end $$;
drop function if exists public.lc_record_payment(bigint, numeric, text, text, uuid);
CREATE OR REPLACE FUNCTION public.lc_record_payment(p_order_id bigint, p_amount numeric, p_method text, p_reference text DEFAULT ''::text, p_request_id uuid DEFAULT NULL::uuid, p_bank text DEFAULT ''::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor bigint:=public.lc_actor_id(); result bigint; prior public.lc_payments%rowtype; order_total numeric; order_status text; ref text:=btrim(coalesce(p_reference,'')); bank_name text:=nullif(left(btrim(coalesce(p_bank,'')),80),''); payment_day date:=(now() at time zone 'America/New_York')::date;
begin
 if not (public.lc_can_read_order(p_order_id) or coalesce(public.lc_actor_role()='secretaria',false)) then raise exception using message='Not authorized',errcode='42501'; end if;
 if p_amount is null or p_amount<=0 or p_amount>=1000000000000 or round(p_amount,2)<>p_amount or
  p_method is null or p_method not in ('cash','check','zelle') or (p_method<>'cash' and ref='') then
  raise exception 'Invalid amount, method, or noncash reference';
 end if;
 if p_request_id is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lc-payment/'||actor||'/'||p_request_id,0));
  select * into prior from public.lc_payments where recorded_by=actor and request_id=p_request_id;
  if found then
   if (prior.order_id,prior.amount,prior.method,prior.reference) is distinct from (p_order_id,p_amount,p_method,ref) then
    raise exception 'Request ID already used';
   end if;
   return prior.id;
  end if;
 end if;
 if public.lc_actor_role()='vendedor' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lc-day/'||actor||'/'||payment_day,0));
  if exists(select 1 from public.lc_daily_closes where seller_id=actor and lc_daily_closes.business_day=(now() at time zone 'America/New_York')::date) then
   raise exception 'The sales day is closed';
  end if;
  if exists(
    select 1 from public.lc_payments p
    where p.recorded_by=actor and p.recorded_at < (payment_day::timestamp at time zone 'America/New_York')
    and not exists(select 1 from public.lc_daily_closes d where d.seller_id=actor
     and d.business_day=(p.recorded_at at time zone 'America/New_York')::date)
  ) then raise exception 'Close previous days with payments before recording another payment'; end if;

 end if;
 select total,status into order_total,order_status from public.lc_orders where id=p_order_id for update;
 if not found or order_status='cancelled' then raise exception 'Order not payable'; end if;
 order_total:=order_total-(select coalesce(sum(credit_amount),0) from public.lc_returns where order_id=p_order_id);
 if p_amount+ (select coalesce(sum(amount),0) from public.lc_payments where order_id=p_order_id and status in ('pending','verified'))>order_total then
  raise exception 'Payment exceeds remaining balance including pending payments';
 end if;
 insert into public.lc_payments(order_id,recorded_by,amount,method,reference,status,request_id,bank)
 values(p_order_id,actor,p_amount,p_method,ref,case when p_method='cash' then 'verified' else 'pending' end,p_request_id,case when p_method='check' then bank_name end) returning id into result;
 return result;
end $function$;
revoke all on function public.lc_record_payment(bigint, numeric, text, text, uuid, text) from public, anon;
grant execute on function public.lc_record_payment(bigint, numeric, text, text, uuid, text) to authenticated;
commit;
