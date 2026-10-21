-- Crear una etapa desde plantilla excedía el límite de 8 s para usuarios de la app:
-- con RLS, cada fila insertada o reprogramada evaluaba las políticas de seguridad
-- en cadena (roll-up, actividad, días hábiles). Medido en producción con la
-- «PLANTILLA SALIDA A VENTAS»: 7,9 s → 0,4 s.
-- Solución: las operaciones masivas corren como el dueño de la base
-- (security definer) y verifican el permiso UNA vez al inicio.

create or replace function pm.assert_can_edit(p_project uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  -- auth.uid() nulo = sistema (pg_cron, editor SQL): sin restricción
  if auth.uid() is not null and not coalesce(pm.can_edit_project(p_project), false) then
    raise exception 'No tienes permiso para editar este proyecto' using errcode = '42501';
  end if;
end $$;

-- 1. Funciones internas de fechas: siempre como dueño, no expuestas a la app
alter function pm.work_items_rollup_trg() security definer;
alter function pm.rollup_item(uuid) security definer;
alter function pm.rollup_module_dates(uuid) security definer;
alter function pm.rollup_module(uuid) security definer;
alter function pm.add_workdays(uuid, date, integer) security definer;
alter function pm.workdays_between(uuid, date, date) security definer;
revoke execute on function pm.rollup_item(uuid), pm.rollup_module_dates(uuid), pm.rollup_module(uuid) from public, anon, authenticated;

-- 2. Operaciones masivas llamadas desde la app: dueño + verificación de permiso
create or replace function pm.instantiate_template(p_project uuid, p_version uuid, p_start date, p_module uuid default null, p_apply_factors boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cal uuid := pm.project_calendar(p_project);
  v_mt uuid; v_tpl text; v_ver int; v_module uuid := p_module; v_iter smallint;
  v_stage_factor numeric := 1;
begin
  perform pm.assert_can_edit(p_project);
  if p_module is not null and not exists (select 1 from pm.modules where id = p_module and project_id = p_project) then
    raise exception 'La etapa % no es de este proyecto', p_module;
  end if;
  select t.module_type_id, t.name, v.version into v_mt, v_tpl, v_ver
    from pm.template_versions v join pm.templates t on t.id = v.template_id where v.id = p_version;
  if v_mt is null then raise exception 'Versión de plantilla % no existe', p_version; end if;
  if p_apply_factors then v_stage_factor := pm.duration_factor(p_project, null, v_mt); end if;

  if v_module is null then
    select coalesce(max(iteration), 0) + 1 into v_iter from pm.modules where project_id = p_project and module_type_id = v_mt;
    insert into pm.modules (project_id, module_type_id, iteration, template_version_id, start_date)
    values (p_project, v_mt, v_iter, p_version, p_start) returning id into v_module;
  else
    if exists (select 1 from pm.work_items where module_id = v_module and template_item_id is not null and deleted_at is null) then
      raise exception 'La etapa % ya tiene actividades de plantilla', v_module;
    end if;
    update pm.modules set template_version_id = p_version where id = v_module;
  end if;

  with recursive m as materialized (
    select i.id item_id, gen_random_uuid() wi_id from pm.template_items i where i.version_id = p_version
  ), s as (
    select i.*,
           case when p_apply_factors then pm.duration_factor(p_project, i.id, v_mt) else 1 end f
      from pm.template_items i where i.version_id = p_version
  ), d as (
    select s.*, case when s.class = 'milestone' then 0 else ceil(s.standard_workdays * s.f)::int end dur,
           ceil(s.offset_workdays * v_stage_factor)::int off
      from s
  )
  insert into pm.work_items (id, project_id, module_id, parent_id, class, name, description, template_item_id,
                             standard_workdays, duration_factor, duration_workdays, start_date, target_date, sort_order)
  select m.wi_id, p_project, v_module, mp.wi_id, d.class, d.title, d.description, d.id,
         d.standard_workdays, d.f, d.dur, a.st,
         case when d.dur = 0 then a.st else pm.add_workdays(v_cal, a.st, d.dur - 1) end, d.sort_order
    from d join m on m.item_id = d.id
    left join m mp on mp.item_id = d.parent_id
    cross join lateral (select pm.add_workdays(v_cal, p_start, d.off) st) a
   order by d.sort_order;

  insert into pm.work_item_labels (work_item_id, label_id)
  select w.id, l.label_id from pm.work_items w join pm.template_item_labels l on l.item_id = w.template_item_id
   where w.module_id = v_module;

  insert into pm.work_item_relations (from_id, to_id, type, lag_workdays)
  select wf.id, wt.id, r.type, r.lag_workdays
    from pm.template_relations r
    join pm.work_items wf on wf.template_item_id = r.from_id and wf.module_id = v_module
    join pm.work_items wt on wt.template_item_id = r.to_id   and wt.module_id = v_module;

  perform pm.schedule_module(v_module);
  perform pm.create_baseline(p_project, v_module, format('Línea base inicial — %s v%s', v_tpl, v_ver),
    case when v_stage_factor <> 1 then format('Factor de etapa aplicado: %s', v_stage_factor) end);
  return v_module;
end $$;

create or replace function pm.apply_module_factor(p_module uuid, p_factor numeric default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_m pm.modules; v_cal uuid; v_n int;
begin
  select * into v_m from pm.modules where id = p_module;
  if v_m.id is null then raise exception 'Etapa % no existe', p_module; end if;
  perform pm.assert_can_edit(v_m.project_id);
  update pm.modules set duration_factor = p_factor where id = p_module;
  v_cal := pm.project_calendar(v_m.project_id);
  update pm.work_items w
     set duration_factor = f.f,
         duration_workdays = case when w.class = 'milestone' then 0 else greatest(1, ceil(w.standard_workdays * f.f))::int end,
         target_date = case when w.start_date is null then w.target_date
                            when w.class = 'milestone' then w.start_date
                            else pm.add_workdays(v_cal, w.start_date, greatest(1, ceil(w.standard_workdays * f.f))::int - 1) end
    from (select i.id, coalesce(p_factor, pm.duration_factor(v_m.project_id, i.template_item_id, v_m.module_type_id)) f
            from pm.work_items i where i.module_id = p_module and i.deleted_at is null) f
   where w.id = f.id and w.standard_workdays is not null and w.class <> 'epic' and w.actual_end is null;
  get diagnostics v_n = row_count;
  perform pm.reschedule(p_module, true);
  return v_n;
end $$;

-- reschedule / schedule_module: verificación + dueño
alter function pm.reschedule(uuid, boolean) security definer;
create or replace function pm.schedule_module(p_module uuid)
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform pm.assert_can_edit((select project_id from pm.modules where id = p_module));
  return pm.reschedule(p_module, false);
end $$;
revoke execute on function pm.reschedule(uuid, boolean) from public, anon, authenticated;

create or replace function pm.delete_module(p_module uuid, p_restore boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int; v_at timestamptz;
begin
  perform pm.assert_can_edit((select project_id from pm.modules where id = p_module));
  if p_restore then
    select deleted_at into v_at from pm.modules where id = p_module;
    update pm.modules set deleted_at = null where id = p_module;
    update pm.work_items set deleted_at = null where module_id = p_module and deleted_at >= v_at - interval '5 seconds';
  else
    update pm.modules set deleted_at = now() where id = p_module and deleted_at is null;
    update pm.work_items set deleted_at = now() where module_id = p_module and deleted_at is null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function pm.patch_work_items(p_patches jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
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
      raise exception using errcode = '40001', message = 'conflicto: otra persona modificó el ítem ' || (r->>'id') || ' o no tienes permiso';
    end if;
    total := total + n;
  end loop;
  return total;
end $$;

-- 3. Etapa vacía: la iteración se calcula en la base contando también las eliminadas
--    (antes la app solo veía las vigentes y chocaba con el índice único).
create or replace function pm.create_module(p_project uuid, p_module_type uuid, p_start date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_iter smallint;
begin
  perform pm.assert_can_edit(p_project);
  perform 1 from pm.projects where id = p_project for update;
  select coalesce(max(iteration), 0) + 1 into v_iter from pm.modules where project_id = p_project and module_type_id = p_module_type;
  insert into pm.modules (project_id, module_type_id, iteration, start_date)
  values (p_project, p_module_type, v_iter, p_start) returning id into v_id;
  return v_id;
end $$;

revoke execute on function pm.assert_can_edit(uuid), pm.create_module(uuid, uuid, date) from public, anon;
grant execute on function pm.assert_can_edit(uuid), pm.create_module(uuid, uuid, date) to authenticated, service_role;
