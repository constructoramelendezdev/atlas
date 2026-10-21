-- =============================================================================
-- 06 · Borrar el historial de actividad de las pruebas
-- Deja la página Actividad y el Historial de cada ítem en blanco para empezar
-- el piloto. Incluye también el registro de la importación inicial (v1 → v2).
-- No toca proyectos, etapas, ítems ni comentarios. IRREVERSIBLE.
-- =============================================================================
begin;
select count(*) as filas_a_borrar from pm.activity;
delete from pm.activity;
delete from pm.notifications;   -- avisos de prueba de la Bandeja (borra esta línea si quieres conservarlos)
select count(*) as filas_restantes from pm.activity;
commit;
