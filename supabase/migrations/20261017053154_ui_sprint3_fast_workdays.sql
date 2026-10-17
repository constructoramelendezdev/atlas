-- Días hábiles en una sola consulta (antes: un ciclo con dos consultas por día; causaba statement timeout al instanciar plantillas).
create or replace function pm.add_workdays(p_calendar uuid, p_day date, p_n integer)
returns date language sql stable set search_path = '' as $$
  with c as (select coalesce((select workdays from pm.calendars where id = p_calendar), '{1,2,3,4,5}'::smallint[]) wd),
  s as (select coalesce(p_n, 0) n, case when coalesce(p_n, 0) < 0 then -1 else 1 end dir)
  select g.d::date
    from s, c, generate_series(p_day, p_day + s.dir * (abs(s.n) * 2 + 60), s.dir * interval '1 day') with ordinality g(d, i)
   where coalesce((select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = g.d::date),
                  extract(isodow from g.d)::smallint = any (c.wd))
   order by g.i
  offset (select abs(n) from s) limit 1
$$;

create or replace function pm.workdays_between(p_calendar uuid, p_from date, p_to date)
returns integer language sql stable set search_path = '' as $$
  with c as (select coalesce((select workdays from pm.calendars where id = p_calendar), '{1,2,3,4,5}'::smallint[]) wd),
  r as (select least(p_from, p_to) a, greatest(p_from, p_to) b)
  select case when p_from is null or p_to is null then null else
    (case when p_to >= p_from then 1 else -1 end) * (
      select count(*)::int from r, c, generate_series(r.a, r.b - 1, interval '1 day') g(d)
       where coalesce((select e.is_workday from pm.calendar_exceptions e where e.calendar_id = p_calendar and e.day = g.d::date),
                      extract(isodow from g.d)::smallint = any (c.wd)))
  end
$$;
