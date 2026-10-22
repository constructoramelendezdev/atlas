-- Cierra funciones internas que PostgREST dejaba llamables por /rest/v1/rpc.
-- (Asesor de seguridad de Supabase: «SECURITY DEFINER ejecutable por usuarios».)
--
-- Se quita EXECUTE a anon, authenticated y public solo en funciones que:
--   · son funciones de trigger (el disparo no revisa EXECUTE; solo CREATE TRIGGER lo hizo), o
--   · solo las llaman otras funciones SECURITY DEFINER o pg_cron (corre como postgres), o
--   · no se usan en ninguna política RLS, vista, valor por defecto ni función normal.
--
-- NO se tocan (la app o las políticas las necesitan, se evalúan con el permiso del usuario):
--   can_read_dashboard, can_edit_dashboard, current_person_id, entity_project, item_project,
--   template_item_ws, template_ws, project_role, project_ws, workspace_role, workdays_between,
--   add_workdays, y las operaciones que la app llama y que ya verifican permisos
--   (apply_module_factor, create_module, delete_module, instantiate_template, patch_work_items,
--   publish_dates, schedule_module…).

-- 1. Funciones de trigger ----------------------------------------------------------------------
revoke execute on function pm.cleanup_external_refs()   from public, anon, authenticated;
revoke execute on function pm.enforce_signup_domain()   from public, anon, authenticated;
revoke execute on function pm.fill_defaults()           from public, anon, authenticated;
revoke execute on function pm.link_auth_user()          from public, anon, authenticated;
revoke execute on function pm.log_activity()            from public, anon, authenticated;
revoke execute on function pm.notify_assignee_trg()     from public, anon, authenticated;
revoke execute on function pm.notify_comment_trg()      from public, anon, authenticated;
revoke execute on function pm.notify_status_trg()       from public, anon, authenticated;
revoke execute on function pm.work_items_fill()         from public, anon, authenticated;
revoke execute on function pm.work_items_rollup_trg()   from public, anon, authenticated;

-- 2. Auxiliares que solo usan otras funciones SECURITY DEFINER ------------------------------
revoke execute on function pm.assert_can_edit(uuid)                                 from public, anon, authenticated;
revoke execute on function pm.dashboard_ws(uuid)                                    from public, anon, authenticated;
revoke execute on function pm.email_domain_allowed(text)                            from public, anon, authenticated;
revoke execute on function pm.notify(uuid[], text, uuid, text, text, uuid)          from public, anon, authenticated;

-- 3. Tareas del sistema (pg_cron corre como postgres) ------------------------------------------
revoke execute on function pm.purge_deleted(integer)    from public, anon, authenticated;
revoke execute on function pm.snapshot_capacity(date)   from public, anon, authenticated;

-- 4. Función que Supabase crea en public (activa RLS en tablas nuevas) --------------------------
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
