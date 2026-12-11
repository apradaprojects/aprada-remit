# APRADA REMIT — Análisis arquitectónico

> Documento del CTO. Versión 1.0 — 10/12/2026. Entorno: **DEMO** (sin movimiento de dinero real).

## 1. Resumen del producto

APRADA REMIT es una plataforma autoservicio para enviar dinero desde Europa (EUR) y EE. UU. (USD) a beneficiarios en Venezuela (VES). En la versión 1 la recepción de fondos y el pago en Venezuela los ejecuta **manualmente** un administrador desde el Back Office; el sistema garantiza la consistencia financiera (cotizaciones congeladas, reservas de liquidez, libro mayor inmutable, auditoría).

Actores:

| Actor | Qué hace |
|---|---|
| Cliente | Se registra, verifica identidad, gestiona beneficiarios, cotiza, crea órdenes, sube justificantes, consulta estados |
| Superadministrador (propietario) | Todo, incluida la gestión de roles y la autorización de excepciones |
| Administrador de operaciones | Gestiona órdenes, comprobantes, pagos en Venezuela, incidencias |
| Administrador financiero | Tasas comerciales, comisiones, tesorería, conciliación, informes |
| Auditor | Solo lectura de todo, incluido el registro de auditoría |
| Sistema (cron / jobs) | Recopila indicadores, genera el informe de las 08:00, expira cotizaciones y órdenes |

## 2. Decisiones de arquitectura

### 2.1 Monolito modular sobre Next.js + Supabase

Una única aplicación Next.js (App Router, TypeScript) con **módulos de dominio desacoplados** y una base PostgreSQL gestionada por Supabase. Para un equipo de una persona es la opción con menos coste operativo y, gracias a la separación por módulos, se puede extraer cualquier pieza (p. ej. el motor de tasas o el Back Office) a un servicio propio sin rehacerla.

| Capa | Tecnología | Motivo |
|---|---|---|
| Frontend público y área de cliente | Next.js 16 (App Router), React 19, Tailwind 4, shadcn/ui | SSR, PWA, un solo despliegue |
| Back Office | Mismo proyecto, segmento `/admin` con layout, guardas y MFA propios | Aislado por rutas, sesión y permisos; desplegable en subdominio `admin.` |
| Backend financiero | Server Actions / Route Handlers **solo en servidor** + funciones PL/pgSQL transaccionales | Las reglas críticas viven en la BD, donde se garantiza la atomicidad |
| Base de datos | PostgreSQL 17 (Supabase) con RLS en todas las tablas | Seguridad en profundidad |
| Autenticación | Supabase Auth (email + contraseña, TOTP para administradores) | Estándar, MFA nativo (AAL2) |
| Ficheros | Supabase Storage, buckets **privados** + URLs firmadas de corta duración | Comprobantes y KYC nunca públicos |
| Gráficos | Recharts | Requisito |
| Trabajos programados | Scheduler externo (Vercel Cron / Supabase pg_cron) llamando a endpoints firmados | El informe de las 08:00 Europe/Madrid se resuelve con zona horaria IANA (ver §6) |

### 2.2 Principio rector: "la base de datos es la última línea de defensa"

- **Dinero** en `numeric` (nunca `float`): importes `numeric(20,2)`, tasas `numeric(20,8)`. En TypeScript se usa `decimal.js`; jamás aritmética con `number` para importes.
- **Reglas financieras críticas en funciones PL/pgSQL** (`SECURITY DEFINER`, `search_path` fijado) ejecutadas en una transacción: aceptar cotización y crear orden, reservar liquidez, confirmar fondos, registrar salida, reembolsar. El servidor Next.js las invoca; el navegador nunca escribe directamente en tablas financieras.
- **Restricciones declarativas**: `UNIQUE (quote_id)` en órdenes (una cotización = una orden), índice único parcial "una sola tasa comercial activa por moneda", `CHECK` de importes positivos, máquina de estados validada por trigger.
- **Inmutabilidad**: `ledger_entries`, `treasury_movements`, `audit_logs`, `order_status_history` y `exchange_rate_observations` rechazan `UPDATE`/`DELETE` mediante trigger. Las correcciones son asientos de contrapartida.
- **Idempotencia**: tabla `idempotency_keys` + clave obligatoria en las operaciones que crean dinero comprometido.
- **Concurrencia**: `SELECT … FOR UPDATE` sobre cotización / cuenta de tesorería y nivel de aislamiento adecuado dentro de cada función.

### 2.3 Separación de los 9 bloques pedidos

| Bloque | Ubicación |
|---|---|
| 1. Frontend público | `src/app/(public)` |
| 2. Back Office | `src/app/admin` |
| 3. Backend financiero | `src/server/*` + funciones SQL `app.*` |
| 4. Motor de cotizaciones | `src/modules/quotes` + `app.create_quote()` / `app.create_order_from_quote()` (Fase 2-3) |
| 5. Motor de tasas | `src/modules/fx` (adaptadores por fuente) + `src/modules/rates` (tasas comerciales) |
| 6. Tesorería | `src/modules/treasury` + `liquidity_reservations`, `treasury_movements` |
| 7. Notificaciones | `src/modules/notifications` (puerto `NotificationChannel`: in-app, email, WhatsApp futuro) |
| 8. Base de datos | `supabase/migrations` (versionadas) + `supabase/seeds/01-base.sql` (+ `02-demo.sql` solo en local) |
| 9. Auditoría | `audit_logs` + trigger genérico `audit.log_change()` + `src/modules/audit` |

### 2.4 Puertos y adaptadores para integraciones futuras

Cada integración externa se modela como **interfaz** con una implementación `Manual`/`Demo` hoy:

- `KycProvider` → `ManualKycProvider` (revisión humana de documentos).
- `PaymentVerifier` → `ManualPaymentVerifier` (el admin confirma recepción).
- `PayoutProvider` → `ManualPayoutProvider` (el admin registra la transferencia y su comprobante).
- `FxSourceAdapter` → un adaptador por fuente; los que no tienen API verificada quedan en modo `manual` (ver §5).
- `NotificationChannel` → `InAppChannel` (Fase 3), `EmailChannel` (requiere proveedor SMTP/API), `WhatsAppChannel` (futuro).
- `BankFeed` / `LiquidityProvider` → interfaz sin implementación (fase de producción).

Ninguna integración se presenta como contratada. Activar una implica: credencial en el gestor de secretos, adaptador, pruebas y alta en `exchange_sources`/`settings`.

## 3. Estructura de carpetas

```
aprada-remit/
├── docs/                         # Arquitectura, BD, riesgos, plan, estado por fase
├── public/                       # Iconos PWA, sw.js
├── scripts/                      # Utilidades (crear superadmin, comprobaciones)
├── supabase/
│   ├── config.jsonc              # Stack local (Auth con MFA TOTP, contraseñas fuertes)
│   ├── migrations/               # Migraciones versionadas YYYYMMDDHHMMSS_nombre.sql
│   ├── seeds/01-base.sql         # Roles, permisos, fuentes FX, ajustes (sin datos personales)
│   ├── seeds/02-demo.sql         # Cuentas bancarias ficticias (SOLO demo/local)
│   └── tests/                    # Pruebas SQL (RLS, inmutabilidad, restricciones)
├── src/
│   ├── app/
│   │   ├── (public)/             # Landing, calculadora, FAQ, legal
│   │   ├── (auth)/               # Login, registro, recuperación, callback
│   │   ├── cuenta/               # Área privada del cliente
│   │   ├── admin/                # Back Office (layout y guardas propios, MFA)
│   │   ├── api/                  # Route handlers (cron firmados, webhooks futuros)
│   │   └── manifest.ts           # PWA
│   ├── components/
│   │   ├── ui/                   # shadcn/ui
│   │   ├── brand/                # Logotipo, marca
│   │   └── layout/               # Cabeceras, sidebars, shells
│   ├── modules/                  # Dominio (lógica pura + repositorios + adaptadores)
│   │   ├── access/               # Roles, permisos, guardas
│   │   ├── audit/
│   │   ├── beneficiaries/
│   │   ├── fx/                   # Indicadores externos y adaptadores por fuente
│   │   ├── rates/                # Tasas comerciales APRADA
│   │   ├── quotes/
│   │   ├── orders/
│   │   ├── treasury/
│   │   ├── ledger/
│   │   ├── notifications/
│   │   └── kyc/
│   ├── lib/
│   │   ├── supabase/             # Clientes server/browser/admin (service role solo server)
│   │   ├── i18n/                 # Diccionarios es/en
│   │   ├── money.ts              # Aritmética decimal
│   │   ├── crypto.ts             # Cifrado AES-256-GCM de campos sensibles
│   │   └── env.ts                # Validación de variables de entorno
│   └── proxy.ts                  # Refresco de sesión y protección de rutas
└── tests/                        # Vitest (unit + integración contra BD local)
```

## 4. Seguridad

- **Autenticación**: Supabase Auth; contraseñas ≥10 caracteres con mayúsculas, minúsculas y dígitos; confirmación de email en producción.
- **MFA obligatoria para personal**: todo acceso a `/admin` exige sesión AAL2 (TOTP). Se comprueba en servidor (layout + cada acción) y en la BD (`app.is_staff_aal2()` en políticas RLS de escritura administrativa).
- **RLS en todas las tablas**. Clientes: solo sus filas. Personal: según permisos (`app.has_permission('orders.manage')`). Auditor: lectura. Nadie (ni superadmin) puede `UPDATE/DELETE` sobre historial financiero.
- **Service role** solo en servidor (`server-only`), nunca con prefijo `NEXT_PUBLIC_`.
- **Cifrado de campos sensibles** (número de documento, número de cuenta): AES-256-GCM en la capa de aplicación con clave `FIELD_ENCRYPTION_KEY` (gestor de secretos), guardando además un hash HMAC para búsqueda y los 4 últimos dígitos para mostrar.
- **Ficheros**: buckets privados, ruta `{user_id}/{order_id}/{uuid}.{ext}`, validación de MIME real y tamaño (≤ 10 MB), URLs firmadas de 60 s.
- **Rate limiting**: Supabase Auth limita login/registro; las acciones propias usan un limitador por IP/usuario (en producción, Redis/Upstash).
- **Cabeceras**: CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.
- **Auditoría**: trigger genérico en tablas sensibles (quién, cuándo, antes/después) + eventos de negocio explícitos.
- **Copias de seguridad**: PITR de Supabase (plan Pro) + volcado diario cifrado fuera de la plataforma (Fase 7).

## 5. Fuentes cambiarias (FX CONTROL): estado de verificación

Verificación preliminar (10/12/2026). **No se integrará ninguna fuente sin confirmar sus términos de uso en la Fase 5.**

| Fuente | ¿API oficial documentada? | Plan |
|---|---|---|
| BCV USD / EUR | No se ha encontrado API oficial; el BCV publica la tasa en bcv.org.ve | Adaptador `manual` (carga por el admin) + evaluar agregadores con licencia |
| Binance P2P | No hay API pública documentada para anuncios P2P (solo endpoints internos no documentados) | `manual`; no se hará scraping no autorizado |
| Bybit P2P | Existe "P2P Open API" para anunciantes (requiere cuenta y clave) | Adaptador preparado; requiere credencial del usuario |
| Bitget P2P | API de P2P documentada para comerciantes (requiere clave) | Adaptador preparado; requiere credencial |
| OKX / BingX / MEXC P2P | Pendiente de verificar | `manual` hasta verificar |
| Yadio | Ofrece API pública (por confirmar términos y límites) | Candidato a adaptador automático |
| DolarParalelo | No consta API pública | `manual` |

Regla: si una fuente falla se marca `error`/`stale` y **nunca** se sustituye su valor por el de otra.

## 6. Horario del informe diario (08:00 Europe/Madrid)

Los cron de Vercel/pg_cron funcionan en UTC. Para respetar el cambio de hora se programan dos disparos (06:00 y 07:00 UTC) y el endpoint comprueba con `Intl`/`AT TIME ZONE 'Europe/Madrid'` si son las 08:00 locales; además se registra una clave de idempotencia por fecha local (`report_date`) para que solo se genere un informe al día.
