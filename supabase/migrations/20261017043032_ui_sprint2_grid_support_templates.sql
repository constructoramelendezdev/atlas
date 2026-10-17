-- Sprint UI 2: apoyo en ítems, lienzo 48×48 de widgets configurables,
-- tablero de inicio por proyecto y guardado atómico de plantillas.

-- 1. Responsable y apoyo ---------------------------------------------------------------
alter table pm.work_item_assignees
  add column if not exists kind text not null default 'owner' check (kind in ('owner', 'support'));
comment on column pm.work_item_assignees.kind is 'owner = responsable (uno por ítem en la UI); support = apoyo.';

-- 2. Widgets en cuadrícula -------------------------------------------------------------
alter table pm.dashboard_widgets drop constraint if exists dashboard_widgets_type_check;
alter table pm.dashboard_widgets add constraint dashboard_widgets_type_check
  check (type in ('kpi', 'bar', 'list', 'capacity', 'trend', 'query'));
alter table pm.dashboard_widgets
  add column if not exists x smallint not null default 0 check (x between 0 and 47),
  add column if not exists y smallint not null default 0 check (y between 0 and 47),
  add column if not exists w smallint not null default 12 check (w between 3 and 48),
  add column if not exists h smallint not null default 12 check (h between 3 and 48);
alter table pm.dashboard_widgets add constraint dashboard_widgets_in_grid check (x + w <= 48 and y + h <= 48);
comment on column pm.dashboard_widgets.config is
  'type=query: {src, filters:[{k,op,v}], logic, group, g2, agg, field, viz, top, sort, cols, useBoard}.';

-- 3. Alcance del tablero: espacio de trabajo o plantilla de inicio de proyecto -----------
alter table pm.dashboards
  add column if not exists scope text not null default 'workspace' check (scope in ('workspace', 'project'));
create unique index if not exists dashboards_project_home_uq on pm.dashboards (workspace_id) where scope = 'project';

-- Widgets del tablero general → consultas configurables en la cuadrícula
update pm.dashboard_widgets w set type = 'query', x = v.x, y = v.y, w = v.w, h = v.h, config = v.cfg::jsonb, title = v.title
  from pm.dashboards d,
  (values
    ('items_late', 'Ítems vencidos', 0, 0, 12, 9,
     '{"src":"items","filters":[{"k":"vencido","op":"=","v":"Sí"}],"agg":"count","viz":"kpi","group":"project","top":3,"tone":"bad"}'),
    ('items_due_7d', 'Vencen en 7 días', 12, 0, 12, 9,
     '{"src":"items","filters":[{"k":"target","op":"next","v":"7"},{"k":"open","op":"=","v":"Sí"}],"agg":"count","viz":"kpi","group":"project","top":3}'),
    ('people_over', 'Personas sobre su capacidad', 24, 0, 12, 9,
     '{"src":"people","filters":[{"k":"over","op":"=","v":"Sí"}],"agg":"count","viz":"kpi","group":"person","top":3,"ofTotal":true,"tone":"warn"}'),
    ('on_time_rate', 'Entregas a tiempo (90 días)', 36, 0, 12, 9,
     '{"src":"items","filters":[{"k":"actual","op":"last","v":"90"},{"k":"ontime","op":"exists","v":""}],"agg":"avg","field":"ontime_pct","viz":"kpi","unit":"%"}'),
    ('deliveries_by_month', 'Entregas por mes', 0, 9, 24, 20,
     '{"src":"items","filters":[{"k":"actual","op":"last","v":"180"}],"agg":"count","viz":"col","group":"actual_month","g2":"ontime","sort":"label"}'),
    ('capacity', 'Carga del equipo', 24, 9, 24, 20,
     '{"src":"assignments","filters":[],"agg":"sum","field":"alloc","viz":"barh","group":"person","g2":"project","sort":"value","ref":100,"unit":"%"}'),
    ('upcoming', 'Próximas entregas', 0, 29, 12, 19,
     '{"src":"items","filters":[{"k":"target","op":"next","v":"14"},{"k":"open","op":"=","v":"Sí"}],"viz":"list","cols":["key","title","project","target"],"sort":"target","top":50}'),
    ('open_by_module_type', 'Ítems abiertos por etapa', 12, 29, 12, 19,
     '{"src":"items","filters":[{"k":"open","op":"=","v":"Sí"},{"k":"class","op":"≠","v":"Capítulo"}],"agg":"count","viz":"barh","group":"stage","sort":"natural"}'),
    ('trend', 'Asignación semanal (personas equivalentes)', 24, 29, 12, 19,
     '{"src":"history","filters":[],"agg":"sum","field":"fte","viz":"line","group":"week","sort":"label"}'),
    ('late', 'Ítems vencidos', 36, 29, 12, 19,
     '{"src":"items","filters":[{"k":"vencido","op":"=","v":"Sí"}],"viz":"list","cols":["key","title","project","target"],"sort":"target","top":50}')
  ) as v(metric, title, x, y, w, h, cfg)
 where d.id = w.dashboard_id and d.is_default
   and coalesce(w.config ->> 'metric', w.type) = v.metric;

-- Tableros creados por usuarios: se apilan en la cuadrícula conservando el tipo como consulta vacía
update pm.dashboard_widgets w set type = 'query',
       x = ((row_number - 1) % 4) * 12, y = least(((row_number - 1) / 4) * 12, 36), w = 12, h = 12,
       config = '{"src":"items","filters":[],"agg":"count","viz":"kpi"}'::jsonb
  from (select id, row_number() over (partition by dashboard_id order by position) from pm.dashboard_widgets where type <> 'query') r
 where r.id = w.id;

-- Plantilla del inicio de proyecto (la misma para todos, filtrada al proyecto)
with d as (
  insert into pm.dashboards (workspace_id, name, is_shared, scope)
  select id, 'Inicio de proyecto', true, 'project' from pm.workspaces
  on conflict do nothing returning id
)
insert into pm.dashboard_widgets (dashboard_id, type, title, config, position, x, y, w, h)
select d.id, 'query', v.title, v.cfg::jsonb, v.pos, v.x, v.y, v.w, v.h
  from d cross join (values
    (1, 'Ítems abiertos', 0, 0, 12, 9, '{"src":"items","filters":[{"k":"open","op":"=","v":"Sí"},{"k":"class","op":"≠","v":"Capítulo"}],"agg":"count","viz":"kpi","group":"stage","top":3}'),
    (2, 'Ítems vencidos', 12, 0, 12, 9, '{"src":"items","filters":[{"k":"vencido","op":"=","v":"Sí"}],"agg":"count","viz":"kpi","group":"owner","top":3,"tone":"bad"}'),
    (3, 'Entregas a tiempo', 24, 0, 12, 9, '{"src":"items","filters":[{"k":"ontime","op":"exists","v":""}],"agg":"avg","field":"ontime_pct","viz":"kpi","unit":"%"}'),
    (4, 'Personas asignadas', 36, 0, 12, 9, '{"src":"assignments","filters":[],"agg":"distinct","field":"person","viz":"kpi","group":"person","top":3}'),
    (5, 'Avance por etapa', 0, 9, 24, 20, '{"src":"items","filters":[{"k":"class","op":"≠","v":"Capítulo"}],"agg":"count","viz":"barh","group":"stage","g2":"stategroup","sort":"natural"}'),
    (6, 'Carga por persona en el proyecto', 24, 9, 24, 20, '{"src":"items","filters":[{"k":"open","op":"=","v":"Sí"},{"k":"class","op":"≠","v":"Capítulo"}],"agg":"count","viz":"barh","group":"people","sort":"value"}'),
    (7, 'Próximas entregas', 0, 29, 24, 19, '{"src":"items","filters":[{"k":"open","op":"=","v":"Sí"},{"k":"target","op":"exists","v":""}],"viz":"list","cols":["key","title","stage","owner","target"],"sort":"target","top":50}'),
    (8, 'Entregas por mes', 24, 29, 24, 19, '{"src":"items","filters":[{"k":"actual","op":"exists","v":""}],"agg":"count","viz":"col","group":"actual_month","g2":"ontime","sort":"label"}')
  ) as v(pos, title, x, y, w, h, cfg);

-- 4. Guardar plantilla como nueva versión (atómico, con RLS del usuario) -----------------
create or replace function pm.save_template_version(
  p_template uuid, p_module_type uuid, p_name text, p_description text,
  p_items jsonb, p_relations jsonb, p_source text default 'manual', p_notes text default null
) returns uuid language plpgsql set search_path = '' as $$
declare v_tpl uuid := p_template; v_ws uuid; v_ver int; v_id uuid;
begin
  select workspace_id into v_ws from pm.module_types where id = p_module_type;
  if v_ws is null then raise exception 'Etapa % no existe', p_module_type; end if;
  if v_tpl is null then
    insert into pm.templates (workspace_id, module_type_id, name, description)
    values (v_ws, p_module_type, btrim(p_name), p_description) returning id into v_tpl;
  else
    update pm.templates set module_type_id = p_module_type, name = btrim(p_name), description = p_description where id = v_tpl;
  end if;
  select coalesce(max(version), 0) + 1 into v_ver from pm.template_versions where template_id = v_tpl;
  update pm.template_versions set is_current = false where template_id = v_tpl and is_current;
  insert into pm.template_versions (template_id, version, is_current, source, notes)
  values (v_tpl, v_ver, true, p_source, p_notes) returning id into v_id;

  insert into pm.template_items (id, version_id, parent_id, wbs, class, title, description,
                                 offset_workdays, standard_workdays, role_id, sort_order)
  select i.id, v_id, i.parent_id, i.wbs, coalesce(i.class, 'task'), btrim(i.title), i.description,
         greatest(coalesce(i.offset_workdays, 0), 0),
         case when i.class = 'milestone' then 0 else greatest(coalesce(i.standard_workdays, 1), 0) end,
         i.role_id, coalesce(i.sort_order, 0)
    from jsonb_to_recordset(coalesce(p_items, '[]')) as i(id uuid, parent_id uuid, wbs text, class pm.item_class, title text,
         description text, offset_workdays int, standard_workdays numeric, role_id uuid, sort_order numeric);

  insert into pm.template_relations (from_id, to_id, type, lag_workdays)
  select r.from_id, r.to_id, coalesce(r.type, 'fs'), coalesce(r.lag_workdays, 0)
    from jsonb_to_recordset(coalesce(p_relations, '[]')) as r(from_id uuid, to_id uuid, type pm.relation_type, lag_workdays int)
   where r.from_id <> r.to_id
  on conflict do nothing;
  return v_id;
end $$;
revoke execute on function pm.save_template_version(uuid, uuid, text, text, jsonb, jsonb, text, text) from public, anon;
grant execute on function pm.save_template_version(uuid, uuid, text, text, jsonb, jsonb, text, text) to authenticated, service_role;
