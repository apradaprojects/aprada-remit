# APRADA REMIT — Fase 6: informe de seguridad

Fecha: 11/12/2026 · Entorno: DEMO local (sin dinero real) · Alcance: aplicación Next.js, base de datos Supabase (Postgres, Auth, Storage).

## 1. Resultado

| Prueba | Resultado |
|---|---|
| Pruebas automáticas (unidad + BD) | **125/125** (19 nuevas de la Fase 6) |
| Pentest básico de caja negra `pnpm pentest` | **75/75** |
| Regresión E2E en navegador | Fase 1 26/26 · Fase 2 41/41 · Fase 3 36/36 · Fase 4 21/21 · Fase 5 28/28 |
| `pnpm audit` (dependencias) | Sin vulnerabilidades conocidas |
| Typecheck, lint, build | Limpios |

No quedan hallazgos abiertos de severidad alta o media en el alcance probado. Se corrigieron dos durante la fase (ver §4).

## 2. Controles implementados en la Fase 6

**Mínimo privilegio en la base de datos**
- RLS forzada en todas las tablas; `anon` no tiene privilegios sobre tablas ni EXECUTE sobre funciones.
- `authenticated` solo puede leer (lo que su política permita) y marcar notificaciones como leídas; toda escritura pasa por RPC `SECURITY DEFINER` con `search_path` fijado.
- Funciones `system_*` y `run_*` solo para `service_role`. En el esquema interno `app` solo 3 funciones auxiliares son ejecutables por usuarios; el resto se revoca también por defecto para funciones futuras.
- Vistas con `security_invoker`, buckets privados, triggers que impiden borrar historial (auditoría, libro mayor, estados de orden, informes, publicaciones, alertas de riesgo).

**Límite de peticiones distribuido** (tabla en Postgres, válido con varios servidores)
- `system_rate_limit` atómico (ventana deslizante estimada). La clave se guarda como HMAC (no se almacena la IP ni el email en claro).
- Límites: login 10/15 min por IP+email y 50/15 min por IP; registro 10/h; recuperación 5/h; vista previa pública 120/min; subidas 20/h; páginas públicas de tasas 60/min; PDF de informes 30/h. Limpieza en el cron.

**Alertas de riesgo y bloqueo de pagos**
- Reglas al crear una orden: velocidad (≥3 en 1 h), fraccionamiento (≥3 en 24 h y ≥80 % del límite diario), cuenta nueva con importe alto, beneficiario recién creado con importe alto, cuenta de cobro compartida con otro cliente, cancelaciones repetidas.
- Reglas desde la auditoría: comprobante de pago duplicado (mismo hash) y documento KYC duplicado.
- Una alerta **alta** abierta o confirmada **bloquea en la BD** el paso a «pendiente de pago» y «pagada» (`RISK_HOLD`), aunque alguien intente saltarse la interfaz.
- Revisión en «Alertas de riesgo» (permiso `risk.manage`): descartar o confirmar con nota obligatoria; confirmar puede abrir una incidencia de fraude. Las alertas son inmutables salvo esa revisión, y quedan auditadas.

**Sesiones y navegación**
- MFA del personal con caducidad de 12 h: pasado ese tiempo se exige verificar de nuevo el segundo factor.
- Redirecciones solo a rutas internas (`safeInternalPath`): se cerró un bypass con `/\evil.com`; la página de login ya no refleja un `next` inseguro.
- IP del cliente leída de cabeceras del proxy de confianza (Vercel primero).

**Ya existentes y verificados de nuevo por el pentest**: CSP estricta, HSTS, `X-Frame-Options: DENY`, `nosniff`, sin `X-Powered-By`; subidas solo por servidor con validación del tipo real (firma), 10 MB máximo y nombre aleatorio; ficheros privados descargados con la sesión del usuario y sin caché; cron protegido con secreto en comparación de tiempo constante; identificadores sensibles cifrados en servidor.

## 3. Qué ataca el pentest (`tests/security/pentest.mjs`)

Crea sus propios usuarios (2 clientes y 1 miembro del personal sin MFA) y prueba:
cabeceras · rutas de administración y de cliente sin sesión · cron sin secreto o con secreto falso · lectura anónima de 11 tablas y RPC · cliente con su JWT intentando insertar órdenes, autoascenderse a personal, aprobarse el KYC, asignarse roles, leer usuarios/perfiles ajenos, alertas y auditoría, borrar auditoría y ejecutar RPC `admin_*`, `system_*`, `run_*` · inyección en filtros · IDOR de ficheros (Storage directo y por la app), path traversal, bucket no permitido, escritura directa en Storage · visor KYC y PDF de informes con sesión de cliente · subidas de ejecutable, HTML y SVG disfrazados, y de más de 10 MB · personal sin MFA (redirige a MFA y las RPC exigen AAL2) · redirecciones abiertas en `/auth/callback` y `/login` · XSS en slug público · parámetros maliciosos en la vista previa (sin trazas internas) · límite de peticiones (429).

Las pruebas de BD añaden: catálogo de permisos completo, concurrencia (transiciones simultáneas con control optimista, informe diario en paralelo, aprobación de publicación en paralelo, observaciones FX simultáneas) y las reglas de riesgo extremo a extremo.

## 4. Hallazgos corregidos en esta fase

| Hallazgo | Severidad | Corrección |
|---|---|---|
| `anon` conservaba EXECUTE sobre funciones del esquema interno `app` (no explotable vía API, pero innecesario) | Media | Revocación global + privilegios por defecto |
| Redirección abierta con `next=/\evil.com` tras login/enlace de correo | Media | `safeInternalPath` en acción de login, callback y página de login |
| Límite de intentos solo en memoria (se pierde con varios servidores) | Media | Límite en Postgres |
| Interbloqueo posible con observaciones FX simultáneas | Baja | Bloqueo `FOR NO KEY UPDATE` |

## 5. Riesgos residuales y recomendaciones antes de producción

1. **Pentest externo** por un tercero antes de mover dinero real (este es un pentest básico automatizado, no sustituye a uno profesional).
2. **WAF / protección anti-bots** en el hosting (p. ej. Firewall de Vercel) además del límite en BD.
3. **Caducidad de MFA (12 h)** se aplica en la aplicación; las RPC exigen AAL2 pero no la antigüedad. Aceptable para v1; revisar si Supabase permite exigirlo en el token.
4. **`'unsafe-inline'` en la CSP** (necesario para Next.js sin nonces). Mejora futura: CSP con nonce.
5. **Rotación de secretos** (`FIELD_ENCRYPTION_KEY`, `FIELD_HASH_KEY`, `CRON_SECRET`, `PUBLIC_VIEW_HASH_KEY`, clave de servicio) documentada en la Fase 7; la clave de cifrado de campos necesita plan de re-cifrado.
6. **AML real**: las reglas de riesgo son heurísticas internas; en producción hacen falta screening de sanciones/PEP del proveedor KYC y los procedimientos de la entidad de pagos autorizada.
7. **Copias de seguridad y restauración** probadas (Fase 7).
8. Las alertas de las pruebas E2E aparecen en el entorno DEMO porque reutilizan la misma cuenta bancaria: es el comportamiento esperado.

## 6. Cómo repetir

```bash
pnpm test                      # unidad + BD
pnpm build && pnpm start       # en otra terminal
pnpm pentest                   # 75 comprobaciones
pnpm audit
```
