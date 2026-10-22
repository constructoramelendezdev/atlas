-- Una sola fecha de compromiso: «Fin original» (work_items.original_target)
-- para todos los ítems. La «planillada» de los entregables queda como espejo
-- del fin original y deja de editarse aparte. Cambiar el compromiso es una
-- acción explícita (pm.recommit_target) que exige motivo y queda registrada.

-- 1. Variación y atraso se miden contra el fin original -------------------------------------
create or replace view pm.v_item_schedule with (security_invoker = true) as
select w.id as work_item_id,
       coalesce(w.original_target, d.committed_due, w.target_date) as planned,
       case when w.start_date is not null and w.target_date is not null
            then pm.workdays_between(c.cal, w.start_date, w.target_date) + 1 end as duration_wd,
       case when w.actual_end is not null and coalesce(w.original_target, d.committed_due, w.target_date) is not null
            then pm.workdays_between(c.cal, coalesce(w.original_target, d.committed_due, w.target_date), w.actual_end) end as variance_wd,
       case when w.actual_end is null and coalesce(w.original_target, d.committed_due, w.target_date) < current_date
             and s."group" not in ('completed','cancelled')
            then pm.workdays_between(c.cal, coalesce(w.original_target, d.committed_due, w.target_date), current_date) end as late_wd
  from pm.work_items w
  join pm.states s on s.id = w.state_id
  left join pm.deliverable_details d on d.work_item_id = w.id
  cross join lateral (select pm.project_calendar(w.project_id) cal) c
 where w.deleted_at is null and w.class <> 'epic';
grant select on pm.v_item_schedule to authenticated;

-- 2. La planillada de los entregables sigue al fin original ----------------------------------
create or replace function pm.work_items_sync_committed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update pm.deliverable_details set committed_due = new.original_target
   where work_item_id = new.id and committed_due is distinct from new.original_target;
  return null;
end $$;
create or replace trigger work_items_sync_committed after update of original_target on pm.work_items
  for each row when (new.original_target is distinct from old.original_target)
  execute function pm.work_items_sync_committed();
revoke execute on function pm.work_items_sync_committed() from public, anon, authenticated;

-- La planillada solo cambia por importación o por un recompromiso explícito.
create or replace function pm.deliverables_protect_commitment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.committed_due is not null and new.committed_due is distinct from old.committed_due
     and pm.current_source() not in ('import', 'recommit')
     and not pm.is_ws_admin((select p.workspace_id from pm.work_items w join pm.projects p on p.id = w.project_id
                              where w.id = new.work_item_id)) then
    raise exception 'La fecha planillada original no se modifica; cambie la fecha vigente (target_date).'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- 3. Recomprometer el fin (nuevo acuerdo con el cliente o el proyecto) ------------------------
alter table pm.work_items add column if not exists recommits integer not null default 0;
comment on column pm.work_items.recommits is 'Veces que se cambió el fin original con pm.recommit_target.';

create or replace function pm.recommit_target(p_item uuid, p_date date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_w pm.work_items; v_me uuid := pm.current_person_id();
begin
  select * into v_w from pm.work_items where id = p_item and deleted_at is null;
  if v_w.id is null then raise exception 'Ítem % no existe', p_item; end if;
  -- como antes con la planillada: lo decide un administrador del espacio o del proyecto
  if auth.uid() is not null and not (pm.is_project_admin(v_w.project_id)
      or pm.is_ws_admin((select workspace_id from pm.projects where id = v_w.project_id))) then
    raise exception 'Solo un administrador del proyecto puede cambiar el fin comprometido' using errcode = '42501';
  end if;
  perform set_config('pm.source', 'recommit', true);
  if p_date is null then raise exception 'Falta la nueva fecha'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Escribe el motivo del nuevo compromiso'; end if;
  if p_date = v_w.original_target then return; end if;

  -- el fin vigente se alinea con el nuevo compromiso y el conteo de reprogramaciones vuelve a cero
  update pm.work_items set original_target = p_date, target_date = p_date where id = p_item;
  update pm.work_items set target_changes = 0, recommits = recommits + 1 where id = p_item;

  if v_me is not null then
    insert into pm.work_item_comments (work_item_id, author_id, body)
    values (p_item, v_me, format('Recomprometió el fin original: %s → %s. Motivo: %s',
      coalesce(to_char(v_w.original_target, 'DD/MM/YYYY'), 'sin fecha'), to_char(p_date, 'DD/MM/YYYY'), btrim(p_reason)));
  end if;
end $$;
revoke execute on function pm.recommit_target(uuid, date, text) from public, anon;
grant execute on function pm.recommit_target(uuid, date, text) to authenticated, service_role;

-- 4. Al convertir un ítem en Entregable, la planillada nace igual a su fin original.
create or replace function pm.set_item_type(p_item uuid, p_type uuid)
returns text language plpgsql set search_path = '' as $$
declare v_new pm.item_class; v_old pm.item_class; v_target date;
begin
  select class, coalesce(original_target, target_date) into v_old, v_target from pm.work_items where id = p_item;
  select class into v_new from pm.work_item_types where id = p_type;
  if v_new is null then raise exception 'Tipo % no existe', p_type; end if;
  if v_old = 'deliverable' and v_new <> 'deliverable' then delete from pm.deliverable_details where work_item_id = p_item; end if;
  if v_old = 'issue' and v_new <> 'issue' then delete from pm.issue_details where work_item_id = p_item; end if;
  update pm.work_items set type_id = p_type where id = p_item;
  if v_new = 'deliverable' and v_old <> 'deliverable' then
    insert into pm.deliverable_details (work_item_id, committed_due) values (p_item, v_target) on conflict do nothing;
  end if;
  if v_new = 'issue' and v_old <> 'issue' then
    insert into pm.issue_details (work_item_id) values (p_item) on conflict do nothing;
  end if;
  return v_new::text;
end $$;
