-- Catálogo: sección (pan, quesos, bebidas, otros) y foto de cada producto.
-- Las fotos van en el espacio "productos" (público: son fotos del catálogo, sin datos privados).
-- Solo el administrador sube, cambia o borra fotos.

begin;

alter table public.lc_products
  add column if not exists category text,
  add column if not exists image_path text;
do $$ begin
  alter table public.lc_products add constraint lc_products_category_check check (category is null or category in ('pan','quesos','bebidas','otros'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.lc_products add constraint lc_products_image_path_check check (image_path is null or (length(image_path) <= 200 and image_path ~ '^[A-Za-z0-9._/-]+$'));
exception when duplicate_object then null; end $$;

-- Sección inicial según el nombre (se puede cambiar después en la app).
update public.lc_products set category = case
  when name ~* '(queso|quesillo|cuajada|reques|crema)' then 'quesos'
  when name ~* '(jugo|bebida|soda|refresco|agua|leche)' then 'bebidas'
  when name ~* '(pan|semita|quesadilla|galleta|conteiner|pastel|cake|dona|concha|cuerno|yema|arrecha|zapato|torta|budin|marquesote|salpor|vitrina)' then 'pan'
  else 'otros' end
where category is null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "productos_admin_sube" on storage.objects;
create policy "productos_admin_sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'productos' and coalesce(public.lc_actor_role(),'') = 'admin');
drop policy if exists "productos_admin_borra" on storage.objects;
create policy "productos_admin_borra" on storage.objects for delete to authenticated
  using (bucket_id = 'productos' and coalesce(public.lc_actor_role(),'') = 'admin');
drop policy if exists "productos_ver" on storage.objects;
create policy "productos_ver" on storage.objects for select to authenticated using (bucket_id = 'productos');

create or replace function public.lc_set_product_catalog(p_product_id bigint, p_category text, p_image_path text, p_clear_image boolean default false)
returns bigint
language plpgsql security definer set search_path to '' as $$
begin
  perform public.lc_write_roles(array['admin']);
  if p_category is not null and p_category not in ('pan','quesos','bebidas','otros') then
    raise exception using message='Invalid category', errcode='22023';
  end if;
  if p_image_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'productos' and o.name = p_image_path) then
    raise exception using message='Upload the photo first', errcode='22023';
  end if;
  update public.lc_products
     set category = coalesce(p_category, category),
         image_path = case when p_clear_image then null when p_image_path is not null then p_image_path else image_path end
   where id = p_product_id;
  if not found then raise exception using message='Product not found', errcode='22023'; end if;
  return p_product_id;
end $$;
revoke all on function public.lc_set_product_catalog(bigint,text,text,boolean) from public, anon;
grant execute on function public.lc_set_product_catalog(bigint,text,text,boolean) to authenticated;

commit;
