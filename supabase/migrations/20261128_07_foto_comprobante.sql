-- Foto del comprobante de Zelle (o del cheque) en cada cobro.
-- Bucket privado "comprobantes": cada usuario sube solo a su carpeta (su id);
-- admin y secretaria pueden ver todos; el vendedor solo los suyos.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 6291456, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "comprobantes_subir_propios" on storage.objects;
create policy "comprobantes_subir_propios" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and (storage.foldername(name))[1] = (select auth.uid())::text
              and coalesce(public.lc_actor_role(),'') in ('admin','secretaria','vendedor'));

drop policy if exists "comprobantes_ver" on storage.objects;
create policy "comprobantes_ver" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and ((storage.foldername(name))[1] = (select auth.uid())::text
         or coalesce(public.lc_actor_role(),'') in ('admin','secretaria')));

alter table public.lc_payments add column if not exists receipt_path text;
do $$ begin
  alter table public.lc_payments add constraint lc_payments_receipt_path_check
    check (receipt_path is null or (length(receipt_path) <= 200 and receipt_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'));
exception when duplicate_object then null; end $$;

-- Ligar la foto subida al cobro. Solo quien registró el cobro (o admin/secretaria).
create or replace function public.lc_attach_payment_receipt(p_payment_id bigint, p_path text)
returns bigint
language plpgsql security definer set search_path to '' as $$
declare pay public.lc_payments%rowtype; role text := public.lc_actor_role();
begin
  select * into pay from public.lc_payments where id = p_payment_id for update;
  if not found then raise exception using message='Payment not found', errcode='22023'; end if;
  if not (pay.recorded_by = public.lc_actor_id() or role in ('admin','secretaria')) then
    raise exception using message='Not authorized', errcode='42501';
  end if;
  if pay.method not in ('zelle','check') then raise exception using message='Only check or Zelle payments take a receipt', errcode='22023'; end if;
  if p_path is null or split_part(p_path,'/',1) <> (select auth.uid())::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes' and o.name = p_path) then
    raise exception using message='Upload the receipt first', errcode='22023';
  end if;
  update public.lc_payments set receipt_path = p_path where id = p_payment_id;
  return p_payment_id;
end $$;
revoke all on function public.lc_attach_payment_receipt(bigint,text) from public, anon;
grant execute on function public.lc_attach_payment_receipt(bigint,text) to authenticated;

commit;
