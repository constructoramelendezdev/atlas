-- D15 · Ruta crítica y holgura.
--
-- Calcula, sin mover ninguna fecha, cuánto puede atrasarse cada ítem abierto antes de empujar
-- la entrega final del proyecto (la mayor fecha de fin de los ítems abiertos).
--
--   · Paso hacia atrás sobre los vínculos FS, SS, FF y SF (con su desfase en días hábiles).
--   · Holgura total = días hábiles entre el fin vigente y el fin más tardío que no mueve la entrega.
--   · Crítico = holgura ≤ 0. Una holgura negativa indica que las fechas actuales violan un vínculo.
--   · Se ignoran los ítems cerrados (con fin real, completados o cancelados) y los que no tienen fechas.
--
-- pm.critical_path(p_project) devuelve un proyecto; con null devuelve todos los que la persona puede leer.

create or replace function pm.critical_path(p_project uuid default null)
returns table (work_item_id uuid, project_id uuid, late_finish date, float_wd int, is_critical boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_proj uuid; v_cal uuid; v_end date; v_max int; v_lvl int;
begin
  if p_project is not null and auth.uid() is not null and not coalesce(pm.can_read_project(p_project), false) then
    raise exception 'No tienes permiso para ver este proyecto' using errcode = '42501';
  end if;

  create temp table if not exists _cp (
    id uuid primary key, dur int not null, ef date not null, lvl int not null default 0, lf date
  ) on commit drop;

  for v_proj in
    select p.id from pm.projects p
     where p.deleted_at is null and (p_project is null or p.id = p_project)
       and (auth.uid() is null or coalesce(pm.can_read_project(p.id), false))
  loop
    v_cal := pm.project_calendar(v_proj);
    truncate _cp;

    -- Ítems abiertos con fechas
    insert into _cp (id, dur, ef)
    select w.id,
           case when w.class = 'milestone' then 0 else pm.workdays_between(v_cal, w.start_date, w.target_date) + 1 end,
           w.target_date
      from pm.work_items w
      join pm.states s on s.id = w.state_id
     where w.project_id = v_proj and w.deleted_at is null and w.class <> 'epic'
       and w.start_date is not null and w.target_date is not null and w.actual_end is null
       and s."group" not in ('completed', 'cancelled');
    continue when not exists (select 1 from _cp);

    select max(ef) into v_end from _cp;

    -- Nivel de cada ítem: camino más largo desde los que no tienen predecesoras
    with recursive r as (
      select c.id, 0 lvl from _cp c
      union all
      select rel.to_id, r.lvl + 1
        from r
        join pm.work_item_relations rel on rel.from_id = r.id and rel.type in ('fs', 'ss', 'ff', 'sf')
        join _cp t on t.id = rel.to_id
       where r.lvl < 400
    ), m as (select id, max(lvl) lvl from r group by id)
    update _cp c set lvl = m.lvl from m where m.id = c.id;
    select max(lvl) into v_max from _cp;
    if v_max >= 400 then raise exception 'Dependencias circulares en el proyecto %', v_proj; end if;

    -- Paso hacia atrás: del último nivel al primero
    for v_lvl in reverse v_max..0 loop
      update _cp c set lf = least(v_end, coalesce(x.m, v_end))
        from (select p.id,
                     min(case rel.type
                           -- FS: el fin de la predecesora ≤ inicio más tardío de la sucesora − 1 − desfase
                           when 'fs' then pm.add_workdays(v_cal, s.ls, -(1 + coalesce(rel.lag_workdays, 0)))
                           -- FF: fin de la predecesora ≤ fin más tardío de la sucesora − desfase
                           when 'ff' then pm.add_workdays(v_cal, s.lf, -coalesce(rel.lag_workdays, 0))
                           -- SS: inicio de la predecesora ≤ inicio más tardío de la sucesora − desfase
                           when 'ss' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, s.ls, -coalesce(rel.lag_workdays, 0)), greatest(p.dur - 1, 0))
                           -- SF: inicio de la predecesora ≤ fin más tardío de la sucesora − desfase
                           when 'sf' then pm.add_workdays(v_cal, pm.add_workdays(v_cal, s.lf, -coalesce(rel.lag_workdays, 0)), greatest(p.dur - 1, 0))
                         end) m
                from _cp p
                join pm.work_item_relations rel on rel.from_id = p.id and rel.type in ('fs', 'ss', 'ff', 'sf')
                join (select t.id, t.lf,
                             case when t.dur = 0 then t.lf else pm.add_workdays(v_cal, t.lf, -(t.dur - 1)) end ls
                        from _cp t where t.lf is not null) s on s.id = rel.to_id
               where p.lvl = v_lvl
               group by p.id) x
       where c.lvl = v_lvl and x.id = c.id;
      -- sin sucesoras: pueden atrasarse hasta la entrega final
      update _cp set lf = v_end where lvl = v_lvl and lf is null;
    end loop;

    return query
    select c.id, v_proj, c.lf, pm.workdays_between(v_cal, c.ef, c.lf),
           pm.workdays_between(v_cal, c.ef, c.lf) <= 0
      from _cp c;
  end loop;
end $$;

revoke execute on function pm.critical_path(uuid) from public, anon;
grant execute on function pm.critical_path(uuid) to authenticated, service_role;
comment on function pm.critical_path(uuid) is
  'Holgura total y ruta crítica por ítem abierto (paso hacia atrás sobre FS/SS/FF/SF). Solo lectura.';
