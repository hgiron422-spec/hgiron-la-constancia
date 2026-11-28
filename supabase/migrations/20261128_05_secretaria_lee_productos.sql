-- La secretaria necesita ver la lista de productos para cargar los camiones.
begin;
drop policy if exists lc_read on public.lc_products;
create policy lc_read on public.lc_products for select to authenticated
  using (public.lc_actor_role() = any (array['admin','vendedor','bodega','produccion','secretaria']));
commit;
