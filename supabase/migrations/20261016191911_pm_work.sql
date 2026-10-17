-- =============================================================================
-- ATLAS v2 · 0008 · Entidades de trabajo (Plane / Linear) + extensiones
--
--   project (identifier SIN) ── project_members
--     ├─ modules  = etapas (Diseño/Anteproyecto, Licencia…), con iteración
--     ├─ work_items (SIN-42) ── tipo (capítulo/tarea/hito/entregable/incidencia)
--     │     ├─ parent / sub-ítems, assignees, labels, relations (fs/ss/…/blocked_by)
--     │     ├─ comments, links, attachments, subscribers
--     │     └─ deliverable_details / issue_details (1:1 por clase)
--     ├─ baselines (versiones del cronograma)          ← extensión
--     └─ assignments (% de dedicación)                 ← extensión
--   team ── cycles (periodos de calendario)
--   templates ── versions ── items (duración estándar ideal) ← extensión
--   duration_factors (complejidad, segmento VIS/NO VIS)      ← extensión
-- =============================================================================

-- Estado por defecto según alcance (TG_ARGV[0]). SECURITY DEFINER: solo lee
-- catálogos; así un usuario sin acceso recibe el rechazo de RLS.
create or replace function pm.fill_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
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

-- -----------------------------------------------------------------------------
-- Proyectos
-- -----------------------------------------------------------------------------
create table pm.macroprojects (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  name          text not null,
  notes         text
);
create unique index macroprojects_name_uq on pm.macroprojects (workspace_id, pm.norm(name));

create table pm.projects (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references pm.workspaces (id) on delete cascade,
  team_id           uuid references pm.teams (id) on delete set null,
  identifier        text not null check (identifier ~ '^[A-Z][A-Z0-9]{1,9}$'),
  code              text,
  name              text not null,
  description       text,
  macroproject_id   uuid references pm.macroprojects (id) on delete set null,
  location_id       uuid references pm.locations (id) on delete set null,
  type_kind         text generated always as ('project_type') stored,
  project_type_id   uuid,
  segment_kind      text generated always as ('segment') stored,
  segment_id        uuid,
  complexity_level  smallint,
  complexity_note   text,
  state_scope       pm.state_scope generated always as ('project') stored,
  state_id          uuid not null,
  priority          pm.priority not null default 'none',
  lead_id           uuid references pm.people (id) on delete set null,
  calendar_id       uuid references pm.calendars (id) on delete set null,
  start_date        date,
  target_date       date,
  last_sequence     int not null default 0,
  archived_at       timestamptz,
  deleted_at        timestamptz,
  created_by        uuid references pm.people (id) on delete set null,
  updated_by        uuid references pm.people (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (workspace_id, identifier),
  unique (workspace_id, code),
  foreign key (type_kind, project_type_id) references pm.lookups (kind, id),
  foreign key (segment_kind, segment_id) references pm.lookups (kind, id),
  foreign key (workspace_id, complexity_level) references pm.complexity_levels (workspace_id, level),
  foreign key (state_scope, state_id) references pm.states (scope, id)
);
create unique index projects_name_uq on pm.projects (workspace_id, pm.norm(name)) where deleted_at is null;
create index projects_lead_idx on pm.projects (lead_id);
comment on column pm.projects.identifier is 'Prefijo de los ítems (SIN → SIN-42), como Linear/Plane.';
comment on column pm.projects.code is 'Código externo (SINCO, contabilidad, v1).';

-- Identificador automático a partir del nombre si no se envía uno.
create or replace function pm.projects_fill_identifier()
returns trigger language plpgsql set search_path = '' as $$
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
create trigger projects_identifier before insert on pm.projects
  for each row execute function pm.projects_fill_identifier();
create trigger projects_defaults before insert or update of state_id on pm.projects
  for each row execute function pm.fill_defaults('project');
create trigger projects_touch before update on pm.projects
  for each row execute function pm.touch_updated_at();

create table pm.project_members (
  project_id  uuid not null references pm.projects (id) on delete cascade,
  person_id   uuid not null references pm.people (id) on delete cascade,
  role        pm.member_role not null default 'member',
  created_at  timestamptz not null default now(),
  primary key (project_id, person_id)
);

create or replace function pm.project_calendar(p_project uuid)
returns uuid language sql stable set search_path = '' as $$
  select coalesce(p.calendar_id, pm.default_calendar(p.workspace_id)) from pm.projects p where p.id = p_project
$$;

-- Registro histórico (construidos, estudiados, lotes): referencia, no lista de trabajo.
create table pm.project_register (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references pm.workspaces (id) on delete cascade,
  register_no          int,
  macroproject_id      uuid references pm.macroprojects (id) on delete set null,
  parent_lot           text,
  parcel               text,
  name                 text not null,
  lifecycle_kind       text generated always as ('project_lifecycle') stored,
  lifecycle_id         uuid,
  residential_groups   int check (residential_groups >= 0),
  building_typologies  int check (building_typologies >= 0),
  buildings            int check (buildings >= 0),
  housing_units        int check (housing_units >= 0),
  lot_area_m2          numeric(14,2) check (lot_area_m2 >= 0),
  footprint_m2         numeric(14,2) check (footprint_m2 >= 0),
  built_area_m2        numeric(14,2) check (built_area_m2 >= 0),
  sellable_area_m2     numeric(14,2) check (sellable_area_m2 >= 0),
  responsible_id       uuid references pm.people (id) on delete set null,
  project_id           uuid references pm.projects (id) on delete set null,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  updated_by           uuid,
  foreign key (lifecycle_kind, lifecycle_id) references pm.lookups (kind, id)
);
create index project_register_project_idx on pm.project_register (project_id);
create trigger project_register_touch before update on pm.project_register
  for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Etapas = módulos (Plane: Module · Linear: Project milestone)
-- -----------------------------------------------------------------------------
create table pm.module_types (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references pm.workspaces (id) on delete cascade,
  name           text not null,
  sort_order     numeric not null default 0,
  color          text,
  is_repeatable  boolean not null default false,
  description    text
);
create unique index module_types_name_uq on pm.module_types (workspace_id, pm.norm(name));
comment on table pm.module_types is 'Catálogo de etapas del flujo (Diseño/Anteproyecto, Licencia, Coordinación técnica…).';

-- Plantillas (definidas antes que módulos por la referencia template_version_id)
create table pm.templates (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references pm.workspaces (id) on delete cascade,
  module_type_id  uuid not null references pm.module_types (id) on delete restrict,
  name            text not null,
  description     text,
  archived_at     timestamptz,
  created_at      timestamptz not null default now()
);
create unique index templates_name_uq on pm.templates (module_type_id, pm.norm(name));

create table pm.template_versions (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references pm.templates (id) on delete cascade,
  version      int not null check (version >= 1),
  is_current   boolean not null default false,
  source       text,
  notes        text,
  created_at   timestamptz not null default now(),
  unique (template_id, version)
);
create unique index template_versions_current_uq on pm.template_versions (template_id) where is_current;

-- standard_workdays = duración ESTÁNDAR IDEAL: sin reprocesos, un solo
-- proyecto activo por líder, complejidad base (factor 1,0). Los factores
-- de pm.duration_factors la ajustan por proyecto al instanciar.
create table pm.template_items (
  id                 uuid primary key default gen_random_uuid(),
  version_id         uuid not null references pm.template_versions (id) on delete cascade,
  parent_id          uuid references pm.template_items (id) on delete cascade,
  wbs                text,
  class              pm.item_class not null default 'task',
  title              text not null,
  description        text,
  offset_workdays    int not null default 0 check (offset_workdays >= 0),
  standard_workdays  numeric(6,1) not null default 1 check (standard_workdays >= 0),
  role_id            uuid references pm.roles (id) on delete set null,
  sort_order         numeric not null default 0,
  check (parent_id is distinct from id),
  check (class <> 'milestone' or standard_workdays = 0)
);
create index template_items_version_idx on pm.template_items (version_id);
comment on column pm.template_items.standard_workdays is 'Duración estándar en escenario ideal: sin reprocesos, un solo proyecto activo por líder, complejidad base. Días hábiles.';
comment on column pm.template_items.offset_workdays is 'Días hábiles desde el inicio de la etapa (escenario ideal).';

create table pm.template_item_labels (
  item_id   uuid not null references pm.template_items (id) on delete cascade,
  label_id  uuid not null references pm.labels (id) on delete cascade,
  primary key (item_id, label_id)
);

create table pm.template_relations (
  from_id       uuid not null references pm.template_items (id) on delete cascade,
  to_id         uuid not null references pm.template_items (id) on delete cascade,
  type          pm.relation_type not null default 'fs',
  lag_workdays  int not null default 0,
  primary key (from_id, to_id, type),
  check (from_id <> to_id)
);

create table pm.modules (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null references pm.projects (id) on delete cascade,
  module_type_id       uuid not null references pm.module_types (id) on delete restrict,
  iteration            smallint not null default 1 check (iteration >= 1),
  name                 text,
  description          text,
  state_scope          pm.state_scope generated always as ('module') stored,
  state_id             uuid not null,
  lead_id              uuid references pm.people (id) on delete set null,
  previous_module_id   uuid references pm.modules (id) on delete set null,
  rework_kind          text generated always as ('rework_reason') stored,
  rework_reason_id     uuid,
  rework_note          text,
  template_version_id  uuid references pm.template_versions (id) on delete set null,
  start_date           date,
  target_date          date,
  actual_start         date,
  actual_end           date,
  sort_order           numeric not null default 0,
  archived_at          timestamptz,
  deleted_at           timestamptz,
  created_by           uuid references pm.people (id) on delete set null,
  updated_by           uuid references pm.people (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (project_id, module_type_id, iteration),
  unique (id, project_id),
  foreign key (state_scope, state_id) references pm.states (scope, id),
  foreign key (rework_kind, rework_reason_id) references pm.lookups (kind, id)
);
create index modules_project_idx on pm.modules (project_id);
create trigger modules_defaults before insert or update of state_id on pm.modules
  for each row execute function pm.fill_defaults('module');
create trigger modules_touch before update on pm.modules
  for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Ciclos (periodos de calendario del equipo; Linear/Plane: Cycle)
-- -----------------------------------------------------------------------------
create table pm.cycles (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references pm.teams (id) on delete cascade,
  number      int not null,
  name        text,
  start_date  date not null,
  end_date    date not null,
  created_at  timestamptz not null default now(),
  unique (team_id, number),
  check (end_date >= start_date)
);

-- -----------------------------------------------------------------------------
-- Work items (Plane: Issue · Linear: Issue). Todo lo que se hace, entrega o
-- se reporta es un work item con un tipo.
-- -----------------------------------------------------------------------------
create table pm.work_items (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null references pm.projects (id) on delete cascade,
  sequence_id        int,
  module_id          uuid,
  cycle_id           uuid references pm.cycles (id) on delete set null,
  parent_id          uuid,
  type_id            uuid not null,
  class              pm.item_class not null,
  name               text not null,
  description        text,
  state_scope        pm.state_scope generated always as ('work_item') stored,
  state_id           uuid not null,
  priority           pm.priority not null default 'none',
  start_date         date,
  target_date        date,
  actual_start       date,
  actual_end         date,
  -- Duración: estándar ideal × factor = planeada (snapshot al planear).
  standard_workdays  numeric(6,1),
  duration_factor    numeric(6,3),
  duration_workdays  int check (duration_workdays >= 0),
  progress           smallint not null default 0 check (progress between 0 and 100),
  sort_order         numeric not null default 0,
  template_item_id   uuid references pm.template_items (id) on delete set null,
  iteration          smallint not null default 1 check (iteration >= 1),
  repeats_id         uuid references pm.work_items (id) on delete set null,
  rework_kind        text generated always as ('rework_reason') stored,
  rework_reason_id   uuid,
  rework_note        text,
  completed_at       timestamptz,
  archived_at        timestamptz,
  deleted_at         timestamptz,
  created_by         uuid references pm.people (id) on delete set null,
  updated_by         uuid references pm.people (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (project_id, sequence_id),
  unique (id, project_id),
  unique (id, class),
  check (parent_id is distinct from id),
  check (target_date is null or start_date is null or target_date >= start_date),
  check (actual_end is null or actual_start is null or actual_end >= actual_start),
  check (class <> 'milestone' or coalesce(duration_workdays, 0) = 0),
  foreign key (module_id, project_id) references pm.modules (id, project_id) on delete cascade,
  foreign key (parent_id, project_id) references pm.work_items (id, project_id) on delete cascade,
  foreign key (class, type_id) references pm.work_item_types (class, id),
  foreign key (state_scope, state_id) references pm.states (scope, id),
  foreign key (rework_kind, rework_reason_id) references pm.lookups (kind, id)
);
create index work_items_project_idx on pm.work_items (project_id) where deleted_at is null;
create index work_items_module_idx  on pm.work_items (module_id);
create index work_items_parent_idx  on pm.work_items (parent_id);
create index work_items_state_idx   on pm.work_items (state_id);
create index work_items_cycle_idx   on pm.work_items (cycle_id);

-- Tipo por defecto, clase desde el tipo y número secuencial del proyecto.
create or replace function pm.work_items_fill()
returns trigger language plpgsql security definer set search_path = '' as $$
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
create trigger work_items_a_fill before insert or update of type_id on pm.work_items
  for each row execute function pm.work_items_fill();
create trigger work_items_b_defaults before insert or update of state_id on pm.work_items
  for each row execute function pm.fill_defaults('work_item');
create trigger work_items_touch before update on pm.work_items
  for each row execute function pm.touch_updated_at();

-- Detalle de entregables. committed_due = fecha planillada ORIGINAL (no se
-- reescribe); la fecha vigente es work_items.target_date y la real actual_end.
create table pm.deliverable_details (
  work_item_id      uuid primary key,
  item_class        pm.item_class generated always as ('deliverable') stored,
  committed_due     date,
  sheets_planned    int check (sheets_planned >= 0),
  sheets_delivered  int check (sheets_delivered >= 0),
  sheets_changed    int check (sheets_changed >= 0),
  foreign key (work_item_id, item_class) references pm.work_items (id, class) on delete cascade
);

create table pm.deliverable_revisions (
  id              uuid primary key default gen_random_uuid(),
  work_item_id    uuid not null references pm.deliverable_details (work_item_id) on delete cascade,
  label           text not null,
  submitted_on    date,
  filing_number   text,
  sheets_changed  int check (sheets_changed >= 0),
  reason          text,
  outcome         text,
  created_at      timestamptz not null default now(),
  unique (work_item_id, label)
);
comment on column pm.deliverable_revisions.filing_number is 'N° de radicado o acta (curaduría).';

-- Detalle de incidencias. Origen y tipo van como etiquetas.
create table pm.issue_details (
  work_item_id      uuid primary key,
  item_class        pm.item_class generated always as ('issue') stored,
  reported_on       date not null default current_date,
  reported_by_id    uuid references pm.people (id) on delete set null,
  changed_drawings  boolean,
  sheets_affected   int check (sheets_affected >= 0),
  resolution        text,
  foreign key (work_item_id, item_class) references pm.work_items (id, class) on delete cascade
);

create table pm.work_item_assignees (
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  person_id     uuid not null references pm.people (id) on delete cascade,
  primary key (work_item_id, person_id)
);
create index work_item_assignees_person_idx on pm.work_item_assignees (person_id);

create table pm.work_item_labels (
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  label_id      uuid not null references pm.labels (id) on delete cascade,
  primary key (work_item_id, label_id)
);

-- Relaciones: from → to. fs = from termina antes de que to empiece; ss, ff,
-- sf análogos (con desfase). blocked_by = from está bloqueado por to.
create table pm.work_item_relations (
  from_id       uuid not null references pm.work_items (id) on delete cascade,
  to_id         uuid not null references pm.work_items (id) on delete cascade,
  type          pm.relation_type not null,
  lag_workdays  int not null default 0,
  created_at    timestamptz not null default now(),
  primary key (from_id, to_id, type),
  check (from_id <> to_id)
);
create index work_item_relations_to_idx on pm.work_item_relations (to_id);

create table pm.work_item_comments (
  id            uuid primary key default gen_random_uuid(),
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  parent_id     uuid references pm.work_item_comments (id) on delete cascade,
  author_id     uuid references pm.people (id) on delete set null,
  body          text not null,
  edited_at     timestamptz,
  deleted_at    timestamptz,
  created_at    timestamptz not null default now()
);
create index work_item_comments_item_idx on pm.work_item_comments (work_item_id, created_at);

create table pm.work_item_links (
  id            uuid primary key default gen_random_uuid(),
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  url           text not null,
  title         text,
  metadata      jsonb not null default '{}',
  created_by    uuid references pm.people (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (work_item_id, url)
);

create table pm.work_item_attachments (
  id            uuid primary key default gen_random_uuid(),
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  storage_path  text not null,
  file_name     text not null,
  mime_type     text,
  size_bytes    bigint check (size_bytes >= 0),
  uploaded_by   uuid references pm.people (id) on delete set null,
  created_at    timestamptz not null default now()
);

create table pm.work_item_subscribers (
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  person_id     uuid not null references pm.people (id) on delete cascade,
  primary key (work_item_id, person_id)
);

-- Vistas guardadas (Plane: IssueView). filters/display en JSON los define la UI.
create table pm.views (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  project_id    uuid references pm.projects (id) on delete cascade,
  owner_id      uuid references pm.people (id) on delete cascade,
  name          text not null,
  description   text,
  filters       jsonb not null default '{}',
  display       jsonb not null default '{}',
  access        text not null default 'private' check (access in ('private','workspace')),
  sort_order    numeric not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
create trigger views_touch before update on pm.views for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Extensión: factores de duración
-- Factor total de una actividad = Π por dimensión del factor más específico
-- (actividad de plantilla > tipo de etapa > global). Sin definición = 1,0.
-- -----------------------------------------------------------------------------
create table pm.duration_factors (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references pm.workspaces (id) on delete cascade,
  dimension         pm.factor_dimension not null,
  complexity_level  smallint,
  segment_kind      text generated always as ('segment') stored,
  segment_id        uuid,
  module_type_id    uuid references pm.module_types (id) on delete cascade,
  template_item_id  uuid references pm.template_items (id) on delete cascade,
  factor            numeric(6,3) not null check (factor > 0),
  is_calibrated     boolean not null default false,
  note              text,
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  check ((dimension = 'complexity') = (complexity_level is not null)),
  check ((dimension = 'segment') = (segment_id is not null)),
  check (module_type_id is null or template_item_id is null),
  foreign key (workspace_id, complexity_level) references pm.complexity_levels (workspace_id, level) on delete cascade,
  foreign key (segment_kind, segment_id) references pm.lookups (kind, id) on delete cascade
);
create unique index duration_factors_uq on pm.duration_factors (
  workspace_id, dimension, coalesce(complexity_level, -1),
  coalesce(segment_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(module_type_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(template_item_id, '00000000-0000-0000-0000-000000000000'::uuid));
create trigger duration_factors_touch before update on pm.duration_factors
  for each row execute function pm.touch_updated_at();
comment on column pm.duration_factors.is_calibrated is 'false = valor supuesto pendiente de calibrar con datos reales (v_duration_calibration).';

-- Autopercepción (WIP): cuánto cree cada persona que le toma una actividad.
-- Es evidencia para calibrar, no la norma.
create table pm.activity_estimates (
  id                  uuid primary key default gen_random_uuid(),
  template_item_id    uuid not null references pm.template_items (id) on delete cascade,
  person_id           uuid not null references pm.people (id) on delete cascade,
  estimated_workdays  numeric(6,1) not null check (estimated_workdays > 0),
  note                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid,
  unique (template_item_id, person_id)
);
create trigger activity_estimates_touch before update on pm.activity_estimates
  for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Extensión: líneas base (versiones congeladas del cronograma)
-- -----------------------------------------------------------------------------
create table pm.baselines (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references pm.projects (id) on delete cascade,
  module_id   uuid references pm.modules (id) on delete cascade,
  number      int not null check (number >= 1),
  name        text not null,
  reason      text,
  created_by  uuid references pm.people (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (project_id, number)
);

create table pm.baseline_items (
  baseline_id        uuid not null references pm.baselines (id) on delete cascade,
  work_item_id       uuid not null references pm.work_items (id) on delete cascade,
  start_date         date,
  target_date        date,
  duration_workdays  int,
  primary key (baseline_id, work_item_id)
);
create index baseline_items_item_idx on pm.baseline_items (work_item_id);

-- -----------------------------------------------------------------------------
-- Extensión: asignaciones (capacidad por % de dedicación)
-- -----------------------------------------------------------------------------
create table pm.assignments (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references pm.projects (id) on delete cascade,
  module_id       uuid,
  person_id       uuid not null references pm.people (id) on delete cascade,
  role_id         uuid references pm.roles (id) on delete set null,
  function_kind   text generated always as ('project_function') stored,
  function_id     uuid,
  allocation_pct  numeric(5,2) not null default 0 check (allocation_pct between 0 and 100),
  start_date      date,
  end_date        date,
  status          text not null default 'active' check (status in ('active','ended')),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  check (end_date is null or start_date is null or end_date >= start_date),
  foreign key (module_id, project_id) references pm.modules (id, project_id) on delete cascade,
  foreign key (function_kind, function_id) references pm.lookups (kind, id)
);
create index assignments_person_idx  on pm.assignments (person_id);
create index assignments_project_idx on pm.assignments (project_id);
create trigger assignments_touch before update on pm.assignments
  for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Extensión: reporte semanal y lecciones aprendidas
-- -----------------------------------------------------------------------------
create table pm.weekly_updates (
  id              uuid primary key default gen_random_uuid(),
  person_id       uuid not null references pm.people (id) on delete cascade,
  project_id      uuid references pm.projects (id) on delete cascade,
  module_id       uuid,
  cycle_id        uuid references pm.cycles (id) on delete set null,
  week_start      date not null check (extract(isodow from week_start) = 1),
  activities      text not null,
  output          text,
  issues_handled  int check (issues_handled >= 0),
  blockers        text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  foreign key (module_id, project_id) references pm.modules (id, project_id) on delete cascade
);
create index weekly_updates_person_week_idx on pm.weekly_updates (person_id, week_start);
create trigger weekly_updates_touch before update on pm.weekly_updates
  for each row execute function pm.touch_updated_at();

create table pm.lessons (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references pm.workspaces (id) on delete cascade,
  project_id     uuid references pm.projects (id) on delete set null,
  author_id      uuid references pm.people (id) on delete set null,
  recorded_on    date not null default current_date,
  category_kind  text generated always as ('lesson_category') stored,
  category_id    uuid,
  fact           text,
  lesson         text not null,
  action         text,
  status_kind    text generated always as ('lesson_status') stored,
  status_id      uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     uuid,
  foreign key (category_kind, category_id) references pm.lookups (kind, id),
  foreign key (status_kind, status_id) references pm.lookups (kind, id)
);
create trigger lessons_touch before update on pm.lessons
  for each row execute function pm.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Vínculos con sistemas externos (ACC/BIM 360, Navisworks, Revit, SharePoint).
-- Un mismo ítem puede tener referencias en varios sistemas.
-- -----------------------------------------------------------------------------
create table pm.external_refs (
  id               uuid primary key default gen_random_uuid(),
  entity           text not null check (entity in ('project','module','work_item')),
  entity_id        uuid not null,
  system_kind      text generated always as ('external_system') stored,
  system_id        uuid not null,
  external_id      text,
  url              text,
  external_status  text,
  last_synced_at   timestamptz,
  created_at       timestamptz not null default now(),
  check (external_id is not null or url is not null),
  foreign key (system_kind, system_id) references pm.lookups (kind, id)
);
create unique index external_refs_ext_uq on pm.external_refs (system_id, external_id) where external_id is not null;
create unique index external_refs_url_uq on pm.external_refs (entity, entity_id, url) where url is not null;
create index external_refs_entity_idx on pm.external_refs (entity, entity_id);

create or replace function pm.cleanup_external_refs()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from pm.external_refs where entity = tg_argv[0] and entity_id = old.id;
  return old;
end $$;
create trigger projects_cleanup_refs   after delete on pm.projects   for each row execute function pm.cleanup_external_refs('project');
create trigger modules_cleanup_refs    after delete on pm.modules    for each row execute function pm.cleanup_external_refs('module');
create trigger work_items_cleanup_refs after delete on pm.work_items for each row execute function pm.cleanup_external_refs('work_item');
