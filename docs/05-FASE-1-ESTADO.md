# Fase 1 — Estado (10/12/2026)

## Terminado

**Proyecto**: Next.js 16.5 (App Router, Turbopack), React 19, TypeScript estricto, Tailwind CSS 4, componentes estilo shadcn/ui sobre Radix, Recharts, Supabase (`@supabase/ssr`), zod, decimal.js.

**Diseño**: sistema de tokens (azul marino, blancos, grises, verde éxito, rojo error, ámbar aviso), tipografía Geist local, logotipo e isotipo, componentes (Button, Input, Card, Badge, Table, Alert, Checkbox, Select…), responsive verificado a 375 px, PWA instalable (manifest, iconos, service worker que **no** cachea datos).

**Base de datos**: 10 migraciones versionadas, 35 tablas, RLS en todas, reglas de integridad financiera en BD (ver `02-BASE-DE-DATOS.md`).

**Autenticación**: registro (nombre, email, teléfono, país, contraseña robusta, términos y privacidad), login con mensajes genéricos y rate limiting, cierre de sesión, callback de confirmación de email, refresco de sesión en `proxy.ts`, protección de `/cuenta` y `/admin`.

**Roles**: 4 roles y 30 permisos en BD; **MFA TOTP obligatorio** para el personal (enrolamiento con QR y verificación), comprobado en servidor y en RLS; pantalla de Equipo con matriz de permisos y asignación/revocación auditada; registro de auditoría consultable.

**Estructura**: landing con calculadora central (lee la tasa del servidor; sin tasa activa muestra el aviso, nunca valores fijos), FAQ, soporte, selector ES/EN; área de cliente (resumen, perfil, secciones de fases siguientes); Back Office con 13 módulos navegables y filtrados por permiso, dashboard con KPIs reales de BD, FX CONTROL con las 10 fuentes.

**Puertos para integraciones futuras**: `FxSourceAdapter` (+ registro de 9 adaptadores manuales), `KycProvider`, `NotificationChannel`, `PaymentVerifier`, `PayoutProvider`.

## Pruebas ejecutadas

| Suite | Resultado |
|---|---|
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | OK |
| Unitarias (`tests/unit`): cálculo de cotización, redondeo, comisiones, cifrado, máquina de estados, rate limit, frescura FX | 17/17 |
| BD (`tests/db`): alta de usuarios, RLS por rol y MFA, privilegios, roles, una orden por cotización, expiración, inmutabilidad, transiciones, beneficiarios versionados, liquidez, saldo negativo, partida doble, auditoría, publicaciones, **concurrencia real** | 30/30 |
| E2E en Chrome (`tests/e2e/smoke.mjs`): landing ES/EN, móvil, cabeceras de seguridad, PWA, registro, área cliente, bloqueo de cliente en `/admin`, login erróneo, MFA (alta, código erróneo, correcto), Back Office, asignación de rol y su auditoría | 26/26 |

## Pendiente (siguientes fases)

- Fase 2: completar perfil (dirección, documento cifrado), KYC manual, beneficiarios, tasas comerciales y cotizaciones reales.
- Generar tipos TypeScript de la BD (`pnpm db:types`) y tipar las consultas.
- Recuperación de contraseña y cambio de email desde el perfil.
- Textos legales reales (requiere asesoría).
- Rate limiting distribuido para producción.
- Repositorio Git remoto para conservar el código (ver README).

## Limitaciones conocidas

- El entorno local usa claves de desarrollo de Supabase CLI; en producción se configurarán en el gestor de secretos.
- El límite de Supabase Auth (30 registros/inicios de sesión por 5 min e IP) puede hacer fallar la E2E si se repite muchas veces seguidas.
