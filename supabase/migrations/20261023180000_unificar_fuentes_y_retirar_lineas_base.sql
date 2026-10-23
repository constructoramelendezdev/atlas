-- D13 y D14 de la deuda técnica: una sola fuente para cada dato.
--
-- D13 · Se retiran las líneas base (fotos del cronograma). Las versiones publicadas
--       (pm.date_releases) ya cubren ese papel; instantiate_template y repeat_epic dejan de crearlas.
-- D14 · La fecha planillada vive solo en work_items.original_target (la V1 publicada) y los planos
--       entregados/con cambios solo en work_items. Se borran los espejos de deliverable_details.

-- 0. Seguro: si algún dato solo existía en el espejo, pasa a su fuente única antes de borrar ----
alter table pm.work_items disable trigger work_items_activity;
update pm.work_items w
   set sheets_delivered = coalesce(w.sheets_delivered, d.sheets_delivered),
       sheets_changed   = coalesce(w.sheets_changed, d.sheets_changed)
  from pm.deliverable_details d
 where d.work_item_id = w.id
   and ((w.sheets_delivered is null and d.sheets_delivered is not null)
     or (w.sheets_changed is null and d.sheets_changed is not null));
update pm.work_items w set original_target = d.committed_due
  from pm.deliverable_details d
 where d.work_item_id = w.id and w.original_target is null and d.committed_due is not null;
alter table pm.work_items enable trigger work_items_activity;

-- 1. instantiate_template: ya no crea línea base
CREATE OR REPLACE FUNCTION pm.instantiate_template(p_project uuid, p_version uuid, p_start date, p_module uuid DEFAULT NULL::uuid, p_apply_factors boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  return v_module;
end $function$;

-- 1. repeat_epic: ya no crea línea base. Además pasa a SECURITY DEFINER con verificación de permiso:
--    el botón «Repetir capítulo» fallaba (permission denied for function rollup_module) desde que
--    rollup_module dejó de ser ejecutable por los usuarios.
CREATE OR REPLACE FUNCTION pm.repeat_epic(p_item uuid, p_start date, p_reason uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_src pm.work_items; v_cal uuid; v_iter smallint; v_root uuid;
begin
  select * into v_src from pm.work_items where id = p_item and deleted_at is null;
  if v_src.id is null then raise exception 'Ítem % no existe', p_item; end if;
  perform pm.assert_can_edit(v_src.project_id);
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
  return v_root;
end $function$;

-- 2. Vistas: leen las fuentes únicas (los nombres de columna no cambian)

create or replace view pm.v_item_schedule as  SELECT w.id AS work_item_id,
    COALESCE(w.original_target, w.target_date) AS planned,
        CASE
            WHEN w.start_date IS NOT NULL AND w.target_date IS NOT NULL THEN pm.workdays_between(c.cal, w.start_date, w.target_date) + 1
            ELSE NULL::integer
        END AS duration_wd,
        CASE
            WHEN w.actual_end IS NOT NULL AND COALESCE(w.original_target, w.target_date) IS NOT NULL THEN pm.workdays_between(c.cal, COALESCE(w.original_target, w.target_date), w.actual_end)
            ELSE NULL::integer
        END AS variance_wd,
        CASE
            WHEN w.actual_end IS NULL AND COALESCE(w.original_target, w.target_date) < CURRENT_DATE AND (s."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) THEN pm.workdays_between(c.cal, COALESCE(w.original_target, w.target_date), CURRENT_DATE)
            ELSE NULL::integer
        END AS late_wd
   FROM pm.work_items w
     JOIN pm.states s ON s.id = w.state_id
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c
  WHERE w.deleted_at IS NULL AND w.class <> 'epic'::pm.item_class;

create or replace view pm.v_factor_calibration as  WITH s AS (
         SELECT p.workspace_id,
            p.complexity_level,
            p.segment_id,
            pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, w.actual_end)::numeric AS act,
            pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, COALESCE(w.original_target, w.target_date))::numeric AS plan
           FROM pm.work_items w
             JOIN pm.projects p ON p.id = w.project_id AND p.deleted_at IS NULL
          WHERE w.deleted_at IS NULL AND (w.class <> ALL (ARRAY['epic'::pm.item_class, 'milestone'::pm.item_class])) AND w.start_date IS NOT NULL AND w.actual_end IS NOT NULL AND COALESCE(w.original_target, w.target_date) IS NOT NULL
        ), r AS (
         SELECT s.workspace_id,
            s.complexity_level,
            s.segment_id,
            s.act,
            s.plan,
            s.act / NULLIF(s.plan, 0::numeric) AS ratio
           FROM s
          WHERE s.plan > 0::numeric
        )
 SELECT f.id AS factor_id,
    f.workspace_id,
    f.dimension,
    f.complexity_level,
    f.segment_id,
    f.factor,
    f.is_calibrated,
    count(r.ratio) AS samples,
    round(percentile_cont(0.5::double precision) WITHIN GROUP (ORDER BY (r.ratio::double precision))::numeric, 2) AS median_ratio,
        CASE
            WHEN count(r.ratio) >= 8 THEN round(percentile_cont(0.5::double precision) WITHIN GROUP (ORDER BY (r.ratio::double precision))::numeric, 2)
            ELSE NULL::numeric
        END AS suggested
   FROM pm.duration_factors f
     LEFT JOIN r ON r.workspace_id = f.workspace_id AND (f.dimension = 'complexity'::pm.factor_dimension AND r.complexity_level = f.complexity_level OR f.dimension = 'segment'::pm.factor_dimension AND r.segment_id = f.segment_id)
  WHERE f.module_type_id IS NULL AND f.template_item_id IS NULL
  GROUP BY f.id;

create or replace view pm.v_deliverable_status as  SELECT w.id AS work_item_id,
    w.project_id,
    w.module_id,
    w.name,
    s.name AS state_name,
    s."group" AS state_group,
    w.original_target AS committed_due,
    w.target_date AS forecast_due,
    w.actual_end AS delivered_on,
    d.sheets_planned,
    w.sheets_delivered,
    w.sheets_changed,
        CASE
            WHEN w.actual_end IS NOT NULL AND w.original_target IS NOT NULL THEN w.actual_end <= w.original_target
            ELSE NULL::boolean
        END AS on_time,
        CASE
            WHEN w.original_target IS NULL THEN NULL::integer
            WHEN w.actual_end IS NOT NULL THEN GREATEST(pm.workdays_between(c.cal, w.original_target, w.actual_end), 0)
            WHEN s."group" = ANY (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group]) THEN NULL::integer
            ELSE GREATEST(pm.workdays_between(c.cal, w.original_target, CURRENT_DATE), 0)
        END AS delay_workdays,
        CASE
            WHEN w.sheets_delivered > 0 AND w.sheets_changed IS NOT NULL THEN round(w.sheets_changed::numeric / w.sheets_delivered::numeric, 4)
            ELSE NULL::numeric
        END AS changed_sheets_ratio,
        CASE
            WHEN s."group" = 'cancelled'::pm.state_group THEN 'n/a'::text
            WHEN w.actual_end > w.original_target THEN 'late_delivered'::text
            WHEN w.actual_end IS NULL AND s."group" <> 'completed'::pm.state_group AND w.original_target < CURRENT_DATE THEN 'overdue'::text
            WHEN w.actual_end IS NULL AND w.target_date > w.original_target THEN 'at_risk'::text
            ELSE 'ok'::text
        END AS alert,
    ( SELECT count(*) AS count
           FROM pm.deliverable_revisions r
          WHERE r.work_item_id = w.id) AS revision_count
   FROM pm.work_items w
     JOIN pm.deliverable_details d ON d.work_item_id = w.id
     JOIN pm.states s ON s.id = w.state_id
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c
  WHERE w.deleted_at IS NULL;

create or replace view pm.v_data_quality as  SELECT 'module'::text AS entity,
    m.id,
    m.project_id,
    'fecha fin antes del inicio'::text AS issue
   FROM pm.modules m
  WHERE m.target_date < m.start_date
UNION ALL
 SELECT 'deliverable'::text AS entity,
    w.id,
    w.project_id,
    'entregado/aprobado sin fecha real'::text AS issue
   FROM pm.work_items w
     JOIN pm.states s ON s.id = w.state_id
  WHERE w.class = 'deliverable'::pm.item_class AND s."group" = 'completed'::pm.state_group AND w.actual_end IS NULL AND w.deleted_at IS NULL
UNION ALL
 SELECT 'deliverable'::text AS entity,
    d.work_item_id AS id,
    w.project_id,
    'más planos entregados que planillados'::text AS issue
   FROM pm.deliverable_details d
     JOIN pm.work_items w ON w.id = d.work_item_id
  WHERE w.sheets_delivered > d.sheets_planned
UNION ALL
 SELECT 'project'::text AS entity,
    p.id,
    p.id AS project_id,
    'proyecto activo sin líder'::text AS issue
   FROM pm.projects p
     JOIN pm.states s ON s.id = p.state_id
  WHERE s."group" = 'started'::pm.state_group AND p.lead_id IS NULL AND p.deleted_at IS NULL
UNION ALL
 SELECT 'project'::text AS entity,
    p.id,
    p.id AS project_id,
    'proyecto sin segmento (VIS / NO VIS)'::text AS issue
   FROM pm.projects p
     JOIN pm.states s ON s.id = p.state_id
  WHERE s."group" = 'started'::pm.state_group AND p.segment_id IS NULL AND p.deleted_at IS NULL
UNION ALL
 SELECT 'assignment'::text AS entity,
    a.id,
    a.project_id,
    'asignación activa con 0% de dedicación'::text AS issue
   FROM pm.assignments a
  WHERE a.status = 'active'::text AND a.allocation_pct = 0::numeric
UNION ALL
 SELECT 'duration_factor'::text AS entity,
    f.id,
    NULL::uuid AS project_id,
    'factor supuesto, pendiente de calibrar'::text AS issue
   FROM pm.duration_factors f
  WHERE NOT f.is_calibrated;

-- v_schedule: sus columnas «baseline_*» ahora salen de la V1 y de las versiones publicadas.
create or replace view pm.v_schedule as
 SELECT w.id AS work_item_id,
    w.project_id,
    w.module_id,
    w.parent_id,
    w.class,
    w.name,
    w.iteration,
    s.name AS state_name,
    s."group" AS state_group,
    v1.start_date AS baseline_start,          -- inicio de la V1 publicada
    w.original_target AS baseline_end,        -- fin de la V1 publicada
    w.published_target AS last_baseline_end,  -- fin de la última versión publicada
    w.published_version::bigint AS baseline_count,  -- versiones publicadas
    w.start_date,
    w.target_date,
    w.actual_start,
    w.actual_end,
    pm.workdays_between(c.cal, w.original_target, COALESCE(w.actual_end, w.target_date)) AS finish_variance_workdays,
        CASE
            WHEN w.actual_end IS NOT NULL AND w.original_target IS NOT NULL THEN w.actual_end <= w.original_target
            ELSE NULL::boolean
        END AS on_time,
    (s."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) AND w.target_date < CURRENT_DATE AS overdue
   FROM pm.work_items w
     JOIN pm.states s ON s.id = w.state_id
     LEFT JOIN pm.date_release_items v1 ON v1.work_item_id = w.id AND v1.version = 1
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c
  WHERE w.deleted_at IS NULL;

-- 3. Funciones
CREATE OR REPLACE FUNCTION pm.set_item_type(p_item uuid, p_type uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_new pm.item_class; v_old pm.item_class;
begin
  select class into v_old from pm.work_items where id = p_item;
  select class into v_new from pm.work_item_types where id = p_type;
  if v_new is null then raise exception 'Tipo % no existe', p_type; end if;
  if v_old = 'deliverable' and v_new <> 'deliverable' then delete from pm.deliverable_details where work_item_id = p_item; end if;
  if v_old = 'issue' and v_new <> 'issue' then delete from pm.issue_details where work_item_id = p_item; end if;
  update pm.work_items set type_id = p_type where id = p_item;
  if v_new = 'deliverable' and v_old <> 'deliverable' then
    insert into pm.deliverable_details (work_item_id) values (p_item) on conflict do nothing;
  end if;
  if v_new = 'issue' and v_old <> 'issue' then
    insert into pm.issue_details (work_item_id) values (p_item) on conflict do nothing;
  end if;
  return v_new::text;
end $function$;

CREATE OR REPLACE FUNCTION pm.import_payload(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  src  text := coalesce(p ->> 'source', 'legacy');
  ws   uuid;
  r    jsonb; c jsonb;
  v_id uuid; v_id2 uuid; v_cal uuid;
  k    text;
  n    jsonb := '{}'::jsonb;
begin
  perform set_config('pm.source', 'import', true);

  -- Workspace y equipos -----------------------------------------------------------
  insert into pm.workspaces (name, slug, timezone)
  values (p -> 'workspace' ->> 'name', p -> 'workspace' ->> 'slug', coalesce(p -> 'workspace' ->> 'timezone', 'America/Bogota'))
  on conflict (slug) do update set name = excluded.name, timezone = excluded.timezone
  returning id into ws;

  for r in select * from jsonb_array_elements(coalesce(p -> 'teams', '[]')) loop
    insert into pm.teams (workspace_id, key, name, description) values (ws, r ->> 'key', r ->> 'name', r ->> 'description')
    on conflict (workspace_id, key) do update set name = excluded.name, description = coalesce(excluded.description, pm.teams.description);
  end loop;

  -- Calendario y ajustes ------------------------------------------------------------
  if p ? 'calendar' then
    c := p -> 'calendar';
    insert into pm.calendars (workspace_id, name, workdays)
    values (ws, c ->> 'name', coalesce((select array_agg(x::smallint) from jsonb_array_elements_text(c -> 'workdays') x), '{1,2,3,4,5}'))
    on conflict (workspace_id, name) do update set workdays = excluded.workdays
    returning id into v_cal;
    if coalesce((c ->> 'is_default')::boolean, false) then
      update pm.calendars set is_default = false where workspace_id = ws and is_default and id <> v_cal;
      update pm.calendars set is_default = true where id = v_cal;
    end if;
    insert into pm.calendar_exceptions (calendar_id, day, is_workday, name)
    select v_cal, (e ->> 'day')::date, coalesce((e ->> 'is_workday')::boolean, false), e ->> 'name'
      from jsonb_array_elements(coalesce(c -> 'exceptions', '[]')) e
    on conflict (calendar_id, day) do update set is_workday = excluded.is_workday, name = excluded.name;
  end if;

  for r in select * from jsonb_array_elements(coalesce(p -> 'settings', '[]')) loop
    insert into pm.settings (workspace_id, key, value, description) values (ws, r ->> 'key', r -> 'value', r ->> 'description')
    on conflict (workspace_id, key) do update set value = excluded.value, description = coalesce(excluded.description, pm.settings.description);
  end loop;

  -- Catálogos ---------------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'roles', '[]')) loop
    v_id := pm._role(ws, r ->> 'name');
    update pm.roles set sort_order = coalesce((r ->> 'sort')::numeric, sort_order) where id = v_id;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'lookups', '[]')) loop
    v_id := pm._lookup(ws, r ->> 'kind', r ->> 'name');
    update pm.lookups set sort_order = coalesce((r ->> 'sort')::numeric, sort_order) where id = v_id;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'labels', '[]')) loop
    v_id := pm._label(ws, r ->> 'path');
    update pm.labels set color = coalesce(r ->> 'color', color), sort_order = coalesce((r ->> 'sort')::numeric, sort_order) where id = v_id;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'locations', '[]')) loop
    v_id := pm._location(ws, r ->> 'name');
    update pm.locations l
       set aliases = (select coalesce(array_agg(distinct a), '{}') from (
                        select unnest(l.aliases) a union select jsonb_array_elements_text(coalesce(r -> 'aliases', '[]'))) s
                      where pm.norm(a) <> pm.norm(l.name))
     where l.id = v_id;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'complexity_levels', '[]')) loop
    insert into pm.complexity_levels (workspace_id, level, name, description)
    values (ws, (r ->> 'level')::smallint, r ->> 'name', r ->> 'description')
    on conflict (workspace_id, level) do update set name = excluded.name, description = excluded.description;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'module_types', '[]')) loop
    insert into pm.module_types (workspace_id, name, sort_order, is_repeatable, color, description)
    values (ws, r ->> 'name', coalesce((r ->> 'sort')::numeric, 0), coalesce((r ->> 'is_repeatable')::boolean, false), r ->> 'color', r ->> 'description')
    on conflict (workspace_id, pm.norm(name)) do update
      set sort_order = excluded.sort_order, is_repeatable = excluded.is_repeatable,
          color = coalesce(excluded.color, pm.module_types.color), description = coalesce(excluded.description, pm.module_types.description);
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'states', '[]')) loop
    insert into pm.states (workspace_id, scope, name, "group", sequence, color)
    values (ws, (r ->> 'scope')::pm.state_scope, r ->> 'name', (r ->> 'group')::pm.state_group, coalesce((r ->> 'sort')::numeric, 0), r ->> 'color')
    on conflict (workspace_id, scope, pm.norm(name)) do update
      set "group" = excluded."group", sequence = excluded.sequence, color = coalesce(excluded.color, pm.states.color)
    returning id into v_id;
    if coalesce((r ->> 'is_default')::boolean, false) then
      update pm.states set is_default = false where workspace_id = ws and scope = (r ->> 'scope')::pm.state_scope and is_default and id <> v_id;
      update pm.states set is_default = true where id = v_id;
    end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'work_item_types', '[]')) loop
    insert into pm.work_item_types (workspace_id, class, name, icon, color, sort_order)
    values (ws, (r ->> 'class')::pm.item_class, r ->> 'name', r ->> 'icon', r ->> 'color', coalesce((r ->> 'sort')::numeric, 0))
    on conflict (workspace_id, pm.norm(name)) do update
      set class = excluded.class, icon = coalesce(excluded.icon, pm.work_item_types.icon),
          color = coalesce(excluded.color, pm.work_item_types.color), sort_order = excluded.sort_order
    returning id into v_id;
    if coalesce((r ->> 'is_default')::boolean, false) then
      update pm.work_item_types set is_default = false where workspace_id = ws and is_default and id <> v_id;
      update pm.work_item_types set is_default = true where id = v_id;
    end if;
  end loop;

  -- Personas ----------------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'people', '[]')) loop
    v_id := pm._person(src, r ->> 'key');
    if v_id is null then
      insert into pm.people (full_name, short_code, email, role_id, hired_on, active, notes)
      values (r ->> 'full_name', nullif(r ->> 'short_code', ''), nullif(r ->> 'email', ''), pm._role(ws, r ->> 'role'),
              pm._d(r ->> 'hired_on'), coalesce((r ->> 'active')::boolean, true), r ->> 'notes')
      returning id into v_id;
    else
      update pm.people
         set short_code = coalesce(short_code, nullif(r ->> 'short_code', '')), email = coalesce(email, nullif(r ->> 'email', '')),
             role_id = coalesce(pm._role(ws, r ->> 'role'), role_id), hired_on = coalesce(pm._d(r ->> 'hired_on'), hired_on),
             active = coalesce((r ->> 'active')::boolean, active)
       where id = v_id;
    end if;
    insert into pm.workspace_members (workspace_id, person_id, role, is_active)
    values (ws, v_id, coalesce((r ->> 'workspace_role')::pm.member_role, 'member'), coalesce((r ->> 'active')::boolean, true))
    on conflict (workspace_id, person_id) do update set is_active = excluded.is_active;
    perform pm._remember(src, 'person', pm.norm(r ->> 'key'), v_id);
    for k in select jsonb_array_elements_text(coalesce(r -> 'aliases', '[]')) loop
      perform pm._remember(src, 'person', pm.norm(k), v_id);
    end loop;
  end loop;
  n := n || jsonb_build_object('people', jsonb_array_length(coalesce(p -> 'people', '[]')));

  -- Proyectos ---------------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'macroprojects', '[]')) loop
    perform pm._macroproject(ws, r ->> 'name');
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'projects', '[]')) loop
    v_id := pm._project(ws, src, r ->> 'key');
    if v_id is null then
      insert into pm.projects (workspace_id, name, identifier, state_id) values (ws, r ->> 'name', nullif(r ->> 'identifier', ''),
             pm._state(ws, 'project', r ->> 'state'))
      returning id into v_id;
    end if;
    update pm.projects
       set code = coalesce(code, case when not exists (select 1 from pm.projects x where x.workspace_id = ws and x.code = r ->> 'code')
                                       then nullif(r ->> 'code', '') end),
           team_id = coalesce((select id from pm.teams where workspace_id = ws and key = r ->> 'team'), team_id),
           macroproject_id = coalesce(pm._macroproject(ws, r ->> 'macroproject'), macroproject_id),
           project_type_id = coalesce(pm._lookup(ws, 'project_type', r ->> 'type'), project_type_id),
           segment_id = coalesce(pm._lookup(ws, 'segment', r ->> 'segment'), segment_id),
           location_id = coalesce(pm._location(ws, r ->> 'location'), location_id),
           state_id = coalesce(pm._state(ws, 'project', r ->> 'state'), state_id),
           priority = coalesce((r ->> 'priority')::pm.priority, priority),
           complexity_level = coalesce((r ->> 'complexity')::smallint, complexity_level),
           complexity_note = coalesce(r ->> 'complexity_note', complexity_note),
           lead_id = coalesce(pm._person(src, r ->> 'lead'), lead_id),
           start_date = coalesce(pm._d(r ->> 'start_date'), start_date),
           target_date = coalesce(pm._d(r ->> 'target_date'), target_date)
     where id = v_id;
    for c in select * from jsonb_array_elements(coalesce(r -> 'members', '[]')) loop
      v_id2 := pm._person(src, c ->> 'person');
      if v_id2 is not null then
        insert into pm.project_members (project_id, person_id, role)
        values (v_id, v_id2, coalesce((c ->> 'role')::pm.member_role, 'member'))
        on conflict (project_id, person_id) do nothing;
      end if;
    end loop;
    perform pm._remember(src, 'project', pm.norm(r ->> 'key'), v_id);
  end loop;
  n := n || jsonb_build_object('projects', jsonb_array_length(coalesce(p -> 'projects', '[]')));

  for r in select * from jsonb_array_elements(coalesce(p -> 'project_register', '[]')) loop
    v_id := pm._mapped(src, 'project_register', r ->> 'key');
    if v_id is null then
      insert into pm.project_register (workspace_id, name) values (ws, r ->> 'name') returning id into v_id;
      perform pm._remember(src, 'project_register', r ->> 'key', v_id);
    end if;
    update pm.project_register
       set register_no = (r ->> 'register_no')::int, macroproject_id = pm._macroproject(ws, r ->> 'macroproject'),
           parent_lot = r ->> 'parent_lot', parcel = r ->> 'parcel', name = r ->> 'name',
           lifecycle_id = pm._lookup(ws, 'project_lifecycle', r ->> 'lifecycle'),
           residential_groups = (r ->> 'residential_groups')::int, building_typologies = (r ->> 'building_typologies')::int,
           buildings = (r ->> 'buildings')::int, housing_units = (r ->> 'housing_units')::int,
           lot_area_m2 = pm._n(r ->> 'lot_area_m2'), footprint_m2 = pm._n(r ->> 'footprint_m2'),
           built_area_m2 = pm._n(r ->> 'built_area_m2'), sellable_area_m2 = pm._n(r ->> 'sellable_area_m2'),
           responsible_id = pm._person(src, r ->> 'responsible')
     where id = v_id;
  end loop;
  update pm.project_register rg set project_id = pr.id
    from pm.projects pr
   where rg.workspace_id = ws and pr.workspace_id = ws and rg.project_id is null and pm.norm(pr.name) = pm.norm(rg.name)
     and (select count(*) from pm.project_register x where x.workspace_id = ws and pm.norm(x.name) = pm.norm(rg.name)) = 1;
  n := n || jsonb_build_object('project_register', jsonb_array_length(coalesce(p -> 'project_register', '[]')));

  -- Etapas (módulos) --------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'modules', '[]')) loop
    v_id2 := pm._project(ws, src, r ->> 'project');
    if v_id2 is null then raise exception 'Etapa %: proyecto "%" no existe', r ->> 'key', r ->> 'project'; end if;
    insert into pm.modules (project_id, module_type_id, iteration, state_id, lead_id, start_date, target_date, actual_start, actual_end, description)
    values (v_id2, pm._module_type(ws, r ->> 'module_type'), coalesce((r ->> 'iteration')::smallint, 1),
            pm._state(ws, 'module', r ->> 'state'), pm._person(src, r ->> 'lead'),
            pm._d(r ->> 'start_date'), pm._d(r ->> 'target_date'), pm._d(r ->> 'actual_start'), pm._d(r ->> 'actual_end'), r ->> 'notes')
    on conflict (project_id, module_type_id, iteration) do update
      set state_id = coalesce(excluded.state_id, pm.modules.state_id), lead_id = coalesce(excluded.lead_id, pm.modules.lead_id),
          start_date = coalesce(excluded.start_date, pm.modules.start_date), target_date = coalesce(excluded.target_date, pm.modules.target_date),
          actual_start = coalesce(excluded.actual_start, pm.modules.actual_start), actual_end = coalesce(excluded.actual_end, pm.modules.actual_end),
          description = coalesce(excluded.description, pm.modules.description)
    returning id into v_id;
    perform pm._remember(src, 'module', r ->> 'key', v_id);
  end loop;
  n := n || jsonb_build_object('modules', jsonb_array_length(coalesce(p -> 'modules', '[]')));

  -- Plantillas --------------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'templates', '[]')) loop
    insert into pm.templates (workspace_id, module_type_id, name, description)
    values (ws, pm._module_type(ws, r ->> 'module_type'), r ->> 'name', r ->> 'description')
    on conflict (module_type_id, pm.norm(name)) do update set description = coalesce(excluded.description, pm.templates.description)
    returning id into v_id;
    insert into pm.template_versions (template_id, version, source, notes)
    values (v_id, (r ->> 'version')::int, r ->> 'source', r ->> 'notes')
    on conflict (template_id, version) do update set source = excluded.source, notes = excluded.notes
    returning id into v_id2;
    if coalesce((r ->> 'is_current')::boolean, true) then
      update pm.template_versions set is_current = false where template_id = v_id and id <> v_id2 and is_current;
      update pm.template_versions set is_current = true where id = v_id2;
    end if;
    for c in select * from jsonb_array_elements(coalesce(r -> 'items', '[]')) loop
      k := v_id2::text || ':' || (c ->> 'key');
      v_id := pm._mapped(src, 'template_item', k);
      if v_id is null then
        insert into pm.template_items (version_id, title) values (v_id2, c ->> 'title') returning id into v_id;
        perform pm._remember(src, 'template_item', k, v_id);
      end if;
      update pm.template_items
         set parent_id = case when c ->> 'parent' is null then null
                              else pm._mapped(src, 'template_item', v_id2::text || ':' || (c ->> 'parent')) end,
             wbs = c ->> 'wbs', class = (c ->> 'class')::pm.item_class, title = c ->> 'title', description = c ->> 'description',
             offset_workdays = coalesce((c ->> 'offset_workdays')::int, 0),
             standard_workdays = coalesce((c ->> 'standard_workdays')::numeric, 0),
             role_id = pm._role(ws, c ->> 'role'), sort_order = coalesce((c ->> 'sort')::numeric, 0)
       where id = v_id;
      insert into pm.template_item_labels (item_id, label_id)
      select v_id, pm._label(ws, x) from jsonb_array_elements_text(coalesce(c -> 'labels', '[]')) x on conflict do nothing;
    end loop;
    for c in select * from jsonb_array_elements(coalesce(r -> 'relations', '[]')) loop
      insert into pm.template_relations (from_id, to_id, type, lag_workdays)
      values (pm._mapped(src, 'template_item', v_id2::text || ':' || (c ->> 'from')),
              pm._mapped(src, 'template_item', v_id2::text || ':' || (c ->> 'to')),
              coalesce((c ->> 'type')::pm.relation_type, 'fs'), coalesce((c ->> 'lag_workdays')::int, 0))
      on conflict (from_id, to_id, type) do update set lag_workdays = excluded.lag_workdays;
    end loop;
    n := n || jsonb_build_object('template_items', jsonb_array_length(coalesce(r -> 'items', '[]')));
  end loop;

  -- Factores de duración ------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'duration_factors', '[]')) loop
    insert into pm.duration_factors (workspace_id, dimension, complexity_level, segment_id, module_type_id, factor, is_calibrated, note)
    values (ws, (r ->> 'dimension')::pm.factor_dimension, (r ->> 'complexity_level')::smallint,
            case when r ? 'segment' then pm._lookup(ws, 'segment', r ->> 'segment') end,
            case when r ? 'module_type' then pm._module_type(ws, r ->> 'module_type') end,
            (r ->> 'factor')::numeric, coalesce((r ->> 'is_calibrated')::boolean, false), r ->> 'note')
    on conflict (workspace_id, dimension, coalesce(complexity_level, -1),
                 coalesce(segment_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 coalesce(module_type_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 coalesce(template_item_id, '00000000-0000-0000-0000-000000000000'::uuid))
    do update set factor = excluded.factor, is_calibrated = excluded.is_calibrated, note = excluded.note;
  end loop;

  -- Work items ----------------------------------------------------------------------
  -- Orden del JSON: padres antes que hijos.
  for r in select * from jsonb_array_elements(coalesce(p -> 'work_items', '[]')) loop
    v_id2 := pm._project(ws, src, r ->> 'project');
    v_id := pm._mapped(src, 'work_item', r ->> 'key');
    if v_id is null then
      insert into pm.work_items (project_id, type_id, name, state_id)
      values (v_id2, pm._type(ws, r ->> 'type'), r ->> 'name', pm._state(ws, 'work_item', r ->> 'state'))
      returning id into v_id;
      perform pm._remember(src, 'work_item', r ->> 'key', v_id);
    end if;
    update pm.work_items
       set module_id = pm._mapped(src, 'module', r ->> 'module'),
           parent_id = pm._mapped(src, 'work_item', r ->> 'parent'),
           type_id = coalesce(pm._type(ws, r ->> 'type'), type_id), name = r ->> 'name', description = r ->> 'description',
           state_id = coalesce(pm._state(ws, 'work_item', r ->> 'state'), state_id),
           priority = coalesce((r ->> 'priority')::pm.priority, priority),
           start_date = pm._d(r ->> 'start_date'), target_date = pm._d(r ->> 'target_date'),
           actual_start = pm._d(r ->> 'actual_start'), actual_end = pm._d(r ->> 'actual_end'),
           progress = coalesce((r ->> 'progress')::smallint, progress)
     where id = v_id;
    insert into pm.work_item_assignees (work_item_id, person_id)
    select v_id, pm._person(src, x) from jsonb_array_elements_text(coalesce(r -> 'assignees', '[]')) x
     where pm._person(src, x) is not null on conflict do nothing;
    insert into pm.work_item_labels (work_item_id, label_id)
    select v_id, pm._label(ws, x) from jsonb_array_elements_text(coalesce(r -> 'labels', '[]')) x
     where pm.norm(x) is not null on conflict do nothing;

    if r ? 'deliverable' then
      c := r -> 'deliverable';
      insert into pm.deliverable_details (work_item_id, sheets_planned)
      values (v_id, (c ->> 'sheets_planned')::int)
      on conflict (work_item_id) do update set sheets_planned = excluded.sheets_planned;
      -- Fecha planillada = V1 (fin original) y planos: viven en work_items.
      update pm.work_items
         set original_target = coalesce(pm._d(c ->> 'committed_due'), original_target),
             sheets_delivered = (c ->> 'sheets_delivered')::int,
             sheets_changed = (c ->> 'sheets_changed')::int
       where id = v_id;
      if c ? 'revision' then
        insert into pm.deliverable_revisions (work_item_id, label, submitted_on, filing_number, sheets_changed, reason)
        values (v_id, coalesce(c -> 'revision' ->> 'label', 'R0'), pm._d(c -> 'revision' ->> 'submitted_on'),
                c -> 'revision' ->> 'filing_number', (c -> 'revision' ->> 'sheets_changed')::int, c -> 'revision' ->> 'reason')
        on conflict (work_item_id, label) do update
          set submitted_on = excluded.submitted_on, filing_number = excluded.filing_number,
              sheets_changed = excluded.sheets_changed, reason = excluded.reason;
      end if;
    end if;

    if r ? 'issue' then
      c := r -> 'issue';
      insert into pm.issue_details (work_item_id, reported_on, changed_drawings, sheets_affected, resolution)
      values (v_id, coalesce(pm._d(c ->> 'reported_on'), current_date), (c ->> 'changed_drawings')::boolean,
              (c ->> 'sheets_affected')::int, c ->> 'resolution')
      on conflict (work_item_id) do update
        set reported_on = excluded.reported_on, changed_drawings = excluded.changed_drawings,
            sheets_affected = excluded.sheets_affected, resolution = excluded.resolution;
    end if;

    for c in select * from jsonb_array_elements(coalesce(r -> 'external_refs', '[]')) loop
      v_id2 := pm._lookup(ws, 'external_system', c ->> 'system');
      if c ->> 'external_id' is not null then
        insert into pm.external_refs (entity, entity_id, system_id, external_id, url)
        values ('work_item', v_id, v_id2, c ->> 'external_id', c ->> 'url')
        on conflict (system_id, external_id) where external_id is not null
        do update set entity_id = excluded.entity_id, url = coalesce(excluded.url, pm.external_refs.url);
      else
        insert into pm.external_refs (entity, entity_id, system_id, url)
        values ('work_item', v_id, v_id2, c ->> 'url')
        on conflict (entity, entity_id, url) where url is not null do nothing;
      end if;
    end loop;
  end loop;
  n := n || jsonb_build_object('work_items', jsonb_array_length(coalesce(p -> 'work_items', '[]')));

  -- Asignaciones ------------------------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'assignments', '[]')) loop
    v_id2 := pm._project(ws, src, r ->> 'project');
    v_id := pm._mapped(src, 'assignment', r ->> 'key');
    if v_id is null then
      insert into pm.assignments (project_id, person_id) values (v_id2, pm._person(src, r ->> 'person')) returning id into v_id;
      perform pm._remember(src, 'assignment', r ->> 'key', v_id);
    end if;
    update pm.assignments
       set person_id = pm._person(src, r ->> 'person'), role_id = pm._role(ws, r ->> 'role'),
           function_id = pm._lookup(ws, 'project_function', r ->> 'function'),
           allocation_pct = coalesce(pm._n(r ->> 'allocation_pct'), 0),
           start_date = pm._d(r ->> 'start_date'), end_date = pm._d(r ->> 'end_date'),
           status = coalesce(r ->> 'status', 'active'), notes = r ->> 'notes'
     where id = v_id;
    -- Quien está asignado a un proyecto es miembro del proyecto.
    insert into pm.project_members (project_id, person_id, role)
    select v_id2, pm._person(src, r ->> 'person'), 'member' where pm._person(src, r ->> 'person') is not null
    on conflict do nothing;
  end loop;
  n := n || jsonb_build_object('assignments', jsonb_array_length(coalesce(p -> 'assignments', '[]')));

  -- Reporte semanal y lecciones -----------------------------------------------------
  for r in select * from jsonb_array_elements(coalesce(p -> 'weekly_updates', '[]')) loop
    v_id := pm._mapped(src, 'weekly_update', r ->> 'key');
    v_id2 := pm._project(ws, src, r ->> 'project');
    if v_id is null then
      insert into pm.weekly_updates (person_id, project_id, week_start, activities)
      values (pm._person(src, r ->> 'person'), v_id2, pm._d(r ->> 'week_start'), r ->> 'activities') returning id into v_id;
      perform pm._remember(src, 'weekly_update', r ->> 'key', v_id);
    end if;
    update pm.weekly_updates
       set person_id = pm._person(src, r ->> 'person'), project_id = v_id2, module_id = pm._mapped(src, 'module', r ->> 'module'),
           week_start = pm._d(r ->> 'week_start'), activities = r ->> 'activities', output = r ->> 'output',
           issues_handled = (r ->> 'issues_handled')::int, blockers = r ->> 'blockers'
     where id = v_id;
  end loop;
  n := n || jsonb_build_object('weekly_updates', jsonb_array_length(coalesce(p -> 'weekly_updates', '[]')));

  for r in select * from jsonb_array_elements(coalesce(p -> 'lessons', '[]')) loop
    v_id := pm._mapped(src, 'lesson', r ->> 'key');
    if v_id is null then
      insert into pm.lessons (workspace_id, lesson) values (ws, r ->> 'lesson') returning id into v_id;
      perform pm._remember(src, 'lesson', r ->> 'key', v_id);
    end if;
    update pm.lessons
       set project_id = pm._project(ws, src, r ->> 'project'), author_id = pm._person(src, r ->> 'author'),
           recorded_on = coalesce(pm._d(r ->> 'recorded_on'), recorded_on),
           category_id = pm._lookup(ws, 'lesson_category', r ->> 'category'), fact = r ->> 'fact', lesson = r ->> 'lesson',
           action = r ->> 'action', status_id = pm._lookup(ws, 'lesson_status', r ->> 'status')
     where id = v_id;
  end loop;

  -- Roll-up de etapas con ítems
  for v_id in select distinct w.module_id from pm.work_items w join pm.projects pr on pr.id = w.project_id
               where pr.workspace_id = ws and w.module_id is not null loop
    perform pm.rollup_module(v_id);
  end loop;

  return n;
end $function$;

-- 4. Fuera los espejos, los disparadores que los sincronizaban y las líneas base --------------
drop trigger if exists work_items_sync_committed on pm.work_items;
drop trigger if exists deliverable_details_protect on pm.deliverable_details;
drop function if exists pm.work_items_sync_committed();
drop function if exists pm.deliverables_protect_commitment();
alter table pm.deliverable_details
  drop column committed_due, drop column sheets_delivered, drop column sheets_changed;

drop function if exists pm.create_baseline(uuid, uuid, text, text);
drop function if exists pm.migrate_from_v1(jsonb);
drop table if exists pm.baseline_items;
drop table if exists pm.baselines;
