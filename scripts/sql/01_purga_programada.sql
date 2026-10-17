-- =============================================================================
-- 01 · Purga programada de lo eliminado (punto 2.2)
-- Lo que se borra en la app queda en la papelera (deleted_at) y se puede
-- deshacer. Esta función borra DE VERDAD lo que lleva más de 90 días eliminado.
-- Corre sola cada domingo a las 2:00 a. m. (hora Colombia) con pg_cron.
-- Ejecutar completo en Supabase → SQL Editor → Run. Es seguro repetirlo.
-- =============================================================================
create or replace function pm.purge_deleted(p_days int default 90) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cut timestamptz := now() - make_interval(days => greatest(p_days, 30)); a int; b int; c int; d int;
begin
  -- solo el sistema (pg_cron o el editor SQL); nunca un usuario de la app
  if auth.uid() is not null then raise exception 'purge_deleted solo lo ejecuta el sistema'; end if;
  perform set_config('pm.source', 'purge', true);
  delete from pm.work_item_comments where deleted_at < v_cut; get diagnostics d = row_count;
  -- primero las hojas (sin hijos vivos); los niveles superiores caen en las corridas siguientes
  delete from pm.work_items w where w.deleted_at < v_cut
     and not exists (select 1 from pm.work_items c where c.parent_id = w.id);
  get diagnostics a = row_count;
  delete from pm.modules m where m.deleted_at < v_cut
     and not exists (select 1 from pm.work_items w where w.module_id = m.id);
  get diagnostics b = row_count;
  delete from pm.projects p where p.deleted_at < v_cut;
  get diagnostics c = row_count;
  return jsonb_build_object('items', a, 'modules', b, 'projects', c, 'comments', d, 'before', v_cut);
end $$;

revoke execute on function pm.purge_deleted(int) from public, anon, authenticated;
grant execute on function pm.purge_deleted(int) to service_role;

select cron.schedule('atlas-purge-deleted', '0 7 * * 0', 'select pm.purge_deleted(90)');

-- Verificación: debe aparecer la tarea y una corrida de prueba (no borra nada reciente)
select jobname, schedule, command from cron.job where jobname = 'atlas-purge-deleted';
select pm.purge_deleted(90) as primera_corrida;
