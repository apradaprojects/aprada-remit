# 16 · Envío exprés (sin cuenta completa)

Para personas que envían una vez o muy de vez en cuando. No crean contraseña ni dan su dirección,
pero **sí se identifican** (art. 4.1 RD 304/2014): la ley no permite enviar dinero sin verificar
la identidad del ordenante. Estado: construido y probado en local (11/12/2026). No está online
hasta aplicar el SQL y publicar el código.

## Reglas aprobadas

| Regla | Valor | Dónde vive |
|---|---|---|
| Entrada | Código de 6 cifras por email (sin contraseña) | Supabase Auth (OTP) |
| Identidad | Documento + selfie sosteniéndolo, revisados por el personal | KYC existente |
| Validez de la verificación | 12 meses; al caducar, hay que volver a verificarse | `users.kyc_valid_until` |
| Límites | 3 envíos y 1.000 € por **trimestre natural**, 2 beneficiarios | `platform_settings.express_limits` |
| USD | cuenta 1:1 contra el límite de 1.000 € (criterio prudente) | `app.express_usage` |
| Por encima del límite | debe pasar a cuenta completa (dirección + contraseña) | `/cuenta/expres` |
| Pago | tarjeta (Stripe, modo prueba) o transferencia a su nombre | flujo normal |
| Pago al beneficiario | siempre lo aprueba el personal | flujo normal |
| Seguimiento | enlace personal sin sesión `/seguimiento/<ref>/<token>` | HMAC, no se guarda |

Los límites se aplican **en la base de datos** (trigger antes de crear la orden), no solo en la
pantalla: nadie puede saltárselos llamando a la API.

## Identidades vinculadas (anti-fraccionamiento)

Un mismo ordenante no puede abrir varias cuentas exprés para multiplicar el límite. Se consideran
la misma persona, y **comparten el límite**, las cuentas que coinciden en:

- número de documento (resumen HMAC, nunca en claro),
- teléfono (normalizado),
- dispositivo (cookie aleatoria `ar_dev`; en la BD solo su HMAC; sin IP ni huella del navegador),
- tarjeta (la *fingerprint* que da Stripe; solo se guardan huella, 4 últimos dígitos y marca).

Alertas de riesgo nuevas (Back Office → Riesgo): teléfono compartido (media), dispositivo
compartido (media; alta con 3 o más cuentas), tarjeta compartida (alta) y fraccionamiento
(2 o más envíos en 7 días que suman ≥ 80 % del límite). Una alerta alta bloquea el pago
hasta que el personal la revise (regla de la fase 6).

## Datos que se guardan (aviso aprobado)

El texto aprobado está en `src/modules/express/notice.ts` y en
`/mnt/project-files/aprada-remit/docs/AVISO-PRIVACIDAD-ENVIO-EXPRES.md`. Se muestra antes de empezar,
en `/cuenta/expres` y en `/legal#envio-expres`. Lo que hace el sistema coincide con el texto:

- La selfie se borra de Storage en cuanto el personal aprueba o rechaza la verificación
  (queda anotado que existió y cuándo se borró). Se aplica a todos los clientes, no solo exprés.
- No se pide dirección postal.
- **Pendiente de aprobar**: el aviso no menciona el identificador de dispositivo (cookie
  aleatoria con fines antifraude). Hay una propuesta de frase en el informe.

## Pantallas

- `/envio-expres`: explicación, aviso, formulario (nombre, apellidos, email, teléfono, país,
  condiciones y privacidad). `?entrar=1` muestra solo "entrar con código" para quien ya empezó.
- `/envio-expres/codigo`: código de 6 cifras, reenvío.
- `/cuenta/expres`: pasos (documento → verificación → envío), uso del trimestre, nuevo envío,
  paso a cuenta completa.
- `/seguimiento/<ref>/<token>`: estado, importe e iniciales del beneficiario. Sin datos
  bancarios ni personales, no indexable, sin *referrer*, limitado a 60 consultas/min por IP.
- Portada: botón "¿Un envío puntual?". Login: "¿Hiciste un envío exprés? Entra con un código".
- Back Office: insignia "Exprés" en clientes, ficha y operación; alertas nuevas.

## Seguridad

- Envío de códigos: 5 por hora por IP y por email. Verificación: 10 intentos / 15 min.
- El paso a cuenta completa solo lo ejecuta el servidor (`system_complete_express_registration`,
  clave de sistema) después de guardar la dirección y la contraseña. Supabase guarda una
  contraseña aleatoria a quien entra con código, así que la BD no podría saberlo sola.
- Funciones `system_*` nuevas: solo `service_role` (comprobado en el pentest).

## Puesta en marcha online (necesita al usuario)

1. SQL en el SQL Editor, en este orden: `STRIPE-USDT`, `VISTA-CLIENTE`, `ENVIO-EXPRES`
   (`/mnt/project-files/aprada-remit/sql/`). Cada uno se detiene solo si ya está aplicado.
2. **Plantillas de email** (Authentication → Emails → Templates) para *Magic link* y
   *Confirm signup*: copiar `supabase/templates/magic_link.html` y `confirmation.html`. La plantilla
   por defecto solo trae un enlace, sin el código de 6 cifras.
3. **SMTP propio** (Authentication → Emails → SMTP Settings). El correo incluido en Supabase solo
   envía 2 emails por hora y solo a direcciones del equipo del proyecto
   (https://supabase.com/docs/guides/auth/rate-limits). Para clientes reales hace falta Brevo u otro
   proveedor SMTP con dominio verificado.
4. Publicar el código (push a GitHub → Vercel).

## Limitaciones conocidas

- **Código por SMS**: no está activo. Supabase lo permite con un proveedor de SMS (Twilio,
  MessageBird, Vonage…), que necesita cuenta y credenciales. Hoy el código va por email; el
  teléfono se pide y se usa para vincular identidades.
- La validación de documento y selfie la hace una persona. Un proveedor KYC automático
  (pendiente) puede sustituirla sin cambiar las reglas.
- Revisión legal pendiente: límites, conservación 10 años y texto del aviso.

## Pruebas

- BD: `tests/db/express.test.ts` (9).
- Pentest: +5 comprobaciones (funciones de sistema y seguimiento con token falso).
- Navegador: `node --env-file=.env.local tests/e2e/express.mjs` (24), código leído de Mailpit.
