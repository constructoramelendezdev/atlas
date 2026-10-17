-- =============================================================================
-- ATLAS · Historia de capacidad y tableros personalizables
--  1. pm.capacity_snapshots: foto semanal de la dedicación por persona y
--     proyecto (pg_cron, lunes 1:00 a. m. hora Colombia). Permite ver la
--     evolución de la carga en el tablero; la base solo guarda el estado actual.
--  2. pm.dashboards / pm.dashboard_widgets: tableros con widgets configurables
--     (tipo, métrica, agrupación, ancho, orden). Compartidos o personales.
-- =============================================================================

-- 1. Foto semanal de capacidad ------------------------------------------------------
create table pm.capacity_snapshots (
  week_start      date not null,
  workspace_id    uuid not null references pm.workspaces (id) on delete cascade,
  person_id       uuid not null references pm.people (id) on delete cascade,
  project_id      uuid not null references pm.projects (id) on delete cascade,
  allocation_pct  numeric not null,
  taken_at        timestamptz not null default now(),
  primary key (week_start, person_id, project_id)
);
create index capacity_snapshots_ws_week on pm.capacity_snapshots (workspace_id, week_start);

-- Suma la dedicación activa y vigente esa semana por persona y proyecto.
-- Repetirla en la misma semana actualiza la foto (idempotente).
create or replace function pm.snapshot_capacity(p_week date default null)
returns int language plpgsql security definer set search_path = '' as $$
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

alter table pm.capacity_snapshots enable row level security;
create policy capacity_snapshots_read on pm.capacity_snapshots for select to authenticated
  using (pm.is_ws_member(workspace_id));
grant select on pm.capacity_snapshots to authenticated;
grant all on pm.capacity_snapshots to service_role;
revoke execute on function pm.snapshot_capacity(date) from public, anon, authenticated;
grant execute on function pm.snapshot_capacity(date) to service_role;

-- Programación semanal (solo donde existe pg_cron).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'atlas-capacity-snapshot';
    perform cron.schedule('atlas-capacity-snapshot', '0 6 * * 1', 'select pm.snapshot_capacity()');
  end if;
end $$;

-- Primera foto: la semana actual.
select pm.snapshot_capacity();

-- 2. Tableros -------------------------------------------------------------------------
create table pm.dashboards (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  owner_id      uuid references pm.people (id) on delete set null,
  name          text not null check (btrim(name) <> ''),
  is_shared     boolean not null default true,
  is_default    boolean not null default false,
  sort_order    numeric not null default 0,
  created_at    timestamptz not null default now()
);
create unique index dashboards_default_uq on pm.dashboards (workspace_id) where is_default;

create table pm.dashboard_widgets (
  id            uuid primary key default gen_random_uuid(),
  dashboard_id  uuid not null references pm.dashboards (id) on delete cascade,
  type          text not null check (type in ('kpi', 'bar', 'list', 'capacity', 'trend')),
  title         text,
  config        jsonb not null default '{}'::jsonb,
  position      numeric not null default 0,
  width         smallint not null default 1 check (width between 1 and 4),
  created_at    timestamptz not null default now()
);
create index dashboard_widgets_dashboard on pm.dashboard_widgets (dashboard_id, position);

create or replace function pm.dashboard_ws(p_dashboard uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select workspace_id from pm.dashboards where id = p_dashboard
$$;
create or replace function pm.can_read_dashboard(p_dashboard uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from pm.dashboards d
                  where d.id = p_dashboard and pm.is_ws_member(d.workspace_id)
                    and (d.is_shared or d.owner_id = pm.current_person_id()))
$$;
create or replace function pm.can_edit_dashboard(p_dashboard uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from pm.dashboards d
                  where d.id = p_dashboard
                    and (pm.is_ws_admin(d.workspace_id)
                         or (d.owner_id = pm.current_person_id() and pm.is_ws_staff(d.workspace_id))))
$$;

alter table pm.dashboards enable row level security;
alter table pm.dashboard_widgets enable row level security;
create policy dashboards_read on pm.dashboards for select to authenticated
  using (pm.is_ws_member(workspace_id) and (is_shared or owner_id = pm.current_person_id()));
create policy dashboards_insert on pm.dashboards for insert to authenticated
  with check (pm.is_ws_staff(workspace_id) and owner_id = pm.current_person_id() and not is_default);
create policy dashboards_update on pm.dashboards for update to authenticated
  using (pm.is_ws_admin(workspace_id) or (owner_id = pm.current_person_id() and pm.is_ws_staff(workspace_id)))
  with check (pm.is_ws_admin(workspace_id) or (owner_id = pm.current_person_id() and not is_default));
create policy dashboards_delete on pm.dashboards for delete to authenticated
  using (not is_default and (pm.is_ws_admin(workspace_id) or owner_id = pm.current_person_id()));
create policy dashboard_widgets_read on pm.dashboard_widgets for select to authenticated
  using (pm.can_read_dashboard(dashboard_id));
create policy dashboard_widgets_write on pm.dashboard_widgets for all to authenticated
  using (pm.can_edit_dashboard(dashboard_id)) with check (pm.can_edit_dashboard(dashboard_id));

grant select, insert, update, delete on pm.dashboards, pm.dashboard_widgets to authenticated;
grant all on pm.dashboards, pm.dashboard_widgets to service_role;
revoke execute on function pm.dashboard_ws(uuid), pm.can_read_dashboard(uuid), pm.can_edit_dashboard(uuid) from public, anon;
grant execute on function pm.dashboard_ws(uuid), pm.can_read_dashboard(uuid), pm.can_edit_dashboard(uuid) to authenticated, service_role;

-- Tablero general por defecto de cada espacio de trabajo (editable por admins).
with d as (
  insert into pm.dashboards (workspace_id, name, is_shared, is_default)
  select id, 'Tablero general', true, true from pm.workspaces
  on conflict do nothing
  returning id
)
insert into pm.dashboard_widgets (dashboard_id, type, title, config, position, width)
select d.id, w.type, w.title, w.config::jsonb, w.pos, w.width
  from d cross join (values
    ('kpi', 'Ítems vencidos', '{"metric":"items_late"}', 1, 1),
    ('kpi', 'Vencen en 7 días', '{"metric":"items_due_7d"}', 2, 1),
    ('kpi', 'Personas sobre su capacidad', '{"metric":"people_over"}', 3, 1),
    ('kpi', 'Entregas a tiempo (90 días)', '{"metric":"on_time_rate","days":90}', 4, 1),
    ('bar', 'Entregas por mes', '{"metric":"deliveries_by_month","months":6}', 5, 2),
    ('capacity', 'Carga del equipo', '{}', 6, 2),
    ('list', 'Próximas entregas', '{"metric":"upcoming","days":14}', 7, 2),
    ('bar', 'Ítems abiertos por etapa', '{"metric":"open_by_module_type"}', 8, 2),
    ('trend', 'Carga semanal del equipo', '{"weeks":12}', 9, 2),
    ('list', 'Ítems vencidos', '{"metric":"late"}', 10, 2)
  ) as w(type, title, config, pos, width);
