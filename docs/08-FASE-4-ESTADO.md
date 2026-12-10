# APRADA REMIT — Estado de la Fase 4 (Back Office financiero)

Fecha: 2026-12-10 · Entorno DEMO: los movimientos de tesorería son registros, no órdenes bancarias. La cuenta «Pagos VES (DEMO)» tiene un saldo inicial ficticio de 5.000.000 VES para poder aprobar pagos en la demo.

## Terminado

### Base de datos (migración `20261212000100_phase4_backoffice.sql`)

**Contabilidad automática por orden.** Un único disparador (`app.order_financials`) aplica los efectos financieros de cada cambio de estado, venga de donde venga:

| Momento | Tesorería | Asiento (partida doble, cuadrado por moneda) |
|---|---|---|
| Fondos confirmados | Entrada en la cuenta de cobro de las instrucciones | D 1000 Bancos / H 2000 Fondos de clientes |
| Pago aprobado | **Reserva de VES** en la cuenta de pagos con más disponible; si no hay liquidez suficiente, no se puede aprobar | — |
| Pago en Venezuela registrado | Salida de VES que **consume la reserva** (no se descuenta dos veces) | D 2000 / H 4000 Comisión / H 4010 Margen cambiario / H 1900 Posición · D 1900.VES / H 1010.VES. Registro en `commissions` |
| Reembolso pendiente / cancelación / vuelta atrás | Libera la reserva | — |
| Reembolsada | Salida desde la cuenta donde entraron los fondos | D 2000 / H 1000 |

- Margen cambiario = importe convertido − VES entregados ÷ tasa de referencia de la cotización (0 si la tasa se fijó sin referencia).
- No se puede cancelar una orden con fondos recibidos sin devolver: hay que reembolsarla.
- Nueva cuenta contable 1900 «Posición cambiaria» por moneda, que enlaza los dos lados de cada conversión.

**Tesorería manual** (`treasury.manage` + MFA): alta de cuentas con asiento de apertura, activar/desactivar (no si tiene VES reservados), gasto bancario (opcionalmente imputado a una operación), ajustes (además `ledger.adjust`), **compra de liquidez** EUR/USD → VES con tasa implícita, traspasos entre cuentas de la misma moneda y **retrocesión** de gastos y ajustes (una sola vez, con motivo). Nunca se borra ni modifica un movimiento. El saldo negativo solo se admite con la autorización especial `treasury.override_negative` y un motivo.

**Conciliación**: `admin_record_reconciliation` compara el saldo del extracto con el saldo calculado al cierre del día (hora de Madrid), guarda el resultado «cuadra / diferencia» de forma inmutable y lo audita. `admin_ledger_check` verifica que el saldo de tesorería es igual al saldo contable de bancos en EUR, USD y VES.

**Vistas**: `ledger_account_balances` (sumas y saldos), `order_profitability` (comisión + margen − gastos bancarios imputados).

**Incidencias**: `admin_open_incident`, `admin_update_incident`, con historial inmutable `incident_events`. Una incidencia resuelta exige explicar la solución; solo se cierra si está resuelta; cerrada es definitiva.

**Panel**: `admin_dashboard_series(day|week|month, n)` con operaciones, volumen, comisión y margen por periodo (hora de Madrid).

### Interfaz (Back Office)
- **Panel**: selector Días / Semanas / Meses; gráficos de ingresos EUR y USD (comisión + margen) y de operaciones; liquidez VES disponible y reservada.
- **Tesorería**: disponible por moneda, cuentas con saldo, reservado y disponible, VES reservados por operación, movimientos filtrables con retrocesión, formularios de compra de liquidez, gasto o ajuste, traspaso, conciliación y alta de cuenta, e historial de conciliaciones.
- **Contabilidad**: aviso de cuadre tesorería ↔ libro mayor, resultado por moneda, balance de sumas y saldos, rentabilidad por operación y diario de asientos.
- **Incidencias**: lista con filtros, alta (también desde la ficha de una operación), ficha con historial, asignación y cambio de estado.
- **Ficha de operación**: reserva VES, movimientos, resultado de la operación e incidencias vinculadas.

## Pruebas ejecutadas
- `pnpm test`: **89/89**. Hay 8 nuevas de la Fase 4: ciclo contable completo con el cuadre forzado al momento, falta de liquidez, reembolso con liberación de la reserva, tesorería manual con saldo negativo, autorización y retrocesión, conciliación, rentabilidad, incidencias y permisos.
- E2E en Chrome real: Fase 4 **21/21**, Fase 3 **36/36** y Fase 2 **41/41**.
- `pnpm typecheck`, `pnpm lint` y `pnpm build`: sin errores.

Nota: al ejecutar todas las E2E seguidas se alcanza el límite local de Supabase Auth (30 inicios de sesión cada 5 minutos por IP). Es un control de seguridad esperado. Hay que espaciar las ejecuciones.

## Pendiente / limitaciones
- Sin conexión bancaria automática: los movimientos y extractos se registran a mano. Cuando haya un banco o proveedor autorizado, se puede añadir un adaptador de importación.
- El margen se reconoce en la moneda de origen. Para revalorizar los saldos en VES hace falta un criterio contable que valide un asesor.
- Informe diario y FX CONTROL: Fase 5.
- Traducción al inglés de las pantallas de las Fases 2 a 4.
