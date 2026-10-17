-- =============================================================================
-- 05 · Quitar ruido (punto 2.10)
--  - roles.overhead_pct: la tabla de overhead se eliminó de la app.
--  - settings.load_bands: ningún cálculo lo usa (la capacidad marca >100 %).
--  - tipo de etapa «Salida a ventas (fusionada)»: ya no tiene etapas, plantillas ni factores.
-- =============================================================================
begin;
alter table pm.roles drop column if exists overhead_pct;
delete from pm.settings where key = 'load_bands';
delete from pm.module_types t
 where t.archived_at is not null
   and not exists (select 1 from pm.modules m where m.module_type_id = t.id)
   and not exists (select 1 from pm.templates x where x.module_type_id = t.id)
   and not exists (select 1 from pm.duration_factors f where f.module_type_id = t.id);
select key from pm.settings;
commit;
