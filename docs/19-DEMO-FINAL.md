# YUYO — Demo final de presentación

Fecha: 17/12/2026. Entorno DEMO: ningún dato es real y no se mueve dinero.

## Qué incluye

- **Historial de demostración** (Back Office → Panel → «Datos de demo», solo superadministrador y solo con `NEXT_PUBLIC_APP_ENV=demo`):
  16 clientes ficticios con identidad verificada (España, Portugal, Italia, EE. UU. y Canadá), 34 beneficiarios (bancos venezolanos y Pago Móvil) y unas 250 operaciones en los últimos 60 días, con crecimiento de ~2 a ~7 diarias.
  Cada operación recorre el flujo real (cotización, orden, justificante PDF, confirmación de fondos, reserva de VES, pago con justificante PDF, contabilidad) y después se fecha en el pasado. Incluye cancelaciones, vencidas, reembolsos, 10 operaciones abiertas hoy (una en cada fase), alertas de riesgo revisadas y abiertas, una incidencia, compras de liquidez EUR/USD → VES y tasas EUR/USD/CAD → VES/USDT alineadas con Binance P2P.
  La cuenta `cliente.demo` también recibe historial y beneficiarios.
- **Textos legales** completos en `/legal` (aviso legal, privacidad, términos, cookies) con **Yuyo App, S.L. (en constitución)** como titular. Borrador para revisión jurídica.
  Los datos de la empresa (NIF, domicilio, registro mercantil, n.º del Banco de España, correos) se cambian en **un solo archivo**: `src/config/company.ts`.
- **Marca**: sin restos de APRADA en pantallas, PDF ni referencias. Las nuevas operaciones usan referencias `YU-AAMMDD-XXXXXX` (migración `20261220000100_yuyo_references.sql`); las antiguas `AR-…` siguen siendo válidas.

## Piezas técnicas

| Pieza | Dónde |
|---|---|
| Funciones de BD del generador (solo `service_role`) | `supabase/demo/demo-history.sql` (NO es una migración: nunca en producción) |
| Plan determinista (personas, importes, fechas) | `src/modules/demo/plan.ts` |
| Ejecución por tramos de ~20 s y justificantes PDF | `src/modules/demo/runner.ts`, `src/modules/demo/receipts.ts` |
| Pantalla del Back Office | `src/app/admin/(secure)/demo/` |
| Capturas y comprobaciones de presentación | `tests/e2e/presentation.mjs` (17 comprobaciones) |

- El fechado en el pasado desactiva los disparadores solo de las tablas afectadas y solo durante el ajuste de fechas (inmutabilidad y auditoría), dentro de la misma transacción.
- Para quitar las herramientas de la demo: `select public.system_demo_uninstall();`
- Las pruebas de base de datos (`pnpm test`) asumen la BD de las semillas: ejecútalas sobre una BD sin historial de demo (`supabase db reset`).

## Demo online

1. Ejecutar `sql/DEMO-FINAL.sql` (carpeta del proyecto) en el SQL Editor de Supabase.
2. Back Office → Panel → «Datos de demo» → «Generar historial de demostración» (unos 2 minutos).
