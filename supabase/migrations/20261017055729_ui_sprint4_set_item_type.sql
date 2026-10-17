-- Cambia el tipo de un ítem (Tarea, Entregable, Hito, Incidencia, Capítulo).
-- Entregable e Incidencia llevan una fila de detalle atada a la clase: se crea
-- al entrar y se quita al salir (si no, la llave foránea impide el cambio).
create or replace function pm.set_item_type(p_item uuid, p_type uuid)
returns text language plpgsql set search_path = '' as $$
declare v_new pm.item_class; v_old pm.item_class; v_target date;
begin
  select class, target_date into v_old, v_target from pm.work_items where id = p_item;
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
