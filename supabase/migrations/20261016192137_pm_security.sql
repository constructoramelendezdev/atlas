-- =============================================================================
-- ATLAS v2 · 0010 · Seguridad (roles de Plane: admin / member / guest)
-- * anon no tiene acceso a `pm`.
-- * Workspace: admin configura catálogos y plantillas; member trabaja en todos
--   los proyectos; guest solo ve (y edita, si su rol de proyecto lo permite)
--   los proyectos donde fue invitado.
-- * Cada persona registra su propio reporte semanal y sus estimaciones.
-- =============================================================================

-- Ayudantes SECURITY DEFINER (leen membresías sin recursión de RLS)
create or replace function pm.project_ws(p_project uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select workspace_id from pm.projects where id = p_project
$$;

create or replace function pm.project_role(p_project uuid)
returns pm.member_role language sql stable security definer set search_path = '' as $$
  select pm_.role from pm.project_members pm_ join pm.people p on p.id = pm_.person_id
   where pm_.project_id = p_project and p.auth_id = auth.uid() and p.active
$$;

create or replace function pm.can_read_project(p_project uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(pm.workspace_role(pm.project_ws(p_project)) in ('admin','member'), false)
      or (pm.workspace_role(pm.project_ws(p_project)) = 'guest' and pm.project_role(p_project) is not null)
$$;

create or replace function pm.can_edit_project(p_project uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(pm.workspace_role(pm.project_ws(p_project)) in ('admin','member'), false)
      or (pm.workspace_role(pm.project_ws(p_project)) = 'guest' and coalesce(pm.project_role(p_project) in ('admin','member'), false))
$$;

create or replace function pm.is_project_admin(p_project uuid) returns boolean
language sql stable set search_path = '' as $$
  select pm.is_ws_admin(pm.project_ws(p_project)) or coalesce(pm.project_role(p_project) = 'admin', false)
$$;

create or replace function pm.item_project(p_item uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select project_id from pm.work_items where id = p_item
$$;

create or replace function pm.template_ws(p_version uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select t.workspace_id from pm.template_versions v join pm.templates t on t.id = v.template_id where v.id = p_version
$$;

create or replace function pm.template_item_ws(p_item uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select pm.template_ws(version_id) from pm.template_items where id = p_item
$$;

create or replace function pm.entity_project(p_entity text, p_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select case p_entity
    when 'project'   then p_id
    when 'module'    then (select project_id from pm.modules where id = p_id)
    when 'work_item' then (select project_id from pm.work_items where id = p_id) end
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on schema pm from public;
grant usage on schema pm to authenticated, service_role;
grant select, insert, update, delete on all tables in schema pm to authenticated;
grant all on all tables in schema pm to service_role;
grant usage, select on all sequences in schema pm to authenticated, service_role;
alter default privileges in schema pm grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema pm grant all on tables to service_role;
alter default privileges in schema pm grant usage, select on sequences to authenticated, service_role;

revoke execute on all functions in schema pm from public;
alter default privileges in schema pm revoke execute on functions from public;
grant execute on all functions in schema pm to service_role;
grant execute on function
  pm.norm(text), pm.current_person_id(), pm.workspace_role(uuid), pm.is_ws_member(uuid), pm.is_ws_admin(uuid),
  pm.is_ws_staff(uuid), pm.project_ws(uuid), pm.project_role(uuid), pm.can_read_project(uuid),
  pm.can_edit_project(uuid), pm.is_project_admin(uuid), pm.item_project(uuid), pm.template_ws(uuid),
  pm.template_item_ws(uuid), pm.entity_project(text, uuid), pm.current_source(),
  pm.default_calendar(uuid), pm.is_workday(uuid, date), pm.add_workdays(uuid, date, int),
  pm.workdays_between(uuid, date, date), pm.project_calendar(uuid), pm.duration_factor(uuid, uuid, uuid),
  pm.rollup_module(uuid), pm.schedule_module(uuid), pm.create_baseline(uuid, uuid, text, text),
  pm.instantiate_template(uuid, uuid, date, uuid, boolean), pm.repeat_epic(uuid, date, uuid, text)
to authenticated;

-- -----------------------------------------------------------------------------
-- Políticas
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  -- Activar RLS en todo el esquema
  for t in select tablename from pg_tables where schemaname = 'pm' loop
    execute format('alter table pm.%I enable row level security', t);
  end loop;

  -- Catálogos con workspace_id: leen miembros, escribe admin
  foreach t in array array['workspace_members','roles','states','work_item_types','lookups','locations',
                           'complexity_levels','settings','calendars','macroprojects','project_register',
                           'module_types','templates','duration_factors','teams'] loop
    execute format('create policy %I on pm.%I for select to authenticated using (pm.is_ws_member(workspace_id))', t||'_read', t);
    execute format('create policy %I on pm.%I for all to authenticated using (pm.is_ws_admin(workspace_id)) with check (pm.is_ws_admin(workspace_id))', t||'_admin', t);
  end loop;

  -- Hijos de plantilla: por la versión
  foreach t in array array['template_items'] loop
    execute format('create policy %I on pm.%I for select to authenticated using (pm.is_ws_member(pm.template_ws(version_id)))', t||'_read', t);
    execute format('create policy %I on pm.%I for all to authenticated using (pm.is_ws_admin(pm.template_ws(version_id))) with check (pm.is_ws_admin(pm.template_ws(version_id)))', t||'_admin', t);
  end loop;

  -- Tablas colgadas de un work item (por el proyecto del ítem)
  foreach t in array array['deliverable_details','issue_details','work_item_assignees','work_item_labels',
                           'work_item_links','work_item_attachments','work_item_subscribers'] loop
    execute format('create policy %I on pm.%I for select to authenticated using (pm.can_read_project(pm.item_project(work_item_id)))', t||'_read', t);
    execute format('create policy %I on pm.%I for all to authenticated using (pm.can_edit_project(pm.item_project(work_item_id))) with check (pm.can_edit_project(pm.item_project(work_item_id)))', t||'_edit', t);
  end loop;
end $$;

-- Workspace y personas
create policy workspaces_read  on pm.workspaces for select to authenticated using (pm.is_ws_member(id));
create policy workspaces_admin on pm.workspaces for update to authenticated using (pm.is_ws_admin(id)) with check (pm.is_ws_admin(id));
create policy people_read on pm.people for select to authenticated
  using (exists (select 1 from pm.workspace_members m where m.person_id = people.id and pm.is_ws_member(m.workspace_id))
         or auth_id = auth.uid());
create policy people_admin on pm.people for all to authenticated
  using (exists (select 1 from pm.workspace_members m where m.person_id = people.id and pm.is_ws_admin(m.workspace_id)))
  with check (exists (select 1 from pm.workspaces w where pm.is_ws_admin(w.id)));
create policy people_self on pm.people for update to authenticated
  using (auth_id = auth.uid()) with check (auth_id = auth.uid());

-- Etiquetas: cualquier miembro (no invitado) puede crearlas, como en Plane
create policy labels_read  on pm.labels for select to authenticated using (pm.is_ws_member(workspace_id));
create policy labels_write on pm.labels for all to authenticated using (pm.is_ws_staff(workspace_id)) with check (pm.is_ws_staff(workspace_id));

create policy calendar_exceptions_read  on pm.calendar_exceptions for select to authenticated
  using (pm.is_ws_member((select workspace_id from pm.calendars c where c.id = calendar_id)));
create policy calendar_exceptions_admin on pm.calendar_exceptions for all to authenticated
  using (pm.is_ws_admin((select workspace_id from pm.calendars c where c.id = calendar_id)))
  with check (pm.is_ws_admin((select workspace_id from pm.calendars c where c.id = calendar_id)));

create policy template_versions_read  on pm.template_versions for select to authenticated using (pm.is_ws_member(pm.template_ws(id)));
create policy template_versions_admin on pm.template_versions for all to authenticated
  using (pm.is_ws_admin((select workspace_id from pm.templates t where t.id = template_id)))
  with check (pm.is_ws_admin((select workspace_id from pm.templates t where t.id = template_id)));
create policy template_item_labels_read  on pm.template_item_labels for select to authenticated using (pm.is_ws_member(pm.template_item_ws(item_id)));
create policy template_item_labels_admin on pm.template_item_labels for all to authenticated using (pm.is_ws_admin(pm.template_item_ws(item_id))) with check (pm.is_ws_admin(pm.template_item_ws(item_id)));
create policy template_relations_read  on pm.template_relations for select to authenticated using (pm.is_ws_member(pm.template_item_ws(from_id)));
create policy template_relations_admin on pm.template_relations for all to authenticated using (pm.is_ws_admin(pm.template_item_ws(from_id))) with check (pm.is_ws_admin(pm.template_item_ws(from_id)));

create policy cycles_read  on pm.cycles for select to authenticated using (pm.is_ws_member((select workspace_id from pm.teams t where t.id = team_id)));
create policy cycles_write on pm.cycles for all to authenticated
  using (pm.is_ws_staff((select workspace_id from pm.teams t where t.id = team_id)))
  with check (pm.is_ws_staff((select workspace_id from pm.teams t where t.id = team_id)));

-- Proyectos
-- Usan workspace_id de la fila (no pm.project_ws(id)) para que un proyecto
-- recién insertado sea visible en el RETURNING.
create policy projects_read on pm.projects for select to authenticated
  using (pm.is_ws_staff(workspace_id) or (pm.workspace_role(workspace_id) = 'guest' and pm.project_role(id) is not null));
create policy projects_insert on pm.projects for insert to authenticated with check (pm.is_ws_staff(workspace_id));
create policy projects_update on pm.projects for update to authenticated
  using (pm.is_ws_staff(workspace_id) or (pm.workspace_role(workspace_id) = 'guest' and coalesce(pm.project_role(id) in ('admin','member'), false)))
  with check (pm.is_ws_staff(workspace_id) or (pm.workspace_role(workspace_id) = 'guest' and coalesce(pm.project_role(id) in ('admin','member'), false)));
create policy projects_delete on pm.projects for delete to authenticated using (pm.is_ws_admin(workspace_id));

create policy project_members_read  on pm.project_members for select to authenticated using (pm.can_read_project(project_id));
create policy project_members_admin on pm.project_members for all to authenticated using (pm.is_project_admin(project_id)) with check (pm.is_project_admin(project_id));

-- Etapas, ítems, líneas base, asignaciones (por proyecto)
create policy modules_read   on pm.modules for select to authenticated using (pm.can_read_project(project_id));
create policy modules_insert on pm.modules for insert to authenticated with check (pm.can_edit_project(project_id));
create policy modules_update on pm.modules for update to authenticated using (pm.can_edit_project(project_id)) with check (pm.can_edit_project(project_id));
create policy modules_delete on pm.modules for delete to authenticated using (pm.is_project_admin(project_id));

create policy work_items_read  on pm.work_items for select to authenticated using (pm.can_read_project(project_id));
create policy work_items_write on pm.work_items for all to authenticated using (pm.can_edit_project(project_id)) with check (pm.can_edit_project(project_id));

create policy deliverable_revisions_read  on pm.deliverable_revisions for select to authenticated using (pm.can_read_project(pm.item_project(work_item_id)));
create policy deliverable_revisions_write on pm.deliverable_revisions for all to authenticated using (pm.can_edit_project(pm.item_project(work_item_id))) with check (pm.can_edit_project(pm.item_project(work_item_id)));

create policy work_item_relations_read  on pm.work_item_relations for select to authenticated using (pm.can_read_project(pm.item_project(from_id)));
create policy work_item_relations_write on pm.work_item_relations for all to authenticated
  using (pm.can_edit_project(pm.item_project(from_id))) with check (pm.can_edit_project(pm.item_project(from_id)) and pm.can_edit_project(pm.item_project(to_id)));

-- Comentarios: quien puede leer el proyecto comenta; cada quien edita los suyos.
create policy work_item_comments_read   on pm.work_item_comments for select to authenticated using (pm.can_read_project(pm.item_project(work_item_id)));
create policy work_item_comments_insert on pm.work_item_comments for insert to authenticated
  with check (pm.can_read_project(pm.item_project(work_item_id)) and author_id = pm.current_person_id());
create policy work_item_comments_update on pm.work_item_comments for update to authenticated
  using (author_id = pm.current_person_id() or pm.is_project_admin(pm.item_project(work_item_id)))
  with check (author_id = pm.current_person_id() or pm.is_project_admin(pm.item_project(work_item_id)));
create policy work_item_comments_delete on pm.work_item_comments for delete to authenticated
  using (author_id = pm.current_person_id() or pm.is_project_admin(pm.item_project(work_item_id)));

create policy baselines_read   on pm.baselines for select to authenticated using (pm.can_read_project(project_id));
create policy baselines_insert on pm.baselines for insert to authenticated with check (pm.can_edit_project(project_id));
create policy baselines_delete on pm.baselines for delete to authenticated using (pm.is_project_admin(project_id));
create policy baseline_items_read on pm.baseline_items for select to authenticated
  using (pm.can_read_project((select project_id from pm.baselines b where b.id = baseline_id)));
create policy baseline_items_insert on pm.baseline_items for insert to authenticated
  with check (pm.can_edit_project((select project_id from pm.baselines b where b.id = baseline_id)));
create policy baseline_items_delete on pm.baseline_items for delete to authenticated
  using (pm.is_project_admin((select project_id from pm.baselines b where b.id = baseline_id)));

create policy assignments_read  on pm.assignments for select to authenticated using (pm.can_read_project(project_id));
create policy assignments_write on pm.assignments for all to authenticated using (pm.can_edit_project(project_id)) with check (pm.can_edit_project(project_id));

-- Reporte semanal: cada quien el suyo; staff cualquiera.
create policy weekly_updates_read on pm.weekly_updates for select to authenticated
  using (person_id = pm.current_person_id() or (project_id is not null and pm.can_read_project(project_id))
         or exists (select 1 from pm.workspace_members m where m.person_id = weekly_updates.person_id and pm.is_ws_staff(m.workspace_id)));
create policy weekly_updates_write on pm.weekly_updates for all to authenticated
  using (person_id = pm.current_person_id() or exists (select 1 from pm.workspace_members m where m.person_id = weekly_updates.person_id and pm.is_ws_admin(m.workspace_id)))
  with check (person_id = pm.current_person_id() or exists (select 1 from pm.workspace_members m where m.person_id = weekly_updates.person_id and pm.is_ws_admin(m.workspace_id)));

create policy lessons_read  on pm.lessons for select to authenticated using (pm.is_ws_member(workspace_id));
create policy lessons_write on pm.lessons for all to authenticated using (pm.is_ws_staff(workspace_id)) with check (pm.is_ws_staff(workspace_id));

-- Estimaciones de duración (autopercepción): cada quien las suyas.
create policy activity_estimates_read on pm.activity_estimates for select to authenticated using (pm.is_ws_member(pm.template_item_ws(template_item_id)));
create policy activity_estimates_write on pm.activity_estimates for all to authenticated
  using (person_id = pm.current_person_id() or pm.is_ws_admin(pm.template_item_ws(template_item_id)))
  with check (person_id = pm.current_person_id() or pm.is_ws_admin(pm.template_item_ws(template_item_id)));

create policy external_refs_read  on pm.external_refs for select to authenticated using (pm.can_read_project(pm.entity_project(entity, entity_id)));
create policy external_refs_write on pm.external_refs for all to authenticated
  using (pm.can_edit_project(pm.entity_project(entity, entity_id))) with check (pm.can_edit_project(pm.entity_project(entity, entity_id)));

-- Vistas guardadas: privadas del dueño o compartidas en el workspace.
create policy views_read on pm.views for select to authenticated
  using (owner_id = pm.current_person_id() or (access = 'workspace' and pm.is_ws_member(workspace_id)));
create policy views_write on pm.views for all to authenticated
  using (owner_id = pm.current_person_id() or pm.is_ws_admin(workspace_id))
  with check ((owner_id = pm.current_person_id() and pm.is_ws_member(workspace_id)) or pm.is_ws_admin(workspace_id));

-- Historial: solo lectura (lo escriben los triggers).
create policy activity_read on pm.activity for select to authenticated
  using (project_id is not null and pm.can_read_project(project_id));
revoke insert, update, delete on pm.activity from authenticated;
