-- El líder del proyecto también puede editar el tablero propio de su proyecto.
create or replace function pm.can_edit_dashboard(p_dashboard uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from pm.dashboards d
                  left join pm.projects p on p.id = d.project_id
                  where d.id = p_dashboard
                    and (pm.is_ws_admin(d.workspace_id)
                         or (d.owner_id = pm.current_person_id() and pm.is_ws_staff(d.workspace_id))
                         or (p.lead_id is not null and p.lead_id = pm.current_person_id())))
$$;
