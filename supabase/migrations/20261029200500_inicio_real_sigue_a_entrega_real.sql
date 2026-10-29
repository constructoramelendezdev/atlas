-- Al marcar un ítem como Entregado, work_items_state_sync llena actual_start con la
-- fecha de hoy si estaba vacío. Si después se corrige la entrega real a una fecha
-- anterior (lo normal al registrar algo entregado días atrás), work_items_check2
-- (actual_end >= actual_start) rechazaba el cambio, y el inicio real no se puede
-- editar en la app.
-- Ahora, cuando cambia la entrega real y queda antes del inicio real (sin que el
-- inicio real se haya tocado en la misma operación), el inicio real se ajusta al
-- inicio planeado si cabe, o a la misma entrega real.
create or replace function pm.work_items_actual_order()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.actual_end is not null and new.actual_start is not null
     and new.actual_end < new.actual_start
     and (tg_op = 'INSERT' or new.actual_start is not distinct from old.actual_start) then
    new.actual_start := case when new.start_date is not null and new.start_date <= new.actual_end
                             then new.start_date else new.actual_end end;
  end if;
  return new;
end $function$;

-- "d_" para que corra después de a_fill, b_defaults y c_state_sync (los BEFORE corren en orden alfabético)
drop trigger if exists work_items_d_actual_order on pm.work_items;
create trigger work_items_d_actual_order
  before insert or update on pm.work_items
  for each row execute function pm.work_items_actual_order();
