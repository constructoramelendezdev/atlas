-- =============================================================================
-- ATLAS v2 · 0009 · Lógica
-- Historial de actividad, sincronía de estados, factores de duración,
-- programación, líneas base, plantillas, repetición de capítulos y vistas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Historial de actividad (IssueActivity de Plane): quién, cuándo, desde qué
-- sistema y qué campos cambiaron. Origen: select set_config('pm.source','acc',true);
-- -----------------------------------------------------------------------------
create table pm.activity (
  id          bigint generated always as identity primary key,
  entity      text not null,
  entity_id   uuid not null,
  project_id  uuid,
  action      text not null,
  actor_id    uuid,
  source      text not null default 'app',
  changes     jsonb,
  created_at  timestamptz not null default now()
);
create index activity_entity_idx  on pm.activity (entity, entity_id, created_at desc);
create index activity_project_idx on pm.activity (project_id, created_at desc);

create or replace function pm.current_source()
returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('pm.source', true), ''), 'app')
$$;

-- TG_ARGV: [0] entidad, [1] columna id (por defecto 'id'), [2] columna de proyecto opcional
create or replace function pm.log_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old  jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row  jsonb := coalesce(v_new, v_old);
  v_idc  text  := coalesce(tg_argv[1], 'id');
  v_id   uuid  := (v_row ->> v_idc)::uuid;
  v_proj uuid;
  v_chg  jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_array(v_old -> n.key, n.value)) into v_chg
      from jsonb_each(v_new) n
     where n.key not in ('updated_at','updated_by') and n.value is distinct from v_old -> n.key;
    if v_chg is null then return new; end if;
  elsif tg_op = 'DELETE' then
    v_chg := v_old;
  elsif tg_argv[0] <> 'project' and tg_table_name <> tg_argv[0] || 's' then
    v_chg := v_new;  -- altas en tablas hijas (asignados, etiquetas, detalle)
  end if;

  v_proj := case when tg_argv[0] = 'project' then v_id
                 else coalesce((v_row ->> 'project_id')::uuid,
                               (select project_id from pm.work_items where id = v_id)) end;

  insert into pm.activity (entity, entity_id, project_id, action, actor_id, source, changes)
  values (tg_argv[0], v_id, v_proj,
          case when tg_table_name in ('projects','modules','work_items')
               then lower(tg_op) else lower(tg_op) || ':' || tg_table_name end,
          pm.current_person_id(), pm.current_source(), v_chg);
  return coalesce(new, old);
end $$;

create trigger projects_activity   after insert or update or delete on pm.projects   for each row execute function pm.log_activity('project');
create trigger modules_activity    after insert or update or delete on pm.modules    for each row execute function pm.log_activity('module');
create trigger work_items_activity after insert or update or delete on pm.work_items for each row execute function pm.log_activity('work_item');
create trigger deliverable_details_activity after insert or update or delete on pm.deliverable_details for each row execute function pm.log_activity('work_item','work_item_id');
create trigger issue_details_activity       after insert or update or delete on pm.issue_details       for each row execute function pm.log_activity('work_item','work_item_id');
create trigger work_item_assignees_activity after insert or delete on pm.work_item_assignees for each row execute function pm.log_activity('work_item','work_item_id');
create trigger work_item_labels_activity    after insert or delete on pm.work_item_labels    for each row execute function pm.log_activity('work_item','work_item_id');
create trigger assignments_activity after insert or update or delete on pm.assignments for each row execute function pm.log_activity('assignment');

-- -----------------------------------------------------------------------------
-- Estado → fechas reales. En importaciones no se inventan fechas.
-- -----------------------------------------------------------------------------
create or replace function pm.work_items_state_sync()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_grp pm.state_group;
  v_imp boolean := pm.current_source() = 'import';
begin
  if tg_op = 'UPDATE' and new.state_id is not distinct from old.state_id then return new; end if;
  select "group" into v_grp from pm.states where id = new.state_id;
  if v_grp = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
    new.progress := 100;
    if not v_imp then new.actual_end := coalesce(new.actual_end, current_date); end if;
  else
    new.completed_at := null;
  end if;
  if v_grp in ('started','completed') and not v_imp then
    new.actual_start := coalesce(new.actual_start, least(current_date, coalesce(new.actual_end, current_date)));
  end if;
  return new;
end $$;
create trigger work_items_c_state_sync before insert or update of state_id on pm.work_items
  for each row execute function pm.work_items_state_sync();

-- La fecha planillada original no se reescribe (solo admin o importación).
create or replace function pm.deliverables_protect_commitment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.committed_due is not null and new.committed_due is distinct from old.committed_due
     and pm.current_source() <> 'import'
     and not pm.is_ws_admin((select p.workspace_id from pm.work_items w join pm.projects p on p.id = w.project_id
                              where w.id = new.work_item_id)) then
    raise exception 'La fecha planillada original no se modifica; cambie la fecha vigente (target_date).'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger deliverable_details_protect before update of committed_due on pm.deliverable_details
  for each row execute function pm.deliverables_protect_commitment();

-- -----------------------------------------------------------------------------
-- Factor de duración de una actividad para un proyecto:
--   Π por dimensión (complejidad, segmento) del factor más específico
--   (actividad > tipo de etapa > global). Sin definición = 1.
-- -----------------------------------------------------------------------------
create or replace function pm.duration_factor(p_project uuid, p_template_item uuid default null, p_module_type uuid default null)
returns numeric language sql stable set search_path = '' as $$
  with p as (
    select workspace_id, complexity_level, segment_id from pm.projects where id = p_project
  ), mt as (
    select coalesce(p_module_type,
      (select t.module_type_id from pm.template_items i
         join pm.template_versions v on v.id = i.version_id
         join pm.templates t on t.id = v.template_id
        where i.id = p_template_item)) as id
  ), cand as (
    select f.dimension, f.factor,
           case when f.template_item_id is not null then 3 when f.module_type_id is not null then 2 else 1 end as spec
      from pm.duration_factors f, p, mt
     where f.workspace_id = p.workspace_id
       and ((f.dimension = 'complexity' and f.complexity_level = p.complexity_level)
         or (f.dimension = 'segment' and f.segment_id = p.segment_id))
       and (f.template_item_id is null or f.template_item_id = p_template_item)
       and (f.module_type_id is null or f.module_type_id = mt.id)
  ), best as (
    select distinct on (dimension) dimension, factor from cand order by dimension, spec desc
  )
  select round(coalesce(exp(sum(ln(factor))), 1)::numeric, 3) from best
$$;

-- -----------------------------------------------------------------------------
-- Roll-up: capítulos (epic) desde sus hijos; etapa desde sus ítems.
-- -----------------------------------------------------------------------------
create or replace function pm.rollup_module(p_module uuid)
returns void language plpgsql set search_path = '' as $$
declare v_depth int;
begin
  for v_depth in
    with recursive tree as (
      select w.id, 0 depth from pm.work_items w where w.module_id = p_module and w.parent_id is null and w.deleted_at is null
      union all
      select c.id, tree.depth + 1 from pm.work_items c join tree on c.parent_id = tree.id where c.deleted_at is null
    ) select distinct depth from tree order by depth desc
  loop
    with recursive tree as (
      select w.id, 0 depth from pm.work_items w where w.module_id = p_module and w.parent_id is null and w.deleted_at is null
      union all
      select c.id, tree.depth + 1 from pm.work_items c join tree on c.parent_id = tree.id where c.deleted_at is null
    ), agg as (
      select c.parent_id id, min(c.start_date) s, max(c.target_date) e, min(c.actual_start) a_s,
             case when bool_and(c.actual_end is not null) then max(c.actual_end) end a_e
        from pm.work_items c join tree p on p.id = c.parent_id and p.depth = v_depth
       where c.deleted_at is null
       group by c.parent_id
    )
    update pm.work_items w
       set start_date = agg.s, target_date = agg.e,
           actual_start = coalesce(agg.a_s, w.actual_start), actual_end = coalesce(agg.a_e, w.actual_end)
      from agg
     where w.id = agg.id and w.class = 'epic'
       and (w.start_date, w.target_date, w.actual_start, w.actual_end)
           is distinct from (agg.s, agg.e, coalesce(agg.a_s, w.actual_start), coalesce(agg.a_e, w.actual_end));
  end loop;

  update pm.modules m
     set start_date = x.s, target_date = x.e,
         actual_start = coalesce(x.a_s, m.actual_start),
         actual_end = case when x.all_done then x.a_e else m.actual_end end
    from (select min(start_date) s, max(target_date) e, min(actual_start) a_s, max(actual_end) a_e,
                 bool_and(actual_end is not null) all_done
            from pm.work_items where module_id = p_module and deleted_at is null) x
   where m.id = p_module and x.s is not null;
end $$;

-- Programación hacia adelante por relaciones fs/ss/ff (sf se guarda sin
-- programar). Solo atrasa sucesoras; nunca adelanta lo fijado más tarde.
create or replace function pm.schedule_module(p_module uuid)
returns int language plpgsql set search_path = '' as $$
declare
  v_cal uuid; v_moved int; v_total int := 0; v_pass int := 0;
begin
  select pm.project_calendar(m.project_id) into v_cal from pm.modules m where m.id = p_module;
  loop
    v_pass := v_pass + 1;
    with req as (
      select r.to_id id,
             max(case r.type
                   when 'fs' then pm.add_workdays(v_cal, p.target_date, 1 + r.lag_workdays)
                   when 'ss' then pm.add_workdays(v_cal, p.start_date, r.lag_workdays)
                   when 'ff' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, p.target_date, r.lag_workdays),
                                                  -greatest(coalesce(s.duration_workdays, 1) - 1, 0))
                 end) earliest
        from pm.work_item_relations r
        join pm.work_items p on p.id = r.from_id
        join pm.work_items s on s.id = r.to_id
       where s.module_id = p_module and s.class <> 'epic' and r.type in ('fs','ss','ff')
         and p.target_date is not null and s.deleted_at is null
       group by r.to_id
    )
    update pm.work_items w
       set start_date = req.earliest,
           target_date = case when coalesce(w.duration_workdays, 0) = 0 then req.earliest
                              else pm.add_workdays(v_cal, req.earliest, w.duration_workdays - 1) end
      from req
     where w.id = req.id and (w.start_date is null or req.earliest > w.start_date);
    get diagnostics v_moved = row_count;
    v_total := v_total + v_moved;
    exit when v_moved = 0;
    if v_pass > 200 then raise exception 'Dependencias circulares en la etapa %', p_module; end if;
  end loop;
  perform pm.rollup_module(p_module);
  return v_total;
end $$;

-- -----------------------------------------------------------------------------
-- Líneas base
-- -----------------------------------------------------------------------------
create or replace function pm.create_baseline(p_project uuid, p_module uuid, p_name text, p_reason text default null)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid; v_number int;
begin
  perform 1 from pm.projects where id = p_project for update;
  select coalesce(max(number), 0) + 1 into v_number from pm.baselines where project_id = p_project;
  insert into pm.baselines (project_id, module_id, number, name, reason, created_by)
  values (p_project, p_module, v_number, p_name, p_reason, pm.current_person_id())
  returning id into v_id;
  insert into pm.baseline_items (baseline_id, work_item_id, start_date, target_date, duration_workdays)
  select v_id, w.id, w.start_date, w.target_date, w.duration_workdays
    from pm.work_items w
   where w.project_id = p_project and w.deleted_at is null
     and (p_module is null or w.module_id = p_module);
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- Instanciar plantilla: crea (o usa) la etapa, copia actividades con su
-- duración estándar ideal × factor del proyecto (por actividad), las ubica en
-- el calendario laboral, programa por relaciones, hace roll-up y congela la
-- línea base inicial.
-- -----------------------------------------------------------------------------
create or replace function pm.instantiate_template(
  p_project uuid, p_version uuid, p_start date,
  p_module uuid default null, p_apply_factors boolean default true
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_cal uuid := pm.project_calendar(p_project);
  v_mt uuid; v_tpl text; v_ver int; v_module uuid := p_module; v_iter smallint;
  v_stage_factor numeric := 1;
begin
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

-- -----------------------------------------------------------------------------
-- Repetir un capítulo (nuevo ciclo dentro de la etapa): clona el subárbol con
-- iteration + 1, lo enlaza (repeats_id), conserva duraciones y desfases
-- internos desde p_start y congela una línea base con el motivo.
-- -----------------------------------------------------------------------------
create or replace function pm.repeat_epic(p_item uuid, p_start date, p_reason uuid default null, p_note text default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_src pm.work_items; v_cal uuid; v_iter smallint; v_root uuid;
begin
  select * into v_src from pm.work_items where id = p_item and deleted_at is null;
  if v_src.id is null then raise exception 'Ítem % no existe', p_item; end if;
  if v_src.class <> 'epic' then raise exception 'Solo se repiten capítulos (clase epic)'; end if;
  if v_src.module_id is null then raise exception 'El capítulo no pertenece a una etapa'; end if;
  v_cal := pm.project_calendar(v_src.project_id);

  select coalesce(max(w.iteration), 0) + 1 into v_iter from pm.work_items w
   where w.module_id = v_src.module_id and w.parent_id is not distinct from v_src.parent_id and w.deleted_at is null
     and (w.id = p_item or w.repeats_id = p_item
          or (v_src.template_item_id is not null and w.template_item_id = v_src.template_item_id));

  with recursive sub as (
    select w.*, 0 depth from pm.work_items w where w.id = p_item
    union all
    select c.*, sub.depth + 1 from pm.work_items c join sub on c.parent_id = sub.id where c.deleted_at is null
  ), m as materialized (
    select sub.id old_id, gen_random_uuid() new_id from sub
  ), ins as (
    insert into pm.work_items (id, project_id, module_id, parent_id, type_id, class, name, description, priority,
                               template_item_id, iteration, repeats_id, rework_reason_id, rework_note,
                               standard_workdays, duration_factor, duration_workdays, start_date, target_date, sort_order)
    select m.new_id, s.project_id, s.module_id,
           case when s.id = p_item then s.parent_id else mp.new_id end,
           s.type_id, s.class, s.name, s.description, s.priority, s.template_item_id, v_iter, s.id,
           case when s.id = p_item then p_reason end, case when s.id = p_item then p_note end,
           s.standard_workdays, s.duration_factor, s.duration_workdays, a.st,
           case when coalesce(s.duration_workdays, 0) = 0 then a.st else pm.add_workdays(v_cal, a.st, s.duration_workdays - 1) end,
           s.sort_order + 0.5
      from sub s join m on m.old_id = s.id
      left join m mp on mp.old_id = s.parent_id
      cross join lateral (select pm.add_workdays(v_cal, p_start,
               greatest(coalesce(pm.workdays_between(v_cal, v_src.start_date, s.start_date), 0), 0)) st) a
     order by s.depth, s.sort_order
    returning id
  )
  select m.new_id into v_root from m where m.old_id = p_item;

  insert into pm.work_item_relations (from_id, to_id, type, lag_workdays)
  select nf.id, nt.id, r.type, r.lag_workdays
    from pm.work_item_relations r
    join pm.work_items nf on nf.repeats_id = r.from_id and nf.iteration = v_iter and nf.module_id = v_src.module_id
    join pm.work_items nt on nt.repeats_id = r.to_id   and nt.iteration = v_iter and nt.module_id = v_src.module_id
  on conflict do nothing;
  insert into pm.work_item_assignees (work_item_id, person_id)
  select n.id, a.person_id from pm.work_items n join pm.work_item_assignees a on a.work_item_id = n.repeats_id
   where n.iteration = v_iter and n.module_id = v_src.module_id on conflict do nothing;
  insert into pm.work_item_labels (work_item_id, label_id)
  select n.id, l.label_id from pm.work_items n join pm.work_item_labels l on l.work_item_id = n.repeats_id
   where n.iteration = v_iter and n.module_id = v_src.module_id on conflict do nothing;

  perform pm.rollup_module(v_src.module_id);
  perform pm.create_baseline(v_src.project_id, v_src.module_id, format('Repetición: %s (ciclo %s)', v_src.name, v_iter),
    coalesce((select name from pm.lookups where id = p_reason) || coalesce(' — ' || p_note, ''), p_note));
  return v_root;
end $$;

-- -----------------------------------------------------------------------------
-- Vistas (security_invoker: respetan RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Ítems listos para la UI: clave SIN-42, tipo, estado, responsables, etiquetas.
create view pm.v_work_items with (security_invoker = true) as
select w.id, p.identifier || '-' || w.sequence_id as key, w.project_id, p.name as project_name,
       w.module_id, coalesce(m.name, mt.name) as module_name, m.iteration as module_iteration,
       w.parent_id, w.class, t.name as type_name, w.name, s.name as state_name, s."group" as state_group,
       w.priority, w.start_date, w.target_date, w.actual_start, w.actual_end, w.progress,
       w.standard_workdays, w.duration_factor, w.duration_workdays, w.iteration, w.repeats_id,
       coalesce((select array_agg(a.person_id) from pm.work_item_assignees a where a.work_item_id = w.id), '{}') as assignee_ids,
       coalesce((select array_agg(l.label_id) from pm.work_item_labels l where l.work_item_id = w.id), '{}') as label_ids,
       w.sort_order, w.created_at, w.updated_at
  from pm.work_items w
  join pm.projects p on p.id = w.project_id
  join pm.work_item_types t on t.id = w.type_id
  join pm.states s on s.id = w.state_id
  left join pm.modules m on m.id = w.module_id
  left join pm.module_types mt on mt.id = m.module_type_id
 where w.deleted_at is null;

-- Cronograma: planillado (línea base 1) vs última versión vs vigente vs real.
create view pm.v_schedule with (security_invoker = true) as
with b as (
  select bi.work_item_id,
         (array_agg(bi.start_date  order by bl.number))[1]      as baseline_start,
         (array_agg(bi.target_date order by bl.number))[1]      as baseline_end,
         (array_agg(bi.target_date order by bl.number desc))[1] as last_baseline_end,
         count(*) as baseline_count
    from pm.baseline_items bi join pm.baselines bl on bl.id = bi.baseline_id
   group by bi.work_item_id
)
select w.id as work_item_id, w.project_id, w.module_id, w.parent_id, w.class, w.name, w.iteration,
       s.name as state_name, s."group" as state_group,
       b.baseline_start, b.baseline_end, b.last_baseline_end, coalesce(b.baseline_count, 0) as baseline_count,
       w.start_date, w.target_date, w.actual_start, w.actual_end,
       pm.workdays_between(c.cal, b.baseline_end, coalesce(w.actual_end, w.target_date)) as finish_variance_workdays,
       case when w.actual_end is not null and b.baseline_end is not null then w.actual_end <= b.baseline_end end as on_time,
       (s."group" not in ('completed','cancelled') and w.target_date < current_date) as overdue
  from pm.work_items w
  join pm.states s on s.id = w.state_id
  left join b on b.work_item_id = w.id
  cross join lateral (select pm.project_calendar(w.project_id) cal) c
 where w.deleted_at is null;

-- Etapas con avance, entregables e incidencias.
create view pm.v_module_overview with (security_invoker = true) as
select m.id as module_id, m.project_id, p.identifier, p.name as project_name, mt.name as module_type, mt.sort_order as module_sort,
       m.iteration, s.name as state_name, s."group" as state_group, m.lead_id,
       m.start_date, m.target_date, m.actual_start, m.actual_end,
       coalesce(k.items, 0) items, coalesce(k.done, 0) items_done, coalesce(k.overdue, 0) items_overdue,
       coalesce(k.deliverables, 0) deliverables, coalesce(k.open_issues, 0) open_issues
  from pm.modules m
  join pm.projects p on p.id = m.project_id
  join pm.module_types mt on mt.id = m.module_type_id
  join pm.states s on s.id = m.state_id
  left join lateral (
    select count(*) filter (where w.class not in ('epic')) items,
           count(*) filter (where w.class not in ('epic') and ws."group" = 'completed') done,
           count(*) filter (where w.class not in ('epic') and ws."group" not in ('completed','cancelled') and w.target_date < current_date) overdue,
           count(*) filter (where w.class = 'deliverable') deliverables,
           count(*) filter (where w.class = 'issue' and ws."group" not in ('completed','cancelled')) open_issues
      from pm.work_items w join pm.states ws on ws.id = w.state_id
     where w.module_id = m.id and w.deleted_at is null
  ) k on true
 where m.deleted_at is null;

-- Entregables: planillado vs vigente vs real, retraso y % de planos con cambio.
create view pm.v_deliverable_status with (security_invoker = true) as
select w.id as work_item_id, w.project_id, w.module_id, w.name, s.name as state_name, s."group" as state_group,
       d.committed_due, w.target_date as forecast_due, w.actual_end as delivered_on,
       d.sheets_planned, d.sheets_delivered, d.sheets_changed,
       case when w.actual_end is not null and d.committed_due is not null then w.actual_end <= d.committed_due end as on_time,
       case when d.committed_due is null then null
            when w.actual_end is not null then greatest(pm.workdays_between(c.cal, d.committed_due, w.actual_end), 0)
            when s."group" in ('completed','cancelled') then null
            else greatest(pm.workdays_between(c.cal, d.committed_due, current_date), 0) end as delay_workdays,
       case when d.sheets_delivered > 0 and d.sheets_changed is not null
            then round(d.sheets_changed::numeric / d.sheets_delivered, 4) end as changed_sheets_ratio,
       case when s."group" = 'cancelled' then 'n/a'
            when w.actual_end > d.committed_due then 'late_delivered'
            when w.actual_end is null and s."group" <> 'completed' and d.committed_due < current_date then 'overdue'
            when w.actual_end is null and w.target_date > d.committed_due then 'at_risk'
            else 'ok' end as alert,
       (select count(*) from pm.deliverable_revisions r where r.work_item_id = w.id) as revision_count
  from pm.work_items w
  join pm.deliverable_details d on d.work_item_id = w.id
  join pm.states s on s.id = w.state_id
  cross join lateral (select pm.project_calendar(w.project_id) cal) c
 where w.deleted_at is null;

-- Carga por persona hoy (umbrales en settings 'load_bands').
create view pm.v_person_load with (security_invoker = true) as
with a as (
  select person_id, count(distinct project_id) projects, sum(allocation_pct) allocation_pct
    from pm.assignments
   where status = 'active' and (start_date is null or start_date <= current_date)
     and (end_date is null or end_date >= current_date)
   group by person_id
)
select pe.id as person_id, pe.full_name, r.name as role_name, pe.active, pe.capacity_pct,
       coalesce(a.projects, 0) active_projects, coalesce(a.allocation_pct, 0) allocation_pct,
       (select count(*) from pm.projects p join pm.states s on s.id = p.state_id
         where p.lead_id = pe.id and s."group" = 'started' and p.deleted_at is null) as projects_led_active,
       case when a.allocation_pct is null then 'unassigned'
            when a.allocation_pct > coalesce((st.value ->> 'over')::numeric, 100) * pe.capacity_pct / 100 then 'over'
            when a.allocation_pct >= coalesce((st.value ->> 'high')::numeric, 80) * pe.capacity_pct / 100 then 'high'
            else 'available' end as load_band,
       (select count(*) from pm.work_item_assignees x join pm.work_items w on w.id = x.work_item_id
          join pm.states s on s.id = w.state_id
         where x.person_id = pe.id and w.deleted_at is null and s."group" not in ('completed','cancelled')
           and w.target_date < current_date) as overdue_items
  from pm.people pe
  left join pm.roles r on r.id = pe.role_id
  left join a on a.person_id = pe.id
  left join pm.workspace_members wm on wm.person_id = pe.id
  left join pm.settings st on st.workspace_id = wm.workspace_id and st.key = 'load_bands';

-- Calibración: duración real vs estándar ideal × factores, separando casos
-- "ideales" (sin reproceso y responsable con ≤ 1 proyecto simultáneo).
create view pm.v_duration_samples with (security_invoker = true) as
select w.id as work_item_id, w.project_id, w.template_item_id, w.standard_workdays, w.duration_factor,
       w.standard_workdays * coalesce(w.duration_factor, 1) as expected_workdays,
       pm.workdays_between(c.cal, w.actual_start, w.actual_end + 1) as actual_workdays,
       (w.iteration > 1 or m.iteration > 1) as had_rework,
       conc.n as concurrent_projects,
       (w.iteration = 1 and coalesce(m.iteration, 1) = 1 and coalesce(conc.n, 1) <= 1) as is_ideal_case,
       p.complexity_level, p.segment_id
  from pm.work_items w
  join pm.projects p on p.id = w.project_id
  left join pm.modules m on m.id = w.module_id
  cross join lateral (select pm.project_calendar(w.project_id) cal) c
  left join lateral (
    select max(cnt) n from (
      select x.person_id, count(distinct a.project_id) cnt
        from pm.work_item_assignees x
        join pm.assignments a on a.person_id = x.person_id and a.allocation_pct > 0
         and (a.start_date is null or a.start_date <= w.actual_end)
         and (a.end_date is null or a.end_date >= w.actual_start)
       where x.work_item_id = w.id group by x.person_id) z
  ) conc on true
 where w.deleted_at is null and w.class in ('task','deliverable')
   and w.actual_start is not null and w.actual_end is not null and w.standard_workdays > 0;

create view pm.v_duration_calibration with (security_invoker = true) as
select i.id as template_item_id, i.version_id, i.wbs, i.title, i.standard_workdays,
       count(sm.*) as samples,
       count(sm.*) filter (where sm.is_ideal_case) as ideal_samples,
       round((percentile_cont(0.5) within group (order by sm.actual_workdays / nullif(sm.expected_workdays, 0)))::numeric, 2) as median_ratio_all,
       round((percentile_cont(0.5) within group (order by sm.actual_workdays / nullif(sm.expected_workdays, 0))
              filter (where sm.is_ideal_case))::numeric, 2) as median_ratio_ideal,
       case when count(sm.*) filter (where sm.is_ideal_case) >= 3 then
         round((i.standard_workdays * percentile_cont(0.5) within group (order by sm.actual_workdays / nullif(sm.expected_workdays, 0))
                filter (where sm.is_ideal_case))::numeric, 1) end as suggested_standard_workdays,
       e.estimates, e.min_estimate, e.avg_estimate, e.max_estimate
  from pm.template_items i
  left join pm.v_duration_samples sm on sm.template_item_id = i.id
  left join lateral (
    select count(*) estimates, min(estimated_workdays) min_estimate, round(avg(estimated_workdays), 1) avg_estimate,
           max(estimated_workdays) max_estimate
      from pm.activity_estimates x where x.template_item_id = i.id
  ) e on true
 where i.class not in ('epic','milestone')
 group by i.id, e.estimates, e.min_estimate, e.avg_estimate, e.max_estimate;

-- Calidad de datos.
create view pm.v_data_quality with (security_invoker = true) as
select 'module' entity, m.id, m.project_id, 'fecha fin antes del inicio' issue from pm.modules m where m.target_date < m.start_date
union all
select 'deliverable', w.id, w.project_id, 'entregado/aprobado sin fecha real'
  from pm.work_items w join pm.states s on s.id = w.state_id
 where w.class = 'deliverable' and s."group" = 'completed' and w.actual_end is null and w.deleted_at is null
union all
select 'deliverable', d.work_item_id, w.project_id, 'más planos entregados que planillados'
  from pm.deliverable_details d join pm.work_items w on w.id = d.work_item_id where d.sheets_delivered > d.sheets_planned
union all
select 'project', p.id, p.id, 'proyecto activo sin líder'
  from pm.projects p join pm.states s on s.id = p.state_id where s."group" = 'started' and p.lead_id is null and p.deleted_at is null
union all
select 'project', p.id, p.id, 'proyecto sin segmento (VIS / NO VIS)'
  from pm.projects p join pm.states s on s.id = p.state_id where s."group" = 'started' and p.segment_id is null and p.deleted_at is null
union all
select 'assignment', a.id, a.project_id, 'asignación activa con 0% de dedicación'
  from pm.assignments a where a.status = 'active' and a.allocation_pct = 0
union all
select 'duration_factor', f.id, null, 'factor supuesto, pendiente de calibrar'
  from pm.duration_factors f where not f.is_calibrated;
