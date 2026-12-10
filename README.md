# APRADA REMIT

Plataforma fintech de remesas EUR/USD → VES de **Aprada Projects LLC**.

> ⚠️ **Entorno de demostración.** No mueve dinero real. No habilitar operaciones reales hasta validar estructura legal, proveedores autorizados y flujos de fondos.

## Documentación

- [Arquitectura](docs/01-ARQUITECTURA.md)
- [Base de datos](docs/02-BASE-DE-DATOS.md)
- [Riesgos](docs/03-RIESGOS.md)
- [Plan de desarrollo](docs/04-PLAN-DE-DESARROLLO.md)
- [Estado de la Fase 1](docs/05-FASE-1-ESTADO.md)

## Puesta en marcha local

Requisitos: Node 22+, pnpm 10, Docker.

```bash
pnpm install
pnpm db:start                          # Supabase local (Postgres, Auth, Storage) + migraciones + seed
cp .env.example .env.local             # completar con `npx supabase status` y claves generadas con openssl
pnpm admin:create tu@email.com         # crea el superadministrador (muestra contraseña temporal una vez)
pnpm dev                               # http://localhost:3000
```

El personal debe registrar un autenticador TOTP en su primer acceso a `/admin`.

## Calidad

```bash
pnpm typecheck && pnpm lint && pnpm build
pnpm test                              # unitarias + base de datos (requiere Supabase local)
node --env-file=.env.local tests/e2e/smoke.mjs   # E2E en Chrome contra http://localhost:3000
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
tests                Unitarias, base de datos y E2E
```
