-- SOLO DEMO / LOCAL. Nunca aplicar en producción: crea cuentas bancarias ficticias con saldo inventado.

-- Cuentas de cobro de DEMOSTRACIÓN (no son cuentas reales: no transferir).
-- En producción las configura Finanzas desde Tesorería con los datos reales validados.
insert into public.bank_accounts (name, bank_name, country, currency, purpose, holder_name, account_masked,
                                  show_in_payment_instructions, public_payment_details)
select * from (values
  ('Cobro EUR (DEMO)', 'Banco de demostración', 'ES', 'EUR'::public.currency_code, 'collection', 'APRADA PROJECTS LLC (DEMO)', 'ES00 •••• 0000', true,
   '{"iban": "ES00 0000 0000 0000 0000 0000", "bic": "DEMOESXXXXX", "notice": "Cuenta de demostración: no realices transferencias reales."}'::jsonb),
  ('Cobro USD (DEMO)', 'Demo Bank', 'US', 'USD'::public.currency_code, 'collection', 'APRADA PROJECTS LLC (DEMO)', '•••• 0000', true,
   '{"account_number": "000000000 (DEMO)", "routing_number": "000000000 (DEMO)", "notice": "Cuenta de demostración: no realices transferencias reales."}'::jsonb),
  ('Cobro CAD (DEMO)', 'Demo Bank Canada', 'CA', 'CAD'::public.currency_code, 'collection', 'APRADA PROJECTS LLC (DEMO)', '•••• 0000', true,
   '{"institution_number": "000 (DEMO)", "transit_number": "00000 (DEMO)", "account_number": "0000000 (DEMO)", "notice": "Cuenta de demostración: no realices transferencias reales."}'::jsonb)
) as v(name, bank_name, country, currency, purpose, holder_name, account_masked, show, details)
where not exists (select 1 from public.bank_accounts b where b.name = v.name);

-- Cuenta de pagos en VES de DEMOSTRACIÓN con saldo inicial ficticio (para aprobar pagos en la demo).
-- El saldo inicial genera su asiento de apertura (D 1010.VES / H 3000.VES).
insert into public.bank_accounts (name, bank_name, country, currency, purpose, holder_name, account_masked, opening_balance)
select 'Pagos VES (DEMO)', 'Banco de Venezuela (DEMO)', 'VE', 'VES', 'payout', 'APRADA (DEMO)', '0102 •••• 0000', 5000000
where not exists (select 1 from public.bank_accounts where name = 'Pagos VES (DEMO)');
select app.post_opening_balance(id) from public.bank_accounts where name = 'Pagos VES (DEMO)';
