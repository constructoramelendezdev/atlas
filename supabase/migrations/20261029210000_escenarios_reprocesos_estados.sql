-- Escenarios, reprocesos y motivos de cambio de estado.
-- Especificación: claude/atlas-escenarios-y-reprocesos.md (proyecto INDICADORES DE ÁREA), acordada el 29-oct-2026.
--   A. Tipo de capítulo «Escenario».
--   B. Repetir capítulo / etapa con motivo y área obligatorios.
--   C. Listas de motivos de reproceso y de cambio de estado.
--   D. Motivo obligatorio en cambios de estado clave, con historial (pm.state_changes).
--   E. Estado de proyecto «Desistido» y vínculo «proviene de».

-- ---------------------------------------------------------------------------
-- C. Listas
-- ---------------------------------------------------------------------------
insert into pm.lookups (workspace_id, kind, name, sort_order)
select w.id, v.kind, v.name, v.ord
  from pm.workspaces w
 cross join (values
   ('rework_reason', 'Financiero / viabilidad', 1),
   ('rework_reason', 'Comercial / producto', 2),
   ('rework_reason', 'Normativo / licencia', 3),
   ('rework_reason', 'Técnico', 4),
   ('rework_reason', 'Decisión de gerencia o junta', 5),
   ('rework_reason', 'Solicitud del cliente', 6),
   ('rework_reason', 'Error u omisión de Diseño', 7),
   ('rework_reason', 'Otro', 99),
   ('state_reason', 'Financiero', 1),
   ('state_reason', 'Comercial', 2),
   ('state_reason', 'Normativo', 3),
   ('state_reason', 'Decisión de gerencia', 4),
   ('state_reason', 'Esperando a otra área', 5),
   ('state_reason', 'Falta de insumos', 6),
   ('state_reason', 'Cambio de prioridades', 7),
   ('state_reason', 'Otro', 99)
 ) v(kind, name, ord)
 where not exists (select 1 from pm.lookups l where l.workspace_id = w.id and l.kind = v.kind and l.name = v.name);

-- «Otro» exige nota (en repetir y en cambios de estado).
create or replace function pm.lookup_is_other(p_id uuid)
returns boolean language sql stable set search_path to '' as $$
  select coalesce((select lower(name) = 'otro' from pm.lookups where id = p_id), false)
$$;

-- ---------------------------------------------------------------------------
-- A. Tipo de capítulo «Escenario» (clase epic: se elige en Tipo del panel)
-- ---------------------------------------------------------------------------
insert into pm.work_item_types (workspace_id, class, name, sort_order)
select w.id, 'epic', 'Escenario', 0.5
  from pm.workspaces w
 where not exists (select 1 from pm.work_item_types t where t.workspace_id = w.id and t.name = 'Escenario');

-- ---------------------------------------------------------------------------
-- B. Área que pidió el reproceso (además del motivo, que ya existía)
-- ---------------------------------------------------------------------------
alter table pm.work_items
  add column if not exists rework_area_kind text generated always as ('change_area') stored,
  add column if not exists rework_area_id uuid;
alter table pm.work_items
  add constraint work_items_rework_area_fkey foreign key (rework_area_kind, rework_area_id) references pm.lookups (kind, id);
alter table pm.modules
  add column if not exists rework_area_kind text generated always as ('change_area') stored,
  add column if not exists rework_area_id uuid;
alter table pm.modules
  add constraint modules_rework_area_fkey foreign key (rework_area_kind, rework_area_id) references pm.lookups (kind, id);
create index if not exists work_items_rework_area_ix on pm.work_items (rework_area_kind, rework_area_id);
create index if not exists modules_rework_area_ix on pm.modules (rework_area_kind, rework_area_id);

-- repeat_epic: ahora exige motivo y área, y guarda el área en la copia.
drop function if exists pm.repeat_epic(uuid, date, uuid, text);
create function pm.repeat_epic(p_item uuid, p_start date, p_reason uuid, p_area uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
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
end $function$;
revoke all on function pm.repeat_epic(uuid, date, uuid, uuid, text) from public, anon;
grant execute on function pm.repeat_epic(uuid, date, uuid, uuid, text) to authenticated;

-- create_module: al repetir una etapa (iteración 2 o más) exige motivo y área.
drop function if exists pm.create_module(uuid, uuid, date);
create function pm.create_module(p_project uuid, p_module_type uuid, p_start date default null,
                                 p_reason uuid default null, p_area uuid default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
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
end $function$;
revoke all on function pm.create_module(uuid, uuid, date, uuid, uuid, text) from public, anon;
grant execute on function pm.create_module(uuid, uuid, date, uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- D. Motivo obligatorio en cambios de estado clave
-- ---------------------------------------------------------------------------
-- Estado «En espera» para capítulos e ítems (grupo paused): hoy no existía.
insert into pm.states (workspace_id, scope, name, "group", color, sequence)
select w.id, 'work_item', 'En espera', 'paused', '#6E6D68',
       coalesce((select s.sequence from pm.states s where s.workspace_id = w.id and s.scope = 'work_item' and s.name = 'En proceso'), 3) + 0.5
  from pm.workspaces w
 where not exists (select 1 from pm.states s where s.workspace_id = w.id and s.scope = 'work_item' and s."group" = 'paused');

create table if not exists pm.state_changes (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  project_id    uuid not null references pm.projects (id) on delete cascade,
  entity        text not null check (entity in ('project', 'module', 'work_item')),
  entity_id     uuid not null,
  from_state_id uuid references pm.states (id),
  to_state_id   uuid not null references pm.states (id),
  reason_kind   text generated always as ('state_reason') stored,
  reason_id     uuid,
  note          text,
  actor_id      uuid references pm.people (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (reason_kind, reason_id) references pm.lookups (kind, id)
);
create index if not exists state_changes_project_ix on pm.state_changes (project_id, created_at desc);
create index if not exists state_changes_entity_ix on pm.state_changes (entity_id, created_at desc);
create index if not exists state_changes_reason_ix on pm.state_changes (reason_kind, reason_id);
create index if not exists state_changes_actor_ix on pm.state_changes (actor_id);
create index if not exists state_changes_workspace_ix on pm.state_changes (workspace_id);
create index if not exists state_changes_from_ix on pm.state_changes (from_state_id);
create index if not exists state_changes_to_ix on pm.state_changes (to_state_id);
alter table pm.state_changes enable row level security;
create policy state_changes_read on pm.state_changes for select to authenticated using (pm.can_read_project(project_id));
-- Solo se escribe por pm.change_state (security definer).
revoke all on pm.state_changes from anon, authenticated;
grant select on pm.state_changes to authenticated;

-- ¿Este cambio pide motivo? Pausar o cancelar, y reactivar desde pausa o cancelación.
create or replace function pm.state_needs_reason(p_from pm.state_group, p_to pm.state_group)
returns boolean language sql immutable set search_path to '' as $$
  select p_from is distinct from p_to and (
    p_to in ('paused', 'cancelled')
    or (p_from in ('paused', 'cancelled') and p_to not in ('paused', 'cancelled'))
  )
$$;

-- Bloquea esos cambios si no vienen de pm.change_state (que registra el motivo).
-- Excepciones: importaciones, procesos del sistema (sin usuario) y, en ítems, todo lo que no sea capítulo.
create or replace function pm.require_state_reason()
returns trigger
language plpgsql
set search_path to ''
as $function$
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
end $function$;

drop trigger if exists projects_state_reason on pm.projects;
create trigger projects_state_reason before update of state_id on pm.projects
  for each row execute function pm.require_state_reason();
drop trigger if exists modules_state_reason on pm.modules;
create trigger modules_state_reason before update of state_id on pm.modules
  for each row execute function pm.require_state_reason();
drop trigger if exists work_items_state_reason on pm.work_items;
create trigger work_items_state_reason before update of state_id on pm.work_items
  for each row execute function pm.require_state_reason();

-- Cambia el estado y registra el motivo en una sola transacción. Devuelve el nuevo updated_at.
create or replace function pm.change_state(p_entity text, p_id uuid, p_state uuid,
                                           p_reason uuid default null, p_note text default null,
                                           p_expected timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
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
end $function$;
revoke all on function pm.change_state(text, uuid, uuid, uuid, text, timestamptz) from public, anon;
grant execute on function pm.change_state(text, uuid, uuid, uuid, text, timestamptz) to authenticated;
revoke all on function pm.require_state_reason() from public, anon, authenticated;
revoke all on function pm.state_needs_reason(pm.state_group, pm.state_group) from public, anon;
grant execute on function pm.state_needs_reason(pm.state_group, pm.state_group) to authenticated;
revoke all on function pm.lookup_is_other(uuid) from public, anon;
grant execute on function pm.lookup_is_other(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- E. Desistido y «proviene de»
-- ---------------------------------------------------------------------------
update pm.states set name = 'Desistido' where scope = 'project' and "group" = 'cancelled' and name = 'Cancelado';

alter table pm.projects add column if not exists predecessor_id uuid references pm.projects (id) on delete set null;
alter table pm.projects drop constraint if exists projects_predecessor_not_self;
alter table pm.projects add constraint projects_predecessor_not_self check (predecessor_id is distinct from id);
create index if not exists projects_predecessor_ix on pm.projects (predecessor_id);
