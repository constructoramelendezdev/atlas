-- =============================================================================
-- ATLAS v2 · 0007 · Núcleo (alineado a Plane / Linear)
--
--   workspace ── teams
--             ── people ── workspace_members (admin | member | guest)
--             ── catálogos (estados por grupo, etiquetas, tipos de ítem…)
--             ── calendario laboral
--
-- Lo fijo en el código es solo semántica estructural: grupos de estado
-- (backlog, triage, unstarted, started, paused, completed, cancelled),
-- prioridades (none, urgent, high, medium, low), roles y "clases" de ítem.
-- Nombres visibles, listas y valores de negocio son datos.
-- `public` (ATLAS v1) no se toca.
-- =============================================================================

create schema if not exists pm;
comment on schema pm is 'ATLAS v2 — gestión de proyectos del área de Diseño (Constructora Meléndez).';

-- -----------------------------------------------------------------------------
-- Tipos estructurales
-- -----------------------------------------------------------------------------
create type pm.state_group     as enum ('backlog','triage','unstarted','started','paused','completed','cancelled');
create type pm.state_scope     as enum ('project','module','work_item');
create type pm.member_role     as enum ('admin','member','guest');
create type pm.priority        as enum ('none','urgent','high','medium','low');
create type pm.item_class      as enum ('epic','task','milestone','deliverable','issue');
create type pm.relation_type   as enum ('fs','ss','ff','sf','blocked_by','relates_to','duplicate_of');
create type pm.factor_dimension as enum ('complexity','segment');

-- -----------------------------------------------------------------------------
-- Utilidades
-- -----------------------------------------------------------------------------
create or replace function pm.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(pm.current_person_id(), new.updated_by);
  return new;
end $$;

create or replace function pm.norm(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select nullif(
    regexp_replace(
      lower(translate(btrim(p), 'áéíóúàèìòùäëïöüñÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÑ–—', 'aeiouaeiouaeiounAEIOUAEIOUAEIOUN--')),
      '\s+', ' ', 'g'),
    '')
$$;

-- -----------------------------------------------------------------------------
-- Workspace, equipos, personas
-- -----------------------------------------------------------------------------
create table pm.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  timezone    text not null default 'America/Bogota',
  created_at  timestamptz not null default now()
);

create table pm.teams (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  key           text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name          text not null,
  description   text,
  created_at    timestamptz not null default now(),
  unique (workspace_id, key)
);
comment on table pm.teams is 'Áreas (Diseño, Construcción…). Equivalente a Team en Linear.';

-- Persona: puede existir sin cuenta (histórico, externos). auth_id la enlaza
-- a Supabase Auth.
create table pm.people (
  id            uuid primary key default gen_random_uuid(),
  auth_id       uuid unique references auth.users (id) on delete set null,
  full_name     text not null,
  display_name  text,
  short_code    text unique,
  email         text,
  role_id       uuid,
  capacity_pct  numeric(5,2) not null default 100 check (capacity_pct between 0 and 100),
  hired_on      date,
  active        boolean not null default true,
  color         text,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
create unique index people_email_uq on pm.people (lower(email)) where email is not null;
create unique index people_name_uq  on pm.people (pm.norm(full_name));

create table pm.workspace_members (
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  person_id     uuid not null references pm.people (id) on delete cascade,
  role          pm.member_role not null default 'member',
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  primary key (workspace_id, person_id)
);

-- Cargo del equipo (Arquitecto/a, Dibujante…). Distinto del rol de acceso.
create table pm.roles (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  name          text not null,
  sort_order    numeric not null default 0,
  overhead_pct  numeric(5,2) not null default 0 check (overhead_pct between 0 and 100),
  active        boolean not null default true
);
create unique index roles_name_uq on pm.roles (workspace_id, pm.norm(name));
alter table pm.people add constraint people_role_fk foreign key (role_id) references pm.roles (id) on delete set null;

-- -----------------------------------------------------------------------------
-- Acceso. SECURITY DEFINER para que las políticas lean membresías sin
-- recursión de RLS. Lectura/escritura por proyecto en 0010.
-- -----------------------------------------------------------------------------
create or replace function pm.current_person_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from pm.people p where p.auth_id = auth.uid() and p.active limit 1
$$;

create or replace function pm.workspace_role(p_workspace uuid)
returns pm.member_role language sql stable security definer set search_path = '' as $$
  select m.role from pm.workspace_members m
    join pm.people p on p.id = m.person_id
   where m.workspace_id = p_workspace and m.is_active and p.auth_id = auth.uid() and p.active
$$;

create or replace function pm.is_ws_member(p_workspace uuid) returns boolean
language sql stable set search_path = '' as $$ select pm.workspace_role(p_workspace) is not null $$;

create or replace function pm.is_ws_admin(p_workspace uuid) returns boolean
language sql stable set search_path = '' as $$ select coalesce(pm.workspace_role(p_workspace) = 'admin', false) $$;

create or replace function pm.is_ws_staff(p_workspace uuid) returns boolean
language sql stable set search_path = '' as $$ select coalesce(pm.workspace_role(p_workspace) in ('admin','member'), false) $$;

-- Enlace con Supabase Auth: solo si un admin ya creó la persona con ese correo.
create or replace function pm.link_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update pm.people set auth_id = new.id
   where auth_id is null and email is not null and lower(email) = lower(new.email);
  return new;
end $$;
create trigger pm_link_auth_user after insert on auth.users
  for each row execute function pm.link_auth_user();

-- -----------------------------------------------------------------------------
-- Catálogos
-- -----------------------------------------------------------------------------

-- Estados (por workspace, agrupados como Plane). Globales y no por proyecto
-- para que los indicadores del portafolio sean comparables.
create table pm.states (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  scope         pm.state_scope not null,
  name          text not null,
  "group"       pm.state_group not null,
  color         text,
  sequence      numeric not null default 0,
  is_default    boolean not null default false,
  unique (scope, id)
);
create unique index states_name_uq    on pm.states (workspace_id, scope, pm.norm(name));
create unique index states_default_uq on pm.states (workspace_id, scope) where is_default;

-- Etiquetas jerárquicas (Plane). Grupos: "Origen", "Tipo de incidencia",
-- "Gerencia", "Disciplina"… El grupo es la etiqueta padre.
create table pm.labels (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  parent_id     uuid references pm.labels (id) on delete cascade,
  name          text not null,
  color         text,
  description   text,
  sort_order    numeric not null default 0,
  check (parent_id is distinct from id)
);
create unique index labels_name_uq on pm.labels (workspace_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), pm.norm(name));

-- Tipos de ítem (IssueType de Plane). `class` es la semántica que usa el
-- código (epic = capítulo/agrupador, milestone = hito sin duración,
-- deliverable / issue = tienen tabla de detalle).
create table pm.work_item_types (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  class         pm.item_class not null,
  name          text not null,
  icon          text,
  color         text,
  is_default    boolean not null default false,
  sort_order    numeric not null default 0,
  unique (class, id)
);
create unique index work_item_types_name_uq    on pm.work_item_types (workspace_id, pm.norm(name));
create unique index work_item_types_default_uq on pm.work_item_types (workspace_id) where is_default;

-- Listas simples para atributos de proyecto y metadatos (tipo de proyecto,
-- segmento VIS/NO VIS, ciclo de vida del registro, motivo de reproceso,
-- función en el proyecto, categoría/estado de lección, sistema externo).
create table pm.lookups (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  kind          text not null check (kind ~ '^[a-z_]+$'),
  name          text not null,
  sort_order    numeric not null default 0,
  active        boolean not null default true,
  unique (kind, id)
);
create unique index lookups_kind_name_uq on pm.lookups (workspace_id, kind, pm.norm(name));

create table pm.locations (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  name          text not null,
  aliases       text[] not null default '{}'
);
create unique index locations_name_uq on pm.locations (workspace_id, pm.norm(name));

create table pm.complexity_levels (
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  level         smallint not null check (level between 1 and 9),
  name          text not null,
  description   text,
  primary key (workspace_id, level)
);

create table pm.settings (
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  key           text not null,
  value         jsonb not null,
  description   text,
  primary key (workspace_id, key)
);

-- -----------------------------------------------------------------------------
-- Calendario laboral
-- -----------------------------------------------------------------------------
create table pm.calendars (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  name          text not null,
  workdays      smallint[] not null default '{1,2,3,4,5}'
                check (cardinality(workdays) between 1 and 7 and workdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  is_default    boolean not null default false,
  unique (workspace_id, name)
);
create unique index calendars_default_uq on pm.calendars (workspace_id) where is_default;

create table pm.calendar_exceptions (
  calendar_id  uuid not null references pm.calendars (id) on delete cascade,
  day          date not null,
  is_workday   boolean not null default false,
  name         text,
  primary key (calendar_id, day)
);

create or replace function pm.default_calendar(p_workspace uuid)
returns uuid language sql stable set search_path = '' as $$
  select id from pm.calendars where workspace_id = p_workspace and is_default limit 1
$$;

create or replace function pm.is_workday(p_calendar uuid, p_day date)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(
    (select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = p_day),
    (select extract(isodow from p_day)::smallint = any (c.workdays) from pm.calendars c where c.id = p_calendar),
    extract(isodow from p_day) between 1 and 5)
$$;

-- Fecha p_n días hábiles después (o antes, si p_n < 0). Si p_day no es
-- hábil, primero avanza al siguiente hábil.
create or replace function pm.add_workdays(p_calendar uuid, p_day date, p_n int)
returns date language plpgsql stable set search_path = '' as $$
declare
  d date := p_day; step int := case when p_n < 0 then -1 else 1 end;
  left_n int := abs(coalesce(p_n, 0)); guard int := 0;
begin
  if p_day is null then return null; end if;
  while not pm.is_workday(p_calendar, d) loop
    d := d + step; guard := guard + 1;
    if guard > 3700 then raise exception 'Calendario % sin días hábiles', p_calendar; end if;
  end loop;
  while left_n > 0 loop
    d := d + step;
    if pm.is_workday(p_calendar, d) then left_n := left_n - 1; end if;
    guard := guard + 1;
    if guard > 37000 then raise exception 'Calendario % sin días hábiles', p_calendar; end if;
  end loop;
  return d;
end $$;

-- Días hábiles en [p_from, p_to). Negativo si p_to < p_from.
create or replace function pm.workdays_between(p_calendar uuid, p_from date, p_to date)
returns int language sql stable set search_path = '' as $$
  select case
    when p_from is null or p_to is null then null
    when p_to >= p_from then (select count(*) from generate_series(p_from, p_to - 1, interval '1 day') g
                               where pm.is_workday(p_calendar, g::date))::int
    else -(select count(*) from generate_series(p_to, p_from - 1, interval '1 day') g
            where pm.is_workday(p_calendar, g::date))::int
  end
$$;
