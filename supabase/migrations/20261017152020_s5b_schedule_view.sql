-- 4. Fechas y variación calculadas en la base (única fuente de días hábiles) ----------------
create or replace view pm.v_item_schedule with (security_invoker = true) as
select w.id as work_item_id,
       coalesce(d.committed_due, w.target_date) as planned,
       case when w.start_date is not null and w.target_date is not null
            then pm.workdays_between(c.cal, w.start_date, w.target_date) + 1 end as duration_wd,
       case when w.actual_end is not null and coalesce(d.committed_due, w.target_date) is not null
            then pm.workdays_between(c.cal, coalesce(d.committed_due, w.target_date), w.actual_end) end as variance_wd,
       case when w.actual_end is null and coalesce(d.committed_due, w.target_date) < current_date
             and s."group" not in ('completed','cancelled')
            then pm.workdays_between(c.cal, coalesce(d.committed_due, w.target_date), current_date) end as late_wd
  from pm.work_items w
  join pm.states s on s.id = w.state_id
  left join pm.deliverable_details d on d.work_item_id = w.id
  cross join lateral (select pm.project_calendar(w.project_id) cal) c
 where w.deleted_at is null and w.class <> 'epic';
grant select on pm.v_item_schedule to authenticated;

-- Días hábiles por lotes (importaciones): [{a, b}] → [n]
create or replace function pm.workdays_many(p_pairs jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(pm.workdays_between((select id from pm.calendars where is_default limit 1),
                                                (x->>'a')::date, (x->>'b')::date) order by o), '[]')
    from jsonb_array_elements(coalesce(p_pairs, '[]')) with ordinality t(x, o)
$$;

