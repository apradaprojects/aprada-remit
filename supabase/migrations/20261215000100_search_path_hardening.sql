-- Auditoría de seguridad (20 puntos): fija el search_path de las funciones que no lo tenían
-- (aviso "Function Search Path Mutable" de Supabase). Ninguna es SECURITY DEFINER, pero así
-- una sesión no puede alterar qué objetos resuelven.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app') and p.prokind = 'f' and p.proconfig is null
  loop
    execute format('alter function %s set search_path = pg_catalog, public, app, extensions', r.fn);
  end loop;
end $$;
