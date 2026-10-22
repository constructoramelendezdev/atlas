-- =============================================================================
-- 07 · Quitar los restos de ATLAS v1 que siguen en la base nueva
--  - Las 3 «Línea base 1 — migrada de ATLAS v1» (SINARA y otros dos proyectos):
--    hacen que la pestaña Versiones compare contra fechas de la v1.
--  - Los ítems, etapas y proyectos ELIMINADOS (papelera), incluidos los 40 de
--    SINARA marcados «quitado». La purga automática solo borra lo que lleva más
--    de 90 días en la papelera; esto la adelanta.
-- No toca nada que esté vigente: un ítem eliminado que todavía tenga subtareas
-- vigentes se conserva. IRREVERSIBLE. Todo en una transacción.
-- =============================================================================
begin;
select set_config('pm.source', 'purge', true);

select (select count(*) from pm.baselines where name ilike '%migrada de ATLAS v1%') as lineas_base_v1,
       (select count(*) from pm.work_items where deleted_at is not null) as items_en_papelera,
       (select count(*) from pm.modules where deleted_at is not null) as etapas_en_papelera,
       (select count(*) from pm.projects where deleted_at is not null) as proyectos_en_papelera;

-- 1. Líneas base migradas de la v1 (sus filas de detalle se borran en cascada)
delete from pm.baselines where name ilike '%migrada de ATLAS v1%';

-- 2. Proyectos eliminados (con sus etapas e ítems)
delete from pm.projects where deleted_at is not null;

-- 3. Ítems eliminados que no tengan nada vigente debajo
with recursive con_vivos as (
  select parent_id as id from pm.work_items where deleted_at is null and parent_id is not null
  union
  select w.parent_id from pm.work_items w join con_vivos c on c.id = w.id where w.parent_id is not null
)
delete from pm.work_items w
 where w.deleted_at is not null and w.id not in (select id from con_vivos where id is not null);

-- 4. Etapas eliminadas que ya no tienen ítems
delete from pm.modules m
 where m.deleted_at is not null and not exists (select 1 from pm.work_items w where w.module_id = m.id);

-- Verificación: debe quedar 0 en las tres primeras columnas
select (select count(*) from pm.baselines where name ilike '%migrada de ATLAS v1%') as lineas_base_v1,
       (select count(*) from pm.work_items where deleted_at is not null) as items_en_papelera,
       (select count(*) from pm.projects where deleted_at is not null) as proyectos_en_papelera,
       (select count(*) from pm.modules where deleted_at is not null) as etapas_en_papelera;
commit;
