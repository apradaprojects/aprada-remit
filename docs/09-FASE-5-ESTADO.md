# APRADA REMIT — Estado de la Fase 5 (Motor cambiario)

Fecha: 2026-12-11 · Entorno DEMO. Ninguna tasa se activa sola: el motor registra referencias, avisa y propone; activar sigue siendo una decisión manual con permiso y MFA.

## Verificación de fuentes (diciembre de 2026)

| Fuente | Resultado | Modo |
|---|---|---|
| **BCE EUR/USD** (nueva) | API oficial y documentada (`data-api.ecb.europa.eu`, serie `EXR D.USD.EUR.SP00.A`), sin clave, datos de reutilización libre citando la fuente | **Automática** cada 60 min |
| BCV USD / EUR | Sin API oficial. No se raspa su web | Manual |
| Binance, OKX, BingX, MEXC P2P | Sin API pública documentada para anuncios P2P | Manual |
| Bybit, Bitget P2P | API P2P solo para anunciantes con clave propia | Manual hasta que haya credencial |
| Yadio | API anunciada sin términos de uso publicados | Manual hasta confirmar términos |
| DolarParalelo | Sin API pública | Manual |

Una fuente solo se consulta automáticamente si cumple tres condiciones: tiene adaptador verificado en el código, un administrador ha marcado «términos verificados» y está habilitada. En este contenedor de desarrollo la red hacia el BCE está bloqueada, así que el adaptador se probó con respuestas simuladas. El programador registra el fallo real («Sin conexión con el BCE») y no pone ningún otro valor en su lugar. En producción, con salida a Internet, empezará a traer datos solo.

## Terminado

### Base de datos (migración `20261213000100_phase5_fx_engine.sql`)

- **Observaciones**:
  - Cada dato, manual o automático, se guarda una sola vez y no se puede modificar.
  - Un disparador consolida el **histórico diario** (apertura, cierre, mínimo, máximo y media por día de Madrid) y actualiza el estado de la fuente.
  - Si la consulta falla, se registra el error de esa fuente y su último dato válido sigue siendo el suyo.
- **Carga manual** (`admin_record_fx_observation`, permiso `fx.manage` + MFA):
  - Queda registrado quién cargó el dato y su fecha y hora.
  - Un salto de más del 20 % respecto al dato anterior exige confirmación expresa.
  - Cargar a mano una fuente automática exige una nota justificativa.
  - Todo queda auditado.
- **Consultas automáticas** (funciones solo de servidor):
  - `system_fx_due_sources` indica qué fuentes toca consultar.
  - `system_record_fx_fetch` guarda el resultado. Si la misma publicación de la fuente llega dos veces, no se duplica. Un valor anómalo se guarda como error pendiente de revisión, no como dato.
- **Configuración de fuentes** (`admin_update_fx_source`): habilitar, términos verificados, intervalos y fiabilidad. Cada cambio queda auditado.
- **Informe diario** (`app.build_daily_fx_report`), un informe por fecha de Madrid. Contiene:
  - Último dato de cada fuente, su antigüedad, la variación en 24 h y el rango de 7 días.
  - La brecha entre las referencias en dólares.
  - Las tasas APRADA activas.
  - La actividad del día anterior: órdenes, volumen, comisiones y margen.
  - La liquidez en VES.
  - Las alertas.
- **Tasa propuesta**: referencia configurable × (1 − margen), con tres escenarios y la diferencia frente a la tasa activa. Si la referencia está desactualizada **no se propone tasa** y se genera una alerta.
- **Reglas del informe**:
  - Una vez enviado, no se regenera.
  - Los informes no se borran.
  - El programador lo genera a las 08:00 de Madrid con cambio de horario incluido, y lo reintenta cada 15 minutos si falla.
- **Public Rate Sharing**:
  - `admin_create_publication` construye el contenido en la base de datos con los datos vigentes, así que no se pueden teclear valores.
  - Solo admite indicadores con dato actual y tasas APRADA activas. Los campos permitidos están en una lista blanca: nunca márgenes ni datos de clientes.
  - Ciclo de vida: borrador → aprobada → publicada → desactivada (con motivo) o caducada (1 a 72 h).
  - Doble control opcional: con `publication_four_eyes`, quien aprueba debe ser otra persona.
  - La lectura pública (`system_view_publication`) solo devuelve publicaciones activas y vigentes. Cuenta una visita por visitante y hora, con la IP resumida (HMAC) y nunca en claro.
- **Corrección de un fallo de la Fase 1**: la protección del contenido de las publicaciones aprobadas no se aplicaba (`old is not null` es falso si alguna columna es nula). Se corrigió y se añadió una prueba. Además, una publicación desactivada o caducada ya no se puede reactivar ni borrar.

### Servidor
- **Adaptador BCE** (`src/modules/fx/adapters/ecb.ts`): lee las columnas del CSV por nombre y valida la fecha y el valor. Un error HTTP o de red se trata como error de la fuente.
- **Programador** (`/api/cron/maintenance`, protegido con `CRON_SECRET`, cada minuto): consulta las fuentes automáticas que tocan, marca los datos antiguos, caduca las publicaciones y genera el informe diario.
- **PDF** (`pdf-lib`, en servidor): se compone a partir del mismo resumen que se ve en pantalla y se guarda en el bucket privado `fx-reports`. Se descarga por `/api/admin/reports/[id]/pdf`, que comprueba la sesión, el permiso y MFA.
- **Correo**:
  - En producción, con Brevo (API v3 `smtp/email`, verificada en su documentación).
  - En local, con Mailpit.
  - Sin proveedor configurado, el informe se genera igual y queda anotado como «envío pendiente», sin reintentos inútiles.

### Interfaz
- **FX CONTROL**:
  - Las 11 fuentes, cada una con su método, último valor, variación, fecha del dato, antigüedad, estado y error.
  - Formulario de carga manual con confirmación cuando hay un salto.
  - Ficha de cada fuente con gráfico de cierre y rango de 90 días, registro de observaciones con su autor y configuración.
- **Informe diario**:
  - Destinatarios y referencia y margen de la propuesta por moneda.
  - Botón «Generar informe de hoy» y lista histórica.
  - Ficha con alertas, propuestas, fuentes, brecha, actividad y liquidez.
  - Descarga del PDF, envío por correo y regeneración (solo si no se ha enviado).
- **Publicaciones**: preparar borrador, aprobar, publicar, desactivar con motivo, copiar enlace, compartir por WhatsApp y contador de visitas.
- **Página pública** `/tasas/[slug]`:
  - Tasas APRADA e indicadores, cada uno con su fuente y hora.
  - Aviso de que la información es orientativa.
  - No indexable en buscadores.
  - Devuelve 404 si la publicación está desactivada o ha caducado.

## Pruebas ejecutadas
- `pnpm test`: **104/104**.
  - 12 nuevas de base de datos: cargas y saltos, permisos y MFA, inmutabilidad, consultas automáticas sin sustitución, deduplicación y valores anómalos, funciones de sistema vetadas al personal, informe y propuesta, referencia antigua, regeneración bloqueada tras el envío, programador, publicaciones, doble control, caducidad y aislamiento de clientes.
  - 3 nuevas unitarias del adaptador BCE.
  - Las pruebas de la Fase 4 ahora comprueban diferencias de saldo, así que funcionan aunque la base de datos ya tenga datos del E2E.
- E2E en Chrome real: Fase 5 **28/28**, Fase 4 **21/21**, Fase 3 **36/36** y Fase 1 **26/26**. El recorrido de la Fase 5 incluye la descarga del PDF y la llegada del correo con el adjunto a Mailpit.
- `pnpm typecheck`, `pnpm lint` y `pnpm build`: sin errores.

## Necesidades externas (no se inventan)
- **Correo real**: clave de Brevo (`BREVO_API_KEY`) y un remitente verificado (`REPORT_EMAIL_FROM`) en el gestor de secretos del hosting.
- **Bybit o Bitget P2P**: solo si APRADA abre una cuenta de anunciante y genera su clave. Se añadiría un adaptador para cada una.
- **Yadio**: confirmación escrita de sus términos de uso antes de automatizarlo.
- **BCV**: sigue siendo carga manual mientras no publique una API oficial.

## Pendiente / limitaciones
- La página pública y las pantallas nuevas están solo en español. La traducción al inglés sigue pendiente.
- El informe usa la hora de Madrid. Si se quisiera otro horario para Venezuela, se cambia el ajuste `report_schedule`.
