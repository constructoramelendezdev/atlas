-- =============================================================================
-- ATLAS en Postgres propio · 02 · Cuentas, sesiones, archivos y permisos
-- Se ejecuta una vez, después de 01_esquema.sql, con el usuario dueño (atlas_admin).
--
-- Permisos: las políticas son las mismas que tenía ATLAS en Supabase. Como la app
-- entra con el dueño de las tablas, se usa FORCE ROW LEVEL SECURITY para que
-- también él quede sujeto a ellas. La persona de cada petición llega en
-- request.jwt.claim.sub (la fija el servidor; ver src/lib/db/pool.ts).
--
-- Las funciones SECURITY DEFINER deben saltarse las políticas, igual que antes.
-- Un usuario sin privilegios no puede fijar parámetros propios en una función
-- (app.*), así que la marca es createrole_self_grant = 'set': un parámetro nativo
-- que solo afecta a CREATE ROLE, que atlas_admin no puede ejecutar. Postgres lo
-- restaura al salir de la función y el navegador no tiene forma de cambiarlo.
-- =============================================================================

alter table auth.users add column if not exists encrypted_password text;
alter table auth.users add column if not exists last_sign_in_at timestamptz;
create unique index if not exists users_email_uq on auth.users (lower(email));

create table if not exists auth.sesiones (
  token_hash  text primary key,           -- sha256 del token; el token solo vive en la cookie
  user_id     uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists sesiones_user_ix on auth.sesiones (user_id);

create schema if not exists archivos;
create table if not exists archivos.objetos (
  ruta        text primary key,           -- <proyecto>/<ítem>/<archivo>
  owner_id    uuid references auth.users (id) on delete set null,
  mime_type   text,
  contenido   bytea not null check (octet_length(contenido) <= 26214400),
  created_at  timestamptz not null default now()
);

create or replace function pm.es_sistema() returns boolean
language sql stable as $$ select current_setting('createrole_self_grant') = 'set' $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'pm'::regnamespace and p.prosecdef loop
    execute format('alter function %s set createrole_self_grant = ''set''', r.f);
  end loop;
  for r in select oid::regclass t from pg_class where relnamespace = 'pm'::regnamespace and relkind = 'r' loop
    execute format('alter table %s enable row level security', r.t);
    execute format('alter table %s force row level security', r.t);
    execute format('create policy sistema on %s for all using (pm.es_sistema()) with check (pm.es_sistema())', r.t);
  end loop;
end $$;

-- Políticas originales de ATLAS. El CASE garantiza que dentro de una función de
-- sistema no se evalúe la regla: con un OR, Postgres puede evaluarla primero y
-- entrar en recursión (la regla consulta membresías, que tienen su propia regla).
create policy activity_read on pm.activity for select using (case when pm.es_sistema() then true else (((project_id IS NOT NULL) AND pm.can_read_project(project_id))) end);
create policy activity_estimates_read on pm.activity_estimates for select using (case when pm.es_sistema() then true else (pm.is_ws_member(pm.template_item_ws(template_item_id))) end);
create policy activity_estimates_write on pm.activity_estimates for all using (case when pm.es_sistema() then true else (((person_id = pm.current_person_id()) OR pm.is_ws_admin(pm.template_item_ws(template_item_id)))) end) with check (case when pm.es_sistema() then true else (((person_id = pm.current_person_id()) OR pm.is_ws_admin(pm.template_item_ws(template_item_id)))) end);
create policy assignments_read on pm.assignments for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy assignments_write on pm.assignments for all using (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end);
create policy calendar_exceptions_admin on pm.calendar_exceptions for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(( SELECT c.workspace_id
   FROM pm.calendars c
  WHERE (c.id = calendar_exceptions.calendar_id)))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(( SELECT c.workspace_id
   FROM pm.calendars c
  WHERE (c.id = calendar_exceptions.calendar_id)))) end);
create policy calendar_exceptions_read on pm.calendar_exceptions for select using (case when pm.es_sistema() then true else (pm.is_ws_member(( SELECT c.workspace_id
   FROM pm.calendars c
  WHERE (c.id = calendar_exceptions.calendar_id)))) end);
create policy calendars_admin on pm.calendars for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy calendars_read on pm.calendars for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy capacity_snapshots_read on pm.capacity_snapshots for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy complexity_levels_admin on pm.complexity_levels for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy complexity_levels_read on pm.complexity_levels for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy cycles_read on pm.cycles for select using (case when pm.es_sistema() then true else (pm.is_ws_member(( SELECT t.workspace_id
   FROM pm.teams t
  WHERE (t.id = cycles.team_id)))) end);
create policy cycles_write on pm.cycles for all using (case when pm.es_sistema() then true else (pm.is_ws_staff(( SELECT t.workspace_id
   FROM pm.teams t
  WHERE (t.id = cycles.team_id)))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_staff(( SELECT t.workspace_id
   FROM pm.teams t
  WHERE (t.id = cycles.team_id)))) end);
create policy dashboard_widgets_read on pm.dashboard_widgets for select using (case when pm.es_sistema() then true else (pm.can_read_dashboard(dashboard_id)) end);
create policy dashboard_widgets_write on pm.dashboard_widgets for all using (case when pm.es_sistema() then true else (pm.can_edit_dashboard(dashboard_id)) end) with check (case when pm.es_sistema() then true else (pm.can_edit_dashboard(dashboard_id)) end);
create policy dashboards_delete on pm.dashboards for delete using (case when pm.es_sistema() then true else (((NOT is_default) AND (pm.is_ws_admin(workspace_id) OR (owner_id = pm.current_person_id())))) end);
create policy dashboards_insert on pm.dashboards for insert with check (case when pm.es_sistema() then true else ((pm.is_ws_staff(workspace_id) AND (owner_id = pm.current_person_id()) AND (NOT is_default))) end);
create policy dashboards_read on pm.dashboards for select using (case when pm.es_sistema() then true else ((pm.is_ws_member(workspace_id) AND (is_shared OR (owner_id = pm.current_person_id())))) end);
create policy dashboards_update on pm.dashboards for update using (case when pm.es_sistema() then true else ((pm.is_ws_admin(workspace_id) OR ((owner_id = pm.current_person_id()) AND pm.is_ws_staff(workspace_id)))) end) with check (case when pm.es_sistema() then true else ((pm.is_ws_admin(workspace_id) OR ((owner_id = pm.current_person_id()) AND (NOT is_default)))) end);
create policy date_release_items_read on pm.date_release_items for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy date_releases_read on pm.date_releases for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy deliverable_details_edit on pm.deliverable_details for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy deliverable_details_read on pm.deliverable_details for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy deliverable_revisions_read on pm.deliverable_revisions for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy deliverable_revisions_write on pm.deliverable_revisions for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy duration_factors_admin on pm.duration_factors for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy duration_factors_read on pm.duration_factors for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy external_refs_read on pm.external_refs for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.entity_project(entity, entity_id))) end);
create policy external_refs_write on pm.external_refs for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.entity_project(entity, entity_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.entity_project(entity, entity_id))) end);
create policy favorites_own on pm.favorites for all using (case when pm.es_sistema() then true else ((person_id = pm.current_person_id())) end) with check (case when pm.es_sistema() then true else ((person_id = pm.current_person_id())) end);
create policy issue_details_edit on pm.issue_details for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy issue_details_read on pm.issue_details for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy labels_read on pm.labels for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy labels_write on pm.labels for all using (case when pm.es_sistema() then true else (pm.is_ws_staff(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_staff(workspace_id)) end);
create policy lessons_read on pm.lessons for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy lessons_write on pm.lessons for all using (case when pm.es_sistema() then true else (pm.is_ws_staff(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_staff(workspace_id)) end);
create policy locations_admin on pm.locations for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy locations_read on pm.locations for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy lookups_admin on pm.lookups for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy lookups_read on pm.lookups for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy macroprojects_admin on pm.macroprojects for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy macroprojects_read on pm.macroprojects for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy module_types_admin on pm.module_types for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy module_types_read on pm.module_types for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy modules_delete on pm.modules for delete using (case when pm.es_sistema() then true else (pm.is_project_admin(project_id)) end);
create policy modules_insert on pm.modules for insert with check (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end);
create policy modules_read on pm.modules for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy modules_update on pm.modules for update using (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end);
create policy notifications_own_read on pm.notifications for select using (case when pm.es_sistema() then true else ((recipient_id = pm.current_person_id())) end);
create policy notifications_own_update on pm.notifications for update using (case when pm.es_sistema() then true else ((recipient_id = pm.current_person_id())) end) with check (case when pm.es_sistema() then true else ((recipient_id = pm.current_person_id())) end);
create policy people_admin on pm.people for all using (case when pm.es_sistema() then true else ((EXISTS ( SELECT 1
   FROM pm.workspace_members m
  WHERE ((m.person_id = people.id) AND pm.is_ws_admin(m.workspace_id))))) end) with check (case when pm.es_sistema() then true else ((EXISTS ( SELECT 1
   FROM pm.workspaces w
  WHERE pm.is_ws_admin(w.id)))) end);
create policy people_read on pm.people for select using (case when pm.es_sistema() then true else (((EXISTS ( SELECT 1
   FROM pm.workspace_members m
  WHERE ((m.person_id = people.id) AND pm.is_ws_member(m.workspace_id)))) OR (auth_id = ( SELECT auth.uid() AS uid)))) end);
create policy people_self on pm.people for update using (case when pm.es_sistema() then true else ((auth_id = ( SELECT auth.uid() AS uid))) end) with check (case when pm.es_sistema() then true else ((auth_id = ( SELECT auth.uid() AS uid))) end);
create policy project_members_admin on pm.project_members for all using (case when pm.es_sistema() then true else (pm.is_project_admin(project_id)) end) with check (case when pm.es_sistema() then true else (pm.is_project_admin(project_id)) end);
create policy project_members_read on pm.project_members for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy project_register_admin on pm.project_register for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy project_register_read on pm.project_register for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy projects_delete on pm.projects for delete using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy projects_insert on pm.projects for insert with check (case when pm.es_sistema() then true else (pm.is_ws_staff(workspace_id)) end);
create policy projects_read on pm.projects for select using (case when pm.es_sistema() then true else ((pm.is_ws_staff(workspace_id) OR ((pm.workspace_role(workspace_id) = 'guest'::pm.member_role) AND (pm.project_role(id) IS NOT NULL)))) end);
create policy projects_update on pm.projects for update using (case when pm.es_sistema() then true else ((pm.is_ws_staff(workspace_id) OR ((pm.workspace_role(workspace_id) = 'guest'::pm.member_role) AND COALESCE((pm.project_role(id) = ANY (ARRAY['admin'::pm.member_role, 'member'::pm.member_role])), false)))) end) with check (case when pm.es_sistema() then true else ((pm.is_ws_staff(workspace_id) OR ((pm.workspace_role(workspace_id) = 'guest'::pm.member_role) AND COALESCE((pm.project_role(id) = ANY (ARRAY['admin'::pm.member_role, 'member'::pm.member_role])), false)))) end);
create policy roles_admin on pm.roles for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy roles_read on pm.roles for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy settings_admin on pm.settings for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy settings_read on pm.settings for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy state_changes_read on pm.state_changes for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy states_admin on pm.states for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy states_read on pm.states for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy teams_admin on pm.teams for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy teams_read on pm.teams for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy template_item_labels_admin on pm.template_item_labels for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_item_ws(item_id))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_item_ws(item_id))) end);
create policy template_item_labels_read on pm.template_item_labels for select using (case when pm.es_sistema() then true else (pm.is_ws_member(pm.template_item_ws(item_id))) end);
create policy template_items_admin on pm.template_items for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_ws(version_id))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_ws(version_id))) end);
create policy template_items_read on pm.template_items for select using (case when pm.es_sistema() then true else (pm.is_ws_member(pm.template_ws(version_id))) end);
create policy template_relations_admin on pm.template_relations for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_item_ws(from_id))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(pm.template_item_ws(from_id))) end);
create policy template_relations_read on pm.template_relations for select using (case when pm.es_sistema() then true else (pm.is_ws_member(pm.template_item_ws(from_id))) end);
create policy template_versions_admin on pm.template_versions for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(( SELECT t.workspace_id
   FROM pm.templates t
  WHERE (t.id = template_versions.template_id)))) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(( SELECT t.workspace_id
   FROM pm.templates t
  WHERE (t.id = template_versions.template_id)))) end);
create policy template_versions_read on pm.template_versions for select using (case when pm.es_sistema() then true else (pm.is_ws_member(pm.template_ws(id))) end);
create policy templates_admin on pm.templates for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy templates_read on pm.templates for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy views_read on pm.views for select using (case when pm.es_sistema() then true else (((owner_id = pm.current_person_id()) OR ((access = 'workspace'::text) AND pm.is_ws_member(workspace_id)))) end);
create policy views_write on pm.views for all using (case when pm.es_sistema() then true else (((owner_id = pm.current_person_id()) OR pm.is_ws_admin(workspace_id))) end) with check (case when pm.es_sistema() then true else ((((owner_id = pm.current_person_id()) AND pm.is_ws_member(workspace_id)) OR pm.is_ws_admin(workspace_id))) end);
create policy weekly_updates_read on pm.weekly_updates for select using (case when pm.es_sistema() then true else (((person_id = pm.current_person_id()) OR ((project_id IS NOT NULL) AND pm.can_read_project(project_id)) OR (EXISTS ( SELECT 1
   FROM pm.workspace_members m
  WHERE ((m.person_id = weekly_updates.person_id) AND pm.is_ws_staff(m.workspace_id)))))) end);
create policy weekly_updates_write on pm.weekly_updates for all using (case when pm.es_sistema() then true else (((person_id = pm.current_person_id()) OR (EXISTS ( SELECT 1
   FROM pm.workspace_members m
  WHERE ((m.person_id = weekly_updates.person_id) AND pm.is_ws_admin(m.workspace_id)))))) end) with check (case when pm.es_sistema() then true else (((person_id = pm.current_person_id()) OR (EXISTS ( SELECT 1
   FROM pm.workspace_members m
  WHERE ((m.person_id = weekly_updates.person_id) AND pm.is_ws_admin(m.workspace_id)))))) end);
create policy work_item_assignees_edit on pm.work_item_assignees for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy work_item_assignees_read on pm.work_item_assignees for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_attachments_edit on pm.work_item_attachments for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy work_item_attachments_read on pm.work_item_attachments for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_comments_delete on pm.work_item_comments for delete using (case when pm.es_sistema() then true else (((author_id = pm.current_person_id()) OR pm.is_project_admin(pm.item_project(work_item_id)))) end);
create policy work_item_comments_insert on pm.work_item_comments for insert with check (case when pm.es_sistema() then true else ((pm.can_read_project(pm.item_project(work_item_id)) AND (author_id = pm.current_person_id()))) end);
create policy work_item_comments_read on pm.work_item_comments for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_comments_update on pm.work_item_comments for update using (case when pm.es_sistema() then true else (((author_id = pm.current_person_id()) OR pm.is_project_admin(pm.item_project(work_item_id)))) end) with check (case when pm.es_sistema() then true else (((author_id = pm.current_person_id()) OR pm.is_project_admin(pm.item_project(work_item_id)))) end);
create policy work_item_labels_edit on pm.work_item_labels for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy work_item_labels_read on pm.work_item_labels for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_links_edit on pm.work_item_links for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy work_item_links_read on pm.work_item_links for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_relations_read on pm.work_item_relations for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(from_id))) end);
create policy work_item_relations_write on pm.work_item_relations for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(from_id))) end) with check (case when pm.es_sistema() then true else ((pm.can_edit_project(pm.item_project(from_id)) AND pm.can_edit_project(pm.item_project(to_id)))) end);
create policy work_item_subscribers_edit on pm.work_item_subscribers for all using (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(pm.item_project(work_item_id))) end);
create policy work_item_subscribers_read on pm.work_item_subscribers for select using (case when pm.es_sistema() then true else (pm.can_read_project(pm.item_project(work_item_id))) end);
create policy work_item_types_admin on pm.work_item_types for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy work_item_types_read on pm.work_item_types for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy work_items_read on pm.work_items for select using (case when pm.es_sistema() then true else (pm.can_read_project(project_id)) end);
create policy work_items_write on pm.work_items for all using (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end) with check (case when pm.es_sistema() then true else (pm.can_edit_project(project_id)) end);
create policy workspace_members_admin on pm.workspace_members for all using (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(workspace_id)) end);
create policy workspace_members_read on pm.workspace_members for select using (case when pm.es_sistema() then true else (pm.is_ws_member(workspace_id)) end);
create policy workspaces_admin on pm.workspaces for update using (case when pm.es_sistema() then true else (pm.is_ws_admin(id)) end) with check (case when pm.es_sistema() then true else (pm.is_ws_admin(id)) end);
create policy workspaces_read on pm.workspaces for select using (case when pm.es_sistema() then true else (pm.is_ws_member(id)) end);
