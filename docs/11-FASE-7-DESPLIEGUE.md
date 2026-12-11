# APRADA REMIT — Fase 7: guía de despliegue

> **Estado: preparado, no desplegado.** Nada de esta guía se ha ejecutado contra servicios reales.
> No se activa dinero real hasta cumplir la lista `13-SALIDA-A-PRODUCCION.md` (aprobación legal,
> entidad de pagos autorizada y proveedor KYC). Mientras tanto, producción = DEMO pública con banner.

## 1. Arquitectura de producción

| Pieza | Servicio recomendado | Notas |
|---|---|---|
| Aplicación (Next.js 16) | Vercel, plan **Pro** | Región `cdg1` (París), cerca de España. Pro es necesario para la tarea programada cada minuto |
| Base de datos, Auth, Storage | Supabase, plan **Pro**, región UE (p. ej. `eu-west-3` París) | Datos personales en la UE (RGPD). Copias diarias 7 días incluidas |
| Recuperación a un punto (PITR) | Add-on de Supabase | ~100 USD/mes (7 días). Recomendado antes de mover dinero real |
| Correo (informe diario, avisos) | Brevo | Dominio autenticado (SPF, DKIM, DMARC) |
| Dominio | Registrador a elegir | `app.` para la aplicación; el correo puede salir de `informes@` |
| Copias externas cifradas | `scripts/backup.sh` + almacenamiento fuera de Supabase | Incluye los ficheros de Storage (las copias de Supabase no los incluyen) |

Costes según la documentación consultada el 11/12/2026 (verificar al contratar): Supabase Pro desde 25 USD/mes con copias diarias de 7 días; PITR de 7 días ~100 USD/mes. Vercel Pro y Brevo: según sus precios vigentes y el volumen.

## 2. Entornos

1. **Local** (ya existe): Supabase CLI + Docker, semillas `01-base.sql` y `02-demo.sql`.
2. **Staging**: proyecto Supabase y despliegue Vercel *Preview* separados, `NEXT_PUBLIC_APP_ENV=staging`. Aquí se ensayan migraciones y la aceptación.
3. **Producción**: `NEXT_PUBLIC_APP_ENV=production`. Solo se promueve lo que ha pasado por staging.

Nunca compartir claves entre entornos.

## 3. Supabase (producción)

1. Crear la organización y el proyecto (plan Pro, región UE). Guardar la contraseña de Postgres en el gestor de contraseñas.
2. **Auth → Providers**: email + contraseña; confirmación de email obligatoria.
3. **Auth → MFA**: activar TOTP (la aplicación lo exige al personal).
4. **Auth → URL configuration**: *Site URL* = `https://app.<dominio>`; *Redirect URLs* = `https://app.<dominio>/auth/callback` (y la de staging en su proyecto). Nada de comodines amplios.
5. **Auth → SMTP**: usar Brevo como SMTP propio (el SMTP por defecto de Supabase es solo para pruebas y tiene límites muy bajos).
6. **Auth → Rate limits**: revisar los valores; la app añade sus propios límites en BD.
7. Aplicar el esquema desde el repositorio:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push                       # aplica supabase/migrations/*
   psql "<cadena directa>" -f supabase/seeds/01-base.sql   # catálogo base
   ```
   **No** aplicar `seeds/02-demo.sql` en producción (cuentas bancarias ficticias con saldo inventado).
8. Crear el primer superadministrador:
   ```bash
   node --env-file=.env.production.local scripts/create-superadmin.mjs <email-real>
   ```
   Entrar, cambiar la contraseña temporal y activar el MFA en el primer acceso.
9. **Tesorería**: Finanzas da de alta las cuentas reales de cobro y pago desde la aplicación, solo cuando existan y estén validadas por la entidad autorizada.
10. **Database → Backups**: comprobar que hay copia diaria; activar PITR cuando se decida.
11. **Settings → API**: las tablas no son accesibles para `anon` (RLS forzada + sin privilegios); no exponer esquemas adicionales.

## 4. Vercel

1. Crear el proyecto desde el repositorio de GitHub (cuando exista), framework Next.js, Node.js por defecto.
2. Variables de entorno (Settings → Environment Variables), por entorno:

| Variable | Tipo | Valor |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | pública | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | pública | clave *publishable* del proyecto |
| `NEXT_PUBLIC_SITE_URL` | pública | `https://app.<dominio>` |
| `NEXT_PUBLIC_APP_ENV` | pública | `staging` / `production` |
| `SUPABASE_SECRET_KEY` | **secreta** | clave *secret* del proyecto |
| `FIELD_ENCRYPTION_KEY` | **secreta** | `openssl rand -base64 32` — **copiar también al gestor de contraseñas: sin ella los documentos cifrados son irrecuperables** |
| `FIELD_HASH_KEY` | **secreta** | `openssl rand -hex 32` |
| `CRON_SECRET` | **secreta** | `openssl rand -hex 32` (Vercel la envía a la tarea programada) |
| `PUBLIC_VIEW_HASH_KEY` | **secreta** | `openssl rand -hex 32` |
| `BREVO_API_KEY` | **secreta** | panel de Brevo (cuando se contrate) |
| `REPORT_EMAIL_FROM` | normal | remitente verificado en Brevo |

   `MAILPIT_API_URL` **no** se define fuera de local. Validar antes de desplegar:
   ```bash
   node --env-file=.env.production.local scripts/check-env.mjs
   ```
3. **Tarea programada**: `vercel.json` declara la *Schedule* `maintenance` (`GET /api/cron/maintenance`). En la demo (plan Hobby) va cada 15 min; **en producción (Pro) cambiar a `"* * * * *"` y quitar `jitter`**. Vercel envía `Authorization: Bearer $CRON_SECRET`; la ruta rechaza cualquier otra llamada (401). En Hobby solo se permite cada 15 min, por eso se requiere Pro. Qué hace cada ejecución: activar tasas programadas, caducar cotizaciones y órdenes impagadas, caducar publicaciones, marcar fuentes FX desactualizadas, consultar el BCE, generar/enviar el informe de las 08:00 (Madrid) y limpiar contadores del límite de peticiones.
4. **Firewall de Vercel**: activar la protección gestionada y una regla de límite para `/login`, `/registro` y `/api/*` (además del límite en BD).
5. **Dominio**: añadir `app.<dominio>` en Vercel y crear el registro DNS indicado. HSTS ya se envía con `preload`; no enviar el dominio a la lista *preload* hasta estar seguros de que todo el dominio irá siempre por HTTPS.

## 5. Correo (Brevo)

1. Crear la cuenta y **autenticar el dominio** (registros SPF, DKIM y DMARC que indique Brevo).
2. Crear el remitente `informes@<dominio>` y la clave API (permiso solo de envío transaccional).
3. Configurar `BREVO_API_KEY` y `REPORT_EMAIL_FROM` en Vercel, y el SMTP de Brevo en Supabase Auth.
4. En la app: *Informe diario → Destinatarios*.

## 6. Primer despliegue (staging, luego producción)

1. `pnpm install && pnpm typecheck && pnpm lint && pnpm test` en verde en local.
2. Desplegar a staging, comprobar `GET /api/health` → `{"status":"ok","database":"ok"}`.
3. Ejecutar contra staging: `node --env-file=.env.staging.local tests/security/pentest.mjs https://<staging>` (crea usuarios de prueba propios; borrarlos al terminar) y las E2E que apliquen.
4. Revisar en Vercel → Schedules que `maintenance` se ejecuta y responde 200.
5. Aceptación funcional por el propietario (lista de la `13-SALIDA-A-PRODUCCION.md`).
6. Promover a producción. Repetir el paso 2 y 4.

## 7. Migraciones posteriores

- Toda modificación de BD es una migración nueva en `supabase/migrations` (nunca editar una ya aplicada).
- Orden: local (`db reset` + pruebas) → staging (`db push`) → producción (`db push`) **después** de una copia `scripts/backup.sh`.
- Las migraciones deben ser compatibles con la versión anterior de la app durante el despliegue (añadir antes de quitar).

## 8. Marcha atrás

- **Aplicación**: Vercel → Deployments → *Instant Rollback* al despliegue anterior.
- **Base de datos**: no se “deshace” una migración; se escribe una migración correctora. Ante corrupción de datos: PITR / copia diaria (ver `12-OPERACION.md`).
