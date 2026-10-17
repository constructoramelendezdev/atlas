-- =============================================================================
-- 02 · Retirar ATLAS v1 de la base (puntos 1.4 / 2.1)
-- Borra las tablas y funciones de la versión 1 (esquema public). La app nueva
-- solo usa el esquema pm; los datos de v1 ya se migraron. IRREVERSIBLE:
-- haz antes un respaldo (scripts/backup) o descarga uno en Supabase → Database → Backups.
-- Todo va en una transacción: si algo falla, no cambia nada.
-- =============================================================================
begin;

-- 1. El registro de usuarios ya no debe escribir en public.staff (pm.link_auth_user lo reemplaza)
drop trigger if exists on_auth_user_created on auth.users;

-- 2. Función de migración de una sola vez que lee las tablas v1
drop function if exists pm.migrate_from_v1();

-- 3. Tablas v1 (cascade quita sus políticas, índices y llaves)
drop table if exists
  public.overhead, public.role_phase_hours, public.allocations, public.assignments,
  public.deliverables, public.milestones, public.work_items, public.phases,
  public.phase_templates, public.workflow_phases, public.settings, public.roles,
  public.projects, public.staff
  cascade;

-- 4. Funciones v1 (rls_auto_enable es de Supabase: se conserva)
drop function if exists public.handle_new_user() cascade;
drop function if exists public.can_edit() cascade;
drop function if exists public.current_access() cascade;
drop function if exists public.is_admin() cascade;

-- Verificación: no debe quedar ninguna tabla en public
select count(*) as tablas_en_public from pg_tables where schemaname = 'public';
commit;
