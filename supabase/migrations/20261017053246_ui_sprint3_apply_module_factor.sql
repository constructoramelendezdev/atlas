-- Aplica el factor de la etapa (manual, o el del proyecto si p_factor es null) y reprograma.
create or replace function pm.apply_module_factor(p_module uuid, p_factor numeric default null)
returns int language plpgsql set search_path = '' as $$
declare v_m pm.modules; v_cal uuid; v_n int;
begin
  select * into v_m from pm.modules where id = p_module;
  if v_m.id is null then raise exception 'Etapa % no existe', p_module; end if;
  update pm.modules set duration_factor = p_factor where id = p_module;
  v_cal := pm.project_calendar(v_m.project_id);
  update pm.work_items w
     set duration_factor = f.f,
         duration_workdays = case when w.class = 'milestone' then 0 else greatest(1, ceil(w.standard_workdays * f.f))::int end,
         target_date = case when w.start_date is null then w.target_date
                            when w.class = 'milestone' then w.start_date
                            else pm.add_workdays(v_cal, w.start_date, greatest(1, ceil(w.standard_workdays * f.f))::int - 1) end
    from (select i.id, coalesce(p_factor, pm.duration_factor(v_m.project_id, i.template_item_id, v_m.module_type_id)) f
            from pm.work_items i where i.module_id = p_module and i.deleted_at is null) f
   where w.id = f.id and w.standard_workdays is not null and w.class <> 'epic' and w.actual_end is null;
  get diagnostics v_n = row_count;
  perform pm.reschedule(p_module, true);
  return v_n;
end $$;
