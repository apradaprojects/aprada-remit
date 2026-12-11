# Auditoría de seguridad · 20 puntos

Fecha: 11/12/2026. Alcance: el código (repositorio `apradaprojects/aprada-remit`, commit `1ca17af`) y la demo publicada (Vercel + Supabase `aprada-remit-demo`).
Cómo se ha comprobado: revisión del código, consultas a la base de datos publicada, el asesor de seguridad de Supabase, `pnpm audit` y el pentest automático (`pnpm pentest`, **81/81 comprobaciones superadas**, antes 75).

Resultado: **17 puntos correctos y 3 corregidos hoy**. Quedan 2 ajustes de configuración que tienes que hacer tú (ver al final).

| # | Punto | Estado | Evidencia |
|---|---|---|---|
| 1 | `.env` sin ocultar | ✅ Correcto | `.env*` está en `.gitignore`. Solo se sube `.env.example` (sin valores). El historial de git no contiene claves `sb_secret_` ni JWT. |
| 2 | API keys expuestas | ✅ Correcto | La clave secreta y las de cifrado solo existen en el servidor (`import "server-only"` impide usarlas en el navegador). Al navegador solo llega la clave *publishable*, pensada para ser pública. |
| 3 | RLS desactivado | ✅ Correcto | Base publicada: 38 de 38 tablas con RLS **activado y forzado**. `anon` no tiene ningún permiso sobre tablas, y los usuarios conectados solo pueden leer. |
| 4 | Sin rate limiting | ✅ Correcto | Límites en Postgres para login, registro, recuperación, subidas, cotizaciones y vista previa pública. El pentest comprueba el 429. |
| 5 | Permisos solo en front | ✅ Correcto | Cada escritura pasa por funciones SQL que vuelven a comprobar el permiso y el MFA. El pentest llama a la API directamente sin la web y queda bloqueado. |
| 6 | SQL mal armado | ✅ Correcto | No hay SQL concatenado en la app (todo va por supabase-js parametrizado). El SQL dinámico de las migraciones usa `format(%I)`. |
| 7 | Forms sin validar | ✅ Correcto | Todos los formularios se validan en el servidor con zod y otra vez en la base de datos (CHECK y validaciones en las funciones). |
| 8 | IDs manipulables | ✅ Correcto | Se usan UUID y RLS por propietario. El pentest prueba IDOR en perfiles, órdenes y ficheros, y todos son rechazados. |
| 9 | Admin sin rol | ✅ Correcto | El Back Office exige rol + permiso concreto + MFA (AAL2) + repetir el MFA cada 12 h. Hay un ejemplo: un empleado sin MFA es enviado a /admin/mfa. |
| 10 | Contraseñas sin hash | ✅ Correcto | Supabase Auth guarda bcrypt con sal. La app no guarda contraseñas. |
| 11 | Login sin límite | ✅ Correcto | Hay límite por IP y por correo en el login, además del límite propio de Supabase Auth. |
| 12 | Sesiones eternas | 🔧 **Corregido** | Antes, el token de un cliente se renovaba sin fin. Ahora la sesión se cierra tras **60 min de inactividad** o a las **24 h** desde el login, y se revoca en el servidor. Probado en el pentest. |
| 13 | CORS abierto | ✅ Correcto | Ninguna ruta envía `Access-Control-Allow-Origin`. Comprobado con un origen ajeno y con un preflight. |
| 14 | Errores con info de más | 🔧 **Corregido** | La pantalla Equipo mostraba el error crudo de Postgres. Ahora usa el mismo filtro que el resto: solo mensajes pensados para el usuario. Las API públicas no devuelven trazas (pentest). |
| 15 | Uploads sin filtro | ✅ Correcto | Lista blanca JPG/PNG/WEBP/PDF comprobada por *magic bytes*, un máximo de 10 MB, nombre generado por el servidor, buckets privados y sha256. Un ejecutable disfrazado de PNG devuelve 415. |
| 16 | Dependencias viejas | 🔧 **Corregido** | `pnpm audit`: 0 vulnerabilidades. Actualizados Tailwind 4.3.5 y lucide-react. Solo quedan saltos de versión mayor en herramientas de desarrollo (TypeScript 7, tipos de Node), que no afectan a la seguridad. |
| 17 | Webhooks sin firma | ✅ Correcto | No hay webhooks entrantes. El único endpoint automático (cron) exige `Bearer CRON_SECRET` con comparación en tiempo constante. |
| 18 | Precios sin validar | ✅ Correcto | El importe, la tasa y la comisión los calcula siempre la base de datos. El cliente solo envía importe y moneda. La orden usa la cotización guardada (no admite precios del navegador). |
| 19 | Inyección SQL | ✅ Correcto | El pentest prueba parámetros con inyección contra PostgREST y la app, sin éxito. |
| 20 | DB expuesta a internet | ✅ Correcto | Se accede solo por la API de Supabase con RLS. La conexión directa a Postgres exige la contraseña de la BD, que no está en la app. |

Mejora extra: el asesor de Supabase marcaba 24 funciones con `search_path` sin fijar. Se ha corregido en la base publicada y en el repositorio (migración `20261215000100`). Lo que queda en el asesor es intencionado:
- "funciones SECURITY DEFINER ejecutables por usuarios conectados": es el diseño. Cada una comprueba cliente o permiso + MFA por dentro, y el pentest lo verifica.
- "tabla de límites sin políticas": solo la usa el servidor.

## Ajustes que tienes que hacer tú (Supabase, 2 minutos)

1. **Requisitos de contraseña en Supabase.** Ahora mismo, alguien que llame a Supabase directamente (sin pasar por la web) podría registrarse con una contraseña corta. Para cerrarlo, abre [Authentication → Sign In / Providers → Email](https://supabase.com/dashboard/project/ldbdymouyhmaymajerqw/auth/providers?provider=Email) y configura:
   - *Minimum password length*: **10**
   - *Password requirements*: **minúsculas, mayúsculas y números**
2. **Contraseñas filtradas (HaveIBeenPwned).** Solo está disponible en Supabase Pro. Actívala al pasar a producción.

En producción conviene además, con Supabase Pro, activar los límites de sesión del propio Supabase (*time-box* e *inactivity timeout*), como segunda barrera a la ya implementada en la app.
