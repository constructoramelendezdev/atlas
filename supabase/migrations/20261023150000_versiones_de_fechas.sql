-- Fechas versionadas, como el historial de versiones de BIM 360.
--
-- · Fechas de trabajo: inicio y fin vigente (work_items.start_date / target_date).
--   El equipo las mueve libremente mientras planea; esos cambios no cuentan.
-- · Publicación: cuando las fechas ya pasaron la revisión y socialización entre
--   áreas, Diseño las publica (una etapa completa o ítems sueltos). Cada ítem que
--   cambió recibe una versión nueva (V1, V2…) inmutable, con autor, fecha, área que
--   originó el cambio y motivo.
-- · V1 = fin original. Versiones publicadas − 1 = veces que se reprogramó.
--
-- Reemplaza el contador automático de reprogramaciones y «Recomprometer».

-- 1. Áreas que originan los cambios (lista editable en Ajustes) -------------------------------
insert into pm.lookups (workspace_id, kind, name, sort_order)
select w.id, 'change_area', a.name, a.ord
  from pm.workspaces w
 cross join (values ('Comercial', 1), ('Proyectos', 2), ('Externo', 3), ('Gerencia General', 4),
                    ('Construcción', 5), ('Diseño', 6), ('Otro', 7)) a(name, ord)
on conflict do nothing;

-- 2. Publicaciones y versiones por ítem ------------------------------------------------------
create table if not exists pm.date_releases (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references pm.projects (id) on delete cascade,
  module_id     uuid references pm.modules (id) on delete set null,   -- etapa publicada (null = ítems sueltos / varias)
  number        int not null check (number >= 1),                    -- P1, P2… por proyecto
  kind          text not null default 'publish' check (kind in ('initial', 'publish')),
  area_kind     text not null default 'change_area' check (area_kind = 'change_area'),
  area_id       uuid,
  reason        text,
  published_by  uuid references pm.people (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (project_id, number),
  foreign key (area_kind, area_id) references pm.lookups (kind, id)
);
comment on table pm.date_releases is 'Publicación de fechas (como un set de BIM 360): agrupa las versiones nuevas de uno o varios ítems.';

create table if not exists pm.date_release_items (
  release_id    uuid not null references pm.date_releases (id) on delete cascade,
  work_item_id  uuid not null references pm.work_items (id) on delete cascade,
  version       int not null check (version >= 1),
  start_date    date,
  target_date   date not null,
  prev_target   date,          -- fin de la versión anterior (null en V1)
  delta_wd      int,           -- días hábiles contra la versión anterior
  drift_wd      int,           -- días hábiles contra V1
  primary key (release_id, work_item_id),
  unique (work_item_id, version)
);
create index if not exists date_release_items_item_idx on pm.date_release_items (work_item_id, version);
create index if not exists date_releases_project_idx on pm.date_releases (project_id, number);

alter table pm.date_releases enable row level security;
alter table pm.date_release_items enable row level security;
drop policy if exists date_releases_read on pm.date_releases;
create policy date_releases_read on pm.date_releases for select to authenticated using (pm.can_read_project(project_id));
drop policy if exists date_release_items_read on pm.date_release_items;
create policy date_release_items_read on pm.date_release_items for select to authenticated
  using (pm.can_read_project(pm.item_project(work_item_id)));
-- Solo lectura desde la app: se escriben con pm.publish_dates (las versiones son inmutables).
grant select on pm.date_releases, pm.date_release_items to authenticated;

alter table pm.work_items
  add column if not exists published_target date,
  add column if not exists published_version int not null default 0,
  add column if not exists published_drift_wd int;
comment on column pm.work_items.published_target is 'Fin de la última versión publicada.';
comment on column pm.work_items.published_version is 'Número de la última versión publicada (0 = nunca publicada).';
comment on column pm.work_items.published_drift_wd is 'Días hábiles entre V1 y la última versión publicada.';
comment on column pm.work_items.original_target is 'Fin de la V1 publicada (fin original).';

-- 3. Fuera el contador automático y el recompromiso -----------------------------------------
drop trigger if exists work_items_track_target on pm.work_items;
drop function if exists pm.work_items_track_target();
drop function if exists pm.recommit_target(uuid, date, text);

-- La planillada de los entregables sigue a V1; solo cambia al publicar o importar.
create or replace function pm.deliverables_protect_commitment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.committed_due is not null and new.committed_due is distinct from old.committed_due
     and pm.current_source() not in ('import', 'publish')
     and not pm.is_ws_admin((select p.workspace_id from pm.work_items w join pm.projects p on p.id = w.project_id
                              where w.id = new.work_item_id)) then
    raise exception 'La fecha planillada es la V1 publicada; no se modifica a mano.'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- 4. V1 para lo que ya tenía «fin original» --------------------------------------------------
alter table pm.work_items disable trigger work_items_activity;
do $$
declare r record; v_rel uuid; v_num int;
begin
  for r in
    select w.project_id, min(w.created_at) first_at
      from pm.work_items w
     where w.deleted_at is null and w.class <> 'epic' and w.original_target is not null and w.published_version = 0
     group by w.project_id
  loop
    select coalesce(max(number), 0) + 1 into v_num from pm.date_releases where project_id = r.project_id;
    insert into pm.date_releases (project_id, number, kind, reason, created_at)
    values (r.project_id, v_num, 'initial', 'Versión inicial: el fin original registrado antes de existir las publicaciones.', least(r.first_at, now()))
    returning id into v_rel;
    insert into pm.date_release_items (release_id, work_item_id, version, start_date, target_date, drift_wd)
    select v_rel, w.id, 1, w.start_date, w.original_target, 0
      from pm.work_items w
     where w.project_id = r.project_id and w.deleted_at is null and w.class <> 'epic'
       and w.original_target is not null and w.published_version = 0;
    update pm.work_items w set published_target = w.original_target, published_version = 1, published_drift_wd = 0
     where w.project_id = r.project_id and w.deleted_at is null and w.class <> 'epic'
       and w.original_target is not null and w.published_version = 0;
  end loop;
end $$;
alter table pm.work_items enable trigger work_items_activity;
-- Entregables sin planillada: toman la V1.
update pm.deliverable_details d set committed_due = w.original_target
  from pm.work_items w where w.id = d.work_item_id and w.original_target is not null and d.committed_due is null;

alter table pm.work_items drop column if exists target_changes, drop column if exists recommits;

-- 5. Publicar ---------------------------------------------------------------------------------
-- Publica los ítems indicados cuyo fin cambió desde su última versión (o que nunca se
-- publicaron). Si alguno ya tenía versión, exige el área que originó el cambio y el motivo.
create or replace function pm.publish_dates(p_project uuid, p_items uuid[], p_module uuid default null,
                                            p_area uuid default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
revoke execute on function pm.publish_dates(uuid, uuid[], uuid, uuid, text) from public, anon;
grant execute on function pm.publish_dates(uuid, uuid[], uuid, uuid, text) to authenticated, service_role;
