-- Programación por orden topológico: cada ítem se calcula una vez, después de sus predecesoras.
-- p_reset = true recalcula aunque la fecha actual ya sea posterior.
create or replace function pm.reschedule(p_module uuid, p_reset boolean default false)
returns int language plpgsql set search_path = '' as $$
declare
  v_cal uuid; v_lv jsonb; v_max int; v_lvl int; v_ids uuid[]; v_moved int; v_total int := 0;
begin
  select pm.project_calendar(m.project_id) into v_cal from pm.modules m where m.id = p_module;
  with recursive r as (
    select w.id, 0 lvl from pm.work_items w where w.module_id = p_module and w.deleted_at is null and w.class <> 'epic'
    union all
    select rel.to_id, r.lvl + 1 from r
      join pm.work_item_relations rel on rel.from_id = r.id and rel.type in ('fs','ss','ff')
      join pm.work_items t on t.id = rel.to_id and t.module_id = p_module and t.deleted_at is null and t.class <> 'epic'
     where r.lvl < 400
  ), m as (select id, max(lvl) lvl from r group by id)
  select coalesce(jsonb_object_agg(id, lvl), '{}'), coalesce(max(lvl), 0) into v_lv, v_max from m;
  if v_max >= 400 then raise exception 'Dependencias circulares en la etapa %', p_module; end if;
  for v_lvl in 1..v_max loop
    select array_agg(key::uuid) into v_ids from jsonb_each_text(v_lv) where value::int = v_lvl;
    with req as (
      select r.to_id id,
             max(case r.type
                   when 'fs' then pm.add_workdays(v_cal, p.target_date, 1 + r.lag_workdays)
                   when 'ss' then pm.add_workdays(v_cal, p.start_date, r.lag_workdays)
                   when 'ff' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, p.target_date, r.lag_workdays),
                                                  -greatest(coalesce(s.duration_workdays, 1) - 1, 0))
                 end) earliest
        from pm.work_item_relations r
        join pm.work_items p on p.id = r.from_id
        join pm.work_items s on s.id = r.to_id
       where r.to_id = any (v_ids) and r.type in ('fs','ss','ff') and p.target_date is not null and p.deleted_at is null
       group by r.to_id
    )
    update pm.work_items w
       set start_date = req.earliest,
           target_date = case when coalesce(w.duration_workdays, 0) = 0 then req.earliest
                              else pm.add_workdays(v_cal, req.earliest, w.duration_workdays - 1) end
      from req
     where w.id = req.id and req.earliest is not null
       and (p_reset or w.start_date is null or req.earliest > w.start_date);
    get diagnostics v_moved = row_count;
    v_total := v_total + v_moved;
  end loop;
  perform pm.rollup_module(p_module);
  return v_total;
end $$;

create or replace function pm.schedule_module(p_module uuid)
returns int language sql set search_path = '' as $$ select pm.reschedule(p_module, false) $$;
