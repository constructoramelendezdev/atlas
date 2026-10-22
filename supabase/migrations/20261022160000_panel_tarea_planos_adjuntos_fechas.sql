-- Panel de tarea: planos en cualquier ítem, fin original vs vigente con conteo
-- de reprogramaciones, y adjuntos (archivos y enlaces).

-- Los rellenos iniciales no se registran en Actividad (no son cambios de nadie).
alter table pm.work_items disable trigger work_items_activity;

-- 1. Planos entregados / con cambios en cualquier tipo de ítem ------------------------------
alter table pm.work_items
  add column if not exists sheets_delivered integer check (sheets_delivered >= 0),
  add column if not exists sheets_changed integer check (sheets_changed >= 0);
comment on column pm.work_items.sheets_delivered is 'Planos entregados en este ítem.';
comment on column pm.work_items.sheets_changed is 'De los entregados, cuántos requirieron cambios.';
update pm.work_items w
   set sheets_delivered = d.sheets_delivered, sheets_changed = d.sheets_changed
  from pm.deliverable_details d
 where d.work_item_id = w.id and (d.sheets_delivered is not null or d.sheets_changed is not null)
   and w.sheets_delivered is null and w.sheets_changed is null;

-- 2. Fin original (fijo) y número de reprogramaciones del fin vigente ------------------------
alter table pm.work_items
  add column if not exists original_target date,
  add column if not exists target_changes integer not null default 0;
comment on column pm.work_items.original_target is 'Primera fecha de fin comprometida. No cambia al reprogramar.';
comment on column pm.work_items.target_changes is 'Veces que se movió la fecha vigente después de fijar el fin original.';

-- Valor inicial: la línea base más antigua del ítem; si no hay, la fecha planillada; si no, la vigente.
update pm.work_items w
   set original_target = coalesce(
         (select bi.target_date from pm.baseline_items bi join pm.baselines b on b.id = bi.baseline_id
           where bi.work_item_id = w.id and bi.target_date is not null order by b.created_at limit 1),
         (select d.committed_due from pm.deliverable_details d where d.work_item_id = w.id),
         w.target_date)
 where w.original_target is null;
update pm.work_items w set target_changes = 1
 where w.original_target is not null and w.target_date is distinct from w.original_target and w.target_changes = 0;

alter table pm.work_items enable trigger work_items_activity;

create or replace function pm.work_items_track_target() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.original_target is null and new.target_date is not null then
    new.original_target := new.target_date;
  elsif tg_op = 'UPDATE' and old.target_date is not null and new.target_date is distinct from old.target_date
        and new.original_target is not null then
    new.target_changes := coalesce(old.target_changes, 0) + 1;
  end if;
  return new;
end $$;
create or replace trigger work_items_track_target before insert or update of target_date on pm.work_items
  for each row execute function pm.work_items_track_target();

-- 3. Adjuntos ------------------------------------------------------------------------------------
-- La tabla ya existía (modelo v2) sin uso. Se agregan los enlaces (SharePoint, BIM 360…).
alter table pm.work_item_attachments
  add column if not exists kind text not null default 'file' check (kind in ('file', 'link')),
  add column if not exists url text;
alter table pm.work_item_attachments alter column storage_path drop not null;
alter table pm.work_item_attachments alter column uploaded_by set default pm.current_person_id();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'work_item_attachments_kind_target') then
    alter table pm.work_item_attachments add constraint work_item_attachments_kind_target
      check ((kind = 'file' and storage_path is not null) or (kind = 'link' and url is not null));
  end if;
end $$;
create index if not exists work_item_attachments_item_idx on pm.work_item_attachments (work_item_id, created_at);
grant select, insert, update, delete on pm.work_item_attachments to authenticated;

create or replace trigger work_item_attachments_activity after insert or delete on pm.work_item_attachments
  for each row execute function pm.log_activity('work_item', 'work_item_id');

-- Bucket privado: <proyecto>/<ítem>/<archivo>. Máximo 25 MB por archivo.
create or replace function pm.safe_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- Si el rol de migraciones no tiene permiso sobre storage, no se detiene la migración:
-- se avisa y el bucket o las políticas se crean desde el panel de Supabase (Storage).
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('adjuntos', 'adjuntos', false, 26214400)
  on conflict (id) do nothing;
exception when others then
  raise warning 'No se pudo crear el bucket adjuntos: %', sqlerrm;
end $$;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'adjuntos_read') then
    create policy adjuntos_read on storage.objects for select to authenticated
      using (bucket_id = 'adjuntos' and pm.can_read_project(pm.safe_uuid((storage.foldername(name))[1])));
    create policy adjuntos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'adjuntos' and pm.can_edit_project(pm.safe_uuid((storage.foldername(name))[1])));
    create policy adjuntos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'adjuntos' and (owner_id = auth.uid()::text or pm.is_project_admin(pm.safe_uuid((storage.foldername(name))[1]))));
  end if;
exception when others then
  raise warning 'No se pudieron crear las políticas de storage para adjuntos: %', sqlerrm;
end $$;
