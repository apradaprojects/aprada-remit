# APRADA REMIT — Estado de la Fase 2 (clientes, beneficiarios, tasas y cotizaciones)

Fecha: 2026-12-10 · Entorno DEMO, sin movimiento de dinero real.

## Terminado

### Base de datos (migración `20261211000100_phase2_clients.sql`)
Toda escritura pasa por funciones RPC `SECURITY DEFINER` que comprueban identidad, permiso + MFA y reglas de negocio.

| Área | Funciones | Reglas clave |
|---|---|---|
| Perfil | `update_my_profile`, `update_my_identity_document` | Sin UPDATE directo. Nombre bloqueado tras enviar la verificación. Documento cifrado (AES-256-GCM en servidor) + HMAC; un documento no puede pertenecer a dos cuentas. Mayoría de edad (ajuste `min_client_age_years`). |
| KYC manual | `submit_identity_verification`, `admin_review_identity` | Exige perfil completo, ficheros propios existentes en el bucket privado, anverso + selfie. Una verificación abierta por cliente. Revisión con `kyc.review` + MFA; rechazo con motivo; notificación al cliente y auditoría. Nadie revisa la suya. |
| Beneficiarios | `create_beneficiary`, `change_beneficiary_account`, `update_beneficiary_alias`, `set_beneficiary_archived` | Cuenta VE (20 dígitos con prefijo del banco) o Pago Móvil. Datos cifrados. Sin duplicados de cuenta. Máx. 25 activos. Cambio de cuenta = nueva versión con confirmación expresa; las versiones anteriores se conservan; identidad del titular inmutable; sin borrado. |
| Comisiones | `admin_create_fee` | `rates.manage` + MFA. Inmutables. La comisión mínima debe dejar neto positivo. |
| Tasas APRADA | `admin_create_rate`, `admin_activate_rate`, `admin_schedule_rate`, `admin_deactivate_rate`, `app.activate_due_rates` | Manual o referencia − margen. Nacen en borrador: nunca se activan solas. Activar/programar exige `rates.activate` + MFA. Programar = autorización previa con autor (`scheduled_by`). Desviación > 10 % frente a referencia o tasa activa exige confirmación expresa (queda marcada). La anterior pasa a «sustituida». Una activa por moneda. |
| Cotizaciones | `create_quote`, `cancel_my_quote`, `app.expire_quotes`, `server_time` | Cálculo en SQL `numeric` con la tasa activa bloqueada (`FOR SHARE`). Validez 600 s desde el servidor. Idempotente por clave (incluso en paralelo). Límites de importe, 2 decimales y 10 cotizaciones/minuto. Solo clientes. El cliente nunca ve margen ni tasa de referencia (tipo `client_quote` + permisos por columna). |
| Procesos | `run_activate_due_rates`, `run_expire_quotes` | Solo `service_role`, vía `/api/cron/maintenance` con `CRON_SECRET`. |

### Servidor
- `sealIdentifier`: cifra documento/cuenta antes de llegar a la BD (la BD solo ve texto cifrado, HMAC y últimos 4).
- `/api/kyc/upload`: valida sesión, estado KYC, tamaño (10 MB) y **tipo real por firma** (JPG/PNG/WEBP/PDF); guarda con nombre aleatorio en `kyc-documents/{usuario}/kyc/`.
- `/api/admin/kyc-file`: visor de documentos solo para personal con `kyc.review` + MFA; sin URLs públicas ni caché.
- `/api/cron/maintenance`: activa tasas programadas y caduca cotizaciones.
- Recuperación de contraseña (`/recuperar`, `/restablecer`): respuesta genérica, límite de intentos, cierre global de sesiones tras el cambio.

### Interfaz
- Cliente: perfil editable, verificación con subida de documentos, beneficiarios (alta, cambio de cuenta con aviso antifraude y doble confirmación, historial de versiones, alias, archivado), **Enviar dinero** con vista previa en vivo y **cotización garantizada** con cuenta atrás sincronizada con la hora del servidor, caducidad y renovación.
- Back Office: **Tasas APRADA** (tarjetas de tasa activa con escenarios 100/500/1000, creación de tasas y comisiones, activar/programar en hora de Madrid/desactivar, historial completo), **Clientes** (filtro por estado KYC, ficha, documentos, aprobar/rechazar), **Beneficiarios** (cuenta vigente enmascarada, cambios recientes señalados).

## Pruebas ejecutadas
- `pnpm test`: **71/71** (26 unitarias + 45 de BD: seguridad, integridad financiera, Fase 2 y concurrencia).
  - Concurrencia nueva: 3 peticiones simultáneas con la misma clave de idempotencia → 1 sola cotización.
  - El cálculo SQL coincide con `src/lib/money.ts` en casos límite de redondeo.
- E2E Fase 1 (`tests/e2e/smoke.mjs`): **26/26**.
- E2E Fase 2 (`tests/e2e/phase2.mjs`): **41/41** en Chrome real (tasas, calculadora, perfil, KYC, subida maliciosa rechazada, beneficiarios, cotización 600 s, caducidad/renovación, revisión KYC, recuperación de contraseña por email, móvil).
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: sin errores.

Fallos encontrados y corregidos por las pruebas: el formulario de tasas descartaba en silencio campos ocultos; un botón «Programar» podía enviar el formulario al primer clic (reutilización de nodo por React); el visor de documentos del personal era accesible al propio cliente (ahora 403); `create_quote` devolvía margen y referencia al cliente (ahora tipo restringido).

## Pendiente
- Fase 3: aceptar la cotización y crear la orden (transaccional e idempotente), instrucciones de pago, comprobantes, estados, notificaciones.
- Traducción al inglés de las pantallas nuevas de la Fase 2 (las de la Fase 1 ya son bilingües).
- Programar la llamada a `/api/cron/maintenance` cada minuto en el hosting (Fase 7). Mientras tanto, las tasas vencidas se activan al cotizar y las cotizaciones caducadas se muestran como vencidas.

## Limitaciones conocidas
- KYC manual (DEMO). El adaptador `KycProvider` está listo para un proveedor externo cuando se elija.
- Catálogo de bancos venezolanos sin validar contra SUDEBAN.
- Límite de intentos en memoria (un solo servidor); distribuido en la Fase 6.
- La prueba de concurrencia confirma datos en USD; si existiera una tasa USD activa en la BD local, quedaría sustituida.
