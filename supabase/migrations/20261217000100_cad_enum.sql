-- =============================================================================
-- Canadá: dólar canadiense (CAD) como moneda de envío. Paso 1 de 2.
-- Los valores nuevos de un enum no se pueden usar en la misma transacción en que se crean,
-- por eso el resto va en la migración siguiente.
-- =============================================================================
alter type public.source_currency add value if not exists 'CAD';
alter type public.currency_code add value if not exists 'CAD';
