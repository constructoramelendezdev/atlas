-- =============================================================================
-- 04 · Sin permisos para visitantes anónimos (punto 2.9)
-- El rol «anon» (quien no ha iniciado sesión) no puede usar el esquema pm, pero
-- 17 funciones aún le conceden EXECUTE por defecto. Se quitan, también para las
-- funciones que se creen en el futuro. Las de autenticación siguen intactas.
-- =============================================================================
revoke execute on all functions in schema pm from anon, public;
alter default privileges in schema pm revoke execute on functions from anon, public;
grant execute on all functions in schema pm to authenticated, service_role;

-- Verificación: debe dar 0
select count(*) as funciones_pm_para_anon
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'pm' and has_function_privilege('anon', p.oid, 'execute');
