-- =============================================================================
-- Referencia automática CAD/VES desde Yadio (condiciones: citar yadio.io con enlace).
-- La referencia manual de CAD se conserva como alternativa. La tasa comercial la
-- sigue creando y activando el equipo.
-- =============================================================================
insert into public.exchange_sources
  (code, name, kind, base_currency, fetch_method, adapter_key, status, reliability_score,
   refresh_interval_minutes, stale_after_minutes, terms_verified, docs_url, display_order, notes)
values
  ('yadio_cad', 'Yadio CAD', 'aggregator', 'CAD', 'documented_api', 'yadio_cad', 'available', 0.75,
   60, 180, true, 'https://yadio.io/terms.html', 12,
   'Referencia de mercado, no oficial. Condiciones: citar yadio.io con enlace donde se use o se muestre.')
on conflict (code) do nothing;

update public.platform_settings
   set value = jsonb_set(value, '{CAD,source}', '"yadio_cad"'::jsonb)
 where key = 'rate_proposal' and value ? 'CAD';
