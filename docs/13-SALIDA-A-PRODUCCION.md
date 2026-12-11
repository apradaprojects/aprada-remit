# APRADA REMIT — Lista de salida a producción

Regla: **no se mueve dinero real** hasta que todos los puntos del bloque A estén cerrados y el propietario lo apruebe por escrito. Los bloques B–D permiten publicar antes una DEMO pública (con banner) si se desea.

## A. Legal y regulatorio (bloqueante para dinero real)

| # | Punto | Responsable | Estado |
|---|---|---|---|
| A1 | Dictamen jurídico sobre el modelo: transmisión de dinero UE/EE. UU. → Venezuela, licencia propia (entidad de pago/EDE en España, MSB FinCEN + licencias estatales en EE. UU.) **u operar como agente** de una entidad autorizada | Abogado especializado | Pendiente |
| A2 | Análisis de sanciones (OFAC / UE sobre Venezuela) y bancos venezolanos admitidos | Abogado / cumplimiento | Pendiente |
| A3 | Contrato con la **entidad de pagos autorizada** (cobro en EUR/USD y, si procede, pago en VES) | Propietario | Pendiente |
| A4 | Contrato con **proveedor KYC** con verificación documental, prueba de vida y *screening* de sanciones/PEP | Propietario | Pendiente |
| A5 | Manual de prevención de blanqueo (AML), responsable de cumplimiento, umbrales y comunicación de operaciones sospechosas | Cumplimiento | Pendiente |
| A6 | Textos legales definitivos: aviso legal, privacidad (RGPD: responsable, encargados Supabase/Vercel/Brevo/KYC, transferencias internacionales, plazos), términos y condiciones, política de cookies | Abogado | Borrador en `/legal` (marcado como pendiente) |
| A7 | Registro de actividades de tratamiento y evaluación de impacto (EIPD) por tratar documentos de identidad | Abogado / DPO | Pendiente |
| A8 | Fiscalidad de Aprada Projects LLC por operar en España y Venezuela | Asesor fiscal | Pendiente |
| A9 | Revisar límites por cliente (hoy 3 pendientes y 3.000 en 24 h) con la entidad autorizada | Cumplimiento | Pendiente |

## B. Infraestructura

| # | Punto | Estado |
|---|---|---|
| B1 | Repositorio GitHub privado creado y código subido (bundle de la Fase 7) | Pendiente (propietario) |
| B2 | Supabase Pro en región UE, MFA TOTP activo, URLs de Auth, SMTP propio | Pendiente |
| B3 | `supabase db push` + `seeds/01-base.sql` (nunca `02-demo.sql`) | Preparado |
| B4 | Vercel Pro, variables configuradas y validadas con `scripts/check-env.mjs` | Preparado |
| B5 | Schedule `maintenance` cada minuto ejecutándose con 200 | Preparado (`vercel.json`) |
| B6 | Dominio, HTTPS, Firewall de Vercel | Pendiente |
| B7 | Brevo: dominio autenticado (SPF/DKIM/DMARC), clave API, remitente | Pendiente |
| B8 | PITR activado (recomendado antes de dinero real) | Pendiente |
| B9 | Copia externa nocturna + primer simulacro de restauración en staging | Scripts listos y probados en local |
| B10 | Monitor de disponibilidad sobre `/api/health` | Pendiente |

## C. Seguridad

| # | Punto | Estado |
|---|---|---|
| C1 | Pentest básico automatizado en staging (`pentest.mjs`) | Listo para ejecutar (75/75 en local) |
| C2 | **Pentest externo** profesional | Pendiente (recomendado antes de dinero real) |
| C3 | Claves generadas solo para producción y guardadas en gestor de contraseñas; `FIELD_ENCRYPTION_KEY` con copia fuera de línea | Pendiente |
| C4 | Personal: cuentas nominativas, MFA, mínimo privilegio (roles) | Pendiente |
| C5 | `pnpm audit` sin vulnerabilidades en el commit desplegado | OK a 11/12/2026 |

## D. Aceptación funcional (en staging, por el propietario)

- [ ] Registro de cliente, verificación de email, KYC (manual o del proveedor)
- [ ] Alta de beneficiario con doble confirmación
- [ ] Cotización (10 min) → orden → instrucciones de pago con las cuentas **reales** de la entidad autorizada
- [ ] Comprobante → confirmación de fondos en banco → pago en Venezuela con justificante → completada
- [ ] Notificaciones al cliente
- [ ] Alertas de riesgo y bloqueo de pago
- [ ] Tesorería y libro mayor cuadrados tras el ciclo
- [ ] FX Control, informe diario de las 08:00 recibido por email, publicación pública de tasas
- [ ] Copia de seguridad y simulacro de restauración en staging
- [ ] Traducción al inglés de las pantallas de las Fases 2–5 (si se quiere lanzar en inglés)

## E. Proveedores externos necesarios (no se ha contratado ni inventado ninguno)

| Necesidad | Opciones a evaluar | Qué se necesita de ti |
|---|---|---|
| Entidad de pagos autorizada (cobro EUR/USD) | Entidades de pago/EDE con licencia en España o UE; en EE. UU., socio con licencia MSB | Elección tras el dictamen legal; la app tiene el adaptador de cobro preparado (hoy instrucciones de transferencia manual) |
| Pago en Venezuela (VES) | Manual por el administrador (v1), o socio local autorizado | Cuentas reales de pago y su saldo |
| KYC | Proveedores con verificación documental + *liveness* + listas de sanciones | Contrato y credenciales; la app tiene el puerto KYC desacoplado (hoy revisión manual) |
| Correo transaccional | Brevo (ya previsto) | Cuenta, dominio autenticado y `BREVO_API_KEY` |
| Fuentes FX con credenciales | P2P (Bybit/Bitget) requieren clave de comerciante; Yadio sin términos publicados; BCV sin API | Claves y confirmación de términos de uso; hasta entonces, carga manual con nota |
| WhatsApp (avisos, opcional) | API oficial de WhatsApp Business vía proveedor | Cuenta verificada y credenciales |

Ninguna credencial debe pegarse en chats ni en el repositorio: se configuran directamente en Vercel/Supabase.
