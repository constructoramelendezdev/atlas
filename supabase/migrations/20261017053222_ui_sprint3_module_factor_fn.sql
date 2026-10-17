create or replace function pm.module_factor(p_module uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(m.duration_factor, pm.duration_factor(m.project_id, null, m.module_type_id)) from pm.modules m where m.id = p_module
$$;
