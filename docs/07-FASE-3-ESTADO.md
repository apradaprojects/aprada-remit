# APRADA REMIT — Estado de la Fase 3 (operaciones)

Fecha: 2026-12-10 · Entorno DEMO, sin movimiento de dinero real. Los datos de cobro que ve el cliente son ficticios y llevan el aviso «no realices transferencias reales».

## Terminado

### Base de datos (migración `20261211000200_phase3_orders.sql`)
Toda escritura sigue pasando por funciones `SECURITY DEFINER`. El historial de estados es inmutable y cada cambio guarda autor y motivo.

| Área | Funciones | Reglas clave |
|---|---|---|
| Crear orden | `create_order_from_quote` | Solo clientes con KYC aprobado. Cotización bloqueada `FOR UPDATE`: una cotización = una orden (repetir devuelve la misma orden; con otro beneficiario se rechaza). Cotización vencida → `QUOTE_EXPIRED`. Beneficiario propio, activo y con cuenta vigente. Máx. 3 órdenes pendientes de pago y límite diario 3.000 EUR/USD (ajustables). Importes, tasa y datos del beneficiario (enmascarados) quedan **congelados** en la orden. Instrucciones de pago desde la cuenta de cobro activa de la moneda. Plazo de pago: 120 min. |
| Comprobante | `submit_payment_proof` | Solo en «pendiente de pago», «comprobante adjuntado» o «pago no localizado» y dentro de plazo. Fichero propio existente en el bucket privado. Máx. 5 por orden. **Huella SHA-256**: el mismo justificante no vale para dos órdenes (se registra en auditoría y no se acepta) ni se sube dos veces. |
| Cancelación del cliente | `cancel_my_order` | Solo antes de subir comprobante. |
| Gestión manual | `admin_transition_order` | Permiso por destino (`orders.manage` o `orders.approve_payout`) + MFA. Matriz de transiciones de la BD. **Concurrencia optimista**: si otro operador cambió la orden, se rechaza (`STALE`). Motivo obligatorio para cancelar, revisión, rechazo, pago no localizado y reembolso. Control de cuatro ojos opcional (`require_four_eyes_payout`). Al confirmar fondos los comprobantes pasan a «aceptado»; al rechazar, a «rechazado» con el motivo. |
| Pago en Venezuela | `admin_register_payout`, `admin_payout_details` | Solo con el pago aprobado. Exige justificante, referencia bancaria y fecha válida. La consulta de los datos completos de cobro queda auditada con autor. |
| Sistema | `app.expire_unpaid_orders`, `run_expire_unpaid_orders` | Órdenes sin pagar en plazo → «plazo vencido» (motivo «automático»). |
| Notificaciones | trigger `notify_order_status`, `mark_my_notifications_read` | Una notificación in-app en español por cada cambio de estado. |

Corrección detectada en esta fase: un registro de auditoría seguido de un error se revertía con la transacción. Ahora `submit_payment_proof` (comprobante reutilizado) y `update_my_identity_document` (documento de otra cuenta) **no lanzan error**: dejan la auditoría grabada y devuelven un resultado negativo que la app muestra al usuario.

### Servidor
- `POST /api/orders/[id]/proof`: sesión, propiedad, estado, 10 MB, tipo real por firma, SHA-256; guarda con nombre aleatorio y, si la BD lo rechaza, **borra el fichero** (sin huérfanos).
- `POST /api/admin/orders/[id]/payout`: personal con MFA y `orders.approve_payout`; justificante en la carpeta del cliente (para que pueda verlo); misma limpieza si falla.
- `GET /api/orders/file`: visor privado de comprobantes (dueño o personal con MFA según políticas de Storage), sin caché ni URLs públicas.
- Descifrado de los datos de cobro solo en servidor (`openIdentifier`), nunca en el navegador.
- `/api/cron/maintenance` ahora también caduca órdenes impagadas.

### Interfaz
- Cliente: **Confirmar envío** en la cotización (aceptación expresa del entorno DEMO, selector de beneficiario si no venía elegido, aviso si falta KYC), **Operaciones** (lista y detalle con instrucciones de pago, cuenta atrás del plazo con hora del servidor, subida de comprobantes, motivo visible si hay incidencia, justificante del pago en Venezuela, línea temporal, cancelación) y **Notificaciones** (contador en el menú, marcar como leídas).
- Back Office: **Operaciones** con colas de trabajo (pagos por comprobar, por pagar, por confirmar entrega, incidencias, esperando pago), filtros por estado y referencia; ficha con acciones según rol, motivo, datos de pago completos (auditados), registro del pago con justificante, comprobantes con huella e historial con autor.

## Pruebas ejecutadas
- `pnpm test`: **81/81** (incluye 9 nuevas de Fase 3 y concurrencia: 3 aceptaciones simultáneas de la misma cotización → 1 sola orden y la misma respuesta).
- E2E Fase 3 (`tests/e2e/phase3.mjs`): **36/36** en Chrome real: ciclo completo cliente → Back Office → cliente, comprobantes falsos y duplicados, auditoría, permisos de ficheros, cron.
- E2E Fase 2: **41/41**. E2E Fase 1: **26/26**.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: sin errores.

## Pendiente / limitaciones conocidas
- Notificaciones por email/WhatsApp: necesitan proveedor (p. ej. Brevo o Resend) y su credencial; hoy solo in-app.
- Programar la llamada a `/api/cron/maintenance` cada minuto en el hosting (Fase 7).
- Traducción al inglés de las pantallas nuevas de las Fases 2 y 3.
- Reservas de liquidez, asientos contables automáticos por orden y módulo de Incidencias del Back Office: Fase 4 (hoy las incidencias se gestionan con el estado «en revisión» y su motivo).
