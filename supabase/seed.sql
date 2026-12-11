-- =============================================================================
-- APRADA REMIT · Datos de referencia (sin datos personales ni credenciales)
-- =============================================================================

-- Ajustes de plataforma
insert into public.platform_settings (key, value, description) values
  ('environment', '"demo"', 'Entorno DEMO: no se mueve dinero real'),
  ('quote_validity_seconds', '600', 'Validez de una cotización (10 minutos)'),
  ('payment_window_minutes', '120', 'Plazo para pagar una orden antes de pasar a payment_expired'),
  ('report_schedule', '{"local_time": "08:00", "timezone": "Europe/Madrid"}', 'Informe diario de divisas'),
  ('upload_limits', '{"max_bytes": 10485760, "mime": ["image/jpeg","image/png","image/webp","application/pdf"]}', 'Comprobantes'),
  ('supported_corridors', '["EUR-VES", "USD-VES"]', 'Corredores activos')
on conflict (key) do nothing;

-- Roles
insert into public.admin_roles (code, name, description) values
  ('super_admin',      'Superadministrador',         'Propietario de APRADA. Permisos completos.'),
  ('operations_admin', 'Administrador de operaciones', 'Gestiona órdenes, comprobantes, pagos e incidencias.'),
  ('finance_admin',    'Administrador financiero',   'Tasas, comisiones, tesorería, contabilidad e informes.'),
  ('auditor',          'Auditor (solo lectura)',     'Consulta todo, incluido el registro de auditoría. No modifica nada.')
on conflict (code) do nothing;

-- Permisos
insert into public.admin_permissions (code, module, description) values
  ('dashboard.read',            'dashboard',     'Ver el panel general'),
  ('orders.read',               'orders',        'Ver operaciones'),
  ('orders.manage',             'orders',        'Confirmar fondos, cambiar estados, abrir incidencias'),
  ('orders.approve_payout',     'orders',        'Aprobar y registrar pagos en Venezuela'),
  ('clients.read',              'clients',       'Ver clientes'),
  ('clients.manage',            'clients',       'Suspender o reactivar clientes'),
  ('kyc.review',                'kyc',           'Revisar verificaciones de identidad'),
  ('beneficiaries.read',        'beneficiaries', 'Ver beneficiarios'),
  ('beneficiaries.manage',      'beneficiaries', 'Verificar cuentas de beneficiarios'),
  ('fx.read',                   'fx',            'Ver FX CONTROL'),
  ('fx.manage',                 'fx',            'Cargar observaciones y configurar fuentes'),
  ('rates.read',                'rates',         'Ver tasas comerciales y comisiones'),
  ('rates.manage',              'rates',         'Crear tasas y comisiones'),
  ('rates.activate',            'rates',         'Activar, programar y desactivar tasas comerciales'),
  ('treasury.read',             'treasury',      'Ver tesorería y liquidez'),
  ('treasury.manage',           'treasury',      'Registrar movimientos y cuentas'),
  ('treasury.override_negative','treasury',      'Autorizar saldo negativo (excepcional)'),
  ('ledger.read',               'ledger',        'Ver contabilidad y rentabilidad'),
  ('ledger.adjust',             'ledger',        'Registrar asientos de corrección'),
  ('reports.read',              'reports',       'Ver informes diarios'),
  ('reports.manage',            'reports',       'Regenerar y enviar informes'),
  ('publications.read',         'publications',  'Ver publicaciones de tasas'),
  ('publications.manage',       'publications',  'Preparar publicaciones'),
  ('publications.approve',      'publications',  'Aprobar y desactivar publicaciones'),
  ('incidents.read',            'incidents',     'Ver incidencias'),
  ('incidents.manage',          'incidents',     'Gestionar incidencias'),
  ('risk.read',                 'risk',          'Ver alertas de riesgo y fraude'),
  ('risk.manage',               'risk',          'Revisar alertas de riesgo (descartar o confirmar)'),
  ('audit.read',                'audit',         'Ver el registro de auditoría'),
  ('staff.read',                'staff',         'Ver el personal y sus roles'),
  ('staff.manage',              'staff',         'Asignar y revocar roles'),
  ('settings.manage',           'settings',      'Modificar ajustes de la plataforma')
on conflict (code) do nothing;

-- Matriz rol → permisos
insert into public.admin_role_permissions (role_id, permission_id)
select r.id, p.id
from public.admin_roles r
join public.admin_permissions p on (
  r.code = 'super_admin'
  or (r.code = 'auditor' and (p.code like '%.read'))
  or (r.code = 'operations_admin' and p.code in (
        'dashboard.read', 'orders.read', 'orders.manage', 'orders.approve_payout', 'clients.read',
        'kyc.review', 'beneficiaries.read', 'beneficiaries.manage', 'fx.read', 'rates.read',
        'treasury.read', 'incidents.read', 'incidents.manage', 'publications.read', 'reports.read',
        'risk.read', 'risk.manage'))
  or (r.code = 'finance_admin' and p.code in (
        'dashboard.read', 'orders.read', 'clients.read', 'fx.read', 'fx.manage', 'rates.read',
        'rates.manage', 'rates.activate', 'treasury.read', 'treasury.manage', 'ledger.read',
        'ledger.adjust', 'reports.read', 'reports.manage', 'publications.read',
        'publications.manage', 'publications.approve', 'incidents.read', 'risk.read'))
)
on conflict do nothing;

-- Fuentes cambiarias (todas en modo manual hasta verificar API y términos en la Fase 5)
insert into public.exchange_sources
  (code, name, kind, base_currency, fetch_method, adapter_key, status, reliability_score, stale_after_minutes, display_order, notes)
values
  ('bcv_usd',        'BCV USD',              'official',   'USD',  'manual', 'bcv',          'manual', 0.95, 1800, 1,  'Sin API oficial verificada. Carga manual desde bcv.org.ve.'),
  ('bcv_eur',        'BCV EUR',              'official',   'EUR',  'manual', 'bcv',          'manual', 0.95, 1800, 2,  'Sin API oficial verificada. Carga manual desde bcv.org.ve.'),
  ('binance_p2p',    'Binance P2P USDT/VES', 'p2p',        'USDT', 'manual', 'binance_p2p',  'manual', 0.80, 120,  3,  'Sin API pública documentada para anuncios P2P. No se hace scraping.'),
  ('bybit_p2p',      'Bybit P2P USDT/VES',   'p2p',        'USDT', 'manual', 'bybit_p2p',    'manual', 0.75, 120,  4,  'P2P Open API para anunciantes: requiere cuenta y clave del titular.'),
  ('okx_p2p',        'OKX P2P USDT/VES',     'p2p',        'USDT', 'manual', 'okx_p2p',      'manual', 0.70, 120,  5,  'Pendiente de verificar API.'),
  ('bingx_p2p',      'BingX P2P USDT/VES',   'p2p',        'USDT', 'manual', 'bingx_p2p',    'manual', 0.60, 120,  6,  'Pendiente de verificar API.'),
  ('bitget_p2p',     'Bitget P2P USDT/VES',  'p2p',        'USDT', 'manual', 'bitget_p2p',   'manual', 0.65, 120,  7,  'API P2P para comerciantes documentada: requiere clave.'),
  ('mexc_p2p',       'MEXC P2P USDT/VES',    'p2p',        'USDT', 'manual', 'mexc_p2p',     'manual', 0.60, 120,  8,  'Pendiente de verificar API.'),
  ('yadio',          'Yadio',                'aggregator', 'USD',  'manual', 'yadio',        'manual', 0.75, 240,  9,  'API pública anunciada: verificar términos y límites antes de automatizar.'),
  ('dolarparalelo',  'DolarParalelo',        'aggregator', 'USD',  'manual', 'dolarparalelo','manual', 0.50, 1440, 10, 'Sin API pública conocida. Solo carga manual.')
on conflict (code) do nothing;

-- Bancos venezolanos (códigos de 4 dígitos). Revisar contra el listado oficial antes de producción.
insert into public.ve_banks (code, name) values
  ('0102', 'Banco de Venezuela'),
  ('0104', 'Venezolano de Crédito'),
  ('0105', 'Mercantil'),
  ('0108', 'BBVA Provincial'),
  ('0114', 'Bancaribe'),
  ('0115', 'Banco Exterior'),
  ('0128', 'Banco Caroní'),
  ('0134', 'Banesco'),
  ('0137', 'Sofitasa'),
  ('0138', 'Banco Plaza'),
  ('0151', 'BFC Banco Fondo Común'),
  ('0156', '100% Banco'),
  ('0163', 'Banco del Tesoro'),
  ('0166', 'Banco Agrícola de Venezuela'),
  ('0168', 'Bancrecer'),
  ('0169', 'R4 Banco Microfinanciero'),
  ('0171', 'Banco Activo'),
  ('0172', 'Bancamiga'),
  ('0174', 'Banplus'),
  ('0175', 'Banco Digital de los Trabajadores'),
  ('0177', 'Banfanb'),
  ('0191', 'Banco Nacional de Crédito (BNC)')
on conflict (code) do nothing;

-- Plan de cuentas operativo (partida doble, por moneda)
insert into public.ledger_accounts (code, name, type, currency, description) values
  ('1000.EUR', 'Bancos EUR',                     'asset',     'EUR', 'Saldos en cuentas de cobro EUR'),
  ('1000.USD', 'Bancos USD',                     'asset',     'USD', 'Saldos en cuentas de cobro USD'),
  ('1010.VES', 'Bancos VES',                     'asset',     'VES', 'Liquidez en Venezuela'),
  ('2000.EUR', 'Fondos de clientes pendientes',  'liability', 'EUR', 'Dinero recibido pendiente de entregar'),
  ('2000.USD', 'Fondos de clientes pendientes',  'liability', 'USD', 'Dinero recibido pendiente de entregar'),
  ('2010.VES', 'Pagos comprometidos a beneficiarios', 'liability', 'VES', 'Bolívares comprometidos'),
  ('2020.EUR', 'Reembolsos pendientes',          'liability', 'EUR', null),
  ('2020.USD', 'Reembolsos pendientes',          'liability', 'USD', null),
  ('3000.EUR', 'Capital / saldos iniciales',     'equity',    'EUR', null),
  ('3000.USD', 'Capital / saldos iniciales',     'equity',    'USD', null),
  ('3000.VES', 'Capital / saldos iniciales',     'equity',    'VES', null),
  ('4000.EUR', 'Ingresos por comisión',          'income',    'EUR', null),
  ('4000.USD', 'Ingresos por comisión',          'income',    'USD', null),
  ('4010.EUR', 'Margen cambiario',               'income',    'EUR', null),
  ('4010.USD', 'Margen cambiario',               'income',    'USD', null),
  ('5000.EUR', 'Costes bancarios',               'expense',   'EUR', null),
  ('5000.USD', 'Costes bancarios',               'expense',   'USD', null),
  ('5000.VES', 'Costes bancarios',               'expense',   'VES', null),
  ('5010.EUR', 'Costes de liquidez',             'expense',   'EUR', null),
  ('5010.USD', 'Costes de liquidez',             'expense',   'USD', null),
  ('5020.EUR', 'Costes operativos asignados',    'expense',   'EUR', null),
  ('5020.USD', 'Costes operativos asignados',    'expense',   'USD', null)
on conflict (code) do nothing;

-- Cuentas de cobro de DEMOSTRACIÓN (no son cuentas reales: no transferir).
-- En producción las configura Finanzas desde Tesorería con los datos reales validados.
insert into public.bank_accounts (name, bank_name, country, currency, purpose, holder_name, account_masked,
                                  show_in_payment_instructions, public_payment_details)
select * from (values
  ('Cobro EUR (DEMO)', 'Banco de demostración', 'ES', 'EUR'::public.currency_code, 'collection', 'APRADA PROJECTS LLC (DEMO)', 'ES00 •••• 0000', true,
   '{"iban": "ES00 0000 0000 0000 0000 0000", "bic": "DEMOESXXXXX", "notice": "Cuenta de demostración: no realices transferencias reales."}'::jsonb),
  ('Cobro USD (DEMO)', 'Demo Bank', 'US', 'USD'::public.currency_code, 'collection', 'APRADA PROJECTS LLC (DEMO)', '•••• 0000', true,
   '{"account_number": "000000000 (DEMO)", "routing_number": "000000000 (DEMO)", "notice": "Cuenta de demostración: no realices transferencias reales."}'::jsonb)
) as v(name, bank_name, country, currency, purpose, holder_name, account_masked, show, details)
where not exists (select 1 from public.bank_accounts b where b.name = v.name);

-- Cuenta de pagos en VES de DEMOSTRACIÓN con saldo inicial ficticio (para aprobar pagos en la demo).
-- El saldo inicial genera su asiento de apertura (D 1010.VES / H 3000.VES).
insert into public.bank_accounts (name, bank_name, country, currency, purpose, holder_name, account_masked, opening_balance)
select 'Pagos VES (DEMO)', 'Banco de Venezuela (DEMO)', 'VE', 'VES', 'payout', 'APRADA (DEMO)', '0102 •••• 0000', 5000000
where not exists (select 1 from public.bank_accounts where name = 'Pagos VES (DEMO)');
select app.post_opening_balance(id) from public.bank_accounts where name = 'Pagos VES (DEMO)';
