-- =============================================================================
-- 03 · Tableros de proyecto (punto 2.7)
-- Hoy hay dos clases de tablero de proyecto: la PLANTILLA (scope='project',
-- sin proyecto) y los PROPIOS de cada proyecto (con project_id pero marcados
-- como 'workspace'). Esto los deja coherentes: todo tablero con proyecto
-- pasa a scope='project'. Hay que quitar primero el índice que solo permitía
-- un tablero 'project' por espacio de trabajo.
-- =============================================================================
begin;
drop index if exists pm.dashboards_project_home_uq;
-- una sola plantilla (sin proyecto) por espacio de trabajo
create unique index if not exists dashboards_project_template_uq on pm.dashboards (workspace_id)
  where scope = 'project' and project_id is null;
update pm.dashboards set scope = 'project' where project_id is not null and scope <> 'project';
select scope, project_id is not null as propio, count(*) from pm.dashboards group by 1, 2 order by 1, 2;
commit;
