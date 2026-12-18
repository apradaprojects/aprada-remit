# YUYO por WhatsApp

El cliente puede usar YUYO desde un chat de WhatsApp: consultar la tasa, enviar dinero a sus beneficiarios guardados, seguir sus operaciones, recibir avisos de estado y hablar con una persona del equipo.

WhatsApp es **otra puerta de entrada**, no un sistema aparte: cada envío pasa por las mismas funciones de la base de datos que la web (`create_quote`, `create_order_from_quote`), con las mismas reglas de identidad (KYC), límites, riesgo y auditoría.

## Qué puede hacer el cliente

| Mensaje | Respuesta |
|---|---|
| `Hola` / `MENU` | Menú con lista de opciones |
| `TASA` | Tasa del día (también sin cuenta) |
| `ENVIAR` o `ENVIAR 100 €` | Elige beneficiario → importe → cotización → confirmar → instrucciones de pago |
| `ESTADO` o `YU-261218-ABC123` | Últimas operaciones o detalle de una |
| `BENEFICIARIOS` | Lista (altas y cambios solo en la web) |
| `AGENTE` | Pasa la conversación a una persona del equipo |
| `CANCELAR` | Sale del flujo y anula la cotización en curso |
| `VINCULAR ABCD-EFGH` | Vincula el número a la cuenta |

Avisos automáticos: cada notificación de una operación (creada, pago en comprobación, fondos confirmados, pagado en Venezuela, etc.) se envía también por WhatsApp si el cliente lo tiene vinculado y con avisos activados.

**No se puede por WhatsApp** (decisión de seguridad): crear o cambiar beneficiarios, verificar la identidad, cambiar el perfil ni subir justificantes (se envía un enlace a la web).

## Vincular el número

1. En la web, **Cuenta → WhatsApp → Generar código** (8 caracteres, 10 minutos, un solo uso; solo su HMAC llega a la base de datos).
2. El cliente envía `VINCULAR ABCD-EFGH` desde su WhatsApp. Así demuestra que controla ese número.
3. Un número solo puede estar en una cuenta. Se desvincula desde la web.

El número se guarda cifrado (AES-256-GCM) con un HMAC para buscarlo y los 4 últimos dígitos para mostrar.

## Modo simulador (demo)

Sin credenciales de Meta, la página **Cuenta → WhatsApp** muestra un móvil simulado con el mismo asistente. El «móvil» del simulador está ligado a la sesión web del cliente (nadie puede escribir como otro) y los mensajes no salen a WhatsApp. Los avisos de estado llegan al simulador cada 8 segundos.

## Back Office

**Operaciones → WhatsApp** (`/admin/whatsapp`, permiso `clients.read`; responder exige `clients.manage` y MFA):
- conversaciones esperando a una persona, con respuesta y cierre;
- últimos mensajes con su estado de entrega;
- estado de la configuración de Meta.

Mientras una conversación está con el equipo, el asistente no responde; el cliente vuelve al asistente con `MENU` o el equipo la cierra.

## Activar WhatsApp real

Requisitos (a nombre de **Yuyo App, S.L.** cuando esté constituida):
1. Meta Business Manager verificado (documentación de la sociedad).
2. App de Meta con el producto **WhatsApp** y un número de teléfono propio (no puede estar en uso en la app de WhatsApp normal).
3. Usuario del sistema con token permanente y permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
4. Revisar la política comercial de WhatsApp para servicios financieros y las tarifas por conversación vigentes.
5. (Recomendado) Plantilla de utilidad aprobada para avisos de estado fuera de la ventana de 24 h, con dos variables: `{{1}}` título y `{{2}}` texto.

Variables en Vercel (Production) — ver `.env.example`:

```
WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN
WHATSAPP_STATUS_TEMPLATE (opcional), WHATSAPP_BUSINESS_NUMBER (opcional), WHATSAPP_GRAPH_VERSION (opcional)
```

Después, en Meta → WhatsApp → Configuración → Webhook:
- URL: `https://<dominio>/api/whatsapp/webhook`
- Token de verificación: el valor de `WHATSAPP_VERIFY_TOKEN`
- Suscribir el campo `messages`.

`node scripts/check-env.mjs` comprueba que las cuatro variables están completas.

## Seguridad

- Webhook: solo acepta peticiones con firma `X-Hub-Signature-256` válida; responde enseguida y procesa después; cada mensaje se procesa una sola vez (id de Meta único); los reintentos de más de 10 minutos se ignoran.
- Límite de 30 mensajes por minuto y número, y 5 intentos de vinculación cada 15 minutos.
- `system_whatsapp_act` (solo servidor) fija la identidad del cliente vinculado durante la transacción y llama a las funciones de la web; la auditoría registra al cliente como autor y el canal `whatsapp`.
- Conversaciones: se borran a los 180 días (los registros legales de cada operación están en sus tablas). Sesiones de conversación: caducan a los 15 minutos.
- El asistente recuerda que YUYO nunca pide contraseñas, códigos ni datos de tarjeta por WhatsApp.

## Pruebas

- `tests/unit/whatsapp.test.ts` — asistente, lectura de importes, webhook y formato de Meta.
- `tests/db/whatsapp.test.ts` — vinculación, permisos, órdenes con las reglas de la web, respuestas del equipo.
- `tests/e2e/whatsapp.mjs` — recorrido completo en el navegador con el simulador y el Back Office.
