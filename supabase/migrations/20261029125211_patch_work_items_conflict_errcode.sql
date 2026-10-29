-- El conflicto de concurrencia se lanzaba con SQLSTATE 40001 (serialization_failure).
-- PostgREST reintenta esas transacciones sin límite, lo que dejó un bucle infinito
-- de reintentos (CPU > 80 %). PT409 hace que PostgREST responda HTTP 409 sin reintentar.
CREATE OR REPLACE FUNCTION pm.patch_work_items(p_patches jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; n int; total int := 0; v_proj uuid;
begin
  -- todas las filas deben ser de proyectos que la persona puede editar
  for v_proj in select distinct w.project_id from pm.work_items w
                 where w.id in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_patches, '[]')) x) loop
    perform pm.assert_can_edit(v_proj);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_patches, '[]')) loop
    update pm.work_items w set
      module_id  = case when r ? 'module_id'  then (r->>'module_id')::uuid else w.module_id end,
      parent_id  = case when r ? 'parent_id'  then (r->>'parent_id')::uuid else w.parent_id end,
      sort_order = case when r ? 'sort_order' then (r->>'sort_order')::numeric else w.sort_order end,
      state_id   = case when r ? 'state_id'   then (r->>'state_id')::uuid else w.state_id end,
      progress   = case when r ? 'progress'   then (r->>'progress')::numeric else w.progress end,
      deleted_at = case when r ? 'deleted' then (case when (r->>'deleted')::boolean then now() end) else w.deleted_at end
     where w.id = (r->>'id')::uuid
       and (not r ? 'expected' or date_trunc('milliseconds', w.updated_at) = date_trunc('milliseconds', (r->>'expected')::timestamptz))
       -- la etapa y el padre de destino deben ser del mismo proyecto
       and (not r ? 'module_id' or r->>'module_id' is null
            or exists (select 1 from pm.modules m where m.id = (r->>'module_id')::uuid and m.project_id = w.project_id))
       and (not r ? 'parent_id' or r->>'parent_id' is null
            or exists (select 1 from pm.work_items p where p.id = (r->>'parent_id')::uuid and p.project_id = w.project_id));
    get diagnostics n = row_count;
    if n = 0 then
      raise exception using errcode = 'PT409', message = 'conflicto: otra persona modificó el ítem ' || (r->>'id') || ' o no tienes permiso';
    end if;
    total := total + n;
  end loop;
  return total;
end $function$;
