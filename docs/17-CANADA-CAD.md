# Canadá: envíos en dólares canadienses (CAD)

## Qué se añadió
- `CAD` como moneda de envío (`source_currency`) y de cuenta (`currency_code`): corredores **CAD → VES** y **CAD → USDT**.
- Plan contable propio en CAD (mismas cuentas que USD: 1000, 1900, 2000, 2020, 3000, 4000, 4010, 5000, 5010, 5020).
- Comisiones, tasas comerciales, límites, tesorería, conciliación, informe diario y panel funcionan igual que EUR y USD.
- Referencia `ref_cad_manual`: el BCV no publica CAD; se carga a mano (cruce BCV USD/VES × CAD/USD del Banco de Canadá) hasta tener una fuente verificada.
- Canadá como país de residencia y emisor de documento. Envío exprés: CAD cuenta 1:1 con EUR (criterio estricto).
- Datos de pago canadienses en las instrucciones: número de institución, de tránsito y de cuenta.

## Moneda automática
Al abrir la web se preselecciona la moneda del país desde el que se envía:
1. la que el visitante eligió antes (cookie `ar_send_currency`, 1 año);
2. el país de la conexión (`x-vercel-ip-country`, que añade Vercel; no se guarda la IP): CA → CAD, US → USD, Europa → EUR;
3. si no se sabe, la región del idioma del navegador (en-CA / fr-CA → CAD).
En el área del cliente manda su país de residencia. Siempre se puede cambiar.

## Base de datos
Migraciones `20261217000100_cad_enum` (valores del enum, van solos) y `20261217000200_cad`.
En la demo remota: `sql/CANADA-PASO-1.sql` y luego `sql/CANADA-PASO-2.sql` (crea además la cuenta de cobro CAD de demo, la comisión CAD y la tasa CAD 325 en **borrador**: hay que activarla en Tasas APRADA).

## Pendiente legal
Operar desde Canadá exige registro como Money Services Business en **FINTRAC** (y, en Quebec, licencia de la AMF), además de las obligaciones de PCMLTFA. No operar con clientes en Canadá sin ese registro.
