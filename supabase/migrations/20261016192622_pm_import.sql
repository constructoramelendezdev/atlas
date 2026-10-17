-- =============================================================================
-- ATLAS v2 · 0011 · Importación
-- pm.import_payload(jsonb): carga idempotente del JSON que genera
--   scripts/legacy_import/extract.py. Referencias por nombre o clave de
--   origen; pm.import_map recuerda la fila creada para cada clave.
-- pm.migrate_from_v1(jsonb): trae ATLAS v1 (public.*).
-- Sin valores de negocio: todo llega por parámetro (config.json).
-- Responsables y etiquetas se importan de forma aditiva (no se quitan vínculos
-- existentes al reimportar).
-- =============================================================================

create table pm.import_map (
  source       text not null,
  entity       text not null,
  source_key   text not null,
  entity_id    uuid not null,
  imported_at  timestamptz not null default now(),
  primary key (source, entity, source_key)
);
alter table pm.import_map enable row level security;
revoke all on pm.import_map from authenticated;

-- -----------------------------------------------------------------------------
-- Resolutores internos
-- -----------------------------------------------------------------------------
create or replace function pm._d(p text) returns date
language sql stable set search_path = '' as $$ select nullif(btrim(p), '')::date $$;

create or replace function pm._n(p text) returns numeric
language sql immutable set search_path = '' as $$ select nullif(btrim(p), '')::numeric $$;

create or replace function pm._tokens(p text) returns text[]
language sql immutable set search_path = '' as $$ select string_to_array(pm.norm(p), ' ') $$;

create or replace function pm._mapped(p_source text, p_entity text, p_key text) returns uuid
language sql stable set search_path = '' as $$
  select entity_id from pm.import_map where source = p_source and entity = p_entity and source_key = p_key
$$;

create or replace function pm._remember(p_source text, p_entity text, p_key text, p_id uuid) returns void
language sql set search_path = '' as $$
  insert into pm.import_map (source, entity, source_key, entity_id) values (p_source, p_entity, p_key, p_id)
  on conflict (source, entity, source_key) do update set entity_id = excluded.entity_id, imported_at = now()
$$;

create or replace function pm._lookup(p_ws uuid, p_kind text, p_name text) returns uuid
language plpgsql set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.lookups where workspace_id = p_ws and kind = p_kind and pm.norm(name) = pm.norm(p_name);
  if v is null then
    insert into pm.lookups (workspace_id, kind, name, sort_order)
    values (p_ws, p_kind, btrim(p_name), coalesce((select max(sort_order) + 1 from pm.lookups where workspace_id = p_ws and kind = p_kind), 0))
    returning id into v;
  end if;
  return v;
end $$;

-- Etiqueta por ruta "Grupo/Nombre" (crea la jerarquía si falta).
create or replace function pm._label(p_ws uuid, p_path text) returns uuid
language plpgsql set search_path = '' as $$
declare v uuid; parent uuid; part text;
begin
  if pm.norm(p_path) is null then return null; end if;
  foreach part in array string_to_array(p_path, '/') loop
    part := btrim(part);
    continue when part = '';
    select id into v from pm.labels
     where workspace_id = p_ws and parent_id is not distinct from parent and pm.norm(name) = pm.norm(part);
    if v is null then
      insert into pm.labels (workspace_id, parent_id, name) values (p_ws, parent, part) returning id into v;
    end if;
    parent := v;
  end loop;
  return v;
end $$;

create or replace function pm._role(p_ws uuid, p_name text) returns uuid
language plpgsql set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.roles where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name);
  if v is null then
    insert into pm.roles (workspace_id, name, sort_order)
    values (p_ws, btrim(p_name), coalesce((select max(sort_order) + 1 from pm.roles where workspace_id = p_ws), 0))
    returning id into v;
  end if;
  return v;
end $$;

create or replace function pm._location(p_ws uuid, p_name text) returns uuid
language plpgsql set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.locations where workspace_id = p_ws
     and (pm.norm(name) = pm.norm(p_name) or exists (select 1 from unnest(aliases) a where pm.norm(a) = pm.norm(p_name)));
  if v is null then insert into pm.locations (workspace_id, name) values (p_ws, btrim(p_name)) returning id into v; end if;
  return v;
end $$;

create or replace function pm._macroproject(p_ws uuid, p_name text) returns uuid
language plpgsql set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.macroprojects where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name);
  if v is null then insert into pm.macroprojects (workspace_id, name) values (p_ws, btrim(p_name)) returning id into v; end if;
  return v;
end $$;

create or replace function pm._module_type(p_ws uuid, p_name text) returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.module_types where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name);
  if v is null then raise exception 'Etapa "%" no está en module_types', p_name; end if;
  return v;
end $$;

create or replace function pm._state(p_ws uuid, p_scope text, p_name text) returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.states where workspace_id = p_ws and scope = p_scope::pm.state_scope and pm.norm(name) = pm.norm(p_name);
  if v is null then raise exception 'Estado "%" no existe para %', p_name, p_scope; end if;
  return v;
end $$;

create or replace function pm._state_by_group(p_ws uuid, p_scope text, p_group text) returns uuid
language sql stable set search_path = '' as $$
  select id from pm.states where workspace_id = p_ws and scope = p_scope::pm.state_scope and "group" = p_group::pm.state_group
   order by is_default desc, sequence limit 1
$$;

create or replace function pm._type(p_ws uuid, p_name_or_class text) returns uuid
language sql stable set search_path = '' as $$
  select coalesce(
    (select id from pm.work_item_types where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name_or_class)),
    (select id from pm.work_item_types where workspace_id = p_ws and class::text = p_name_or_class
      order by is_default desc, sort_order limit 1))
$$;

create or replace function pm._person(p_source text, p_key text) returns uuid
language sql stable set search_path = '' as $$
  select coalesce(
    pm._mapped(p_source, 'person', pm.norm(p_key)),
    (select id from pm.people where pm.norm(full_name) = pm.norm(p_key)),
    (select id from pm.people where upper(short_code) = upper(btrim(p_key))))
$$;

create or replace function pm._project(p_ws uuid, p_source text, p_key text) returns uuid
language sql stable set search_path = '' as $$
  select coalesce(pm._mapped(p_source, 'project', pm.norm(p_key)),
                  (select id from pm.projects where workspace_id = p_ws and pm.norm(name) = pm.norm(p_key) and deleted_at is null))
$$;

-- -----------------------------------------------------------------------------
-- Importación
-- -----------------------------------------------------------------------------
create or replace function pm.import_payload(p jsonb)
returns jsonb language plpgsql set search_path = '' as $$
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
      insert into pm.deliverable_details (work_item_id, committed_due, sheets_planned, sheets_delivered, sheets_changed)
      values (v_id, pm._d(c ->> 'committed_due'), (c ->> 'sheets_planned')::int, (c ->> 'sheets_delivered')::int, (c ->> 'sheets_changed')::int)
      on conflict (work_item_id) do update
        set committed_due = excluded.committed_due, sheets_planned = excluded.sheets_planned,
            sheets_delivered = excluded.sheets_delivered, sheets_changed = excluded.sheets_changed;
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
end $$;

-- -----------------------------------------------------------------------------
-- Migración de ATLAS v1 (public.*) → pm. p_cfg (ver config.json → "v1"):
--   workspace_slug, team_key, module_type, class_map {nivel v1 → clase},
--   department_label_group, role_map, access_map {admin|staff|viewer → rol},
--   status_group_map {Active|Paused|Completed → grupo}, hours_setting_key
-- Los ids de work_items de v1 se conservan.
-- -----------------------------------------------------------------------------
create or replace function pm.migrate_from_v1(p_cfg jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  src   constant text := 'atlas_v1';
  ws    uuid := (select id from pm.workspaces where slug = p_cfg ->> 'workspace_slug');
  s     record;
  v_id  uuid; v_mod uuid; v_n int; v_hours numeric;
  v_mt  uuid;
  n_people int := 0; n_projects int := 0; n_items int := 0; n_rel int := 0; n_assign int := 0;
begin
  if ws is null then raise exception 'Workspace % no existe; corra primero import_payload', p_cfg ->> 'workspace_slug'; end if;
  v_mt := pm._module_type(ws, p_cfg ->> 'module_type');
  perform set_config('pm.source', 'import', true);

  for s in select * from public.staff loop
    v_id := pm._mapped(src, 'person', s.id::text);
    if v_id is null and s.email is not null then select id into v_id from pm.people where lower(email) = lower(s.email); end if;
    if v_id is null then
      select count(*), (array_agg(id))[1] into v_n, v_id from pm.people where pm._tokens(s.name) <@ pm._tokens(full_name);
      if v_n <> 1 then v_id := null; end if;
    end if;
    if v_id is null then
      insert into pm.people (full_name, email, role_id, color)
      values (s.name, s.email, pm._role(ws, coalesce(p_cfg -> 'role_map' ->> s.role, s.role)), s.color) returning id into v_id;
    else
      update pm.people set email = coalesce(email, s.email), color = coalesce(color, s.color), active = true,
                           role_id = coalesce(role_id, pm._role(ws, coalesce(p_cfg -> 'role_map' ->> s.role, s.role)))
       where id = v_id;
    end if;
    update pm.people set auth_id = s.auth_id
     where id = v_id and auth_id is null and s.auth_id is not null and not exists (select 1 from pm.people where auth_id = s.auth_id);
    insert into pm.workspace_members (workspace_id, person_id, role, is_active)
    values (ws, v_id, coalesce((p_cfg -> 'access_map' ->> s.access)::pm.member_role, 'guest'), true)
    on conflict (workspace_id, person_id) do update set role = excluded.role, is_active = true;
    perform pm._remember(src, 'person', s.id::text, v_id);
    n_people := n_people + 1;
  end loop;

  for s in select * from public.projects loop
    v_id := coalesce(pm._mapped(src, 'project', s.id::text),
                     (select id from pm.projects where workspace_id = ws and pm.norm(name) = pm.norm(s.name) and deleted_at is null));
    if v_id is null then
      insert into pm.projects (workspace_id, name, state_id, start_date, target_date)
      values (ws, s.name, pm._state_by_group(ws, 'project', coalesce(p_cfg -> 'status_group_map' ->> s.status, 'started')),
              s.start_date, s.end_date) returning id into v_id;
    end if;
    update pm.projects
       set code = coalesce(code, case when not exists (select 1 from pm.projects x where x.workspace_id = ws and x.code = s.code) then s.code end),
           team_id = coalesce(team_id, (select id from pm.teams where workspace_id = ws and key = p_cfg ->> 'team_key')),
           start_date = coalesce(start_date, s.start_date), target_date = coalesce(target_date, s.end_date)
     where id = v_id;
    perform pm._remember(src, 'project', s.id::text, v_id);
    n_projects := n_projects + 1;

    if exists (select 1 from public.work_items w where w.project_id = s.id) then
      insert into pm.modules (project_id, module_type_id, iteration, state_id)
      values (v_id, v_mt, 1, pm._state_by_group(ws, 'module',
                case when not exists (select 1 from public.work_items w where w.project_id = s.id and w.progress > 0) then 'unstarted'
                     when not exists (select 1 from public.work_items w where w.project_id = s.id and w.progress < 100) then 'completed'
                     else 'started' end))
      on conflict (project_id, module_type_id, iteration) do update set project_id = excluded.project_id
      returning id into v_mod;

      insert into pm.work_items (id, project_id, module_id, parent_id, class, name, state_id,
                                 duration_workdays, start_date, target_date, progress, sort_order)
      select w.id, v_id, v_mod, w.parent_id,
             coalesce(p_cfg -> 'class_map' ->> (case when w.is_milestone then 'milestone' else w.level end), 'task')::pm.item_class,
             w.title,
             pm._state_by_group(ws, 'work_item', case when w.progress >= 100 then 'completed' when w.progress > 0 then 'started' else 'unstarted' end),
             case when w.is_milestone then 0 else pm.workdays_between(pm.project_calendar(v_id), w.start_date, w.end_date + 1) end,
             w.start_date, greatest(w.end_date, w.start_date), least(greatest(w.progress, 0), 100), w.sort
        from public.work_items w where w.project_id = s.id
       order by (w.level = 'phase') desc, (w.level = 'subphase') desc, w.sort
      on conflict (id) do nothing;
      get diagnostics v_n = row_count; n_items := n_items + v_n;

      insert into pm.work_item_assignees (work_item_id, person_id)
      select w.id, pm._mapped(src, 'person', w.assignee_id::text) from public.work_items w
       where w.project_id = s.id and w.assignee_id is not null and pm._mapped(src, 'person', w.assignee_id::text) is not null
      on conflict do nothing;

      insert into pm.work_item_labels (work_item_id, label_id)
      select w.id, pm._label(ws, (p_cfg ->> 'department_label_group') || '/' || upper(btrim(x)))
        from public.work_items w cross join lateral regexp_split_to_table(coalesce(w.responsible, ''), '[,;/]') x
       where w.project_id = s.id and btrim(x) <> ''
      on conflict do nothing;

      insert into pm.work_item_relations (from_id, to_id, type, lag_workdays)
      select (d ->> 'id')::uuid, w.id, lower(coalesce(d ->> 'type', 'FS'))::pm.relation_type, coalesce((d ->> 'lag')::int, 0)
        from public.work_items w cross join lateral jsonb_array_elements(coalesce(w.deps, '[]')) d
       where w.project_id = s.id and (d ->> 'id')::uuid <> w.id
         and exists (select 1 from pm.work_items t where t.id = (d ->> 'id')::uuid)
      on conflict do nothing;
      get diagnostics v_n = row_count; n_rel := n_rel + v_n;

      perform pm.rollup_module(v_mod);
      if not exists (select 1 from pm.baselines where module_id = v_mod) then
        perform pm.create_baseline(v_id, v_mod, 'Línea base 1 — migrada de ATLAS v1',
          'Cronograma vigente en v1 al migrar (v1 no guardaba versiones).');
      end if;
    end if;
  end loop;

  select (value #>> '{}')::numeric into v_hours from public.settings where key = p_cfg ->> 'hours_setting_key';
  for s in select * from public.assignments loop
    if pm._mapped(src, 'assignment', s.id::text) is null
       and not exists (select 1 from pm.assignments a
                        where a.project_id = pm._mapped(src, 'project', s.project_id::text)
                          and a.person_id = pm._mapped(src, 'person', s.staff_id::text) and a.status = 'active') then
      insert into pm.assignments (project_id, person_id, allocation_pct, notes)
      values (pm._mapped(src, 'project', s.project_id::text), pm._mapped(src, 'person', s.staff_id::text),
              least(round(coalesce(s.hours_per_week, 0) / nullif(v_hours, 0) * 100, 2), 100),
              concat_ws(' · ', s.role_on_project, 'migrado de v1: ' || s.hours_per_week || ' h/sem'))
      returning id into v_id;
      perform pm._remember(src, 'assignment', s.id::text, v_id);
      n_assign := n_assign + 1;
    end if;
  end loop;

  return jsonb_build_object('people', n_people, 'projects', n_projects, 'work_items', n_items,
                            'relations', n_rel, 'assignments', n_assign);
end $$;

revoke execute on all functions in schema pm from public;
grant execute on function pm.import_payload(jsonb), pm.migrate_from_v1(jsonb) to service_role;
revoke execute on function pm.import_payload(jsonb), pm.migrate_from_v1(jsonb) from authenticated;
