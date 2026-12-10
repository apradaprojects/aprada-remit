-- =============================================================================
-- APRADA REMIT · 0010 · Almacenamiento privado de documentos
-- Ruta obligatoria: {user_id}/{order_id|verification_id}/{uuid}.{ext}
-- Las subidas de clientes se hacen con URL firmada emitida por el servidor tras validar.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('payment-proofs', 'payment-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('payout-proofs',  'payout-proofs',  false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('kyc-documents',  'kyc-documents',  false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('fx-reports',     'fx-reports',     false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

-- Lectura: el propietario de la carpeta o el personal con permiso
create policy "payment proofs: owner or staff read" on storage.objects
  for select to authenticated using (
    bucket_id = 'payment-proofs' and (
      (storage.foldername(name))[1] = auth.uid()::text or app.staff_can('orders.read')));

create policy "payout proofs: order owner or staff read" on storage.objects
  for select to authenticated using (
    bucket_id = 'payout-proofs' and (
      (storage.foldername(name))[1] = auth.uid()::text or app.staff_can('orders.read')));

create policy "kyc documents: owner or reviewer read" on storage.objects
  for select to authenticated using (
    bucket_id = 'kyc-documents' and (
      (storage.foldername(name))[1] = auth.uid()::text or app.staff_can('kyc.review')));

create policy "fx reports: staff read" on storage.objects
  for select to authenticated using (bucket_id = 'fx-reports' and app.staff_can('reports.read'));

-- Sin políticas de INSERT/UPDATE/DELETE para authenticated: las escrituras pasan por
-- URLs firmadas generadas en servidor (service_role) y los documentos no se borran.
