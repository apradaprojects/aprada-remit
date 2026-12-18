# YUYO

Plataforma fintech de remesas EUR/USD → VES de **Aprada Projects LLC**.

> ⚠️ **Entorno de demostración.** No mueve dinero real. No habilitar operaciones reales hasta validar estructura legal, proveedores autorizados y flujos de fondos.

## Documentación

- [Arquitectura](docs/01-ARQUITECTURA.md)
- [Base de datos](docs/02-BASE-DE-DATOS.md)
- [Riesgos](docs/03-RIESGOS.md)
- [Plan de desarrollo](docs/04-PLAN-DE-DESARROLLO.md)
- Estado por fase: [1](docs/05-FASE-1-ESTADO.md) · [2](docs/06-FASE-2-ESTADO.md) · [3](docs/07-FASE-3-ESTADO.md) · [4](docs/08-FASE-4-ESTADO.md) · [5](docs/09-FASE-5-ESTADO.md)
- [Informe de seguridad (Fase 6)](docs/10-FASE-6-SEGURIDAD.md)
- [Guía de despliegue (Fase 7)](docs/11-FASE-7-DESPLIEGUE.md)
- [Manual de operación, copias y secretos](docs/12-OPERACION.md)
- [Lista de salida a producción y proveedores](docs/13-SALIDA-A-PRODUCCION.md)
- [Radar P2P](docs/18-RADAR-P2P.md)
- [YUYO por WhatsApp](docs/19-WHATSAPP.md)

## Puesta en marcha local

Requisitos: Node 22+, pnpm 10, Docker.

```bash
pnpm install
pnpm db:start                          # Supabase local + migraciones + seeds/01-base.sql y 02-demo.sql (solo local)
cp .env.example .env.local             # completar con `npx supabase status` y claves generadas con openssl
pnpm admin:create tu@email.com         # crea el superadministrador (muestra contraseña temporal una vez)
pnpm dev                               # http://localhost:3000
```

El personal debe registrar un autenticador TOTP en su primer acceso a `/admin`.

## Calidad

```bash
pnpm typecheck && pnpm lint && pnpm build
pnpm test                              # unitarias + base de datos (requiere Supabase local)
node --env-file=.env.local tests/e2e/smoke.mjs   # E2E en Chrome (también phase2…phase5.mjs)
pnpm pentest                           # pentest básico de caja negra (75 comprobaciones)
pnpm check:env                         # valida variables antes de desplegar
```

## Estructura

```
src/app/(public)     Landing, calculadora, legal
src/app/(auth)       Login, registro
src/app/cuenta       Área privada del cliente
src/app/admin        Back Office (MFA obligatorio)
src/modules          Dominio: access, orders, fx, rates, dashboard, kyc, notifications, payouts
src/lib              Supabase, dinero, cifrado, i18n, rate limit
supabase/migrations  Migraciones SQL versionadas
supabase/seeds       01-base (también producción) · 02-demo (solo local)
scripts              Superadmin, copia cifrada, simulacro de restauración, comprobación de variables
tests                Unitarias, base de datos, E2E y pentest
```
