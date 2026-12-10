# APRADA REMIT — Riesgos técnicos y de negocio

| # | Riesgo | Impacto | Mitigación |
|---|---|---|---|
| 1 | **Regulatorio**: transmitir dinero desde la UE/EE. UU. requiere licencia (entidad de pago/EDE en España, MSB/licencias estatales en EE. UU.) o operar como agente de una entidad autorizada. Sanciones OFAC/UE sobre Venezuela | Crítico | Entorno DEMO sin dinero real; revisión legal antes de la Fase 7; arquitectura preparada para operar a través de un proveedor autorizado (adaptadores de pago/payout) |
| 2 | **Prevención de blanqueo (AML/KYC)**: límites, listas de sanciones, origen de fondos | Crítico | Puerto KYC desacoplado; estados KYC en BD; alertas de operaciones sospechosas previstas en Fase 6; elegir proveedor KYC con screening |
| 3 | **Fuentes FX sin API oficial** (BCV, Binance P2P, DolarParalelo) | Alto | Carga manual registrada y auditada; adaptadores solo para APIs verificadas; nunca sustituir silenciosamente una fuente; indicador de antigüedad |
| 4 | **Volatilidad del bolívar** entre cotización y pago | Alto | Cotización de 10 min controlada en servidor; plazo de pago limitado (`payment_window_minutes`); márgenes configurables; reserva de liquidez al confirmar |
| 5 | **Liquidez en VES insuficiente** | Alto | Reserva transaccional con bloqueo; dashboard de disponible/comprometido; bloqueo de saldo negativo |
| 6 | **Fraude**: comprobantes falsos, cuentas mula, cambios de beneficiario | Alto | El comprobante no confirma fondos; confirmación manual independiente; cuentas de beneficiario versionadas e inmutables; hash SHA-256 de comprobantes; alertas en Fase 6 |
| 7 | **Errores de cálculo/redondeo** | Alto | `numeric` en BD, `decimal.js` en TS, mismo redondeo (half-up) y `CHECK` en BD que rechaza importes descuadrados |
| 8 | **Doble ejecución** (doble clic, reintentos, concurrencia) | Alto | Restricciones únicas, idempotencia, `FOR UPDATE`, control optimista `row_version`; probado con peticiones simultáneas |
| 9 | **Acceso indebido al Back Office** | Crítico | MFA TOTP obligatorio (AAL2) comprobado en servidor y en RLS; roles mínimos; auditoría; el último superadmin no puede revocarse |
| 10 | **Fuga de datos personales/bancarios** | Crítico | Cifrado AES-256-GCM de documentos y cuentas; buckets privados con URL firmada; RGPD (textos legales pendientes) |
| 11 | **Dependencia de Supabase** (plan, MFA, backups) | Medio | Postgres estándar y migraciones portables; MFA/PITR requieren plan Pro en producción |
| 12 | **Rate limiting en memoria** no sirve con varias instancias | Medio | Interfaz `RateLimiter` lista para Redis/Upstash en producción |
| 13 | **Horario de verano** en el informe de las 08:00 | Bajo | Doble disparo UTC + comprobación en `Europe/Madrid` + idempotencia por fecha local |
| 14 | **Operación unipersonal** (bus factor) | Medio | Documentación, auditoría completa y flujo 100 % operable desde la interfaz |
