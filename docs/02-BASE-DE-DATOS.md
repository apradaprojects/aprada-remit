# APRADA REMIT — Diseño de base de datos

PostgreSQL 17 (Supabase). 35 tablas en `public`, funciones auxiliares en el esquema interno `app` (no expuesto por la API). **RLS activado y forzado en todas las tablas.**

## Migraciones versionadas (`supabase/migrations`)

| Versión | Contenido |
|---|---|
| `20261210000100_foundations` | Extensiones, esquema `app`, 20 tipos enumerados, utilidades (`touch_updated_at`, `forbid_mutation`, referencias legibles), `platform_settings` |
| `20261210000200_identity_access` | `users`, `user_profiles`, `identity_verifications`, `admin_roles`, `admin_permissions`, `admin_role_permissions`, `staff_role_assignments`, funciones de autorización, alta automática desde Supabase Auth |
| `20261210000300_beneficiaries` | `ve_banks`, `beneficiaries`, `beneficiary_accounts` (versionadas e inmutables) |
| `20261210000400_fx_rates` | `exchange_sources`, `exchange_rate_observations` (inmutable), `exchange_rate_history`, `fees`, `commercial_rates` |
| `20261210000500_quotes_orders` | `quotes`, `remittance_orders`, `order_status_history`, matriz de transiciones, `payment_proofs`, `payout_proofs`, `commissions`, `idempotency_keys` |
| `20261210000600_treasury_ledger` | `bank_accounts`, `liquidity_reservations`, `treasury_movements`, vista `bank_account_balances`, `ledger_accounts`, `ledger_transactions`, `ledger_entries` |
| `20261210000700_reports_comms` | `notifications`, `daily_fx_reports`, `public_rate_publications`, `public_rate_publication_views`, `incidents` |
| `20261210000800_audit` | `audit_logs` (append-only), trigger genérico de auditoría en 22 tablas, `app.log_event()` |
| `20261210000900_rls_policies` | Privilegios, RLS, políticas por rol, RPC `admin_assign_role`, `admin_revoke_role`, `my_access` |
| `20261210001000_storage` | Buckets privados `payment-proofs`, `payout-proofs`, `kyc-documents`, `fx-reports` y sus políticas |

`supabase/seeds/01-base.sql` (+ `02-demo.sql` solo en local) carga solo datos de referencia: ajustes, 4 roles, 30 permisos y su matriz, 10 fuentes FX, 22 bancos venezolanos y el plan de cuentas.

> Correspondencia con la lista pedida: `users`, `user_profiles`, `beneficiaries`, `beneficiary_accounts`, `identity_verifications`, `exchange_sources`, `exchange_rate_observations`, `exchange_rate_history`, `commercial_rates`, `quotes`, `remittance_orders`, `payment_proofs`, `payout_proofs`, `bank_accounts`, `treasury_movements`, `liquidity_reservations`, `ledger_entries`, `commissions`, `fees`, `notifications`, `daily_fx_reports`, `public_rate_publications`, `audit_logs`, `incidents`, `admin_roles`, `admin_permissions` — todas existen. Añadidas: `platform_settings`, `ve_banks`, `admin_role_permissions`, `staff_role_assignments`, `order_status_history`, `idempotency_keys`, `ledger_accounts`, `ledger_transactions`, `public_rate_publication_views`.

## Relaciones principales

```
auth.users 1─1 users 1─1 user_profiles
users 1─n identity_verifications
users 1─n staff_role_assignments n─1 admin_roles n─n admin_permissions
users 1─n beneficiaries 1─n beneficiary_accounts (versiones; 1 actual)
commercial_rates n─1 fees ; commercial_rates n─1 exchange_sources (referencia)
users 1─n quotes 1─1 remittance_orders ─ beneficiary_accounts (versión exacta)
remittance_orders 1─n order_status_history | payment_proofs | payout_proofs | incidents
remittance_orders 1─1 commissions ; 1─n liquidity_reservations (1 activa)
bank_accounts 1─n treasury_movements ; 1─n liquidity_reservations
ledger_transactions 1─n ledger_entries n─1 ledger_accounts
```

## Reglas de integridad aplicadas por la base de datos

| Regla del encargo | Mecanismo |
|---|---|
| Una cotización no genera varias órdenes | `UNIQUE (remittance_orders.quote_id)` (probado con 3 peticiones simultáneas) |
| Cotización vencida inutilizable | Trigger `guard_quote_update`: no se acepta si `now() > expires_at` |
| Cotización congelada | Importes, tasa y fechas inmutables; `CHECK net = send − fee` y `receive = round(net × rate, 2)` |
| Cambios de tasa no afectan a lo aceptado | Cotización y orden guardan su propia tasa; tasas publicadas no se editan |
| Una sola tasa activa por moneda | Índice único parcial |
| Cambio de cuenta del beneficiario no altera órdenes | Cuentas versionadas e inmutables + `beneficiary_snapshot` congelado en la orden |
| Estados válidos | `app.order_transition_allowed()` validado por trigger; historial inmutable con autor |
| No completar sin requisitos | `CHECK` en `remittance_orders` (fondos, pago y autor) |
| Comprobante ≠ dinero recibido | `funds_confirmed` exige `funds_confirmed_by`; no hay transición `proof_uploaded → funds_confirmed` |
| Reserva de liquidez sin duplicidades | `SELECT … FOR UPDATE` sobre la cuenta + comprobación de disponible + 1 reserva activa por orden |
| Sin saldos negativos | Trigger en movimientos; excepción solo con `treasury.override_negative` y nota |
| Libro inmutable, partida doble | Triggers anti-UPDATE/DELETE; restricción diferida "debe = haber" por moneda |
| Historial financiero no alterable por operadores | Inmutabilidad por trigger (aplica incluso al superusuario) + sin privilegios de escritura |
| Publicaciones sin datos internos | Lista blanca de campos + `CHECK` de claves prohibidas |
| Auditoría | `audit_logs` append-only; campos `*_enc`/`*_hash` ocultos |

## Modelo de acceso (RLS)

- `anon`: sin acceso a tablas. Lo público (vista previa de la calculadora) lo sirve el servidor con columnas seleccionadas.
- `authenticated`: **solo lectura** filtrada; puede actualizar columnas concretas de su perfil y marcar notificaciones como leídas.
- Personal: lectura según permiso **y** sesión AAL2 (`app.staff_can()`); las escrituras administrativas serán funciones RPC `SECURITY DEFINER` que validan permiso + MFA y quedan auditadas con `auth.uid()`.
- `service_role`: procesos de sistema (cron, informes). Nunca en el navegador.

## Comandos

```bash
pnpm db:start     # levanta Supabase local (Docker)
pnpm db:reset     # recrea la BD aplicando migraciones + seed
pnpm test:db      # 30 pruebas de RLS, integridad, concurrencia y auditoría
```
