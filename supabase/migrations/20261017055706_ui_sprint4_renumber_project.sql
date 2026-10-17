-- Renumera los códigos de un proyecto (PRJ-1…N) en el orden de la lista:
-- etapa (orden del flujo, iteración) → árbol capítulo › tarea › subtarea.
-- Los ítems eliminados se apartan a 1.000.000+ para no chocar. Pensado para
-- usarse una vez, antes de que los códigos circulen en correos y planos.
create or replace function pm.renumber_project(p_project uuid)
returns int language plpgsql set search_path = '' as $$
declare v_n int;
begin
  perform 1 from pm.projects where id = p_project for update;
  update pm.work_items set sequence_id = sequence_id + 2000000 where project_id = p_project;
  update pm.work_items set sequence_id = sequence_id - 1000000 where project_id = p_project and deleted_at is not null;
  with recursive t as (
    select w.id, array[coalesce(mt.sort_order, 999)::numeric, coalesce(m.iteration, 0)::numeric, w.sort_order, w.sequence_id::numeric] path
      from pm.work_items w
      left join pm.modules m on m.id = w.module_id
      left join pm.module_types mt on mt.id = m.module_type_id
     where w.project_id = p_project and w.deleted_at is null
       and (w.parent_id is null or not exists (select 1 from pm.work_items p where p.id = w.parent_id and p.deleted_at is null))
    union all
    select c.id, t.path || array[c.sort_order, c.sequence_id::numeric]
      from t join pm.work_items c on c.parent_id = t.id and c.deleted_at is null
  ), o as (select id, row_number() over (order by path) n from t)
  update pm.work_items w set sequence_id = o.n from o where w.id = o.id;
  select count(*) into v_n from pm.work_items where project_id = p_project and deleted_at is null;
  update pm.projects set last_sequence = v_n where id = p_project;
  return v_n;
end $$;
