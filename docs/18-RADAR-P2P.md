# Radar P2P

Módulo de Back Office (`/admin/radar`) para observar anuncios P2P y decidir tasas YUYO.
No es un exchange, no ejecuta operaciones y **nunca publica ni activa una tasa**.

## Arquitectura

| Pieza | Archivo |
|---|---|
| Contrato normalizado (`P2PProvider`, `P2PAd`) | `src/modules/radar/types.ts` |
| BinanceProvider y registro | `src/modules/radar/providers/` |
| MarketDataService (calidad y estadísticas) | `src/modules/radar/market-data.ts` |
| RateCalculationEngine | `src/modules/radar/engine.ts` |
| RateHistoryService (periodos) | `src/modules/radar/range.ts` + funciones `admin_radar_*history` |
| MarketAlertService | `src/modules/radar/alerts.ts` |
| Orquestación | `src/modules/radar/runner.ts` (cron `/api/cron/maintenance` y «Actualizar ahora») |
| Base de datos | `supabase/migrations/20261219000100_radar_p2p.sql` |

Bybit y OKX **no están integrados**. Para añadirlos: implementar `P2PProvider`, registrarlo y
ampliar el `CHECK` de `radar_markets.platform`. Antes hay que verificar su API y sus términos.

## Fuente de datos

`GET https://www.binance.com/bapi/c2c/v1/public/c2c/agent/ad-list` (`fiat`, `asset`, `tradeType`,
`limit`, `tradeMethodIdentifiers`). Sin clave ni cuenta. Publicada por Binance en
<https://github.com/binance/binance-skills-hub/blob/main/skills/binance/p2p/SKILL.md>.

Verificado el 13-12-2026 con respuestas reales para USDT/VES (compra y venta), EUR y CAD (compra).
La consulta se hizo desde un servicio externo, **no desde el servidor de YUYO**.

`tradeType=BUY`: el usuario compra USDT (mejor = más barato). `SELL`: el usuario vende (mejor = más alto).

### Limitaciones
- Está publicada para agentes de IA; no figura en la referencia REST de developers.binance.com. Sin SLA.
- Máximo 20 anuncios por lado y un método de pago por consulta. Las cifras describen esa muestra.
- Binance no publica límites de uso: consultas en serie, cada 15 minutos.
- La reputación es la que informa Binance. No garantiza nada sobre una operación.
- **Unión Europea:** desde el 1-7-2026 Binance restringe sus servicios a residentes de la UE (sin licencia MiCA).
  Aprada Projects LLC, estadounidense, tampoco puede operar en binance.com. El radar solo lee datos
  públicos; no usa VPN, proxy ni cuentas. Los términos de uso de los datos deben revisarse con un
  abogado antes de producción.
- Si Binance rechaza al servidor, se registra el error y salta una alerta. Alternativa prevista, no
  implementada: un proveedor sobre la API pública de CriptoYa (<https://criptoya.com/api>).

## Cálculo

| Regla | Referencia | Precio | Redondeo «a favor» |
|---|---|---|---|
| YUYO vende USDT | precio USDT | ref × (1 + m) + fijo + ajuste | al alza |
| YUYO compra USDT | precio USDT | ref × (1 − m) − fijo + ajuste | a la baja |
| Remesa EUR/USD/CAD → VES | venta USDT/VES ÷ compra USDT/divisa | ref × (1 − m) − fijo + ajuste | a la baja |

Referencia: mediana, promedio o mejor de los N anuncios que cumplen los criterios. Los límites
recortan el precio; si queda peor que el mercado se muestra una advertencia de pérdida.

La remesa **no incluye** comisiones de Binance, coste bancario ni deslizamiento: el margen debe cubrirlos.

| Modo | Qué hace |
|---|---|
| Automática | Mantiene una propuesta vigente actualizada |
| Semiautomática | Deja la propuesta pendiente de aprobar o rechazar |
| Manual | Propone el precio escrito por el administrador |

Aprobar una propuesta de remesa llama a `admin_create_rate` y crea un **borrador**. Se activa en
Tasas YUYO con `rates.activate`, con las mismas comprobaciones de siempre. No se aprueba una
propuesta con datos antiguos.

## Permisos y auditoría

| Acción | Permiso | Roles |
|---|---|---|
| Ver | `radar.read` | super, operaciones, finanzas, auditor |
| Mercados, umbrales, actualizar, alertas | `radar.manage` | super, finanzas |
| Reglas | `radar.manage` + `rates.manage` | super, finanzas |
| Aprobar o rechazar | `rates.manage` | super, finanzas |

Todo exige MFA. Quedan en auditoría los cambios de configuración (con antes y después), las
actualizaciones manuales y las decisiones. Los anuncios (con apodo del anunciante) se borran a los
7 días; los agregados se conservan.

## Alertas
Variación brusca, diferencia entre anuncios, sin anuncios, fallo de conexión, dato antiguo y tasa
activa alejada de la propuesta (crítica si supera la referencia de mercado). Son avisos en el panel:
no se envían por correo.

## Variables de entorno
Ninguna nueva. Usa las existentes (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SECRET_KEY`, `CRON_SECRET`).

## Instalación y despliegue
1. Aplicar `20261219000100_radar_p2p.sql` (**antes** de publicar el código). En una base nueva:
   migraciones y después `supabase/seeds`.
2. Desplegar. El cron de `vercel.json` ya actualiza el radar cada 15 minutos.
3. Entrar en Radar P2P → «Actualizar ahora». Si aparece un fallo de conexión, el servidor no llega a Binance.
4. En «Configurar», crear las reglas. No vienen reglas ni márgenes predefinidos.

## Informe de pruebas (13-12-2026, entorno local)
- Tipos, lint del módulo y compilación: correctos.
- Unitarias: motor, Binance (errores, respuestas incompletas), calidad, alertas, periodos.
- Base de datos (PostgreSQL 16 con un sustituto mínimo de Supabase Auth/Storage): permisos,
  MFA, borrador sin activar, datos antiguos, auditoría, historial, alertas y la batería anterior.
- Recorrido en navegador con PostgREST y datos de muestra: panel, filtros, periodos, aprobación,
  configuración y ancho móvil. Con Binance inaccesible, el cron registra errores y alertas.
- **Sin probar:** Supabase real, las E2E anteriores (`tests/e2e`) y la llegada del servidor
  desplegado a Binance.
