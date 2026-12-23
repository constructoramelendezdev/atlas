--
-- PostgreSQL database dump
--


-- Dumped from database version 19.0
-- Dumped by pg_dump version 19.0

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: auth; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA auth;


--
-- Name: pm; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA pm;


--
-- Name: SCHEMA pm; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA pm IS 'ATLAS v2 — gestión de proyectos del área de Diseño (Constructora Meléndez).';


--
-- Name: factor_dimension; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.factor_dimension AS ENUM (
    'complexity',
    'segment'
);


--
-- Name: item_class; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.item_class AS ENUM (
    'epic',
    'task',
    'milestone',
    'deliverable',
    'issue'
);


--
-- Name: member_role; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.member_role AS ENUM (
    'admin',
    'member',
    'guest'
);


--
-- Name: priority; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.priority AS ENUM (
    'none',
    'urgent',
    'high',
    'medium',
    'low'
);


--
-- Name: relation_type; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.relation_type AS ENUM (
    'fs',
    'ss',
    'ff',
    'sf',
    'blocked_by',
    'relates_to',
    'duplicate_of'
);


--
-- Name: state_group; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.state_group AS ENUM (
    'backlog',
    'triage',
    'unstarted',
    'started',
    'paused',
    'completed',
    'cancelled'
);


--
-- Name: state_scope; Type: TYPE; Schema: pm; Owner: -
--

CREATE TYPE pm.state_scope AS ENUM (
    'project',
    'module',
    'work_item'
);


--
-- Name: uid(); Type: FUNCTION; Schema: auth; Owner: -
--

CREATE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;


--
-- Name: _d(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._d(p text) RETURNS date
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select nullif(btrim(p), '')::date $$;


--
-- Name: _label(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._label(p_ws uuid, p_path text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: _location(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._location(p_ws uuid, p_name text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.locations where workspace_id = p_ws
     and (pm.norm(name) = pm.norm(p_name) or exists (select 1 from unnest(aliases) a where pm.norm(a) = pm.norm(p_name)));
  if v is null then insert into pm.locations (workspace_id, name) values (p_ws, btrim(p_name)) returning id into v; end if;
  return v;
end $$;


--
-- Name: _lookup(uuid, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._lookup(p_ws uuid, p_kind text, p_name text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: _macroproject(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._macroproject(p_ws uuid, p_name text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.macroprojects where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name);
  if v is null then insert into pm.macroprojects (workspace_id, name) values (p_ws, btrim(p_name)) returning id into v; end if;
  return v;
end $$;


--
-- Name: _mapped(text, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._mapped(p_source text, p_entity text, p_key text) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select entity_id from pm.import_map where source = p_source and entity = p_entity and source_key = p_key
$$;


--
-- Name: _module_type(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._module_type(p_ws uuid, p_name text) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.module_types where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name);
  if v is null then raise exception 'Etapa "%" no está en module_types', p_name; end if;
  return v;
end $$;


--
-- Name: _n(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._n(p text) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select nullif(btrim(p), '')::numeric $$;


--
-- Name: _person(text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._person(p_source text, p_key text) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    pm._mapped(p_source, 'person', pm.norm(p_key)),
    (select id from pm.people where pm.norm(full_name) = pm.norm(p_key)),
    (select id from pm.people where upper(short_code) = upper(btrim(p_key))))
$$;


--
-- Name: _project(uuid, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._project(p_ws uuid, p_source text, p_key text) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(pm._mapped(p_source, 'project', pm.norm(p_key)),
                  (select id from pm.projects where workspace_id = p_ws and pm.norm(name) = pm.norm(p_key) and deleted_at is null))
$$;


--
-- Name: _remember(text, text, text, uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._remember(p_source text, p_entity text, p_key text, p_id uuid) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  insert into pm.import_map (source, entity, source_key, entity_id) values (p_source, p_entity, p_key, p_id)
  on conflict (source, entity, source_key) do update set entity_id = excluded.entity_id, imported_at = now()
$$;


--
-- Name: _role(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._role(p_ws uuid, p_name text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: _state(uuid, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._state(p_ws uuid, p_scope text, p_name text) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v uuid;
begin
  if pm.norm(p_name) is null then return null; end if;
  select id into v from pm.states where workspace_id = p_ws and scope = p_scope::pm.state_scope and pm.norm(name) = pm.norm(p_name);
  if v is null then raise exception 'Estado "%" no existe para %', p_name, p_scope; end if;
  return v;
end $$;


--
-- Name: _state_by_group(uuid, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._state_by_group(p_ws uuid, p_scope text, p_group text) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select id from pm.states where workspace_id = p_ws and scope = p_scope::pm.state_scope and "group" = p_group::pm.state_group
   order by is_default desc, sequence limit 1
$$;


--
-- Name: _tokens(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._tokens(p text) RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select string_to_array(pm.norm(p), ' ') $$;


--
-- Name: _type(uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm._type(p_ws uuid, p_name_or_class text) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    (select id from pm.work_item_types where workspace_id = p_ws and pm.norm(name) = pm.norm(p_name_or_class)),
    (select id from pm.work_item_types where workspace_id = p_ws and class::text = p_name_or_class
      order by is_default desc, sort_order limit 1))
$$;


--
-- Name: add_workdays(uuid, date, integer); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.add_workdays(p_calendar uuid, p_day date, p_n integer) RETURNS date
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with c as (select coalesce((select workdays from pm.calendars where id = p_calendar), '{1,2,3,4,5}'::smallint[]) wd),
  s as (select coalesce(p_n, 0) n, case when coalesce(p_n, 0) < 0 then -1 else 1 end dir)
  select g.d::date
    from s, c, generate_series(p_day, p_day + s.dir * (abs(s.n) * 2 + 60), s.dir * interval '1 day') with ordinality g(d, i)
   where coalesce((select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = g.d::date),
                  extract(isodow from g.d)::smallint = any (c.wd))
   order by g.i
  offset (select abs(n) from s) limit 1
$$;


--
-- Name: apply_module_factor(uuid, numeric); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.apply_module_factor(p_module uuid, p_factor numeric DEFAULT NULL::numeric) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: assert_can_edit(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.assert_can_edit(p_project uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  -- auth.uid() nulo = sistema (pg_cron, editor SQL): sin restricción
  if auth.uid() is not null and not coalesce(pm.can_edit_project(p_project), false) then
    raise exception 'No tienes permiso para editar este proyecto' using errcode = '42501';
  end if;
end $$;


--
-- Name: can_edit_dashboard(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.can_edit_dashboard(p_dashboard uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from pm.dashboards d
                  left join pm.projects p on p.id = d.project_id
                  where d.id = p_dashboard
                    and (pm.is_ws_admin(d.workspace_id)
                         or (d.owner_id = pm.current_person_id() and pm.is_ws_staff(d.workspace_id))
                         or (p.lead_id is not null and p.lead_id = pm.current_person_id())))
$$;


--
-- Name: can_edit_project(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.can_edit_project(p_project uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(pm.workspace_role(pm.project_ws(p_project)) in ('admin','member'), false)
      or (pm.workspace_role(pm.project_ws(p_project)) = 'guest' and coalesce(pm.project_role(p_project) in ('admin','member'), false))
$$;


--
-- Name: can_read_dashboard(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.can_read_dashboard(p_dashboard uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from pm.dashboards d
                  where d.id = p_dashboard and pm.is_ws_member(d.workspace_id)
                    and (d.is_shared or d.owner_id = pm.current_person_id()))
$$;


--
-- Name: can_read_project(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.can_read_project(p_project uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(pm.workspace_role(pm.project_ws(p_project)) in ('admin','member'), false)
      or (pm.workspace_role(pm.project_ws(p_project)) = 'guest' and pm.project_role(p_project) is not null)
$$;


--
-- Name: change_state(text, uuid, uuid, uuid, text, timestamp with time zone); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.change_state(p_entity text, p_id uuid, p_state uuid, p_reason uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_expected timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_project uuid; v_ws uuid; v_from uuid; v_stamp timestamptz; v_scope pm.state_scope;
  v_gfrom pm.state_group; v_gto pm.state_group; v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_new timestamptz;
begin
  if p_entity = 'project' then
    select id, workspace_id, state_id, updated_at into v_project, v_ws, v_from, v_stamp from pm.projects where id = p_id and deleted_at is null;
  elsif p_entity = 'module' then
    select m.project_id, p.workspace_id, m.state_id, m.updated_at into v_project, v_ws, v_from, v_stamp
      from pm.modules m join pm.projects p on p.id = m.project_id where m.id = p_id and m.deleted_at is null;
  elsif p_entity = 'work_item' then
    select w.project_id, p.workspace_id, w.state_id, w.updated_at into v_project, v_ws, v_from, v_stamp
      from pm.work_items w join pm.projects p on p.id = w.project_id where w.id = p_id and w.deleted_at is null;
  else
    raise exception using errcode = 'PT400', message = 'Entidad no válida';
  end if;
  if v_project is null then raise exception using errcode = 'PT404', message = 'Ya no existe'; end if;
  perform pm.assert_can_edit(v_project);

  if p_expected is not null and date_trunc('milliseconds', v_stamp) <> date_trunc('milliseconds', p_expected) then
    raise exception using errcode = 'PT409', message = 'conflicto: otra persona cambió esto después de que lo cargaste';
  end if;

  select scope, "group" into v_scope, v_gto from pm.states where id = p_state and workspace_id = v_ws;
  if v_scope is null or v_scope::text <> p_entity then
    raise exception using errcode = 'PT400', message = 'Ese estado no corresponde';
  end if;
  if v_from = p_state then return v_stamp; end if;
  select "group" into v_gfrom from pm.states where id = v_from;

  if pm.state_needs_reason(v_gfrom, v_gto) then
    if p_reason is null then raise exception using errcode = 'PT400', message = 'Indica el motivo del cambio de estado'; end if;
    if pm.lookup_is_other(p_reason) and v_note is null then
      raise exception using errcode = 'PT400', message = 'Con el motivo «Otro», la nota es obligatoria';
    end if;
  end if;
  if p_reason is not null and not exists (select 1 from pm.lookups where id = p_reason and kind = 'state_reason' and workspace_id = v_ws) then
    raise exception using errcode = 'PT400', message = 'Motivo no válido';
  end if;

  perform set_config('pm.state_reason_ok', 'on', true);
  if p_entity = 'project' then
    update pm.projects set state_id = p_state where id = p_id returning updated_at into v_new;
  elsif p_entity = 'module' then
    update pm.modules set state_id = p_state where id = p_id returning updated_at into v_new;
  else
    update pm.work_items set state_id = p_state where id = p_id returning updated_at into v_new;
  end if;
  perform set_config('pm.state_reason_ok', 'off', true);

  insert into pm.state_changes (workspace_id, project_id, entity, entity_id, from_state_id, to_state_id, reason_id, note, actor_id)
  values (v_ws, v_project, p_entity, p_id, v_from, p_state, p_reason, v_note, pm.current_person_id());
  return v_new;
end $$;


--
-- Name: cleanup_external_refs(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.cleanup_external_refs() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from pm.external_refs where entity = tg_argv[0] and entity_id = old.id;
  return old;
end $$;


--
-- Name: create_module(uuid, uuid, date, uuid, uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.create_module(p_project uuid, p_module_type uuid, p_start date DEFAULT NULL::date, p_reason uuid DEFAULT NULL::uuid, p_area uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_iter smallint; v_prev uuid;
begin
  perform pm.assert_can_edit(p_project);
  perform 1 from pm.projects where id = p_project for update;
  select coalesce(max(iteration), 0) + 1 into v_iter from pm.modules where project_id = p_project and module_type_id = p_module_type;
  if v_iter > 1 then
    if p_reason is null or p_area is null then
      raise exception using errcode = 'PT400', message = 'Para repetir una etapa indica el motivo del reproceso y el área que lo pidió';
    end if;
    if pm.lookup_is_other(p_reason) and nullif(btrim(coalesce(p_note, '')), '') is null then
      raise exception using errcode = 'PT400', message = 'Con el motivo «Otro», la nota es obligatoria';
    end if;
    select id into v_prev from pm.modules
     where project_id = p_project and module_type_id = p_module_type and deleted_at is null
     order by iteration desc limit 1;
  end if;
  insert into pm.modules (project_id, module_type_id, iteration, start_date, previous_module_id,
                          rework_reason_id, rework_area_id, rework_note)
  values (p_project, p_module_type, v_iter, p_start, v_prev,
          case when v_iter > 1 then p_reason end, case when v_iter > 1 then p_area end,
          case when v_iter > 1 then nullif(btrim(p_note), '') end)
  returning id into v_id;
  return v_id;
end $$;


--
-- Name: critical_path(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.critical_path(p_project uuid DEFAULT NULL::uuid) RETURNS TABLE(work_item_id uuid, project_id uuid, late_finish date, float_wd integer, is_critical boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_proj uuid; v_cal uuid; v_end date; v_max int; v_lvl int;
begin
  if p_project is not null and auth.uid() is not null and not coalesce(pm.can_read_project(p_project), false) then
    raise exception 'No tienes permiso para ver este proyecto' using errcode = '42501';
  end if;

  create temp table if not exists _cp (
    id uuid primary key, dur int not null, ef date not null, lvl int not null default 0, lf date
  ) on commit drop;

  for v_proj in
    select p.id from pm.projects p
     where p.deleted_at is null and (p_project is null or p.id = p_project)
       and (auth.uid() is null or coalesce(pm.can_read_project(p.id), false))
  loop
    v_cal := pm.project_calendar(v_proj);
    truncate _cp;

    -- Ítems abiertos con fechas
    insert into _cp (id, dur, ef)
    select w.id,
           case when w.class = 'milestone' then 0 else pm.workdays_between(v_cal, w.start_date, w.target_date) + 1 end,
           w.target_date
      from pm.work_items w
      join pm.states s on s.id = w.state_id
     where w.project_id = v_proj and w.deleted_at is null and w.class <> 'epic'
       and w.start_date is not null and w.target_date is not null and w.actual_end is null
       and s."group" not in ('completed', 'cancelled');
    continue when not exists (select 1 from _cp);

    select max(ef) into v_end from _cp;

    -- Nivel de cada ítem: camino más largo desde los que no tienen predecesoras
    with recursive r as (
      select c.id, 0 lvl from _cp c
      union all
      select rel.to_id, r.lvl + 1
        from r
        join pm.work_item_relations rel on rel.from_id = r.id and rel.type in ('fs', 'ss', 'ff', 'sf')
        join _cp t on t.id = rel.to_id
       where r.lvl < 400
    ), m as (select id, max(lvl) lvl from r group by id)
    update _cp c set lvl = m.lvl from m where m.id = c.id;
    select max(lvl) into v_max from _cp;
    if v_max >= 400 then raise exception 'Dependencias circulares en el proyecto %', v_proj; end if;

    -- Paso hacia atrás: del último nivel al primero
    for v_lvl in reverse v_max..0 loop
      update _cp c set lf = least(v_end, coalesce(x.m, v_end))
        from (select p.id,
                     min(case rel.type
                           -- FS: el fin de la predecesora ≤ inicio más tardío de la sucesora − 1 − desfase
                           when 'fs' then pm.add_workdays(v_cal, s.ls, -(1 + coalesce(rel.lag_workdays, 0)))
                           -- FF: fin de la predecesora ≤ fin más tardío de la sucesora − desfase
                           when 'ff' then pm.add_workdays(v_cal, s.lf, -coalesce(rel.lag_workdays, 0))
                           -- SS: inicio de la predecesora ≤ inicio más tardío de la sucesora − desfase
                           when 'ss' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, s.ls, -coalesce(rel.lag_workdays, 0)), greatest(p.dur - 1, 0))
                           -- SF: inicio de la predecesora ≤ fin más tardío de la sucesora − desfase
                           when 'sf' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, s.lf, -coalesce(rel.lag_workdays, 0)), greatest(p.dur - 1, 0))
                         end) m
                from _cp p
                join pm.work_item_relations rel on rel.from_id = p.id and rel.type in ('fs', 'ss', 'ff', 'sf')
                join (select t.id, t.lf,
                             case when t.dur = 0 then t.lf else pm.add_workdays(v_cal, t.lf, -(t.dur - 1)) end ls
                        from _cp t where t.lf is not null) s on s.id = rel.to_id
               where p.lvl = v_lvl
               group by p.id) x
       where c.lvl = v_lvl and x.id = c.id;
      -- sin sucesoras: pueden atrasarse hasta la entrega final
      update _cp set lf = v_end where lvl = v_lvl and lf is null;
    end loop;

    return query
    select c.id, v_proj, c.lf, pm.workdays_between(v_cal, c.ef, c.lf),
           pm.workdays_between(v_cal, c.ef, c.lf) <= 0
      from _cp c;
  end loop;
end $$;


--
-- Name: FUNCTION critical_path(p_project uuid); Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON FUNCTION pm.critical_path(p_project uuid) IS 'Holgura total y ruta crítica por ítem abierto (paso hacia atrás sobre FS/SS/FF/SF). Solo lectura.';


--
-- Name: current_person_id(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.current_person_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id from pm.people p where p.auth_id = auth.uid() and p.active limit 1
$$;


--
-- Name: current_source(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.current_source() RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(nullif(current_setting('pm.source', true), ''), 'app')
$$;


--
-- Name: dashboard_ws(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.dashboard_ws(p_dashboard uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select workspace_id from pm.dashboards where id = p_dashboard
$$;


--
-- Name: default_calendar(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.default_calendar(p_workspace uuid) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select id from pm.calendars where workspace_id = p_workspace and is_default limit 1
$$;


--
-- Name: delete_module(uuid, boolean); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.delete_module(p_module uuid, p_restore boolean DEFAULT false) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: duration_factor(uuid, uuid, uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.duration_factor(p_project uuid, p_template_item uuid DEFAULT NULL::uuid, p_module_type uuid DEFAULT NULL::uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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


--
-- Name: email_domain_allowed(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.email_domain_allowed(p_email text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from pm.settings s
     cross join lateral jsonb_array_elements_text(
             case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) d
     where s.key = 'allowed_email_domains'
       and lower(split_part(coalesce(p_email, ''), '@', 2)) = lower(btrim(d)))
$$;


--
-- Name: enforce_signup_domain(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.enforce_signup_domain() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not pm.email_domain_allowed(new.email) then
    raise exception 'Solo se permiten cuentas con correo corporativo.' using errcode = 'P0001';
  end if;
  return new;
end $$;


--
-- Name: entity_project(text, uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.entity_project(p_entity text, p_id uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case p_entity
    when 'project'   then p_id
    when 'module'    then (select project_id from pm.modules where id = p_id)
    when 'work_item' then (select project_id from pm.work_items where id = p_id) end
$$;


--
-- Name: fill_defaults(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.fill_defaults() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_ws uuid := (to_jsonb(new) ->> 'workspace_id')::uuid;
begin
  if v_ws is null then
    select workspace_id into v_ws from pm.projects where id = (to_jsonb(new) ->> 'project_id')::uuid;
  end if;
  if new.state_id is null then
    select s.id into new.state_id from pm.states s
     where s.workspace_id = v_ws and s.scope = tg_argv[0]::pm.state_scope and s.is_default;
    if new.state_id is null then
      raise exception 'No hay estado por defecto para % en el workspace', tg_argv[0];
    end if;
  end if;
  return new;
end $$;


--
-- Name: import_payload(jsonb); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.import_payload(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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
end $$;


--
-- Name: import_schedule(uuid, uuid, jsonb, uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.import_schedule(p_project uuid, p_module uuid, p_items jsonb, p_owner uuid DEFAULT NULL::uuid, p_source text DEFAULT NULL::text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cal uuid := pm.project_calendar(p_project);
  v_base numeric;
  v_n int;
  r jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_id uuid; v_parent uuid; v_cls pm.item_class; v_s date; v_e date; v_dur int; v_owner uuid;
  v_i int := 0;
begin
  perform pm.assert_can_edit(p_project);
  if not exists (select 1 from pm.modules where id = p_module and project_id = p_project and deleted_at is null) then
    raise exception 'La etapa elegida no es de este proyecto';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay filas para importar';
  end if;
  if jsonb_array_length(p_items) > 1000 then
    raise exception 'Demasiadas filas (máximo 1.000)';
  end if;
  if p_owner is not null and not exists (select 1 from pm.people where id = p_owner) then
    raise exception 'Responsable no válido';
  end if;

  -- los ítems importados van después de los que ya tenga la etapa
  select coalesce(max(sort_order), 0) into v_base from pm.work_items where module_id = p_module and deleted_at is null;

  for r in select * from jsonb_array_elements(p_items) loop
    v_i := v_i + 1;
    if coalesce(btrim(r->>'name'), '') = '' then raise exception 'Fila % sin nombre', v_i; end if;
    if r->>'key' is null or v_ids ? (r->>'key') then raise exception 'Fila % con clave vacía o repetida', v_i; end if;

    v_cls := coalesce(nullif(r->>'class', ''), 'task')::pm.item_class;
    if v_cls not in ('epic', 'task', 'milestone') then raise exception 'Tipo % no admitido en la importación', v_cls; end if;

    v_parent := null;
    if r->>'parent_key' is not null then
      if not v_ids ? (r->>'parent_key') then raise exception 'La fila «%» aparece antes que su capítulo', r->>'name'; end if;
      v_parent := (v_ids->>(r->>'parent_key'))::uuid;
    end if;

    v_s := nullif(r->>'start', '')::date;
    v_e := nullif(r->>'end', '')::date;
    if v_s is null then v_s := v_e; end if;
    if v_e is null then v_e := v_s; end if;
    if v_e < v_s then v_e := v_s; end if;
    if v_cls = 'milestone' then v_s := v_e; end if;
    v_dur := case when v_cls = 'milestone' then 0
                  when v_cls = 'epic' or v_s is null then null
                  else greatest(1, pm.workdays_between(v_cal, v_s, v_e) + 1) end;

    insert into pm.work_items (project_id, module_id, parent_id, class, name, start_date, target_date,
                               duration_workdays, sort_order, created_by)
    values (p_project, p_module, v_parent, v_cls, btrim(r->>'name'), v_s, v_e,
            v_dur, v_base + v_i, pm.current_person_id())
    returning id into v_id;
    v_ids := v_ids || jsonb_build_object(r->>'key', v_id);

    v_owner := coalesce(nullif(r->>'owner', '')::uuid, p_owner);
    if v_cls <> 'epic' and v_owner is not null then
      insert into pm.work_item_assignees (work_item_id, person_id, kind) values (v_id, v_owner, 'owner')
      on conflict do nothing;
    end if;
  end loop;

  -- predecesoras (solo entre filas importadas; las de otras áreas ya vienen filtradas)
  insert into pm.work_item_relations (from_id, to_id, type, lag_workdays)
  select (v_ids->>(d->>'key'))::uuid, (v_ids->>(it->>'key'))::uuid,
         lower(coalesce(d->>'type', 'fs'))::pm.relation_type, coalesce((d->>'lag')::int, 0)
    from jsonb_array_elements(p_items) it
    cross join lateral jsonb_array_elements(coalesce(it->'deps', '[]')) d
   where v_ids ? (d->>'key') and d->>'key' <> it->>'key'
     and lower(coalesce(d->>'type', 'fs')) in ('fs', 'ss', 'ff', 'sf')
  on conflict do nothing;

  -- capítulos y etapa abarcan las fechas importadas; no se reprograma nada
  perform pm.rollup_module(p_module);

  -- cada ítem creado ya queda en pm.activity por el trigger de work_items
  select count(*) into v_n from jsonb_object_keys(v_ids);
  return v_n;
end $$;


--
-- Name: instantiate_template(uuid, uuid, date, uuid, boolean); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.instantiate_template(p_project uuid, p_version uuid, p_start date, p_module uuid DEFAULT NULL::uuid, p_apply_factors boolean DEFAULT true) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end $$;


--
-- Name: is_project_admin(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.is_project_admin(p_project uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select pm.is_ws_admin(pm.project_ws(p_project)) or coalesce(pm.project_role(p_project) = 'admin', false)
$$;


--
-- Name: is_workday(uuid, date); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.is_workday(p_calendar uuid, p_day date) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    (select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = p_day),
    (select extract(isodow from p_day)::smallint = any (c.workdays) from pm.calendars c where c.id = p_calendar),
    extract(isodow from p_day) between 1 and 5)
$$;


--
-- Name: is_ws_admin(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.is_ws_admin(p_workspace uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select coalesce(pm.workspace_role(p_workspace) = 'admin', false) $$;


--
-- Name: is_ws_member(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.is_ws_member(p_workspace uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select pm.workspace_role(p_workspace) is not null $$;


--
-- Name: is_ws_staff(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.is_ws_staff(p_workspace uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$ select coalesce(pm.workspace_role(p_workspace) in ('admin','member'), false) $$;


--
-- Name: item_project(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.item_project(p_item uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select project_id from pm.work_items where id = p_item
$$;


--
-- Name: link_auth_user(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.link_auth_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update pm.people set auth_id = new.id
   where auth_id is null and email is not null and lower(email) = lower(new.email);
  return new;
end $$;


--
-- Name: log_activity(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.log_activity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: lookup_is_other(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.lookup_is_other(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce((select lower(name) = 'otro' from pm.lookups where id = p_id), false)
$$;


--
-- Name: module_factor(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.module_factor(p_module uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(m.duration_factor, pm.duration_factor(m.project_id, null, m.module_type_id)) from pm.modules m where m.id = p_module
$$;


--
-- Name: norm(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.norm(p text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    SET search_path TO ''
    AS $$
  select nullif(
    regexp_replace(
      lower(translate(btrim(p), 'áéíóúàèìòùäëïöüñÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÑ–—', 'aeiouaeiouaeiounAEIOUAEIOUAEIOUN--')),
      '\s+', ' ', 'g'),
    '')
$$;


--
-- Name: notify(uuid[], text, uuid, text, text, uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.notify(p_recipients uuid[], p_kind text, p_item uuid, p_title text, p_snippet text, p_comment uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_actor uuid := pm.current_person_id(); v_proj uuid; v_ws uuid;
begin
  if pg_trigger_depth() = 0 then raise exception 'pm.notify solo se usa desde disparadores'; end if;
  select w.project_id, p.workspace_id into v_proj, v_ws from pm.work_items w join pm.projects p on p.id = w.project_id where w.id = p_item;
  if v_ws is null then return; end if;
  insert into pm.notifications (workspace_id, recipient_id, kind, work_item_id, project_id, actor_id, comment_id, title, snippet)
  select v_ws, r, p_kind, p_item, v_proj, v_actor, p_comment, p_title, left(p_snippet, 280)
    from (select distinct unnest(p_recipients) r) x
   where r is not null and r is distinct from v_actor;
end $$;


--
-- Name: notify_assignee_trg(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.notify_assignee_trg() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if current_setting('pm.source', true) in ('import', 'purge') then return null; end if;
  perform pm.notify(array[new.person_id], case when new.kind = 'support' then 'support' else 'assign' end, new.work_item_id,
    (select name from pm.work_items where id = new.work_item_id),
    case when new.kind = 'support' then 'te agregó como apoyo' else 'te asignó como responsable' end);
  return null;
end $$;


--
-- Name: notify_comment_trg(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.notify_comment_trg() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_mentions uuid[]; v_watchers uuid[];
begin
  select coalesce(array_agg(distinct m[1]::uuid), '{}') into v_mentions
    from regexp_matches(new.body, '\(person:([0-9a-fA-F-]{36})\)', 'g') m;
  select coalesce(array_agg(distinct x), '{}') into v_watchers from (
    select person_id x from pm.work_item_assignees where work_item_id = new.work_item_id
    union select person_id from pm.work_item_subscribers where work_item_id = new.work_item_id
    union select author_id from pm.work_item_comments where work_item_id = new.work_item_id and deleted_at is null
  ) s where x is not null and not (x = any (v_mentions));
  perform pm.notify(v_mentions, 'mention', new.work_item_id, (select name from pm.work_items where id = new.work_item_id), new.body, new.id);
  perform pm.notify(v_watchers, 'comment', new.work_item_id, (select name from pm.work_items where id = new.work_item_id), new.body, new.id);
  return null;
end $$;


--
-- Name: notify_status_trg(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.notify_status_trg() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if current_setting('pm.source', true) in ('import', 'purge') or new.deleted_at is not null then return null; end if;
  perform pm.notify(array(select person_id from pm.work_item_assignees where work_item_id = new.id), 'status', new.id, new.name,
    'cambió el estado a «' || (select name from pm.states where id = new.state_id) || '»');
  return null;
end $$;


--
-- Name: patch_work_items(jsonb); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.patch_work_items(p_patches jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end $$;


--
-- Name: people_link_auth(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.people_link_auth() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.auth_id is null and new.email is not null and new.email <> '' then
    select u.id into new.auth_id from auth.users u
     where lower(u.email) = lower(new.email)
       and not exists (select 1 from pm.people x where x.auth_id = u.id and x.id <> new.id)
     limit 1;
  end if;
  return new;
end $$;


--
-- Name: project_calendar(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.project_calendar(p_project uuid) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(p.calendar_id, pm.default_calendar(p.workspace_id)) from pm.projects p where p.id = p_project
$$;


--
-- Name: project_role(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.project_role(p_project uuid) RETURNS pm.member_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select pm_.role from pm.project_members pm_ join pm.people p on p.id = pm_.person_id
   where pm_.project_id = p_project and p.auth_id = auth.uid() and p.active
$$;


--
-- Name: project_ws(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.project_ws(p_project uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select workspace_id from pm.projects where id = p_project
$$;


--
-- Name: projects_fill_identifier(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.projects_fill_identifier() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  words text[]; base text; cand text; n int := 1;
begin
  if new.identifier is not null then new.identifier := upper(new.identifier); return new; end if;
  words := array(select w from unnest(string_to_array(regexp_replace(upper(pm.norm(new.name)), '[^A-Z0-9 ]', ' ', 'g'), ' ')) w
                  where length(w) > 0 and lower(w) not in ('de','del','la','las','los','el','y','e'));
  if cardinality(words) = 0 then words := array['PRJ']; end if;
  base := case when cardinality(words) = 1 then left(words[1], 3)
               else (select string_agg(left(w, 1), '') from unnest(words[1:4]) w) end;
  if base !~ '^[A-Z]' then base := 'P' || base; end if;
  if length(base) < 2 then base := rpad(base, 2, 'X'); end if;
  cand := base;
  while exists (select 1 from pm.projects where workspace_id = new.workspace_id and identifier = cand) loop
    n := n + 1; cand := left(base, 8) || n;
  end loop;
  new.identifier := cand;
  return new;
end $$;


--
-- Name: publish_dates(uuid, uuid[], uuid, uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.publish_dates(p_project uuid, p_items uuid[], p_module uuid DEFAULT NULL::uuid, p_area uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cal uuid := pm.project_calendar(p_project);
  v_rel uuid; v_num int; v_new int; v_changed int;
begin
  if auth.uid() is not null and not (pm.is_project_admin(p_project)
      or exists (select 1 from pm.projects where id = p_project and lead_id = pm.current_person_id())) then
    raise exception 'Solo el líder o un administrador del proyecto puede publicar fechas' using errcode = '42501';
  end if;
  perform 1 from pm.projects where id = p_project for update;

  select count(*) filter (where w.published_version = 0), count(*) filter (where w.published_version > 0)
    into v_new, v_changed
    from pm.work_items w
   where w.id = any (p_items) and w.project_id = p_project and w.deleted_at is null and w.class <> 'epic'
     and w.target_date is not null
     and (w.published_version = 0 or w.target_date is distinct from w.published_target);
  if v_new + v_changed = 0 then
    raise exception 'No hay fechas nuevas para publicar: los ítems elegidos ya tienen publicado su fin vigente.';
  end if;
  if v_changed > 0 and (p_area is null or coalesce(btrim(p_reason), '') = '') then
    raise exception 'Indica el área que originó el cambio y el motivo.';
  end if;
  if p_area is not null and not exists (select 1 from pm.lookups where id = p_area and kind = 'change_area') then
    raise exception 'Área no válida';
  end if;

  select coalesce(max(number), 0) + 1 into v_num from pm.date_releases where project_id = p_project;
  insert into pm.date_releases (project_id, module_id, number, kind, area_id, reason, published_by)
  values (p_project, p_module, v_num, 'publish', p_area, nullif(btrim(p_reason), ''), pm.current_person_id())
  returning id into v_rel;

  insert into pm.date_release_items (release_id, work_item_id, version, start_date, target_date, prev_target, delta_wd, drift_wd)
  select v_rel, w.id, w.published_version + 1, w.start_date, w.target_date, w.published_target,
         case when w.published_version > 0 then pm.workdays_between(v_cal, w.published_target, w.target_date) end,
         case when w.published_version > 0 then pm.workdays_between(v_cal, w.original_target, w.target_date) else 0 end
    from pm.work_items w
   where w.id = any (p_items) and w.project_id = p_project and w.deleted_at is null and w.class <> 'epic'
     and w.target_date is not null
     and (w.published_version = 0 or w.target_date is distinct from w.published_target);

  perform set_config('pm.source', 'publish', true);
  update pm.work_items w
     set published_target = ri.target_date,
         published_version = ri.version,
         published_drift_wd = ri.drift_wd,
         original_target = case when ri.version = 1 then ri.target_date else w.original_target end
    from pm.date_release_items ri
   where ri.release_id = v_rel and ri.work_item_id = w.id;

  return jsonb_build_object('release_id', v_rel, 'number', v_num, 'new', v_new, 'changed', v_changed);
end $$;


--
-- Name: purge_deleted(integer); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.purge_deleted(p_days integer DEFAULT 90) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cut timestamptz := now() - make_interval(days => greatest(p_days, 30)); a int; b int; c int; d int;
begin
  -- solo el sistema (pg_cron o el editor SQL); nunca un usuario de la app
  if auth.uid() is not null then raise exception 'purge_deleted solo lo ejecuta el sistema'; end if;
  perform set_config('pm.source', 'purge', true);
  delete from pm.work_item_comments where deleted_at < v_cut; get diagnostics d = row_count;
  -- primero las hojas (sin hijos vivos); los niveles superiores caen en las corridas siguientes
  delete from pm.work_items w where w.deleted_at < v_cut
     and not exists (select 1 from pm.work_items c where c.parent_id = w.id);
  get diagnostics a = row_count;
  delete from pm.modules m where m.deleted_at < v_cut
     and not exists (select 1 from pm.work_items w where w.module_id = m.id);
  get diagnostics b = row_count;
  delete from pm.projects p where p.deleted_at < v_cut;
  get diagnostics c = row_count;
  return jsonb_build_object('items', a, 'modules', b, 'projects', c, 'comments', d, 'before', v_cut);
end $$;


--
-- Name: renumber_project(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.renumber_project(p_project uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: repeat_epic(uuid, date, uuid, uuid, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.repeat_epic(p_item uuid, p_start date, p_reason uuid, p_area uuid, p_note text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_src pm.work_items; v_cal uuid; v_iter smallint; v_root uuid;
begin
  select * into v_src from pm.work_items where id = p_item and deleted_at is null;
  if v_src.id is null then raise exception using errcode = 'PT404', message = 'El capítulo ya no existe'; end if;
  perform pm.assert_can_edit(v_src.project_id);
  if v_src.class <> 'epic' then raise exception using errcode = 'PT400', message = 'Solo se repiten capítulos'; end if;
  if v_src.module_id is null then raise exception using errcode = 'PT400', message = 'El capítulo no pertenece a una etapa'; end if;
  if p_reason is null or p_area is null then
    raise exception using errcode = 'PT400', message = 'Indica el motivo del reproceso y el área que lo pidió';
  end if;
  if pm.lookup_is_other(p_reason) and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception using errcode = 'PT400', message = 'Con el motivo «Otro», la nota es obligatoria';
  end if;
  v_cal := pm.project_calendar(v_src.project_id);

  select coalesce(max(w.iteration), 0) + 1 into v_iter from pm.work_items w
   where w.module_id = v_src.module_id and w.parent_id is not distinct from v_src.parent_id and w.deleted_at is null
     and (w.id = p_item or w.repeats_id = p_item
          or (v_src.repeats_id is not null and (w.id = v_src.repeats_id or w.repeats_id = v_src.repeats_id))
          or (v_src.template_item_id is not null and w.template_item_id = v_src.template_item_id));

  with recursive sub as (
    select w.*, 0 depth from pm.work_items w where w.id = p_item
    union all
    select c.*, sub.depth + 1 from pm.work_items c join sub on c.parent_id = sub.id where c.deleted_at is null
  ), m as materialized (
    select sub.id old_id, gen_random_uuid() new_id from sub
  ), ins as (
    insert into pm.work_items (id, project_id, module_id, parent_id, type_id, class, name, description, priority,
                               template_item_id, iteration, repeats_id, rework_reason_id, rework_area_id, rework_note,
                               standard_workdays, duration_factor, duration_workdays, start_date, target_date, sort_order)
    select m.new_id, s.project_id, s.module_id,
           case when s.id = p_item then s.parent_id else mp.new_id end,
           s.type_id, s.class, s.name, s.description, s.priority, s.template_item_id, v_iter, s.id,
           case when s.id = p_item then p_reason end,
           case when s.id = p_item then p_area end,
           case when s.id = p_item then nullif(btrim(p_note), '') end,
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
  insert into pm.work_item_assignees (work_item_id, person_id, kind)
  select n.id, a.person_id, a.kind from pm.work_items n join pm.work_item_assignees a on a.work_item_id = n.repeats_id
   where n.iteration = v_iter and n.module_id = v_src.module_id on conflict do nothing;
  insert into pm.work_item_labels (work_item_id, label_id)
  select n.id, l.label_id from pm.work_items n join pm.work_item_labels l on l.work_item_id = n.repeats_id
   where n.iteration = v_iter and n.module_id = v_src.module_id on conflict do nothing;

  perform pm.rollup_module(v_src.module_id);
  return v_root;
end $$;


--
-- Name: require_state_reason(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.require_state_reason() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_from pm.state_group; v_to pm.state_group;
begin
  if new.state_id is not distinct from old.state_id then return new; end if;
  if coalesce(current_setting('pm.state_reason_ok', true), '') = 'on' then return new; end if;
  if pm.current_source() = 'import' or auth.uid() is null then return new; end if;
  -- (anidado: plpgsql no corta el AND y projects/modules no tienen la columna class)
  if tg_table_name = 'work_items' then
    if new.class <> 'epic' then return new; end if;
  end if;
  select "group" into v_from from pm.states where id = old.state_id;
  select "group" into v_to from pm.states where id = new.state_id;
  if pm.state_needs_reason(v_from, v_to) then
    raise exception using errcode = 'PT400',
      message = 'Este cambio de estado necesita un motivo: hazlo desde el selector de estado, que lo pide.';
  end if;
  return new;
end $$;


--
-- Name: reschedule(uuid, boolean); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.reschedule(p_module uuid, p_reset boolean DEFAULT false) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cal uuid; v_lv jsonb; v_max int; v_lvl int; v_ids uuid[]; v_moved int; v_total int := 0;
begin
  select pm.project_calendar(m.project_id) into v_cal from pm.modules m where m.id = p_module;
  with recursive r as (
    select w.id, 0 lvl from pm.work_items w where w.module_id = p_module and w.deleted_at is null and w.class <> 'epic'
    union all
    select rel.to_id, r.lvl + 1 from r
      join pm.work_item_relations rel on rel.from_id = r.id and rel.type in ('fs','ss','ff')
      join pm.work_items t on t.id = rel.to_id and t.module_id = p_module and t.deleted_at is null and t.class <> 'epic'
     where r.lvl < 400
  ), m as (select id, max(lvl) lvl from r group by id)
  select coalesce(jsonb_object_agg(id, lvl), '{}'), coalesce(max(lvl), 0) into v_lv, v_max from m;
  if v_max >= 400 then raise exception 'Dependencias circulares en la etapa %', p_module; end if;
  for v_lvl in 1..v_max loop
    select array_agg(key::uuid) into v_ids from jsonb_each_text(v_lv) where value::int = v_lvl;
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
       where r.to_id = any (v_ids) and r.type in ('fs','ss','ff') and p.target_date is not null and p.deleted_at is null
       group by r.to_id
    )
    update pm.work_items w
       set start_date = req.earliest,
           target_date = case when coalesce(w.duration_workdays, 0) = 0 then req.earliest
                              else pm.add_workdays(v_cal, req.earliest, w.duration_workdays - 1) end
      from req
     where w.id = req.id and req.earliest is not null
       and (p_reset or w.start_date is null or req.earliest > w.start_date);
    get diagnostics v_moved = row_count;
    v_total := v_total + v_moved;
  end loop;
  perform pm.rollup_module(p_module);
  return v_total;
end $$;


--
-- Name: rollup_item(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.rollup_item(p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_item is null then return; end if;
  update pm.work_items w
     set start_date = a.s, target_date = a.e,
         actual_start = coalesce(a.a_s, w.actual_start),
         actual_end = case when a.all_done then a.a_e else w.actual_end end
    from (select min(c.start_date) s, max(c.target_date) e, min(c.actual_start) a_s, max(c.actual_end) a_e,
                 bool_and(c.actual_end is not null) all_done, count(*) n
            from pm.work_items c where c.parent_id = p_item and c.deleted_at is null) a
   where w.id = p_item and a.n > 0
     and (w.start_date, w.target_date) is distinct from (a.s, a.e);
end $$;


--
-- Name: rollup_module(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.rollup_module(p_module uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r record;
begin
  -- de abajo hacia arriba: primero los padres más profundos
  for r in
    with recursive tree as (
      select w.id, 0 depth from pm.work_items w where w.module_id = p_module and w.parent_id is null and w.deleted_at is null
      union all
      select c.id, tree.depth + 1 from pm.work_items c join tree on c.parent_id = tree.id where c.deleted_at is null
    )
    select t.id from tree t where exists (select 1 from pm.work_items c where c.parent_id = t.id and c.deleted_at is null)
     order by t.depth desc
  loop
    perform pm.rollup_item(r.id);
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


--
-- Name: rollup_module_dates(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.rollup_module_dates(p_module uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update pm.modules m set start_date = x.s, target_date = x.e
    from (select min(start_date) s, max(target_date) e from pm.work_items where module_id = p_module and deleted_at is null) x
   where m.id = p_module and x.s is not null and (m.start_date, m.target_date) is distinct from (x.s, x.e)
$$;


--
-- Name: safe_uuid(text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.safe_uuid(p text) RETURNS uuid
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;


--
-- Name: save_template_version(uuid, uuid, text, text, jsonb, jsonb, text, text); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.save_template_version(p_template uuid, p_module_type uuid, p_name text, p_description text, p_items jsonb, p_relations jsonb, p_source text DEFAULT 'manual'::text, p_notes text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: schedule_module(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.schedule_module(p_module uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pm.assert_can_edit((select project_id from pm.modules where id = p_module));
  return pm.reschedule(p_module, false);
end $$;


--
-- Name: set_item_type(uuid, uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.set_item_type(p_item uuid, p_type uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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
end $$;


--
-- Name: snapshot_capacity(date); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.snapshot_capacity(p_week date DEFAULT NULL::date) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_week date := coalesce(p_week, date_trunc('week', current_date)::date);
  v_end  date := coalesce(p_week, date_trunc('week', current_date)::date) + 6;
  v_n int;
begin
  insert into pm.capacity_snapshots (week_start, workspace_id, person_id, project_id, allocation_pct)
  select v_week, p.workspace_id, a.person_id, a.project_id, sum(a.allocation_pct)
    from pm.assignments a
    join pm.projects p on p.id = a.project_id and p.deleted_at is null
    join pm.people pe on pe.id = a.person_id and pe.active
   where a.status = 'active'
     and (a.start_date is null or a.start_date <= v_end)
     and (a.end_date is null or a.end_date >= v_week)
   group by p.workspace_id, a.person_id, a.project_id
  on conflict (week_start, person_id, project_id)
  do update set allocation_pct = excluded.allocation_pct, taken_at = now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;


--
-- Name: state_needs_reason(pm.state_group, pm.state_group); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.state_needs_reason(p_from pm.state_group, p_to pm.state_group) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select p_from is distinct from p_to and (
    p_to in ('paused', 'cancelled')
    or (p_from in ('paused', 'cancelled') and p_to not in ('paused', 'cancelled'))
  )
$$;


--
-- Name: template_item_ws(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.template_item_ws(p_item uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select pm.template_ws(version_id) from pm.template_items where id = p_item
$$;


--
-- Name: template_ws(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.template_ws(p_version uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select t.workspace_id from pm.template_versions v join pm.templates t on t.id = v.template_id where v.id = p_version
$$;


--
-- Name: touch_updated_at(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(pm.current_person_id(), new.updated_by);
  return new;
end $$;


--
-- Name: work_items_actual_order(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.work_items_actual_order() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.actual_end is not null and new.actual_start is not null
     and new.actual_end < new.actual_start
     and (tg_op = 'INSERT' or new.actual_start is not distinct from old.actual_start) then
    new.actual_start := case when new.start_date is not null and new.start_date <= new.actual_end
                             then new.start_date else new.actual_end end;
  end if;
  return new;
end $$;


--
-- Name: work_items_fill(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.work_items_fill() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_ws uuid;
begin
  select workspace_id into v_ws from pm.projects where id = new.project_id;
  if new.type_id is null then
    select id into new.type_id from pm.work_item_types t
     where t.workspace_id = v_ws
       and (new.class is null and t.is_default or t.class = new.class)
     order by t.is_default desc, t.sort_order limit 1;
  end if;
  select class into new.class from pm.work_item_types where id = new.type_id;
  if tg_op = 'INSERT' and new.sequence_id is null then
    update pm.projects set last_sequence = last_sequence + 1 where id = new.project_id
    returning last_sequence into new.sequence_id;
  end if;
  return new;
end $$;


--
-- Name: work_items_rollup_trg(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.work_items_rollup_trg() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if pg_trigger_depth() > 30 then return null; end if;
  if tg_op <> 'INSERT' then
    perform pm.rollup_item(old.parent_id);
    if old.module_id is not null then perform pm.rollup_module_dates(old.module_id); end if;
  end if;
  if tg_op <> 'DELETE' then
    if tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id then perform pm.rollup_item(new.parent_id); end if;
    if new.module_id is not null and (tg_op = 'INSERT' or new.module_id is distinct from old.module_id
        or (new.start_date, new.target_date) is distinct from (old.start_date, old.target_date)) then
      perform pm.rollup_module_dates(new.module_id);
    end if;
  end if;
  return null;
end $$;


--
-- Name: work_items_state_sync(); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.work_items_state_sync() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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


--
-- Name: workdays_between(uuid, date, date); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.workdays_between(p_calendar uuid, p_from date, p_to date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with c as (select coalesce((select workdays from pm.calendars where id = p_calendar), '{1,2,3,4,5}'::smallint[]) wd),
  r as (select least(p_from, p_to) a, greatest(p_from, p_to) b)
  select case when p_from is null or p_to is null then null else
    (case when p_to >= p_from then 1 else -1 end) * (
      select count(*)::int from r, c, generate_series(r.a, r.b - 1, interval '1 day') g(d)
       where coalesce((select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = g.d::date),
                      extract(isodow from g.d)::smallint = any (c.wd)))
  end
$$;


--
-- Name: workdays_many(jsonb); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.workdays_many(p_pairs jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(pm.workdays_between((select id from pm.calendars where is_default limit 1),
                                                (x->>'a')::date, (x->>'b')::date) order by o), '[]')
    from jsonb_array_elements(coalesce(p_pairs, '[]')) with ordinality t(x, o)
$$;


--
-- Name: workspace_role(uuid); Type: FUNCTION; Schema: pm; Owner: -
--

CREATE FUNCTION pm.workspace_role(p_workspace uuid) RETURNS pm.member_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.role from pm.workspace_members m
    join pm.people p on p.id = m.person_id
   where m.workspace_id = p_workspace and m.is_active and p.auth_id = auth.uid() and p.active
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: users; Type: TABLE; Schema: auth; Owner: -
--

CREATE TABLE auth.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    email_confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: activity; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.activity (
    id bigint NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    project_id uuid,
    action text NOT NULL,
    actor_id uuid,
    source text DEFAULT 'app'::text NOT NULL,
    changes jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: activity_estimates; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.activity_estimates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_item_id uuid NOT NULL,
    person_id uuid NOT NULL,
    estimated_workdays numeric(6,1) NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT activity_estimates_estimated_workdays_check CHECK ((estimated_workdays > (0)::numeric))
);


--
-- Name: activity_id_seq; Type: SEQUENCE; Schema: pm; Owner: -
--

ALTER TABLE pm.activity ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME pm.activity_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: assignments; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    module_id uuid,
    person_id uuid NOT NULL,
    role_id uuid,
    function_kind text GENERATED ALWAYS AS ('project_function'::text) STORED,
    function_id uuid,
    allocation_pct numeric(5,2) DEFAULT 0 NOT NULL,
    start_date date,
    end_date date,
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT assignments_allocation_pct_check CHECK (((allocation_pct >= (0)::numeric) AND (allocation_pct <= (100)::numeric))),
    CONSTRAINT assignments_check CHECK (((end_date IS NULL) OR (start_date IS NULL) OR (end_date >= start_date))),
    CONSTRAINT assignments_status_check CHECK ((status = ANY (ARRAY['active'::text, 'ended'::text])))
);


--
-- Name: calendar_exceptions; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.calendar_exceptions (
    calendar_id uuid NOT NULL,
    day date NOT NULL,
    is_workday boolean DEFAULT false NOT NULL,
    name text
);


--
-- Name: calendars; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.calendars (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    workdays smallint[] DEFAULT '{1,2,3,4,5}'::smallint[] NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    CONSTRAINT calendars_workdays_check CHECK ((((cardinality(workdays) >= 1) AND (cardinality(workdays) <= 7)) AND (workdays <@ '{1,2,3,4,5,6,7}'::smallint[])))
);


--
-- Name: capacity_snapshots; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.capacity_snapshots (
    week_start date NOT NULL,
    workspace_id uuid NOT NULL,
    person_id uuid NOT NULL,
    project_id uuid NOT NULL,
    allocation_pct numeric NOT NULL,
    taken_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: complexity_levels; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.complexity_levels (
    workspace_id uuid NOT NULL,
    level smallint NOT NULL,
    name text NOT NULL,
    description text,
    CONSTRAINT complexity_levels_level_check CHECK (((level >= 1) AND (level <= 9)))
);


--
-- Name: cycles; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.cycles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    team_id uuid NOT NULL,
    number integer NOT NULL,
    name text,
    start_date date NOT NULL,
    end_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cycles_check CHECK ((end_date >= start_date))
);


--
-- Name: dashboard_widgets; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.dashboard_widgets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    dashboard_id uuid NOT NULL,
    type text NOT NULL,
    title text,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    "position" numeric DEFAULT 0 NOT NULL,
    width smallint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    x smallint DEFAULT 0 NOT NULL,
    y smallint DEFAULT 0 NOT NULL,
    w smallint DEFAULT 12 NOT NULL,
    h smallint DEFAULT 12 NOT NULL,
    CONSTRAINT dashboard_widgets_h_check CHECK (((h >= 3) AND (h <= 48))),
    CONSTRAINT dashboard_widgets_in_grid CHECK ((((x + w) <= 48) AND ((y + h) <= 48))),
    CONSTRAINT dashboard_widgets_type_check CHECK ((type = ANY (ARRAY['kpi'::text, 'bar'::text, 'list'::text, 'capacity'::text, 'trend'::text, 'query'::text]))),
    CONSTRAINT dashboard_widgets_w_check CHECK (((w >= 3) AND (w <= 48))),
    CONSTRAINT dashboard_widgets_width_check CHECK (((width >= 1) AND (width <= 4))),
    CONSTRAINT dashboard_widgets_x_check CHECK (((x >= 0) AND (x <= 47))),
    CONSTRAINT dashboard_widgets_y_check CHECK (((y >= 0) AND (y <= 47)))
);


--
-- Name: COLUMN dashboard_widgets.config; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.dashboard_widgets.config IS 'type=query: {src, filters:[{k,op,v}], logic, group, g2, agg, field, viz, top, sort, cols, useBoard}.';


--
-- Name: dashboards; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.dashboards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    owner_id uuid,
    name text NOT NULL,
    is_shared boolean DEFAULT true NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    scope text DEFAULT 'workspace'::text NOT NULL,
    project_id uuid,
    CONSTRAINT dashboards_name_check CHECK ((btrim(name) <> ''::text)),
    CONSTRAINT dashboards_scope_check CHECK ((scope = ANY (ARRAY['workspace'::text, 'project'::text])))
);


--
-- Name: COLUMN dashboards.project_id; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.dashboards.project_id IS 'Tablero propio de un proyecto (copia personalizada). La plantilla común es scope=project sin project_id.';


--
-- Name: date_release_items; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.date_release_items (
    release_id uuid NOT NULL,
    work_item_id uuid NOT NULL,
    version integer NOT NULL,
    start_date date,
    target_date date NOT NULL,
    prev_target date,
    delta_wd integer,
    drift_wd integer,
    CONSTRAINT date_release_items_version_check CHECK ((version >= 1))
);


--
-- Name: date_releases; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.date_releases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    module_id uuid,
    number integer NOT NULL,
    kind text DEFAULT 'publish'::text NOT NULL,
    area_kind text DEFAULT 'change_area'::text NOT NULL,
    area_id uuid,
    reason text,
    published_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT date_releases_area_kind_check CHECK ((area_kind = 'change_area'::text)),
    CONSTRAINT date_releases_kind_check CHECK ((kind = ANY (ARRAY['initial'::text, 'publish'::text]))),
    CONSTRAINT date_releases_number_check CHECK ((number >= 1))
);


--
-- Name: TABLE date_releases; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON TABLE pm.date_releases IS 'Publicación de fechas (como un set de BIM 360): agrupa las versiones nuevas de uno o varios ítems.';


--
-- Name: deliverable_details; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.deliverable_details (
    work_item_id uuid NOT NULL,
    item_class pm.item_class GENERATED ALWAYS AS ('deliverable'::pm.item_class) STORED,
    sheets_planned integer,
    CONSTRAINT deliverable_details_sheets_planned_check CHECK ((sheets_planned >= 0))
);


--
-- Name: deliverable_revisions; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.deliverable_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_item_id uuid NOT NULL,
    label text NOT NULL,
    submitted_on date,
    filing_number text,
    sheets_changed integer,
    reason text,
    outcome text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT deliverable_revisions_sheets_changed_check CHECK ((sheets_changed >= 0))
);


--
-- Name: COLUMN deliverable_revisions.filing_number; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.deliverable_revisions.filing_number IS 'N° de radicado o acta (curaduría).';


--
-- Name: duration_factors; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.duration_factors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    dimension pm.factor_dimension NOT NULL,
    complexity_level smallint,
    segment_kind text GENERATED ALWAYS AS ('segment'::text) STORED,
    segment_id uuid,
    module_type_id uuid,
    template_item_id uuid,
    factor numeric(6,3) NOT NULL,
    is_calibrated boolean DEFAULT false NOT NULL,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT duration_factors_check CHECK (((dimension = 'complexity'::pm.factor_dimension) = (complexity_level IS NOT NULL))),
    CONSTRAINT duration_factors_check1 CHECK (((dimension = 'segment'::pm.factor_dimension) = (segment_id IS NOT NULL))),
    CONSTRAINT duration_factors_check2 CHECK (((module_type_id IS NULL) OR (template_item_id IS NULL))),
    CONSTRAINT duration_factors_factor_check CHECK ((factor > (0)::numeric))
);


--
-- Name: COLUMN duration_factors.is_calibrated; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.duration_factors.is_calibrated IS 'false = valor supuesto pendiente de calibrar con datos reales (v_duration_calibration).';


--
-- Name: external_refs; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.external_refs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    system_kind text GENERATED ALWAYS AS ('external_system'::text) STORED,
    system_id uuid NOT NULL,
    external_id text,
    url text,
    external_status text,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT external_refs_check CHECK (((external_id IS NOT NULL) OR (url IS NOT NULL))),
    CONSTRAINT external_refs_entity_check CHECK ((entity = ANY (ARRAY['project'::text, 'module'::text, 'work_item'::text])))
);


--
-- Name: favorites; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.favorites (
    person_id uuid NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT favorites_entity_check CHECK ((entity = ANY (ARRAY['project'::text, 'work_item'::text, 'dashboard'::text])))
);


--
-- Name: import_map; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.import_map (
    source text NOT NULL,
    entity text NOT NULL,
    source_key text NOT NULL,
    entity_id uuid NOT NULL,
    imported_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE import_map; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON TABLE pm.import_map IS 'Registro del importador: qué clave de la fuente ya se convirtió en qué entidad. No la usa la app; sin acceso desde la API.';


--
-- Name: issue_details; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.issue_details (
    work_item_id uuid NOT NULL,
    item_class pm.item_class GENERATED ALWAYS AS ('issue'::pm.item_class) STORED,
    reported_on date DEFAULT CURRENT_DATE NOT NULL,
    reported_by_id uuid,
    changed_drawings boolean,
    sheets_affected integer,
    resolution text,
    CONSTRAINT issue_details_sheets_affected_check CHECK ((sheets_affected >= 0))
);


--
-- Name: labels; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.labels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    parent_id uuid,
    name text NOT NULL,
    color text,
    description text,
    sort_order numeric DEFAULT 0 NOT NULL,
    CONSTRAINT labels_check CHECK ((parent_id IS DISTINCT FROM id))
);


--
-- Name: lessons; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.lessons (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    project_id uuid,
    author_id uuid,
    recorded_on date DEFAULT CURRENT_DATE NOT NULL,
    category_kind text GENERATED ALWAYS AS ('lesson_category'::text) STORED,
    category_id uuid,
    fact text,
    lesson text NOT NULL,
    action text,
    status_kind text GENERATED ALWAYS AS ('lesson_status'::text) STORED,
    status_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);


--
-- Name: locations; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.locations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    aliases text[] DEFAULT '{}'::text[] NOT NULL
);


--
-- Name: lookups; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.lookups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT lookups_kind_check CHECK ((kind ~ '^[a-z_]+$'::text))
);


--
-- Name: macroprojects; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.macroprojects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    notes text
);


--
-- Name: module_types; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.module_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    color text,
    is_repeatable boolean DEFAULT false NOT NULL,
    description text,
    archived_at timestamp with time zone
);


--
-- Name: TABLE module_types; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON TABLE pm.module_types IS 'Catálogo de etapas del flujo (Diseño/Anteproyecto, Licencia, Coordinación técnica…).';


--
-- Name: modules; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    module_type_id uuid NOT NULL,
    iteration smallint DEFAULT 1 NOT NULL,
    name text,
    description text,
    state_scope pm.state_scope GENERATED ALWAYS AS ('module'::pm.state_scope) STORED,
    state_id uuid NOT NULL,
    lead_id uuid,
    previous_module_id uuid,
    rework_kind text GENERATED ALWAYS AS ('rework_reason'::text) STORED,
    rework_reason_id uuid,
    rework_note text,
    template_version_id uuid,
    start_date date,
    target_date date,
    actual_start date,
    actual_end date,
    sort_order numeric DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    duration_factor numeric(5,3),
    rework_area_kind text GENERATED ALWAYS AS ('change_area'::text) STORED,
    rework_area_id uuid,
    CONSTRAINT modules_duration_factor_check CHECK (((duration_factor IS NULL) OR ((duration_factor >= 0.1) AND (duration_factor <= (5)::numeric)))),
    CONSTRAINT modules_iteration_check CHECK ((iteration >= 1))
);


--
-- Name: COLUMN modules.duration_factor; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.modules.duration_factor IS 'Factor manual de la etapa. Null = factores del proyecto (complejidad × segmento).';


--
-- Name: notifications; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    kind text NOT NULL,
    work_item_id uuid,
    project_id uuid,
    actor_id uuid,
    comment_id uuid,
    title text,
    snippet text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_kind_check CHECK ((kind = ANY (ARRAY['assign'::text, 'support'::text, 'comment'::text, 'mention'::text, 'status'::text])))
);


--
-- Name: people; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.people (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    auth_id uuid,
    full_name text NOT NULL,
    display_name text,
    short_code text,
    email text,
    role_id uuid,
    capacity_pct numeric(5,2) DEFAULT 100 NOT NULL,
    hired_on date,
    active boolean DEFAULT true NOT NULL,
    color text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT people_capacity_pct_check CHECK (((capacity_pct >= (0)::numeric) AND (capacity_pct <= (100)::numeric)))
);


--
-- Name: project_members; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.project_members (
    project_id uuid NOT NULL,
    person_id uuid NOT NULL,
    role pm.member_role DEFAULT 'member'::pm.member_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_register; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.project_register (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    register_no integer,
    macroproject_id uuid,
    parent_lot text,
    parcel text,
    name text NOT NULL,
    lifecycle_kind text GENERATED ALWAYS AS ('project_lifecycle'::text) STORED,
    lifecycle_id uuid,
    residential_groups integer,
    building_typologies integer,
    buildings integer,
    housing_units integer,
    lot_area_m2 numeric(14,2),
    footprint_m2 numeric(14,2),
    built_area_m2 numeric(14,2),
    sellable_area_m2 numeric(14,2),
    responsible_id uuid,
    project_id uuid,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT project_register_building_typologies_check CHECK ((building_typologies >= 0)),
    CONSTRAINT project_register_buildings_check CHECK ((buildings >= 0)),
    CONSTRAINT project_register_built_area_m2_check CHECK ((built_area_m2 >= (0)::numeric)),
    CONSTRAINT project_register_footprint_m2_check CHECK ((footprint_m2 >= (0)::numeric)),
    CONSTRAINT project_register_housing_units_check CHECK ((housing_units >= 0)),
    CONSTRAINT project_register_lot_area_m2_check CHECK ((lot_area_m2 >= (0)::numeric)),
    CONSTRAINT project_register_residential_groups_check CHECK ((residential_groups >= 0)),
    CONSTRAINT project_register_sellable_area_m2_check CHECK ((sellable_area_m2 >= (0)::numeric))
);


--
-- Name: projects; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    team_id uuid,
    identifier text NOT NULL,
    code text,
    name text NOT NULL,
    description text,
    macroproject_id uuid,
    location_id uuid,
    type_kind text GENERATED ALWAYS AS ('project_type'::text) STORED,
    project_type_id uuid,
    segment_kind text GENERATED ALWAYS AS ('segment'::text) STORED,
    segment_id uuid,
    complexity_level smallint,
    complexity_note text,
    state_scope pm.state_scope GENERATED ALWAYS AS ('project'::pm.state_scope) STORED,
    state_id uuid NOT NULL,
    priority pm.priority DEFAULT 'none'::pm.priority NOT NULL,
    lead_id uuid,
    calendar_id uuid,
    start_date date,
    target_date date,
    last_sequence integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    predecessor_id uuid,
    CONSTRAINT projects_identifier_check CHECK ((identifier ~ '^[A-Z][A-Z0-9]{1,9}$'::text)),
    CONSTRAINT projects_predecessor_not_self CHECK ((predecessor_id IS DISTINCT FROM id))
);


--
-- Name: COLUMN projects.identifier; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.projects.identifier IS 'Prefijo de los ítems (SIN → SIN-42), como Linear/Plane.';


--
-- Name: COLUMN projects.code; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.projects.code IS 'Código externo (SINCO, contabilidad, v1).';


--
-- Name: roles; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    overhead_pct numeric(5,2) DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT roles_overhead_pct_check CHECK (((overhead_pct >= (0)::numeric) AND (overhead_pct <= (100)::numeric)))
);


--
-- Name: settings; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.settings (
    workspace_id uuid NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    description text
);


--
-- Name: state_changes; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.state_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    from_state_id uuid,
    to_state_id uuid NOT NULL,
    reason_kind text GENERATED ALWAYS AS ('state_reason'::text) STORED,
    reason_id uuid,
    note text,
    actor_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT state_changes_entity_check CHECK ((entity = ANY (ARRAY['project'::text, 'module'::text, 'work_item'::text])))
);


--
-- Name: states; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.states (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    scope pm.state_scope NOT NULL,
    name text NOT NULL,
    "group" pm.state_group NOT NULL,
    color text,
    sequence numeric DEFAULT 0 NOT NULL,
    is_default boolean DEFAULT false NOT NULL
);


--
-- Name: teams; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.teams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    key text NOT NULL,
    name text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teams_key_check CHECK ((key ~ '^[A-Z][A-Z0-9]{1,9}$'::text))
);


--
-- Name: TABLE teams; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON TABLE pm.teams IS 'Áreas (Diseño, Construcción…). Equivalente a Team en Linear.';


--
-- Name: template_item_labels; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.template_item_labels (
    item_id uuid NOT NULL,
    label_id uuid NOT NULL
);


--
-- Name: template_items; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.template_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    version_id uuid NOT NULL,
    parent_id uuid,
    wbs text,
    class pm.item_class DEFAULT 'task'::pm.item_class NOT NULL,
    title text NOT NULL,
    description text,
    offset_workdays integer DEFAULT 0 NOT NULL,
    standard_workdays numeric(6,1) DEFAULT 1 NOT NULL,
    role_id uuid,
    sort_order numeric DEFAULT 0 NOT NULL,
    CONSTRAINT template_items_check CHECK ((parent_id IS DISTINCT FROM id)),
    CONSTRAINT template_items_check1 CHECK (((class <> 'milestone'::pm.item_class) OR (standard_workdays = (0)::numeric))),
    CONSTRAINT template_items_offset_workdays_check CHECK ((offset_workdays >= 0)),
    CONSTRAINT template_items_standard_workdays_check CHECK ((standard_workdays >= (0)::numeric))
);


--
-- Name: COLUMN template_items.offset_workdays; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.template_items.offset_workdays IS 'Días hábiles desde el inicio de la etapa (escenario ideal).';


--
-- Name: COLUMN template_items.standard_workdays; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.template_items.standard_workdays IS 'Duración estándar en escenario ideal: sin reprocesos, un solo proyecto activo por líder, complejidad base. Días hábiles.';


--
-- Name: template_relations; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.template_relations (
    from_id uuid NOT NULL,
    to_id uuid NOT NULL,
    type pm.relation_type DEFAULT 'fs'::pm.relation_type NOT NULL,
    lag_workdays integer DEFAULT 0 NOT NULL,
    CONSTRAINT template_relations_check CHECK ((from_id <> to_id))
);


--
-- Name: template_versions; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.template_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_id uuid NOT NULL,
    version integer NOT NULL,
    is_current boolean DEFAULT false NOT NULL,
    source text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT template_versions_version_check CHECK ((version >= 1))
);


--
-- Name: templates; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    module_type_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: work_items; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    sequence_id integer,
    module_id uuid,
    cycle_id uuid,
    parent_id uuid,
    type_id uuid NOT NULL,
    class pm.item_class NOT NULL,
    name text NOT NULL,
    description text,
    state_scope pm.state_scope GENERATED ALWAYS AS ('work_item'::pm.state_scope) STORED,
    state_id uuid NOT NULL,
    priority pm.priority DEFAULT 'none'::pm.priority NOT NULL,
    start_date date,
    target_date date,
    actual_start date,
    actual_end date,
    standard_workdays numeric(6,1),
    duration_factor numeric(6,3),
    duration_workdays integer,
    progress smallint DEFAULT 0 NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    template_item_id uuid,
    iteration smallint DEFAULT 1 NOT NULL,
    repeats_id uuid,
    rework_kind text GENERATED ALWAYS AS ('rework_reason'::text) STORED,
    rework_reason_id uuid,
    rework_note text,
    completed_at timestamp with time zone,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    sheets_delivered integer,
    sheets_changed integer,
    original_target date,
    published_target date,
    published_version integer DEFAULT 0 NOT NULL,
    published_drift_wd integer,
    rework_area_kind text GENERATED ALWAYS AS ('change_area'::text) STORED,
    rework_area_id uuid,
    CONSTRAINT work_items_check CHECK ((parent_id IS DISTINCT FROM id)),
    CONSTRAINT work_items_check1 CHECK (((target_date IS NULL) OR (start_date IS NULL) OR (target_date >= start_date))),
    CONSTRAINT work_items_check2 CHECK (((actual_end IS NULL) OR (actual_start IS NULL) OR (actual_end >= actual_start))),
    CONSTRAINT work_items_check3 CHECK (((class <> 'milestone'::pm.item_class) OR (COALESCE(duration_workdays, 0) = 0))),
    CONSTRAINT work_items_duration_workdays_check CHECK ((duration_workdays >= 0)),
    CONSTRAINT work_items_iteration_check CHECK ((iteration >= 1)),
    CONSTRAINT work_items_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
    CONSTRAINT work_items_sheets_changed_check CHECK ((sheets_changed >= 0)),
    CONSTRAINT work_items_sheets_delivered_check CHECK ((sheets_delivered >= 0))
);


--
-- Name: COLUMN work_items.sheets_delivered; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.sheets_delivered IS 'Planos entregados en este ítem.';


--
-- Name: COLUMN work_items.sheets_changed; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.sheets_changed IS 'De los entregados, cuántos requirieron cambios.';


--
-- Name: COLUMN work_items.original_target; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.original_target IS 'Fin de la V1 publicada (fin original).';


--
-- Name: COLUMN work_items.published_target; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.published_target IS 'Fin de la última versión publicada.';


--
-- Name: COLUMN work_items.published_version; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.published_version IS 'Número de la última versión publicada (0 = nunca publicada).';


--
-- Name: COLUMN work_items.published_drift_wd; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_items.published_drift_wd IS 'Días hábiles entre V1 y la última versión publicada.';


--
-- Name: v_data_quality; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_data_quality AS
 SELECT 'module'::text AS entity,
    m.id,
    m.project_id,
    'fecha fin antes del inicio'::text AS issue
   FROM pm.modules m
  WHERE (m.target_date < m.start_date)
UNION ALL
 SELECT 'deliverable'::text AS entity,
    w.id,
    w.project_id,
    'entregado/aprobado sin fecha real'::text AS issue
   FROM (pm.work_items w
     JOIN pm.states s ON ((s.id = w.state_id)))
  WHERE ((w.class = 'deliverable'::pm.item_class) AND (s."group" = 'completed'::pm.state_group) AND (w.actual_end IS NULL) AND (w.deleted_at IS NULL))
UNION ALL
 SELECT 'deliverable'::text AS entity,
    d.work_item_id AS id,
    w.project_id,
    'más planos entregados que planillados'::text AS issue
   FROM (pm.deliverable_details d
     JOIN pm.work_items w ON ((w.id = d.work_item_id)))
  WHERE (w.sheets_delivered > d.sheets_planned)
UNION ALL
 SELECT 'project'::text AS entity,
    p.id,
    p.id AS project_id,
    'proyecto activo sin líder'::text AS issue
   FROM (pm.projects p
     JOIN pm.states s ON ((s.id = p.state_id)))
  WHERE ((s."group" = 'started'::pm.state_group) AND (p.lead_id IS NULL) AND (p.deleted_at IS NULL))
UNION ALL
 SELECT 'project'::text AS entity,
    p.id,
    p.id AS project_id,
    'proyecto sin segmento (VIS / NO VIS)'::text AS issue
   FROM (pm.projects p
     JOIN pm.states s ON ((s.id = p.state_id)))
  WHERE ((s."group" = 'started'::pm.state_group) AND (p.segment_id IS NULL) AND (p.deleted_at IS NULL))
UNION ALL
 SELECT 'assignment'::text AS entity,
    a.id,
    a.project_id,
    'asignación activa con 0% de dedicación'::text AS issue
   FROM pm.assignments a
  WHERE ((a.status = 'active'::text) AND (a.allocation_pct = (0)::numeric))
UNION ALL
 SELECT 'duration_factor'::text AS entity,
    f.id,
    NULL::uuid AS project_id,
    'factor supuesto, pendiente de calibrar'::text AS issue
   FROM pm.duration_factors f
  WHERE (NOT f.is_calibrated);


--
-- Name: v_deliverable_status; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_deliverable_status AS
 SELECT w.id AS work_item_id,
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
            WHEN ((w.actual_end IS NOT NULL) AND (w.original_target IS NOT NULL)) THEN (w.actual_end <= w.original_target)
            ELSE NULL::boolean
        END AS on_time,
        CASE
            WHEN (w.original_target IS NULL) THEN NULL::integer
            WHEN (w.actual_end IS NOT NULL) THEN GREATEST(pm.workdays_between(c.cal, w.original_target, w.actual_end), 0)
            WHEN (s."group" = ANY (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) THEN NULL::integer
            ELSE GREATEST(pm.workdays_between(c.cal, w.original_target, CURRENT_DATE), 0)
        END AS delay_workdays,
        CASE
            WHEN ((w.sheets_delivered > 0) AND (w.sheets_changed IS NOT NULL)) THEN round(((w.sheets_changed)::numeric / (w.sheets_delivered)::numeric), 4)
            ELSE NULL::numeric
        END AS changed_sheets_ratio,
        CASE
            WHEN (s."group" = 'cancelled'::pm.state_group) THEN 'n/a'::text
            WHEN (w.actual_end > w.original_target) THEN 'late_delivered'::text
            WHEN ((w.actual_end IS NULL) AND (s."group" <> 'completed'::pm.state_group) AND (w.original_target < CURRENT_DATE)) THEN 'overdue'::text
            WHEN ((w.actual_end IS NULL) AND (w.target_date > w.original_target)) THEN 'at_risk'::text
            ELSE 'ok'::text
        END AS alert,
    ( SELECT count(*) AS count
           FROM pm.deliverable_revisions r
          WHERE (r.work_item_id = w.id)) AS revision_count
   FROM (((pm.work_items w
     JOIN pm.deliverable_details d ON ((d.work_item_id = w.id)))
     JOIN pm.states s ON ((s.id = w.state_id)))
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c)
  WHERE (w.deleted_at IS NULL);


--
-- Name: v_duration_calibration; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_duration_calibration AS
SELECT
    NULL::uuid AS template_item_id,
    NULL::uuid AS version_id,
    NULL::text AS wbs,
    NULL::text AS title,
    NULL::numeric(6,1) AS standard_workdays,
    NULL::bigint AS samples,
    NULL::bigint AS ideal_samples,
    NULL::numeric AS median_ratio_all,
    NULL::numeric AS median_ratio_ideal,
    NULL::numeric AS suggested_standard_workdays,
    NULL::bigint AS estimates,
    NULL::numeric AS min_estimate,
    NULL::numeric AS avg_estimate,
    NULL::numeric AS max_estimate;


--
-- Name: work_item_assignees; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_assignees (
    work_item_id uuid NOT NULL,
    person_id uuid NOT NULL,
    kind text DEFAULT 'owner'::text NOT NULL,
    CONSTRAINT work_item_assignees_kind_check CHECK ((kind = ANY (ARRAY['owner'::text, 'support'::text])))
);


--
-- Name: COLUMN work_item_assignees.kind; Type: COMMENT; Schema: pm; Owner: -
--

COMMENT ON COLUMN pm.work_item_assignees.kind IS 'owner = responsable (uno por ítem en la UI); support = apoyo.';


--
-- Name: v_duration_samples; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_duration_samples WITH (security_invoker='true') AS
 SELECT w.id AS work_item_id,
    w.project_id,
    w.template_item_id,
    w.standard_workdays,
    w.duration_factor,
    (w.standard_workdays * COALESCE(w.duration_factor, (1)::numeric)) AS expected_workdays,
    pm.workdays_between(c.cal, w.actual_start, (w.actual_end + 1)) AS actual_workdays,
    ((w.iteration > 1) OR (m.iteration > 1)) AS had_rework,
    conc.n AS concurrent_projects,
    ((w.iteration = 1) AND (COALESCE((m.iteration)::integer, 1) = 1) AND (COALESCE(conc.n, (1)::bigint) <= 1)) AS is_ideal_case,
    p.complexity_level,
    p.segment_id
   FROM ((((pm.work_items w
     JOIN pm.projects p ON ((p.id = w.project_id)))
     LEFT JOIN pm.modules m ON ((m.id = w.module_id)))
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c)
     LEFT JOIN LATERAL ( SELECT max(z.cnt) AS n
           FROM ( SELECT x.person_id,
                    count(DISTINCT a.project_id) AS cnt
                   FROM (pm.work_item_assignees x
                     JOIN pm.assignments a ON (((a.person_id = x.person_id) AND (a.allocation_pct > (0)::numeric) AND ((a.start_date IS NULL) OR (a.start_date <= w.actual_end)) AND ((a.end_date IS NULL) OR (a.end_date >= w.actual_start)))))
                  WHERE (x.work_item_id = w.id)
                  GROUP BY x.person_id) z) conc ON (true))
  WHERE ((w.deleted_at IS NULL) AND (w.class = ANY (ARRAY['task'::pm.item_class, 'deliverable'::pm.item_class])) AND (w.actual_start IS NOT NULL) AND (w.actual_end IS NOT NULL) AND (w.standard_workdays > (0)::numeric));


--
-- Name: v_factor_calibration; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_factor_calibration AS
SELECT
    NULL::uuid AS factor_id,
    NULL::uuid AS workspace_id,
    NULL::pm.factor_dimension AS dimension,
    NULL::smallint AS complexity_level,
    NULL::uuid AS segment_id,
    NULL::numeric(6,3) AS factor,
    NULL::boolean AS is_calibrated,
    NULL::bigint AS samples,
    NULL::numeric AS median_ratio,
    NULL::numeric AS suggested;


--
-- Name: v_item_schedule; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_item_schedule AS
 SELECT w.id AS work_item_id,
    COALESCE(w.original_target, w.target_date) AS planned,
        CASE
            WHEN ((w.start_date IS NOT NULL) AND (w.target_date IS NOT NULL)) THEN (pm.workdays_between(c.cal, w.start_date, w.target_date) + 1)
            ELSE NULL::integer
        END AS duration_wd,
        CASE
            WHEN ((w.actual_end IS NOT NULL) AND (COALESCE(w.original_target, w.target_date) IS NOT NULL)) THEN pm.workdays_between(c.cal, COALESCE(w.original_target, w.target_date), w.actual_end)
            ELSE NULL::integer
        END AS variance_wd,
        CASE
            WHEN ((w.actual_end IS NULL) AND (COALESCE(w.original_target, w.target_date) < CURRENT_DATE) AND (s."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group]))) THEN pm.workdays_between(c.cal, COALESCE(w.original_target, w.target_date), CURRENT_DATE)
            ELSE NULL::integer
        END AS late_wd
   FROM ((pm.work_items w
     JOIN pm.states s ON ((s.id = w.state_id)))
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c)
  WHERE ((w.deleted_at IS NULL) AND (w.class <> 'epic'::pm.item_class));


--
-- Name: v_module_overview; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_module_overview WITH (security_invoker='true') AS
 SELECT m.id AS module_id,
    m.project_id,
    p.identifier,
    p.name AS project_name,
    mt.name AS module_type,
    mt.sort_order AS module_sort,
    m.iteration,
    s.name AS state_name,
    s."group" AS state_group,
    m.lead_id,
    m.start_date,
    m.target_date,
    m.actual_start,
    m.actual_end,
    COALESCE(k.items, (0)::bigint) AS items,
    COALESCE(k.done, (0)::bigint) AS items_done,
    COALESCE(k.overdue, (0)::bigint) AS items_overdue,
    COALESCE(k.deliverables, (0)::bigint) AS deliverables,
    COALESCE(k.open_issues, (0)::bigint) AS open_issues
   FROM ((((pm.modules m
     JOIN pm.projects p ON ((p.id = m.project_id)))
     JOIN pm.module_types mt ON ((mt.id = m.module_type_id)))
     JOIN pm.states s ON ((s.id = m.state_id)))
     LEFT JOIN LATERAL ( SELECT count(*) FILTER (WHERE (w.class <> 'epic'::pm.item_class)) AS items,
            count(*) FILTER (WHERE ((w.class <> 'epic'::pm.item_class) AND (ws."group" = 'completed'::pm.state_group))) AS done,
            count(*) FILTER (WHERE ((w.class <> 'epic'::pm.item_class) AND (ws."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) AND (w.target_date < CURRENT_DATE))) AS overdue,
            count(*) FILTER (WHERE (w.class = 'deliverable'::pm.item_class)) AS deliverables,
            count(*) FILTER (WHERE ((w.class = 'issue'::pm.item_class) AND (ws."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])))) AS open_issues
           FROM (pm.work_items w
             JOIN pm.states ws ON ((ws.id = w.state_id)))
          WHERE ((w.module_id = m.id) AND (w.deleted_at IS NULL))) k ON (true))
  WHERE (m.deleted_at IS NULL);


--
-- Name: workspace_members; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.workspace_members (
    workspace_id uuid NOT NULL,
    person_id uuid NOT NULL,
    role pm.member_role DEFAULT 'member'::pm.member_role NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: v_person_load; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_person_load WITH (security_invoker='true') AS
 WITH a AS (
         SELECT assignments.person_id,
            count(DISTINCT assignments.project_id) AS projects,
            sum(assignments.allocation_pct) AS allocation_pct
           FROM pm.assignments
          WHERE ((assignments.status = 'active'::text) AND ((assignments.start_date IS NULL) OR (assignments.start_date <= CURRENT_DATE)) AND ((assignments.end_date IS NULL) OR (assignments.end_date >= CURRENT_DATE)))
          GROUP BY assignments.person_id
        )
 SELECT pe.id AS person_id,
    pe.full_name,
    r.name AS role_name,
    pe.active,
    pe.capacity_pct,
    COALESCE(a.projects, (0)::bigint) AS active_projects,
    COALESCE(a.allocation_pct, (0)::numeric) AS allocation_pct,
    ( SELECT count(*) AS count
           FROM (pm.projects p
             JOIN pm.states s ON ((s.id = p.state_id)))
          WHERE ((p.lead_id = pe.id) AND (s."group" = 'started'::pm.state_group) AND (p.deleted_at IS NULL))) AS projects_led_active,
        CASE
            WHEN (a.allocation_pct IS NULL) THEN 'unassigned'::text
            WHEN (a.allocation_pct > ((COALESCE(((st.value ->> 'over'::text))::numeric, (100)::numeric) * pe.capacity_pct) / (100)::numeric)) THEN 'over'::text
            WHEN (a.allocation_pct >= ((COALESCE(((st.value ->> 'high'::text))::numeric, (80)::numeric) * pe.capacity_pct) / (100)::numeric)) THEN 'high'::text
            ELSE 'available'::text
        END AS load_band,
    ( SELECT count(*) AS count
           FROM ((pm.work_item_assignees x
             JOIN pm.work_items w ON ((w.id = x.work_item_id)))
             JOIN pm.states s ON ((s.id = w.state_id)))
          WHERE ((x.person_id = pe.id) AND (w.deleted_at IS NULL) AND (s."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) AND (w.target_date < CURRENT_DATE))) AS overdue_items
   FROM ((((pm.people pe
     LEFT JOIN pm.roles r ON ((r.id = pe.role_id)))
     LEFT JOIN a ON ((a.person_id = pe.id)))
     LEFT JOIN pm.workspace_members wm ON ((wm.person_id = pe.id)))
     LEFT JOIN pm.settings st ON (((st.workspace_id = wm.workspace_id) AND (st.key = 'load_bands'::text))));


--
-- Name: v_schedule; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_schedule AS
 SELECT w.id AS work_item_id,
    w.project_id,
    w.module_id,
    w.parent_id,
    w.class,
    w.name,
    w.iteration,
    s.name AS state_name,
    s."group" AS state_group,
    v1.start_date AS baseline_start,
    w.original_target AS baseline_end,
    w.published_target AS last_baseline_end,
    (w.published_version)::bigint AS baseline_count,
    w.start_date,
    w.target_date,
    w.actual_start,
    w.actual_end,
    pm.workdays_between(c.cal, w.original_target, COALESCE(w.actual_end, w.target_date)) AS finish_variance_workdays,
        CASE
            WHEN ((w.actual_end IS NOT NULL) AND (w.original_target IS NOT NULL)) THEN (w.actual_end <= w.original_target)
            ELSE NULL::boolean
        END AS on_time,
    ((s."group" <> ALL (ARRAY['completed'::pm.state_group, 'cancelled'::pm.state_group])) AND (w.target_date < CURRENT_DATE)) AS overdue
   FROM (((pm.work_items w
     JOIN pm.states s ON ((s.id = w.state_id)))
     LEFT JOIN pm.date_release_items v1 ON (((v1.work_item_id = w.id) AND (v1.version = 1))))
     CROSS JOIN LATERAL ( SELECT pm.project_calendar(w.project_id) AS cal) c)
  WHERE (w.deleted_at IS NULL);


--
-- Name: work_item_labels; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_labels (
    work_item_id uuid NOT NULL,
    label_id uuid NOT NULL
);


--
-- Name: work_item_types; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    class pm.item_class NOT NULL,
    name text NOT NULL,
    icon text,
    color text,
    is_default boolean DEFAULT false NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL
);


--
-- Name: v_work_items; Type: VIEW; Schema: pm; Owner: -
--

CREATE VIEW pm.v_work_items WITH (security_invoker='true') AS
 SELECT w.id,
    ((p.identifier || '-'::text) || w.sequence_id) AS key,
    w.project_id,
    p.name AS project_name,
    w.module_id,
    COALESCE(m.name, mt.name) AS module_name,
    m.iteration AS module_iteration,
    w.parent_id,
    w.class,
    t.name AS type_name,
    w.name,
    s.name AS state_name,
    s."group" AS state_group,
    w.priority,
    w.start_date,
    w.target_date,
    w.actual_start,
    w.actual_end,
    w.progress,
    w.standard_workdays,
    w.duration_factor,
    w.duration_workdays,
    w.iteration,
    w.repeats_id,
    COALESCE(( SELECT array_agg(a.person_id) AS array_agg
           FROM pm.work_item_assignees a
          WHERE (a.work_item_id = w.id)), '{}'::uuid[]) AS assignee_ids,
    COALESCE(( SELECT array_agg(l.label_id) AS array_agg
           FROM pm.work_item_labels l
          WHERE (l.work_item_id = w.id)), '{}'::uuid[]) AS label_ids,
    w.sort_order,
    w.created_at,
    w.updated_at
   FROM (((((pm.work_items w
     JOIN pm.projects p ON ((p.id = w.project_id)))
     JOIN pm.work_item_types t ON ((t.id = w.type_id)))
     JOIN pm.states s ON ((s.id = w.state_id)))
     LEFT JOIN pm.modules m ON ((m.id = w.module_id)))
     LEFT JOIN pm.module_types mt ON ((mt.id = m.module_type_id)))
  WHERE (w.deleted_at IS NULL);


--
-- Name: views; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    project_id uuid,
    owner_id uuid,
    name text NOT NULL,
    description text,
    filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    display jsonb DEFAULT '{}'::jsonb NOT NULL,
    access text DEFAULT 'private'::text NOT NULL,
    sort_order numeric DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT views_access_check CHECK ((access = ANY (ARRAY['private'::text, 'workspace'::text])))
);


--
-- Name: weekly_updates; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.weekly_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    person_id uuid NOT NULL,
    project_id uuid,
    module_id uuid,
    cycle_id uuid,
    week_start date NOT NULL,
    activities text NOT NULL,
    output text,
    issues_handled integer,
    blockers text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT weekly_updates_issues_handled_check CHECK ((issues_handled >= 0)),
    CONSTRAINT weekly_updates_week_start_check CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))
);


--
-- Name: work_item_attachments; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_item_id uuid NOT NULL,
    storage_path text,
    file_name text NOT NULL,
    mime_type text,
    size_bytes bigint,
    uploaded_by uuid DEFAULT pm.current_person_id(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'file'::text NOT NULL,
    url text,
    CONSTRAINT work_item_attachments_kind_check CHECK ((kind = ANY (ARRAY['file'::text, 'link'::text]))),
    CONSTRAINT work_item_attachments_kind_target CHECK ((((kind = 'file'::text) AND (storage_path IS NOT NULL)) OR ((kind = 'link'::text) AND (url IS NOT NULL)))),
    CONSTRAINT work_item_attachments_size_bytes_check CHECK ((size_bytes >= 0))
);


--
-- Name: work_item_comments; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_item_id uuid NOT NULL,
    parent_id uuid,
    author_id uuid,
    body text NOT NULL,
    edited_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: work_item_links; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_item_id uuid NOT NULL,
    url text NOT NULL,
    title text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: work_item_relations; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_relations (
    from_id uuid NOT NULL,
    to_id uuid NOT NULL,
    type pm.relation_type NOT NULL,
    lag_workdays integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT work_item_relations_check CHECK ((from_id <> to_id))
);


--
-- Name: work_item_subscribers; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.work_item_subscribers (
    work_item_id uuid NOT NULL,
    person_id uuid NOT NULL
);


--
-- Name: workspaces; Type: TABLE; Schema: pm; Owner: -
--

CREATE TABLE pm.workspaces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    timezone text DEFAULT 'America/Bogota'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspaces_slug_check CHECK ((slug ~ '^[a-z0-9-]+$'::text))
);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: auth; Owner: -
--

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: activity_estimates activity_estimates_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.activity_estimates
    ADD CONSTRAINT activity_estimates_pkey PRIMARY KEY (id);


--
-- Name: activity_estimates activity_estimates_template_item_id_person_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.activity_estimates
    ADD CONSTRAINT activity_estimates_template_item_id_person_id_key UNIQUE (template_item_id, person_id);


--
-- Name: activity activity_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.activity
    ADD CONSTRAINT activity_pkey PRIMARY KEY (id);


--
-- Name: assignments assignments_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_pkey PRIMARY KEY (id);


--
-- Name: calendar_exceptions calendar_exceptions_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.calendar_exceptions
    ADD CONSTRAINT calendar_exceptions_pkey PRIMARY KEY (calendar_id, day);


--
-- Name: calendars calendars_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.calendars
    ADD CONSTRAINT calendars_pkey PRIMARY KEY (id);


--
-- Name: calendars calendars_workspace_id_name_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.calendars
    ADD CONSTRAINT calendars_workspace_id_name_key UNIQUE (workspace_id, name);


--
-- Name: capacity_snapshots capacity_snapshots_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.capacity_snapshots
    ADD CONSTRAINT capacity_snapshots_pkey PRIMARY KEY (week_start, person_id, project_id);


--
-- Name: complexity_levels complexity_levels_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.complexity_levels
    ADD CONSTRAINT complexity_levels_pkey PRIMARY KEY (workspace_id, level);


--
-- Name: cycles cycles_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.cycles
    ADD CONSTRAINT cycles_pkey PRIMARY KEY (id);


--
-- Name: cycles cycles_team_id_number_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.cycles
    ADD CONSTRAINT cycles_team_id_number_key UNIQUE (team_id, number);


--
-- Name: dashboard_widgets dashboard_widgets_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboard_widgets
    ADD CONSTRAINT dashboard_widgets_pkey PRIMARY KEY (id);


--
-- Name: dashboards dashboards_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboards
    ADD CONSTRAINT dashboards_pkey PRIMARY KEY (id);


--
-- Name: date_release_items date_release_items_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_release_items
    ADD CONSTRAINT date_release_items_pkey PRIMARY KEY (release_id, work_item_id);


--
-- Name: date_release_items date_release_items_work_item_id_version_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_release_items
    ADD CONSTRAINT date_release_items_work_item_id_version_key UNIQUE (work_item_id, version);


--
-- Name: date_releases date_releases_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_pkey PRIMARY KEY (id);


--
-- Name: date_releases date_releases_project_id_number_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_project_id_number_key UNIQUE (project_id, number);


--
-- Name: deliverable_details deliverable_details_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.deliverable_details
    ADD CONSTRAINT deliverable_details_pkey PRIMARY KEY (work_item_id);


--
-- Name: deliverable_revisions deliverable_revisions_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.deliverable_revisions
    ADD CONSTRAINT deliverable_revisions_pkey PRIMARY KEY (id);


--
-- Name: deliverable_revisions deliverable_revisions_work_item_id_label_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.deliverable_revisions
    ADD CONSTRAINT deliverable_revisions_work_item_id_label_key UNIQUE (work_item_id, label);


--
-- Name: duration_factors duration_factors_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_pkey PRIMARY KEY (id);


--
-- Name: external_refs external_refs_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.external_refs
    ADD CONSTRAINT external_refs_pkey PRIMARY KEY (id);


--
-- Name: favorites favorites_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.favorites
    ADD CONSTRAINT favorites_pkey PRIMARY KEY (person_id, entity, entity_id);


--
-- Name: import_map import_map_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.import_map
    ADD CONSTRAINT import_map_pkey PRIMARY KEY (source, entity, source_key);


--
-- Name: issue_details issue_details_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.issue_details
    ADD CONSTRAINT issue_details_pkey PRIMARY KEY (work_item_id);


--
-- Name: labels labels_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.labels
    ADD CONSTRAINT labels_pkey PRIMARY KEY (id);


--
-- Name: lessons lessons_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_pkey PRIMARY KEY (id);


--
-- Name: locations locations_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.locations
    ADD CONSTRAINT locations_pkey PRIMARY KEY (id);


--
-- Name: lookups lookups_kind_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lookups
    ADD CONSTRAINT lookups_kind_id_key UNIQUE (kind, id);


--
-- Name: lookups lookups_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lookups
    ADD CONSTRAINT lookups_pkey PRIMARY KEY (id);


--
-- Name: macroprojects macroprojects_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.macroprojects
    ADD CONSTRAINT macroprojects_pkey PRIMARY KEY (id);


--
-- Name: module_types module_types_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.module_types
    ADD CONSTRAINT module_types_pkey PRIMARY KEY (id);


--
-- Name: modules modules_id_project_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_id_project_id_key UNIQUE (id, project_id);


--
-- Name: modules modules_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_pkey PRIMARY KEY (id);


--
-- Name: modules modules_project_id_module_type_id_iteration_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_project_id_module_type_id_iteration_key UNIQUE (project_id, module_type_id, iteration);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: people people_auth_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.people
    ADD CONSTRAINT people_auth_id_key UNIQUE (auth_id);


--
-- Name: people people_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);


--
-- Name: people people_short_code_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.people
    ADD CONSTRAINT people_short_code_key UNIQUE (short_code);


--
-- Name: project_members project_members_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_members
    ADD CONSTRAINT project_members_pkey PRIMARY KEY (project_id, person_id);


--
-- Name: project_register project_register_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: projects projects_workspace_id_code_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_workspace_id_code_key UNIQUE (workspace_id, code);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (workspace_id, key);


--
-- Name: state_changes state_changes_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_pkey PRIMARY KEY (id);


--
-- Name: states states_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.states
    ADD CONSTRAINT states_pkey PRIMARY KEY (id);


--
-- Name: states states_scope_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.states
    ADD CONSTRAINT states_scope_id_key UNIQUE (scope, id);


--
-- Name: teams teams_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);


--
-- Name: teams teams_workspace_id_key_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.teams
    ADD CONSTRAINT teams_workspace_id_key_key UNIQUE (workspace_id, key);


--
-- Name: template_item_labels template_item_labels_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_item_labels
    ADD CONSTRAINT template_item_labels_pkey PRIMARY KEY (item_id, label_id);


--
-- Name: template_items template_items_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_items
    ADD CONSTRAINT template_items_pkey PRIMARY KEY (id);


--
-- Name: template_relations template_relations_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_relations
    ADD CONSTRAINT template_relations_pkey PRIMARY KEY (from_id, to_id, type);


--
-- Name: template_versions template_versions_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_versions
    ADD CONSTRAINT template_versions_pkey PRIMARY KEY (id);


--
-- Name: template_versions template_versions_template_id_version_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_versions
    ADD CONSTRAINT template_versions_template_id_version_key UNIQUE (template_id, version);


--
-- Name: templates templates_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.templates
    ADD CONSTRAINT templates_pkey PRIMARY KEY (id);


--
-- Name: views views_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.views
    ADD CONSTRAINT views_pkey PRIMARY KEY (id);


--
-- Name: weekly_updates weekly_updates_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.weekly_updates
    ADD CONSTRAINT weekly_updates_pkey PRIMARY KEY (id);


--
-- Name: work_item_assignees work_item_assignees_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_assignees
    ADD CONSTRAINT work_item_assignees_pkey PRIMARY KEY (work_item_id, person_id);


--
-- Name: work_item_attachments work_item_attachments_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_attachments
    ADD CONSTRAINT work_item_attachments_pkey PRIMARY KEY (id);


--
-- Name: work_item_comments work_item_comments_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_comments
    ADD CONSTRAINT work_item_comments_pkey PRIMARY KEY (id);


--
-- Name: work_item_labels work_item_labels_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_labels
    ADD CONSTRAINT work_item_labels_pkey PRIMARY KEY (work_item_id, label_id);


--
-- Name: work_item_links work_item_links_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_links
    ADD CONSTRAINT work_item_links_pkey PRIMARY KEY (id);


--
-- Name: work_item_links work_item_links_work_item_id_url_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_links
    ADD CONSTRAINT work_item_links_work_item_id_url_key UNIQUE (work_item_id, url);


--
-- Name: work_item_relations work_item_relations_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_relations
    ADD CONSTRAINT work_item_relations_pkey PRIMARY KEY (from_id, to_id, type);


--
-- Name: work_item_subscribers work_item_subscribers_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_subscribers
    ADD CONSTRAINT work_item_subscribers_pkey PRIMARY KEY (work_item_id, person_id);


--
-- Name: work_item_types work_item_types_class_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_types
    ADD CONSTRAINT work_item_types_class_id_key UNIQUE (class, id);


--
-- Name: work_item_types work_item_types_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_types
    ADD CONSTRAINT work_item_types_pkey PRIMARY KEY (id);


--
-- Name: work_items work_items_id_class_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_id_class_key UNIQUE (id, class);


--
-- Name: work_items work_items_id_project_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_id_project_id_key UNIQUE (id, project_id);


--
-- Name: work_items work_items_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_pkey PRIMARY KEY (id);


--
-- Name: work_items work_items_project_id_sequence_id_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_project_id_sequence_id_key UNIQUE (project_id, sequence_id);


--
-- Name: workspace_members workspace_members_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.workspace_members
    ADD CONSTRAINT workspace_members_pkey PRIMARY KEY (workspace_id, person_id);


--
-- Name: workspaces workspaces_pkey; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.workspaces
    ADD CONSTRAINT workspaces_pkey PRIMARY KEY (id);


--
-- Name: workspaces workspaces_slug_key; Type: CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.workspaces
    ADD CONSTRAINT workspaces_slug_key UNIQUE (slug);


--
-- Name: activity_entity_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX activity_entity_idx ON pm.activity USING btree (entity, entity_id, created_at DESC);


--
-- Name: activity_estimates_person_id_65571f_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX activity_estimates_person_id_65571f_ix ON pm.activity_estimates USING btree (person_id);


--
-- Name: activity_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX activity_project_idx ON pm.activity USING btree (project_id, created_at DESC);


--
-- Name: assignments_function_kind_function_id_8cbc67_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX assignments_function_kind_function_id_8cbc67_ix ON pm.assignments USING btree (function_kind, function_id);


--
-- Name: assignments_module_id_project_id_1c0bdb_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX assignments_module_id_project_id_1c0bdb_ix ON pm.assignments USING btree (module_id, project_id);


--
-- Name: assignments_person_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX assignments_person_idx ON pm.assignments USING btree (person_id);


--
-- Name: assignments_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX assignments_project_idx ON pm.assignments USING btree (project_id);


--
-- Name: assignments_role_id_87d9d4_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX assignments_role_id_87d9d4_ix ON pm.assignments USING btree (role_id);


--
-- Name: calendars_default_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX calendars_default_uq ON pm.calendars USING btree (workspace_id) WHERE is_default;


--
-- Name: capacity_snapshots_person_id_72d89e_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX capacity_snapshots_person_id_72d89e_ix ON pm.capacity_snapshots USING btree (person_id);


--
-- Name: capacity_snapshots_project_id_5a371b_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX capacity_snapshots_project_id_5a371b_ix ON pm.capacity_snapshots USING btree (project_id);


--
-- Name: capacity_snapshots_ws_week; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX capacity_snapshots_ws_week ON pm.capacity_snapshots USING btree (workspace_id, week_start);


--
-- Name: dashboard_widgets_dashboard; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX dashboard_widgets_dashboard ON pm.dashboard_widgets USING btree (dashboard_id, "position");


--
-- Name: dashboards_default_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX dashboards_default_uq ON pm.dashboards USING btree (workspace_id) WHERE is_default;


--
-- Name: dashboards_owner_id_de9d34_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX dashboards_owner_id_de9d34_ix ON pm.dashboards USING btree (owner_id);


--
-- Name: dashboards_project_home_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX dashboards_project_home_uq ON pm.dashboards USING btree (workspace_id) WHERE (scope = 'project'::text);


--
-- Name: dashboards_project_own_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX dashboards_project_own_uq ON pm.dashboards USING btree (project_id) WHERE (project_id IS NOT NULL);


--
-- Name: date_release_items_item_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX date_release_items_item_idx ON pm.date_release_items USING btree (work_item_id, version);


--
-- Name: date_releases_area_kind_area_id_50998b_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX date_releases_area_kind_area_id_50998b_ix ON pm.date_releases USING btree (area_kind, area_id);


--
-- Name: date_releases_module_id_10f773_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX date_releases_module_id_10f773_ix ON pm.date_releases USING btree (module_id);


--
-- Name: date_releases_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX date_releases_project_idx ON pm.date_releases USING btree (project_id, number);


--
-- Name: date_releases_published_by_8b1653_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX date_releases_published_by_8b1653_ix ON pm.date_releases USING btree (published_by);


--
-- Name: deliverable_details_work_item_id_item_class_8754ec_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX deliverable_details_work_item_id_item_class_8754ec_ix ON pm.deliverable_details USING btree (work_item_id, item_class);


--
-- Name: duration_factors_module_type_id_f1d985_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX duration_factors_module_type_id_f1d985_ix ON pm.duration_factors USING btree (module_type_id);


--
-- Name: duration_factors_segment_kind_segment_id_2410e7_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX duration_factors_segment_kind_segment_id_2410e7_ix ON pm.duration_factors USING btree (segment_kind, segment_id);


--
-- Name: duration_factors_template_item_id_f61c4c_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX duration_factors_template_item_id_f61c4c_ix ON pm.duration_factors USING btree (template_item_id);


--
-- Name: duration_factors_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX duration_factors_uq ON pm.duration_factors USING btree (workspace_id, dimension, COALESCE((complexity_level)::integer, '-1'::integer), COALESCE(segment_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(module_type_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(template_item_id, '00000000-0000-0000-0000-000000000000'::uuid));


--
-- Name: duration_factors_workspace_id_complexity_level_308a5e_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX duration_factors_workspace_id_complexity_level_308a5e_ix ON pm.duration_factors USING btree (workspace_id, complexity_level);


--
-- Name: external_refs_entity_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX external_refs_entity_idx ON pm.external_refs USING btree (entity, entity_id);


--
-- Name: external_refs_ext_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX external_refs_ext_uq ON pm.external_refs USING btree (system_id, external_id) WHERE (external_id IS NOT NULL);


--
-- Name: external_refs_system_kind_system_id_b77ef8_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX external_refs_system_kind_system_id_b77ef8_ix ON pm.external_refs USING btree (system_kind, system_id);


--
-- Name: external_refs_url_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX external_refs_url_uq ON pm.external_refs USING btree (entity, entity_id, url) WHERE (url IS NOT NULL);


--
-- Name: issue_details_reported_by_id_bc16d3_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX issue_details_reported_by_id_bc16d3_ix ON pm.issue_details USING btree (reported_by_id);


--
-- Name: issue_details_work_item_id_item_class_0334aa_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX issue_details_work_item_id_item_class_0334aa_ix ON pm.issue_details USING btree (work_item_id, item_class);


--
-- Name: labels_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX labels_name_uq ON pm.labels USING btree (workspace_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), pm.norm(name));


--
-- Name: labels_parent_id_aca53b_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX labels_parent_id_aca53b_ix ON pm.labels USING btree (parent_id);


--
-- Name: lessons_author_id_a26ac6_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX lessons_author_id_a26ac6_ix ON pm.lessons USING btree (author_id);


--
-- Name: lessons_category_kind_category_id_4cadac_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX lessons_category_kind_category_id_4cadac_ix ON pm.lessons USING btree (category_kind, category_id);


--
-- Name: lessons_project_id_45c6e2_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX lessons_project_id_45c6e2_ix ON pm.lessons USING btree (project_id);


--
-- Name: lessons_status_kind_status_id_7f729b_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX lessons_status_kind_status_id_7f729b_ix ON pm.lessons USING btree (status_kind, status_id);


--
-- Name: lessons_workspace_id_fcd60c_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX lessons_workspace_id_fcd60c_ix ON pm.lessons USING btree (workspace_id);


--
-- Name: locations_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX locations_name_uq ON pm.locations USING btree (workspace_id, pm.norm(name));


--
-- Name: lookups_kind_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX lookups_kind_name_uq ON pm.lookups USING btree (workspace_id, kind, pm.norm(name));


--
-- Name: macroprojects_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX macroprojects_name_uq ON pm.macroprojects USING btree (workspace_id, pm.norm(name));


--
-- Name: module_types_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX module_types_name_uq ON pm.module_types USING btree (workspace_id, pm.norm(name));


--
-- Name: modules_created_by_793aae_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_created_by_793aae_ix ON pm.modules USING btree (created_by);


--
-- Name: modules_lead_id_e61aad_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_lead_id_e61aad_ix ON pm.modules USING btree (lead_id);


--
-- Name: modules_module_type_id_0d11c9_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_module_type_id_0d11c9_ix ON pm.modules USING btree (module_type_id);


--
-- Name: modules_previous_module_id_3d2bba_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_previous_module_id_3d2bba_ix ON pm.modules USING btree (previous_module_id);


--
-- Name: modules_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_project_idx ON pm.modules USING btree (project_id);


--
-- Name: modules_rework_area_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_rework_area_ix ON pm.modules USING btree (rework_area_kind, rework_area_id);


--
-- Name: modules_rework_kind_rework_reason_id_005adc_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_rework_kind_rework_reason_id_005adc_ix ON pm.modules USING btree (rework_kind, rework_reason_id);


--
-- Name: modules_state_scope_state_id_85c60c_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_state_scope_state_id_85c60c_ix ON pm.modules USING btree (state_scope, state_id);


--
-- Name: modules_template_version_id_db5528_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_template_version_id_db5528_ix ON pm.modules USING btree (template_version_id);


--
-- Name: modules_updated_by_a22337_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX modules_updated_by_a22337_ix ON pm.modules USING btree (updated_by);


--
-- Name: notifications_actor_id_b122cf_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_actor_id_b122cf_ix ON pm.notifications USING btree (actor_id);


--
-- Name: notifications_comment_id_bb562d_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_comment_id_bb562d_ix ON pm.notifications USING btree (comment_id);


--
-- Name: notifications_project_id_fd8fe1_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_project_id_fd8fe1_ix ON pm.notifications USING btree (project_id);


--
-- Name: notifications_recipient_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_recipient_idx ON pm.notifications USING btree (recipient_id, created_at DESC);


--
-- Name: notifications_work_item_id_dab292_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_work_item_id_dab292_ix ON pm.notifications USING btree (work_item_id);


--
-- Name: notifications_workspace_id_65465a_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX notifications_workspace_id_65465a_ix ON pm.notifications USING btree (workspace_id);


--
-- Name: people_email_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX people_email_uq ON pm.people USING btree (lower(email)) WHERE (email IS NOT NULL);


--
-- Name: people_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX people_name_uq ON pm.people USING btree (pm.norm(full_name));


--
-- Name: people_role_fk_0d05ee_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX people_role_fk_0d05ee_ix ON pm.people USING btree (role_id);


--
-- Name: project_members_person_id_a794e5_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_members_person_id_a794e5_ix ON pm.project_members USING btree (person_id);


--
-- Name: project_register_lifecycle_kind_lifecycle_id_0e0991_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_register_lifecycle_kind_lifecycle_id_0e0991_ix ON pm.project_register USING btree (lifecycle_kind, lifecycle_id);


--
-- Name: project_register_macroproject_id_2a2247_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_register_macroproject_id_2a2247_ix ON pm.project_register USING btree (macroproject_id);


--
-- Name: project_register_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_register_project_idx ON pm.project_register USING btree (project_id);


--
-- Name: project_register_responsible_id_17b043_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_register_responsible_id_17b043_ix ON pm.project_register USING btree (responsible_id);


--
-- Name: project_register_workspace_id_511d9b_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX project_register_workspace_id_511d9b_ix ON pm.project_register USING btree (workspace_id);


--
-- Name: projects_calendar_id_37c533_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_calendar_id_37c533_ix ON pm.projects USING btree (calendar_id);


--
-- Name: projects_created_by_842e84_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_created_by_842e84_ix ON pm.projects USING btree (created_by);


--
-- Name: projects_lead_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_lead_idx ON pm.projects USING btree (lead_id);


--
-- Name: projects_location_id_05eb56_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_location_id_05eb56_ix ON pm.projects USING btree (location_id);


--
-- Name: projects_macroproject_id_15f0f9_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_macroproject_id_15f0f9_ix ON pm.projects USING btree (macroproject_id);


--
-- Name: projects_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX projects_name_uq ON pm.projects USING btree (workspace_id, pm.norm(name)) WHERE (deleted_at IS NULL);


--
-- Name: projects_predecessor_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_predecessor_ix ON pm.projects USING btree (predecessor_id);


--
-- Name: projects_segment_kind_segment_id_744fcd_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_segment_kind_segment_id_744fcd_ix ON pm.projects USING btree (segment_kind, segment_id);


--
-- Name: projects_state_scope_state_id_84d5ff_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_state_scope_state_id_84d5ff_ix ON pm.projects USING btree (state_scope, state_id);


--
-- Name: projects_team_id_68ef99_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_team_id_68ef99_ix ON pm.projects USING btree (team_id);


--
-- Name: projects_type_kind_project_type_id_7edfcc_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_type_kind_project_type_id_7edfcc_ix ON pm.projects USING btree (type_kind, project_type_id);


--
-- Name: projects_updated_by_3ee2b4_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_updated_by_3ee2b4_ix ON pm.projects USING btree (updated_by);


--
-- Name: projects_workspace_id_complexity_level_9fa8ac_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX projects_workspace_id_complexity_level_9fa8ac_ix ON pm.projects USING btree (workspace_id, complexity_level);


--
-- Name: projects_workspace_identifier_live_key; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX projects_workspace_identifier_live_key ON pm.projects USING btree (workspace_id, identifier) WHERE (deleted_at IS NULL);


--
-- Name: roles_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX roles_name_uq ON pm.roles USING btree (workspace_id, pm.norm(name));


--
-- Name: state_changes_actor_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_actor_ix ON pm.state_changes USING btree (actor_id);


--
-- Name: state_changes_entity_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_entity_ix ON pm.state_changes USING btree (entity_id, created_at DESC);


--
-- Name: state_changes_from_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_from_ix ON pm.state_changes USING btree (from_state_id);


--
-- Name: state_changes_project_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_project_ix ON pm.state_changes USING btree (project_id, created_at DESC);


--
-- Name: state_changes_reason_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_reason_ix ON pm.state_changes USING btree (reason_kind, reason_id);


--
-- Name: state_changes_to_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_to_ix ON pm.state_changes USING btree (to_state_id);


--
-- Name: state_changes_workspace_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX state_changes_workspace_ix ON pm.state_changes USING btree (workspace_id);


--
-- Name: states_default_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX states_default_uq ON pm.states USING btree (workspace_id, scope) WHERE is_default;


--
-- Name: states_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX states_name_uq ON pm.states USING btree (workspace_id, scope, pm.norm(name));


--
-- Name: template_item_labels_label_id_d0a452_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX template_item_labels_label_id_d0a452_ix ON pm.template_item_labels USING btree (label_id);


--
-- Name: template_items_parent_id_12b8df_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX template_items_parent_id_12b8df_ix ON pm.template_items USING btree (parent_id);


--
-- Name: template_items_role_id_0d15f2_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX template_items_role_id_0d15f2_ix ON pm.template_items USING btree (role_id);


--
-- Name: template_items_version_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX template_items_version_idx ON pm.template_items USING btree (version_id);


--
-- Name: template_relations_to_id_3f02bf_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX template_relations_to_id_3f02bf_ix ON pm.template_relations USING btree (to_id);


--
-- Name: template_versions_current_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX template_versions_current_uq ON pm.template_versions USING btree (template_id) WHERE is_current;


--
-- Name: templates_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX templates_name_uq ON pm.templates USING btree (module_type_id, pm.norm(name));


--
-- Name: templates_workspace_id_42e320_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX templates_workspace_id_42e320_ix ON pm.templates USING btree (workspace_id);


--
-- Name: views_owner_id_9b57ee_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX views_owner_id_9b57ee_ix ON pm.views USING btree (owner_id);


--
-- Name: views_project_id_eccdbb_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX views_project_id_eccdbb_ix ON pm.views USING btree (project_id);


--
-- Name: views_workspace_id_827f13_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX views_workspace_id_827f13_ix ON pm.views USING btree (workspace_id);


--
-- Name: weekly_updates_cycle_id_15e37e_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX weekly_updates_cycle_id_15e37e_ix ON pm.weekly_updates USING btree (cycle_id);


--
-- Name: weekly_updates_module_id_project_id_427814_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX weekly_updates_module_id_project_id_427814_ix ON pm.weekly_updates USING btree (module_id, project_id);


--
-- Name: weekly_updates_person_week_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX weekly_updates_person_week_idx ON pm.weekly_updates USING btree (person_id, week_start);


--
-- Name: weekly_updates_project_id_cab894_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX weekly_updates_project_id_cab894_ix ON pm.weekly_updates USING btree (project_id);


--
-- Name: work_item_assignees_person_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_assignees_person_idx ON pm.work_item_assignees USING btree (person_id);


--
-- Name: work_item_attachments_item_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_attachments_item_idx ON pm.work_item_attachments USING btree (work_item_id, created_at);


--
-- Name: work_item_attachments_uploaded_by_646da5_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_attachments_uploaded_by_646da5_ix ON pm.work_item_attachments USING btree (uploaded_by);


--
-- Name: work_item_comments_author_id_08837a_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_comments_author_id_08837a_ix ON pm.work_item_comments USING btree (author_id);


--
-- Name: work_item_comments_item_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_comments_item_idx ON pm.work_item_comments USING btree (work_item_id, created_at);


--
-- Name: work_item_comments_parent_id_013c60_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_comments_parent_id_013c60_ix ON pm.work_item_comments USING btree (parent_id);


--
-- Name: work_item_labels_label_id_8e2e3c_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_labels_label_id_8e2e3c_ix ON pm.work_item_labels USING btree (label_id);


--
-- Name: work_item_links_created_by_ca8787_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_links_created_by_ca8787_ix ON pm.work_item_links USING btree (created_by);


--
-- Name: work_item_relations_to_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_relations_to_idx ON pm.work_item_relations USING btree (to_id);


--
-- Name: work_item_subscribers_person_id_89aecc_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_item_subscribers_person_id_89aecc_ix ON pm.work_item_subscribers USING btree (person_id);


--
-- Name: work_item_types_default_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX work_item_types_default_uq ON pm.work_item_types USING btree (workspace_id) WHERE is_default;


--
-- Name: work_item_types_name_uq; Type: INDEX; Schema: pm; Owner: -
--

CREATE UNIQUE INDEX work_item_types_name_uq ON pm.work_item_types USING btree (workspace_id, pm.norm(name));


--
-- Name: work_items_class_type_id_8bd276_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_class_type_id_8bd276_ix ON pm.work_items USING btree (class, type_id);


--
-- Name: work_items_created_by_8504e6_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_created_by_8504e6_ix ON pm.work_items USING btree (created_by);


--
-- Name: work_items_cycle_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_cycle_idx ON pm.work_items USING btree (cycle_id);


--
-- Name: work_items_module_id_project_id_801d29_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_module_id_project_id_801d29_ix ON pm.work_items USING btree (module_id, project_id);


--
-- Name: work_items_module_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_module_idx ON pm.work_items USING btree (module_id);


--
-- Name: work_items_parent_id_project_id_b951b1_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_parent_id_project_id_b951b1_ix ON pm.work_items USING btree (parent_id, project_id);


--
-- Name: work_items_parent_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_parent_idx ON pm.work_items USING btree (parent_id);


--
-- Name: work_items_project_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_project_idx ON pm.work_items USING btree (project_id) WHERE (deleted_at IS NULL);


--
-- Name: work_items_repeats_id_4acdeb_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_repeats_id_4acdeb_ix ON pm.work_items USING btree (repeats_id);


--
-- Name: work_items_rework_area_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_rework_area_ix ON pm.work_items USING btree (rework_area_kind, rework_area_id);


--
-- Name: work_items_rework_kind_rework_reason_id_7b5a52_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_rework_kind_rework_reason_id_7b5a52_ix ON pm.work_items USING btree (rework_kind, rework_reason_id);


--
-- Name: work_items_state_idx; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_state_idx ON pm.work_items USING btree (state_id);


--
-- Name: work_items_state_scope_state_id_f5d853_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_state_scope_state_id_f5d853_ix ON pm.work_items USING btree (state_scope, state_id);


--
-- Name: work_items_template_item_id_5ed5f4_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_template_item_id_5ed5f4_ix ON pm.work_items USING btree (template_item_id);


--
-- Name: work_items_updated_by_969380_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX work_items_updated_by_969380_ix ON pm.work_items USING btree (updated_by);


--
-- Name: workspace_members_person_id_a08746_ix; Type: INDEX; Schema: pm; Owner: -
--

CREATE INDEX workspace_members_person_id_a08746_ix ON pm.workspace_members USING btree (person_id);


--
-- Name: v_duration_calibration _RETURN; Type: RULE; Schema: pm; Owner: -
--

CREATE OR REPLACE VIEW pm.v_duration_calibration WITH (security_invoker='true') AS
 SELECT i.id AS template_item_id,
    i.version_id,
    i.wbs,
    i.title,
    i.standard_workdays,
    count(sm.*) AS samples,
    count(sm.*) FILTER (WHERE sm.is_ideal_case) AS ideal_samples,
    round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((((sm.actual_workdays)::numeric / NULLIF(sm.expected_workdays, (0)::numeric)))::double precision)))::numeric, 2) AS median_ratio_all,
    round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((((sm.actual_workdays)::numeric / NULLIF(sm.expected_workdays, (0)::numeric)))::double precision)) FILTER (WHERE sm.is_ideal_case))::numeric, 2) AS median_ratio_ideal,
        CASE
            WHEN (count(sm.*) FILTER (WHERE sm.is_ideal_case) >= 3) THEN round((((i.standard_workdays)::double precision * percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((((sm.actual_workdays)::numeric / NULLIF(sm.expected_workdays, (0)::numeric)))::double precision)) FILTER (WHERE sm.is_ideal_case)))::numeric, 1)
            ELSE NULL::numeric
        END AS suggested_standard_workdays,
    e.estimates,
    e.min_estimate,
    e.avg_estimate,
    e.max_estimate
   FROM ((pm.template_items i
     LEFT JOIN pm.v_duration_samples sm ON ((sm.template_item_id = i.id)))
     LEFT JOIN LATERAL ( SELECT count(*) AS estimates,
            min(x.estimated_workdays) AS min_estimate,
            round(avg(x.estimated_workdays), 1) AS avg_estimate,
            max(x.estimated_workdays) AS max_estimate
           FROM pm.activity_estimates x
          WHERE (x.template_item_id = i.id)) e ON (true))
  WHERE (i.class <> ALL (ARRAY['epic'::pm.item_class, 'milestone'::pm.item_class]))
  GROUP BY i.id, e.estimates, e.min_estimate, e.avg_estimate, e.max_estimate;


--
-- Name: v_factor_calibration _RETURN; Type: RULE; Schema: pm; Owner: -
--

CREATE OR REPLACE VIEW pm.v_factor_calibration AS
 WITH s AS (
         SELECT p.workspace_id,
            p.complexity_level,
            p.segment_id,
            (pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, w.actual_end))::numeric AS act,
            (pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, COALESCE(w.original_target, w.target_date)))::numeric AS plan
           FROM (pm.work_items w
             JOIN pm.projects p ON (((p.id = w.project_id) AND (p.deleted_at IS NULL))))
          WHERE ((w.deleted_at IS NULL) AND (w.class <> ALL (ARRAY['epic'::pm.item_class, 'milestone'::pm.item_class])) AND (w.start_date IS NOT NULL) AND (w.actual_end IS NOT NULL) AND (COALESCE(w.original_target, w.target_date) IS NOT NULL))
        ), r AS (
         SELECT s.workspace_id,
            s.complexity_level,
            s.segment_id,
            s.act,
            s.plan,
            (s.act / NULLIF(s.plan, (0)::numeric)) AS ratio
           FROM s
          WHERE (s.plan > (0)::numeric)
        )
 SELECT f.id AS factor_id,
    f.workspace_id,
    f.dimension,
    f.complexity_level,
    f.segment_id,
    f.factor,
    f.is_calibrated,
    count(r.ratio) AS samples,
    round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((r.ratio)::double precision)))::numeric, 2) AS median_ratio,
        CASE
            WHEN (count(r.ratio) >= 8) THEN round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((r.ratio)::double precision)))::numeric, 2)
            ELSE NULL::numeric
        END AS suggested
   FROM (pm.duration_factors f
     LEFT JOIN r ON (((r.workspace_id = f.workspace_id) AND (((f.dimension = 'complexity'::pm.factor_dimension) AND (r.complexity_level = f.complexity_level)) OR ((f.dimension = 'segment'::pm.factor_dimension) AND (r.segment_id = f.segment_id))))))
  WHERE ((f.module_type_id IS NULL) AND (f.template_item_id IS NULL))
  GROUP BY f.id;


--
-- Name: users pm_enforce_signup_domain; Type: TRIGGER; Schema: auth; Owner: -
--

CREATE TRIGGER pm_enforce_signup_domain BEFORE INSERT OR UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION pm.enforce_signup_domain();


--
-- Name: users pm_link_auth_user; Type: TRIGGER; Schema: auth; Owner: -
--

CREATE TRIGGER pm_link_auth_user AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION pm.link_auth_user();


--
-- Name: activity_estimates activity_estimates_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER activity_estimates_touch BEFORE UPDATE ON pm.activity_estimates FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: assignments assignments_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER assignments_activity AFTER INSERT OR DELETE OR UPDATE ON pm.assignments FOR EACH ROW EXECUTE FUNCTION pm.log_activity('assignment');


--
-- Name: assignments assignments_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER assignments_touch BEFORE UPDATE ON pm.assignments FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: deliverable_details deliverable_details_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER deliverable_details_activity AFTER INSERT OR DELETE OR UPDATE ON pm.deliverable_details FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: duration_factors duration_factors_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER duration_factors_touch BEFORE UPDATE ON pm.duration_factors FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: issue_details issue_details_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER issue_details_activity AFTER INSERT OR DELETE OR UPDATE ON pm.issue_details FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: lessons lessons_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER lessons_touch BEFORE UPDATE ON pm.lessons FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: modules modules_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER modules_activity AFTER INSERT OR DELETE OR UPDATE ON pm.modules FOR EACH ROW EXECUTE FUNCTION pm.log_activity('module');


--
-- Name: modules modules_cleanup_refs; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER modules_cleanup_refs AFTER DELETE ON pm.modules FOR EACH ROW EXECUTE FUNCTION pm.cleanup_external_refs('module');


--
-- Name: modules modules_defaults; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER modules_defaults BEFORE INSERT OR UPDATE OF state_id ON pm.modules FOR EACH ROW EXECUTE FUNCTION pm.fill_defaults('module');


--
-- Name: modules modules_state_reason; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER modules_state_reason BEFORE UPDATE OF state_id ON pm.modules FOR EACH ROW EXECUTE FUNCTION pm.require_state_reason();


--
-- Name: modules modules_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER modules_touch BEFORE UPDATE ON pm.modules FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: people people_link_auth; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER people_link_auth BEFORE INSERT OR UPDATE OF email ON pm.people FOR EACH ROW EXECUTE FUNCTION pm.people_link_auth();


--
-- Name: project_register project_register_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER project_register_touch BEFORE UPDATE ON pm.project_register FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: projects projects_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_activity AFTER INSERT OR DELETE OR UPDATE ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.log_activity('project');


--
-- Name: projects projects_cleanup_refs; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_cleanup_refs AFTER DELETE ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.cleanup_external_refs('project');


--
-- Name: projects projects_defaults; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_defaults BEFORE INSERT OR UPDATE OF state_id ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.fill_defaults('project');


--
-- Name: projects projects_identifier; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_identifier BEFORE INSERT ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.projects_fill_identifier();


--
-- Name: projects projects_state_reason; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_state_reason BEFORE UPDATE OF state_id ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.require_state_reason();


--
-- Name: projects projects_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER projects_touch BEFORE UPDATE ON pm.projects FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: views views_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER views_touch BEFORE UPDATE ON pm.views FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: weekly_updates weekly_updates_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER weekly_updates_touch BEFORE UPDATE ON pm.weekly_updates FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: work_item_assignees work_item_assignees_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_assignees_activity AFTER INSERT OR DELETE ON pm.work_item_assignees FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: work_item_assignees work_item_assignees_notify; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_assignees_notify AFTER INSERT ON pm.work_item_assignees FOR EACH ROW EXECUTE FUNCTION pm.notify_assignee_trg();


--
-- Name: work_item_attachments work_item_attachments_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_attachments_activity AFTER INSERT OR DELETE ON pm.work_item_attachments FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: work_item_comments work_item_comments_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_comments_activity AFTER INSERT OR DELETE OR UPDATE ON pm.work_item_comments FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: work_item_comments work_item_comments_notify; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_comments_notify AFTER INSERT ON pm.work_item_comments FOR EACH ROW EXECUTE FUNCTION pm.notify_comment_trg();


--
-- Name: work_item_labels work_item_labels_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_item_labels_activity AFTER INSERT OR DELETE ON pm.work_item_labels FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item', 'work_item_id');


--
-- Name: work_items work_items_a_fill; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_a_fill BEFORE INSERT OR UPDATE OF type_id ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.work_items_fill();


--
-- Name: work_items work_items_activity; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_activity AFTER INSERT OR DELETE OR UPDATE ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.log_activity('work_item');


--
-- Name: work_items work_items_b_defaults; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_b_defaults BEFORE INSERT OR UPDATE OF state_id ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.fill_defaults('work_item');


--
-- Name: work_items work_items_c_state_sync; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_c_state_sync BEFORE INSERT OR UPDATE OF state_id ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.work_items_state_sync();


--
-- Name: work_items work_items_cleanup_refs; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_cleanup_refs AFTER DELETE ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.cleanup_external_refs('work_item');


--
-- Name: work_items work_items_d_actual_order; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_d_actual_order BEFORE INSERT OR UPDATE ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.work_items_actual_order();


--
-- Name: work_items work_items_notify_status; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_notify_status AFTER UPDATE OF state_id ON pm.work_items FOR EACH ROW WHEN ((old.state_id IS DISTINCT FROM new.state_id)) EXECUTE FUNCTION pm.notify_status_trg();


--
-- Name: work_items work_items_rollup; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_rollup AFTER INSERT OR DELETE OR UPDATE OF start_date, target_date, actual_start, actual_end, parent_id, module_id, deleted_at ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.work_items_rollup_trg();


--
-- Name: work_items work_items_state_reason; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_state_reason BEFORE UPDATE OF state_id ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.require_state_reason();


--
-- Name: work_items work_items_touch; Type: TRIGGER; Schema: pm; Owner: -
--

CREATE TRIGGER work_items_touch BEFORE UPDATE ON pm.work_items FOR EACH ROW EXECUTE FUNCTION pm.touch_updated_at();


--
-- Name: activity_estimates activity_estimates_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.activity_estimates
    ADD CONSTRAINT activity_estimates_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: activity_estimates activity_estimates_template_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.activity_estimates
    ADD CONSTRAINT activity_estimates_template_item_id_fkey FOREIGN KEY (template_item_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: assignments assignments_function_kind_function_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_function_kind_function_id_fkey FOREIGN KEY (function_kind, function_id) REFERENCES pm.lookups(kind, id);


--
-- Name: assignments assignments_module_id_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_module_id_project_id_fkey FOREIGN KEY (module_id, project_id) REFERENCES pm.modules(id, project_id) ON DELETE CASCADE;


--
-- Name: assignments assignments_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: assignments assignments_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: assignments assignments_role_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.assignments
    ADD CONSTRAINT assignments_role_id_fkey FOREIGN KEY (role_id) REFERENCES pm.roles(id) ON DELETE SET NULL;


--
-- Name: calendar_exceptions calendar_exceptions_calendar_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.calendar_exceptions
    ADD CONSTRAINT calendar_exceptions_calendar_id_fkey FOREIGN KEY (calendar_id) REFERENCES pm.calendars(id) ON DELETE CASCADE;


--
-- Name: calendars calendars_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.calendars
    ADD CONSTRAINT calendars_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: capacity_snapshots capacity_snapshots_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.capacity_snapshots
    ADD CONSTRAINT capacity_snapshots_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: capacity_snapshots capacity_snapshots_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.capacity_snapshots
    ADD CONSTRAINT capacity_snapshots_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: capacity_snapshots capacity_snapshots_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.capacity_snapshots
    ADD CONSTRAINT capacity_snapshots_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: complexity_levels complexity_levels_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.complexity_levels
    ADD CONSTRAINT complexity_levels_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: cycles cycles_team_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.cycles
    ADD CONSTRAINT cycles_team_id_fkey FOREIGN KEY (team_id) REFERENCES pm.teams(id) ON DELETE CASCADE;


--
-- Name: dashboard_widgets dashboard_widgets_dashboard_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboard_widgets
    ADD CONSTRAINT dashboard_widgets_dashboard_id_fkey FOREIGN KEY (dashboard_id) REFERENCES pm.dashboards(id) ON DELETE CASCADE;


--
-- Name: dashboards dashboards_owner_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboards
    ADD CONSTRAINT dashboards_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: dashboards dashboards_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboards
    ADD CONSTRAINT dashboards_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: dashboards dashboards_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.dashboards
    ADD CONSTRAINT dashboards_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: date_release_items date_release_items_release_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_release_items
    ADD CONSTRAINT date_release_items_release_id_fkey FOREIGN KEY (release_id) REFERENCES pm.date_releases(id) ON DELETE CASCADE;


--
-- Name: date_release_items date_release_items_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_release_items
    ADD CONSTRAINT date_release_items_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: date_releases date_releases_area_kind_area_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_area_kind_area_id_fkey FOREIGN KEY (area_kind, area_id) REFERENCES pm.lookups(kind, id);


--
-- Name: date_releases date_releases_module_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_module_id_fkey FOREIGN KEY (module_id) REFERENCES pm.modules(id) ON DELETE SET NULL;


--
-- Name: date_releases date_releases_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: date_releases date_releases_published_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.date_releases
    ADD CONSTRAINT date_releases_published_by_fkey FOREIGN KEY (published_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: deliverable_details deliverable_details_work_item_id_item_class_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.deliverable_details
    ADD CONSTRAINT deliverable_details_work_item_id_item_class_fkey FOREIGN KEY (work_item_id, item_class) REFERENCES pm.work_items(id, class) ON DELETE CASCADE;


--
-- Name: deliverable_revisions deliverable_revisions_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.deliverable_revisions
    ADD CONSTRAINT deliverable_revisions_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.deliverable_details(work_item_id) ON DELETE CASCADE;


--
-- Name: duration_factors duration_factors_module_type_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_module_type_id_fkey FOREIGN KEY (module_type_id) REFERENCES pm.module_types(id) ON DELETE CASCADE;


--
-- Name: duration_factors duration_factors_segment_kind_segment_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_segment_kind_segment_id_fkey FOREIGN KEY (segment_kind, segment_id) REFERENCES pm.lookups(kind, id) ON DELETE CASCADE;


--
-- Name: duration_factors duration_factors_template_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_template_item_id_fkey FOREIGN KEY (template_item_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: duration_factors duration_factors_workspace_id_complexity_level_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_workspace_id_complexity_level_fkey FOREIGN KEY (workspace_id, complexity_level) REFERENCES pm.complexity_levels(workspace_id, level) ON DELETE CASCADE;


--
-- Name: duration_factors duration_factors_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.duration_factors
    ADD CONSTRAINT duration_factors_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: external_refs external_refs_system_kind_system_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.external_refs
    ADD CONSTRAINT external_refs_system_kind_system_id_fkey FOREIGN KEY (system_kind, system_id) REFERENCES pm.lookups(kind, id);


--
-- Name: favorites favorites_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.favorites
    ADD CONSTRAINT favorites_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: issue_details issue_details_reported_by_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.issue_details
    ADD CONSTRAINT issue_details_reported_by_id_fkey FOREIGN KEY (reported_by_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: issue_details issue_details_work_item_id_item_class_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.issue_details
    ADD CONSTRAINT issue_details_work_item_id_item_class_fkey FOREIGN KEY (work_item_id, item_class) REFERENCES pm.work_items(id, class) ON DELETE CASCADE;


--
-- Name: labels labels_parent_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.labels
    ADD CONSTRAINT labels_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES pm.labels(id) ON DELETE CASCADE;


--
-- Name: labels labels_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.labels
    ADD CONSTRAINT labels_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: lessons lessons_author_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_author_id_fkey FOREIGN KEY (author_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: lessons lessons_category_kind_category_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_category_kind_category_id_fkey FOREIGN KEY (category_kind, category_id) REFERENCES pm.lookups(kind, id);


--
-- Name: lessons lessons_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE SET NULL;


--
-- Name: lessons lessons_status_kind_status_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_status_kind_status_id_fkey FOREIGN KEY (status_kind, status_id) REFERENCES pm.lookups(kind, id);


--
-- Name: lessons lessons_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lessons
    ADD CONSTRAINT lessons_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: locations locations_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.locations
    ADD CONSTRAINT locations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: lookups lookups_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.lookups
    ADD CONSTRAINT lookups_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: macroprojects macroprojects_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.macroprojects
    ADD CONSTRAINT macroprojects_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: module_types module_types_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.module_types
    ADD CONSTRAINT module_types_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: modules modules_created_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_created_by_fkey FOREIGN KEY (created_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: modules modules_lead_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: modules modules_module_type_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_module_type_id_fkey FOREIGN KEY (module_type_id) REFERENCES pm.module_types(id) ON DELETE RESTRICT;


--
-- Name: modules modules_previous_module_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_previous_module_id_fkey FOREIGN KEY (previous_module_id) REFERENCES pm.modules(id) ON DELETE SET NULL;


--
-- Name: modules modules_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: modules modules_rework_area_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_rework_area_fkey FOREIGN KEY (rework_area_kind, rework_area_id) REFERENCES pm.lookups(kind, id);


--
-- Name: modules modules_rework_kind_rework_reason_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_rework_kind_rework_reason_id_fkey FOREIGN KEY (rework_kind, rework_reason_id) REFERENCES pm.lookups(kind, id);


--
-- Name: modules modules_state_scope_state_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_state_scope_state_id_fkey FOREIGN KEY (state_scope, state_id) REFERENCES pm.states(scope, id);


--
-- Name: modules modules_template_version_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_template_version_id_fkey FOREIGN KEY (template_version_id) REFERENCES pm.template_versions(id) ON DELETE SET NULL;


--
-- Name: modules modules_updated_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.modules
    ADD CONSTRAINT modules_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_actor_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_comment_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES pm.work_item_comments(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_recipient_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.notifications
    ADD CONSTRAINT notifications_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: people people_auth_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.people
    ADD CONSTRAINT people_auth_id_fkey FOREIGN KEY (auth_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: people people_role_fk; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.people
    ADD CONSTRAINT people_role_fk FOREIGN KEY (role_id) REFERENCES pm.roles(id) ON DELETE SET NULL;


--
-- Name: project_members project_members_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_members
    ADD CONSTRAINT project_members_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_members
    ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: project_register project_register_lifecycle_kind_lifecycle_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_lifecycle_kind_lifecycle_id_fkey FOREIGN KEY (lifecycle_kind, lifecycle_id) REFERENCES pm.lookups(kind, id);


--
-- Name: project_register project_register_macroproject_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_macroproject_id_fkey FOREIGN KEY (macroproject_id) REFERENCES pm.macroprojects(id) ON DELETE SET NULL;


--
-- Name: project_register project_register_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE SET NULL;


--
-- Name: project_register project_register_responsible_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_responsible_id_fkey FOREIGN KEY (responsible_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: project_register project_register_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.project_register
    ADD CONSTRAINT project_register_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: projects projects_calendar_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_calendar_id_fkey FOREIGN KEY (calendar_id) REFERENCES pm.calendars(id) ON DELETE SET NULL;


--
-- Name: projects projects_created_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: projects projects_lead_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: projects projects_location_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_location_id_fkey FOREIGN KEY (location_id) REFERENCES pm.locations(id) ON DELETE SET NULL;


--
-- Name: projects projects_macroproject_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_macroproject_id_fkey FOREIGN KEY (macroproject_id) REFERENCES pm.macroprojects(id) ON DELETE SET NULL;


--
-- Name: projects projects_predecessor_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_predecessor_id_fkey FOREIGN KEY (predecessor_id) REFERENCES pm.projects(id) ON DELETE SET NULL;


--
-- Name: projects projects_segment_kind_segment_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_segment_kind_segment_id_fkey FOREIGN KEY (segment_kind, segment_id) REFERENCES pm.lookups(kind, id);


--
-- Name: projects projects_state_scope_state_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_state_scope_state_id_fkey FOREIGN KEY (state_scope, state_id) REFERENCES pm.states(scope, id);


--
-- Name: projects projects_team_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_team_id_fkey FOREIGN KEY (team_id) REFERENCES pm.teams(id) ON DELETE SET NULL;


--
-- Name: projects projects_type_kind_project_type_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_type_kind_project_type_id_fkey FOREIGN KEY (type_kind, project_type_id) REFERENCES pm.lookups(kind, id);


--
-- Name: projects projects_updated_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: projects projects_workspace_id_complexity_level_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_workspace_id_complexity_level_fkey FOREIGN KEY (workspace_id, complexity_level) REFERENCES pm.complexity_levels(workspace_id, level);


--
-- Name: projects projects_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.projects
    ADD CONSTRAINT projects_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: roles roles_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.roles
    ADD CONSTRAINT roles_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: settings settings_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.settings
    ADD CONSTRAINT settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: state_changes state_changes_actor_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: state_changes state_changes_from_state_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_from_state_id_fkey FOREIGN KEY (from_state_id) REFERENCES pm.states(id);


--
-- Name: state_changes state_changes_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: state_changes state_changes_reason_kind_reason_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_reason_kind_reason_id_fkey FOREIGN KEY (reason_kind, reason_id) REFERENCES pm.lookups(kind, id);


--
-- Name: state_changes state_changes_to_state_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_to_state_id_fkey FOREIGN KEY (to_state_id) REFERENCES pm.states(id);


--
-- Name: state_changes state_changes_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.state_changes
    ADD CONSTRAINT state_changes_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: states states_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.states
    ADD CONSTRAINT states_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: teams teams_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.teams
    ADD CONSTRAINT teams_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: template_item_labels template_item_labels_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_item_labels
    ADD CONSTRAINT template_item_labels_item_id_fkey FOREIGN KEY (item_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: template_item_labels template_item_labels_label_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_item_labels
    ADD CONSTRAINT template_item_labels_label_id_fkey FOREIGN KEY (label_id) REFERENCES pm.labels(id) ON DELETE CASCADE;


--
-- Name: template_items template_items_parent_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_items
    ADD CONSTRAINT template_items_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: template_items template_items_role_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_items
    ADD CONSTRAINT template_items_role_id_fkey FOREIGN KEY (role_id) REFERENCES pm.roles(id) ON DELETE SET NULL;


--
-- Name: template_items template_items_version_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_items
    ADD CONSTRAINT template_items_version_id_fkey FOREIGN KEY (version_id) REFERENCES pm.template_versions(id) ON DELETE CASCADE;


--
-- Name: template_relations template_relations_from_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_relations
    ADD CONSTRAINT template_relations_from_id_fkey FOREIGN KEY (from_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: template_relations template_relations_to_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_relations
    ADD CONSTRAINT template_relations_to_id_fkey FOREIGN KEY (to_id) REFERENCES pm.template_items(id) ON DELETE CASCADE;


--
-- Name: template_versions template_versions_template_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.template_versions
    ADD CONSTRAINT template_versions_template_id_fkey FOREIGN KEY (template_id) REFERENCES pm.templates(id) ON DELETE CASCADE;


--
-- Name: templates templates_module_type_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.templates
    ADD CONSTRAINT templates_module_type_id_fkey FOREIGN KEY (module_type_id) REFERENCES pm.module_types(id) ON DELETE RESTRICT;


--
-- Name: templates templates_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.templates
    ADD CONSTRAINT templates_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: views views_owner_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.views
    ADD CONSTRAINT views_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: views views_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.views
    ADD CONSTRAINT views_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: views views_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.views
    ADD CONSTRAINT views_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: weekly_updates weekly_updates_cycle_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.weekly_updates
    ADD CONSTRAINT weekly_updates_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES pm.cycles(id) ON DELETE SET NULL;


--
-- Name: weekly_updates weekly_updates_module_id_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.weekly_updates
    ADD CONSTRAINT weekly_updates_module_id_project_id_fkey FOREIGN KEY (module_id, project_id) REFERENCES pm.modules(id, project_id) ON DELETE CASCADE;


--
-- Name: weekly_updates weekly_updates_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.weekly_updates
    ADD CONSTRAINT weekly_updates_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: weekly_updates weekly_updates_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.weekly_updates
    ADD CONSTRAINT weekly_updates_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: work_item_assignees work_item_assignees_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_assignees
    ADD CONSTRAINT work_item_assignees_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: work_item_assignees work_item_assignees_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_assignees
    ADD CONSTRAINT work_item_assignees_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_attachments work_item_attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_attachments
    ADD CONSTRAINT work_item_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: work_item_attachments work_item_attachments_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_attachments
    ADD CONSTRAINT work_item_attachments_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_comments work_item_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_comments
    ADD CONSTRAINT work_item_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: work_item_comments work_item_comments_parent_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_comments
    ADD CONSTRAINT work_item_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES pm.work_item_comments(id) ON DELETE CASCADE;


--
-- Name: work_item_comments work_item_comments_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_comments
    ADD CONSTRAINT work_item_comments_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_labels work_item_labels_label_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_labels
    ADD CONSTRAINT work_item_labels_label_id_fkey FOREIGN KEY (label_id) REFERENCES pm.labels(id) ON DELETE CASCADE;


--
-- Name: work_item_labels work_item_labels_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_labels
    ADD CONSTRAINT work_item_labels_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_links work_item_links_created_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_links
    ADD CONSTRAINT work_item_links_created_by_fkey FOREIGN KEY (created_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: work_item_links work_item_links_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_links
    ADD CONSTRAINT work_item_links_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_relations work_item_relations_from_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_relations
    ADD CONSTRAINT work_item_relations_from_id_fkey FOREIGN KEY (from_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_relations work_item_relations_to_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_relations
    ADD CONSTRAINT work_item_relations_to_id_fkey FOREIGN KEY (to_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_subscribers work_item_subscribers_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_subscribers
    ADD CONSTRAINT work_item_subscribers_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: work_item_subscribers work_item_subscribers_work_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_subscribers
    ADD CONSTRAINT work_item_subscribers_work_item_id_fkey FOREIGN KEY (work_item_id) REFERENCES pm.work_items(id) ON DELETE CASCADE;


--
-- Name: work_item_types work_item_types_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_item_types
    ADD CONSTRAINT work_item_types_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- Name: work_items work_items_class_type_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_class_type_id_fkey FOREIGN KEY (class, type_id) REFERENCES pm.work_item_types(class, id);


--
-- Name: work_items work_items_created_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: work_items work_items_cycle_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES pm.cycles(id) ON DELETE SET NULL;


--
-- Name: work_items work_items_module_id_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_module_id_project_id_fkey FOREIGN KEY (module_id, project_id) REFERENCES pm.modules(id, project_id) ON DELETE CASCADE;


--
-- Name: work_items work_items_parent_id_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_parent_id_project_id_fkey FOREIGN KEY (parent_id, project_id) REFERENCES pm.work_items(id, project_id) ON DELETE CASCADE;


--
-- Name: work_items work_items_project_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_project_id_fkey FOREIGN KEY (project_id) REFERENCES pm.projects(id) ON DELETE CASCADE;


--
-- Name: work_items work_items_repeats_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_repeats_id_fkey FOREIGN KEY (repeats_id) REFERENCES pm.work_items(id) ON DELETE SET NULL;


--
-- Name: work_items work_items_rework_area_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_rework_area_fkey FOREIGN KEY (rework_area_kind, rework_area_id) REFERENCES pm.lookups(kind, id);


--
-- Name: work_items work_items_rework_kind_rework_reason_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_rework_kind_rework_reason_id_fkey FOREIGN KEY (rework_kind, rework_reason_id) REFERENCES pm.lookups(kind, id);


--
-- Name: work_items work_items_state_scope_state_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_state_scope_state_id_fkey FOREIGN KEY (state_scope, state_id) REFERENCES pm.states(scope, id);


--
-- Name: work_items work_items_template_item_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_template_item_id_fkey FOREIGN KEY (template_item_id) REFERENCES pm.template_items(id) ON DELETE SET NULL;


--
-- Name: work_items work_items_updated_by_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.work_items
    ADD CONSTRAINT work_items_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES pm.people(id) ON DELETE SET NULL;


--
-- Name: workspace_members workspace_members_person_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.workspace_members
    ADD CONSTRAINT workspace_members_person_id_fkey FOREIGN KEY (person_id) REFERENCES pm.people(id) ON DELETE CASCADE;


--
-- Name: workspace_members workspace_members_workspace_id_fkey; Type: FK CONSTRAINT; Schema: pm; Owner: -
--

ALTER TABLE ONLY pm.workspace_members
    ADD CONSTRAINT workspace_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES pm.workspaces(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


