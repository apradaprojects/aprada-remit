# APRADA REMIT — Manual de operación

Para el equipo que opera el día a día. Cada acción queda registrada en *Auditoría* con autor y hora; nada financiero se borra ni se edita: se revierte con un movimiento contrario.

## 1. Rutina diaria (hora de Madrid)

| Hora | Quién | Qué |
|---|---|---|
| 08:00 | Sistema | Genera el **informe diario** (PDF) y lo envía a los destinatarios. Propone tasas comerciales, **no las activa** |
| 08:00–09:00 | Finanzas | *FX Control*: cargar los datos manuales (BCV, P2P, etc.) con nota de origen. Un salto >20 % exige confirmación expresa |
| 09:00 | Finanzas | *Tasas APRADA*: revisar la propuesta del informe y crear/activar la tasa del día. Sin tasa activa no se cotiza |
| Continuo | Operaciones | *Operaciones*: revisar comprobantes, confirmar fondos **en el banco** (el comprobante solo no basta), pagar en Venezuela y adjuntar el justificante con su referencia |
| Continuo | Operaciones | *Alertas de riesgo*: las de gravedad alta **bloquean el pago** hasta revisarlas. Descartar con motivo o confirmar (y abrir incidencia) |
| Fin del día | Finanzas | *Tesorería*: conciliar saldos de cada cuenta con el banco; registrar diferencias como movimientos, nunca editando |

## 2. Reglas que la aplicación hace cumplir

- Una cotización dura 10 min; una orden tiene 120 min para el pago; máx. 3 órdenes pendientes y 3.000 en 24 h por cliente.
- Para pagar hay que tener: fondos confirmados, KYC aprobado, ninguna alerta alta abierta, saldo VES suficiente, justificante y referencia bancaria.
- El personal necesita MFA y debe reverificarlo cada 12 h.
- Los cambios de estado usan control de concurrencia: si dos personas tocan la misma orden, la segunda recibe “la operación ha cambiado, recarga”.

## 3. Incidencias

1. Abrir una incidencia desde la orden o desde la alerta de riesgo (categoría, gravedad, descripción).
2. Si hay que devolver dinero: estados *reembolso pendiente* → *reembolsada*, con su asiento; nunca borrar la orden.
3. Sospecha de fraude o blanqueo: confirmar la alerta, **no pagar**, informar al responsable de cumplimiento de la entidad autorizada (obligación legal en producción).
4. Fallo técnico: comprobar `GET /api/health`, los registros de Vercel y el estado de Supabase. La app muestra los errores de fuentes FX sin inventar valores.

## 4. Copias de seguridad y restauración

**Automáticas (Supabase Pro)**: copia diaria con 7 días de retención; con PITR, restauración al segundo (RPO ≈ 2 min). **No incluyen los ficheros de Storage.**

**Externas cifradas (obligatorias)**: `scripts/backup.sh` cada noche desde un equipo o servicio de confianza:
```bash
BACKUP_DATABASE_URL=… SUPABASE_URL=… SUPABASE_SECRET_KEY=… \
BACKUP_AGE_RECIPIENT=age1… BACKUP_OUT_DIR=/ruta/segura pnpm backup
```
- Guarda volcado de BD + ficheros privados + manifiesto con recuentos y SHA-256, cifrado con `age` (clave pública). La clave privada se guarda **fuera de línea** (dos copias, p. ej. gestor de contraseñas + papel en caja fuerte).
- Retención sugerida: 30 diarias, 12 mensuales. Almacenamiento fuera de Supabase y de Vercel.
- `pg_dump` debe ser de una versión ≥ a la del servidor (Postgres 17).

**Simulacro mensual** (probado en local el 11/12/2026: recuentos y libro mayor idénticos):
```bash
AGE_IDENTITY=clave.txt RESTORE_DATABASE_URL=postgresql://…/restore_drill \
bash scripts/restore-drill.sh backups/aprada-remit-<fecha>.tar.age
```
Se restaura siempre en una base de datos **nueva y vacía**; el script se niega si la URL parece de producción.

**Restaurar producción** (solo el propietario decide):
1. Poner la app en mantenimiento (Vercel: despliegue de mantenimiento o pausar el proyecto).
2. Preferir *restaurar a un proyecto nuevo* (Supabase → Duplicate project / PITR) y comparar, antes de sobrescribir.
3. Volver a subir los ficheros de Storage de la copia externa si faltan.
4. Revisar libro mayor cuadrado, saldos de tesorería y órdenes en curso; documentar en una incidencia.

## 5. Rotación de secretos

| Secreto | Cada | Cómo |
|---|---|---|
| `CRON_SECRET`, `PUBLIC_VIEW_HASH_KEY` | 12 meses o ante sospecha | Generar nuevo, cambiar en Vercel, redeploy |
| `SUPABASE_SECRET_KEY` | 12 meses o ante sospecha | Crear nueva clave en Supabase, cambiar en Vercel, redeploy, revocar la antigua |
| `BREVO_API_KEY` | 12 meses o ante sospecha | Igual que la anterior |
| `FIELD_HASH_KEY` | Solo ante sospecha | Invalida búsquedas por hash (duplicados de cuenta/documento): requiere recalcular con un script de migración |
| `FIELD_ENCRYPTION_KEY` | Solo ante sospecha | **Requiere re-cifrar** los datos: descifrar con la antigua y cifrar con la nueva en un script controlado. Nunca perderla |
| Accesos del personal | Al salir alguien del equipo | *Equipo y roles*: retirar sus roles el mismo día y, en Supabase → Auth, bloquear o borrar su usuario |

## 6. Monitorización

- Monitor externo de disponibilidad sobre `GET /api/health` cada minuto (alerta por email/SMS).
- Vercel: alertas de errores y de ejecución de la *Schedule* `maintenance`.
- Supabase: alertas de uso (CPU, disco, conexiones).
- Revisión semanal de *Auditoría* (accesos del personal, cambios de roles, tasas activadas).
