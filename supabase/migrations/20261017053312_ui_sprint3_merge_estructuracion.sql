-- Etapa «Diseño / Anteproyecto» + «Salida a ventas» → «Estructuración».
do $$
declare
  r record; v_a uuid; v_b uuid; v_target uuid; v_epic uuid; v_ws uuid;
begin
  for v_ws in select id from pm.workspaces loop
    select id into v_a from pm.module_types where workspace_id = v_ws and pm.norm(name) = pm.norm('Diseño / Anteproyecto');
    select id into v_b from pm.module_types where workspace_id = v_ws and pm.norm(name) = pm.norm('Salida a ventas');
    continue when v_a is null or v_b is null;
    update pm.module_types set name = 'Estructuración', is_repeatable = true where id = v_a;

    for r in select m.* from pm.modules m where m.module_type_id = v_b order by m.deleted_at nulls first loop
      select id into v_target from pm.modules
       where project_id = r.project_id and module_type_id = v_a and deleted_at is null and r.deleted_at is null
       order by iteration desc limit 1;
      if v_target is null then
        -- sin etapa de diseño: la de salida a ventas pasa a ser una iteración de Estructuración
        update pm.modules set module_type_id = v_a,
               iteration = (select coalesce(max(iteration), 0) + 1 from pm.modules where project_id = r.project_id and module_type_id = v_a)
         where id = r.id;
      else
        if exists (select 1 from pm.work_items where module_id = r.id and deleted_at is null) then
          v_epic := gen_random_uuid();
          insert into pm.work_items (id, project_id, module_id, class, name, description, sort_order, start_date, target_date)
          values (v_epic, r.project_id, v_target, 'epic', 'Salida a ventas', 'Antes era la etapa «Salida a ventas» (fusionada en Estructuración).',
                  coalesce((select max(sort_order) from pm.work_items where module_id = v_target), 0) + 1, r.start_date, r.target_date);
          update pm.work_items set parent_id = v_epic where module_id = r.id and parent_id is null and id <> v_epic;
          update pm.work_items set module_id = v_target where module_id = r.id;
          -- si la etapa destino estaba terminada y lo que llega no, toma el estado de la que llega
          update pm.modules t set state_id = r.state_id
            from pm.states st, pm.states sr
           where t.id = v_target and st.id = t.state_id and sr.id = r.state_id
             and st."group" in ('completed','cancelled') and sr."group" not in ('completed','cancelled');
          perform pm.rollup_module(v_target);
        end if;
        update pm.modules set deleted_at = now(), module_type_id = v_a,
               iteration = (select coalesce(max(iteration), 0) + 100 from pm.modules where project_id = r.project_id and module_type_id = v_a)
         where id = r.id;
      end if;
    end loop;
    -- módulos ya eliminados de salida a ventas
    update pm.modules m set module_type_id = v_a,
           iteration = 200 + (select count(*) from pm.modules x where x.project_id = m.project_id and x.module_type_id = v_b and x.id < m.id)
     where m.module_type_id = v_b;
    update pm.templates t set module_type_id = v_a,
           name = case when exists (select 1 from pm.templates o where o.module_type_id = v_a and pm.norm(o.name) = pm.norm(t.name)) then t.name || ' (salida a ventas)' else t.name end
     where t.module_type_id = v_b;
    update pm.duration_factors set module_type_id = v_a where module_type_id = v_b;
    update pm.module_types set archived_at = now(), name = 'Salida a ventas (fusionada)' where id = v_b;
    update pm.module_types set sort_order = sort_order - 1 where workspace_id = v_ws and sort_order > (select sort_order from pm.module_types where id = v_b) and archived_at is null;
  end loop;
end $$;

