-- patch_work_items: cuando una fila no se actualiza, se dice exactamente por qué.
-- Antes los tres casos daban el mismo mensaje («conflicto… o no tienes permiso»),
-- aunque el permiso ya lo valida pm.assert_can_edit (42501 → HTTP 403).
--   PT404: el ítem ya no existe.
--   PT409: el ítem cambió desde que la app lo leyó (único caso que la app trata como conflicto).
--   PT400: la etapa o el capítulo de destino es de otro proyecto.
CREATE OR REPLACE FUNCTION pm.patch_work_items(p_patches jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; n int; total int := 0; v_proj uuid; v_stamp timestamptz;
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
      select w.updated_at into v_stamp from pm.work_items w where w.id = (r->>'id')::uuid;
      if not found then
        raise exception using errcode = 'PT404',
          message = 'el ítem ' || (r->>'id') || ' ya no existe';
      elsif r ? 'expected'
            and date_trunc('milliseconds', v_stamp) <> date_trunc('milliseconds', (r->>'expected')::timestamptz) then
        raise exception using errcode = 'PT409',
          message = 'conflicto: el ítem ' || (r->>'id') || ' cambió después de que lo cargaste',
          detail  = 'esperado ' || (r->>'expected') || ', en la base ' || v_stamp::text;
      else
        raise exception using errcode = 'PT400',
          message = 'destino inválido: la etapa o el capítulo de destino no es del mismo proyecto que el ítem ' || (r->>'id');
      end if;
    end if;
    total := total + n;
  end loop;
  return total;
end $function$;
