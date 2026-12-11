# APRADA REMIT — Plan de desarrollo

Regla: no se avanza sobre una funcionalidad financiera crítica si la anterior no pasa sus pruebas.

| Fase | Alcance | Criterio de salida |
|---|---|---|
| **1. Fundamentos** ✅ | Proyecto, diseño, BD completa con RLS, Auth, MFA, roles, estructura | Build, typecheck, lint, 47 pruebas automáticas y E2E en navegador en verde |
| **2. Clientes** ✅ | Registro completo (dirección, documento cifrado, fecha de nacimiento), perfil editable, beneficiarios con versionado y doble confirmación, módulo de tasas APRADA (crear/activar/programar), calculadora con tasa real, **cotizaciones de 10 min** (RPC `create_quote`, cuenta atrás, expiración) | 71 pruebas automáticas + E2E Fase 1 (26/26) y Fase 2 (41/41) en verde |
| **3. Operaciones** ✅ | RPC `create_order_from_quote` (transaccional + idempotente), instrucciones de pago, subida de comprobantes (servidor, validación de tipo real y hash), gestión manual de estados con concurrencia optimista, pago en Venezuela con justificante, notificaciones in-app, expiración de órdenes impagadas | 81 pruebas automáticas + E2E Fase 3 (36/36), Fase 2 (41/41) y Fase 1 (26/26) en verde |
| **4. Back Office** ✅ | Dashboard completo con gráficos día/semana/mes, gestión de clientes, operaciones con filtros y acciones, beneficiarios, tesorería y conciliación, reservas, asientos contables automáticos, rentabilidad por operación | 89 pruebas automáticas + E2E Fase 4 (21/21) en verde; tesorería y libro mayor cuadran |
| **5. Motor cambiario** ✅ | FX CONTROL con carga manual y adaptadores verificados (BCE automático), historial, informe diario 08:00 Europe/Madrid (PDF + email), Public Rate Sharing | 104 pruebas automáticas + E2E Fase 5 (28/28) en verde; verificación de fuentes documentada |
| **6. Seguridad y pruebas** ✅ | Pentest básico, pruebas de concurrencia ampliadas, alertas de fraude con bloqueo de pagos, rate limiting distribuido, revisión de RLS y privilegios, MFA cada 12 h | 125 pruebas automáticas + pentest 75/75 + E2E de todas las fases en verde; informe `10-FASE-6-SEGURIDAD.md` |
| **7. Producción** 🟡 preparada | Guía de despliegue (Supabase Pro, Vercel, Brevo), Schedule cada minuto en `vercel.json`, comprobador de variables, semillas base/demo separadas, copias cifradas con simulacro de restauración probado, manual de operación, lista de salida a producción y proveedores. **Sin despliegue real** | Aprobación legal y del propietario (`13-SALIDA-A-PRODUCCION.md`) |

## Necesidades externas (se pedirán cuando toque, nunca se inventan)

- Fase 2: ninguna (todo local; los emails de recuperación se prueban con Mailpit local).
- Fase 3: proveedor de correo transaccional (p. ej. Brevo/Resend) si se quieren emails.
- Fase 5: credenciales de las fuentes FX que lo exijan (Bybit/Bitget P2P), confirmación de términos de Yadio, clave de Brevo y remitente verificado para el correo del informe.
- Fase 7: proyecto Supabase de producción, hosting (p. ej. Vercel), dominio, proveedor KYC y entidad de pagos autorizada.
