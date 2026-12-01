-- Depósitos de cheques.
-- Flujo: el vendedor cobra el cheque -> lo entrega a la secretaria (ella confirma que lo recibió)
-- -> la secretaria/admin arma el depósito, lo hace en el banco y registra la confirmación
-- -> los cheques del depósito quedan verificados.

begin;

create table if not exists public.lc_settings (
  key text primary key check (key ~ '^[a-z_]{1,40}$'),
  value text check (value is null or length(value) <= 500),
  updated_by bigint references public.perfiles(id),
  updated_at timestamptz not null default now()
);
alter table public.lc_settings enable row level security;
drop policy if exists lc_read on public.lc_settings;
create policy lc_read on public.lc_settings for select to authenticated using (public.lc_actor_role() is not null);
revoke insert, update, delete on public.lc_settings from anon, authenticated;
grant select on public.lc_settings to authenticated;

create table if not exists public.lc_check_deposits (
  id bigint generated always as identity primary key,
  deposited_on date not null,
  bank text check (bank is null or length(bank) <= 80),
  confirmation text check (confirmation is null or length(confirmation) <= 80),
  notes text check (notes is null or length(notes) <= 500),
  receipt_path text check (receipt_path is null or (length(receipt_path) <= 200 and receipt_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$')),
  total numeric(14,2) not null,
  checks integer not null,
  created_by bigint references public.perfiles(id),
  created_at timestamptz not null default now()
);
alter table public.lc_check_deposits enable row level security;
drop policy if exists lc_read on public.lc_check_deposits;
create policy lc_read on public.lc_check_deposits for select to authenticated
  using (public.lc_actor_role() in ('admin','secretaria'));
revoke insert, update, delete on public.lc_check_deposits from anon, authenticated;
grant select on public.lc_check_deposits to authenticated;

alter table public.lc_payments
  add column if not exists handed_at timestamptz,
  add column if not exists handed_to bigint references public.perfiles(id),
  add column if not exists deposit_id bigint references public.lc_check_deposits(id);

-- Ajustes (por ahora: banco y link de su app/sitio).
create or replace function public.lc_set_setting(p_key text, p_value text)
returns text
language plpgsql security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin']);
  if p_key not in ('bank_name','bank_url') then raise exception using message='Unknown setting', errcode='22023'; end if;
  if p_key = 'bank_url' and nullif(btrim(p_value),'') is not null and btrim(p_value) !~ '^https://[^\s]+$' then
    raise exception using message='The bank link must start with https://', errcode='22023';
  end if;
  insert into public.lc_settings(key, value, updated_by, updated_at) values (p_key, nullif(btrim(p_value),''), public.lc_actor_id(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return p_key;
end $$;
revoke all on function public.lc_set_setting(text,text) from public, anon;
grant execute on function public.lc_set_setting(text,text) to authenticated;

-- Cheques que todavía no se depositan (el vendedor ve los suyos; oficina ve todos).
create or replace function public.lc_checks_on_hand()
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare role text := public.lc_actor_role(); me bigint := public.lc_actor_id();
begin
  if role is null or role not in ('admin','secretaria','vendedor') then raise exception using message='Not authorized', errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id::text, 'amount', p.amount, 'number', p.reference, 'bank', p.bank, 'status', p.status,
      'recorded_at', p.recorded_at, 'receipt_path', p.receipt_path,
      'handed_at', p.handed_at, 'handed_to', (select coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'),''), split_part(u.email,'@',1)) from public.perfiles pf join auth.users u on u.id = pf.usuario_id where pf.id = p.handed_to),
      'seller_id', p.recorded_by::text,
      'seller', (select coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'),''), split_part(u.email,'@',1)) from public.perfiles pf join auth.users u on u.id = pf.usuario_id where pf.id = p.recorded_by),
      'order_id', o.id::text, 'invoice', o.invoice_number::text, 'customer', c."Nombre_cliente",
      'days', ((now() at time zone 'America/New_York')::date - (p.recorded_at at time zone 'America/New_York')::date))
      order by p.recorded_at)
    from public.lc_payments p join public.lc_orders o on o.id = p.order_id join public."Clientes" c on c.id = o.customer_id
    where p.method = 'check' and p.status <> 'rejected' and p.deposit_id is null
      and (role in ('admin','secretaria') or p.recorded_by = me)), '[]'::jsonb);
end $$;
revoke all on function public.lc_checks_on_hand() from public, anon;
grant execute on function public.lc_checks_on_hand() to authenticated;

-- La secretaria (o admin) confirma que recibió los cheques del vendedor.
create or replace function public.lc_receive_checks(p_payment_ids bigint[])
returns integer
language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  perform public.lc_write_roles(array['admin','secretaria']);
  if p_payment_ids is null or cardinality(p_payment_ids) = 0 or cardinality(p_payment_ids) > 500 then
    raise exception using message='Choose the checks', errcode='22023';
  end if;
  update public.lc_payments set handed_at = now(), handed_to = public.lc_actor_id()
   where id = any(p_payment_ids) and method = 'check' and status <> 'rejected' and deposit_id is null and handed_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.lc_receive_checks(bigint[]) from public, anon;
grant execute on function public.lc_receive_checks(bigint[]) to authenticated;

-- Registrar el depósito hecho en el banco. Los cheques quedan depositados y verificados.
create or replace function public.lc_create_check_deposit(p_payment_ids bigint[], p_deposited_on date, p_bank text, p_confirmation text, p_notes text default '')
returns jsonb
language plpgsql security definer set search_path to '' as $$
declare actor bigint := public.lc_actor_id(); dep bigint; tot numeric; cnt integer;
begin
  perform public.lc_write_roles(array['admin','secretaria']);
  if p_payment_ids is null or cardinality(p_payment_ids) = 0 or cardinality(p_payment_ids) > 500 then
    raise exception using message='Choose the checks', errcode='22023';
  end if;
  if p_deposited_on is null or p_deposited_on > (now() at time zone 'America/New_York')::date or p_deposited_on < (now() at time zone 'America/New_York')::date - 60 then
    raise exception using message='Invalid deposit date', errcode='22023';
  end if;
  perform 1 from public.lc_payments where id = any(p_payment_ids) for update;
  select count(*), coalesce(sum(amount),0) into cnt, tot from public.lc_payments
   where id = any(p_payment_ids) and method = 'check' and status <> 'rejected' and deposit_id is null;
  if cnt <> cardinality(array(select distinct unnest(p_payment_ids))) then
    raise exception using message='Some checks were already deposited, rejected or are not checks', errcode='P0050';
  end if;
  insert into public.lc_check_deposits(deposited_on, bank, confirmation, notes, total, checks, created_by)
  values (p_deposited_on, nullif(btrim(coalesce(p_bank,'')),''), nullif(btrim(coalesce(p_confirmation,'')),''), nullif(btrim(coalesce(p_notes,'')),''), tot, cnt, actor)
  returning id into dep;
  update public.lc_payments
     set deposit_id = dep,
         handed_at = coalesce(handed_at, now()), handed_to = coalesce(handed_to, actor),
         status = 'verified',
         verified_by = case when status = 'pending' then actor else verified_by end,
         verified_at = case when status = 'pending' then now() else verified_at end
   where id = any(p_payment_ids);
  return jsonb_build_object('id', dep::text, 'total', tot, 'checks', cnt);
end $$;
revoke all on function public.lc_create_check_deposit(bigint[],date,text,text,text) from public, anon;
grant execute on function public.lc_create_check_deposit(bigint[],date,text,text,text) to authenticated;

-- Foto del recibo del banco (en el espacio privado de comprobantes).
create or replace function public.lc_attach_deposit_receipt(p_deposit_id bigint, p_path text)
returns bigint
language plpgsql security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin','secretaria']);
  if p_path is null or split_part(p_path,'/',1) <> (select auth.uid())::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes' and o.name = p_path) then
    raise exception using message='Upload the receipt first', errcode='22023';
  end if;
  update public.lc_check_deposits set receipt_path = p_path where id = p_deposit_id;
  if not found then raise exception using message='Deposit not found', errcode='22023'; end if;
  return p_deposit_id;
end $$;
revoke all on function public.lc_attach_deposit_receipt(bigint,text) from public, anon;
grant execute on function public.lc_attach_deposit_receipt(bigint,text) to authenticated;

-- Depósitos hechos, con sus cheques.
create or replace function public.lc_deposits(p_limit integer default 30)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin','secretaria']);
  return coalesce((select jsonb_agg(x order by (x->>'deposited_on') desc, (x->>'id')::bigint desc) from (
    select jsonb_build_object('id', d.id::text, 'deposited_on', d.deposited_on, 'bank', d.bank, 'confirmation', d.confirmation,
      'notes', d.notes, 'receipt_path', d.receipt_path, 'total', d.total, 'checks', d.checks,
      'by', (select coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'),''), split_part(u.email,'@',1)) from public.perfiles pf join auth.users u on u.id = pf.usuario_id where pf.id = d.created_by),
      'items', (select jsonb_agg(jsonb_build_object('amount', p.amount, 'number', p.reference, 'bank', p.bank, 'customer', c."Nombre_cliente", 'invoice', o.invoice_number::text) order by p.id)
                from public.lc_payments p join public.lc_orders o on o.id = p.order_id join public."Clientes" c on c.id = o.customer_id where p.deposit_id = d.id)) x
    from public.lc_check_deposits d order by d.deposited_on desc, d.id desc limit greatest(1, least(coalesce(p_limit,30), 200))) s), '[]'::jsonb);
end $$;
revoke all on function public.lc_deposits(integer) from public, anon;
grant execute on function public.lc_deposits(integer) to authenticated;

commit;
