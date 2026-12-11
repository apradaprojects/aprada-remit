# 15 · Pago con tarjeta (Stripe, modo prueba) y cobro en USDT

Estado: construido y probado en local (11/12/2026). DEMO: sin dinero real.

## Qué hace
**Cobro en USDT**
- El cliente elige "Recibe en: Bolívares (VES) o USDT". El beneficiario puede tener una wallet USDT en red TRON (TRC-20) o Ethereum (ERC-20).
- La dirección se valida (checksum de la red), se guarda cifrada y solo se muestra abreviada. El cliente confirma la red (un envío a otra red se pierde).
- Tasas y comisiones van por par: EUR→VES, USD→VES, EUR→USDT, USD→USDT. Cada par necesita su comisión y su tasa activadas por un administrador (nunca se activan solas).
- Tesorería: wallets USDT de la empresa (solo se guarda una versión abreviada; nunca claves privadas ni frases semilla), compra de liquidez EUR/USD→USDT, reservas por red. Contabilidad con cuentas 1020/1900/3000/5000.USDT.
- Pago: el equipo envía los USDT desde su wallet o exchange y registra el hash (formato TRON o Ethereum validado, no reutilizable). Enlace a Tronscan/Etherscan para cliente y equipo.
- Riesgo: alerta alta si la misma wallet aparece en beneficiarios de otros clientes.

**Pago con tarjeta (Stripe Checkout)**
- El cliente elige "Transferencia" o "Tarjeta (Stripe)". Sin recargo por pagar con tarjeta.
- Stripe confirma el cobro por webhook firmado; la operación pasa a "pago en comprobación" y el equipo confirma los fondos como en una transferencia (control humano).
- La comisión de Stripe se contabiliza como gasto bancario de la operación. Reembolsos: se hacen en el panel de Stripe; la app los registra al llegar el aviso.
- Disputas (contracargos): alerta alta, incidencia de fraude y pago al beneficiario bloqueado.
- Solo claves de PRUEBA: la app rechaza claves y eventos reales (también la base de datos).

## Lo que necesita el usuario
1. Ejecutar `sql/2026-12-11-STRIPE-USDT-pegar-en-SQL-Editor.sql` en el SQL Editor de Supabase (demo online).
2. (Para la tarjeta) En Stripe, modo prueba: copiar la clave secreta de prueba y crear el webhook `https://aprada-remit-demo.vercel.app/api/stripe/webhook` con los eventos `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.dispute.created`, `charge.refunded`. Guardar `STRIPE_SECRET_KEY` (sk_test_…) y `STRIPE_WEBHOOK_SECRET` (whsec_…) en Vercel. Sin ellas la tarjeta aparece como "no disponible".
3. En el Back Office: crear comisión y tasa para EUR→USDT / USD→USDT y activarlas; crear una wallet USDT y una cuenta "Stripe" por moneda.

## Limitaciones y riesgos (para el abogado)
- **Stripe** incluye las remesas/transmisión de dinero entre negocios restringidos: para uso real hace falta aprobación expresa de Stripe y, en general, ser entidad de pago autorizada.
- **USDT y MiCA**: USDT (Tether) no está autorizado como stablecoin bajo MiCA en la UE. La ESMA (8/10/2026) advierte sobre ofrecer stablecoins no conformes a MiCA. Pagar en USDT desde España puede requerir registro/autorización como proveedor de servicios de criptoactivos (CASP). El usuario decidió ofrecer solo USDT y sin restricción UE en la demo; debe validarlo el abogado antes de cualquier uso real.
- Las tasas USDT son manuales (no hay fuente oficial automatizada).
- La comisión de Stripe solo se contabiliza automáticamente si está en la misma moneda que la operación.
- En España no se puede cobrar recargo por pagar con tarjeta a consumidores.

## Pruebas
Unitarias/BD 144/144 · pentest 89/89 (incluye RPC de Stripe denegadas al cliente y webhook sin firma rechazado) · E2E USDT 25/25 · E2E básico 26/26 · E2E fase 3 (VES) 36/36.
