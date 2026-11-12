-- Aplicada en producción el 2026-11-12 desde Claude (MCP de Supabase); este archivo la deja en el repo
-- para que `supabase db push` no la vea como migración remota desconocida.
--
-- 1) Los proyectos eliminados (deleted_at) ya no bloquean su identificador.
-- 2) Estados de ítems consolidados de 15 a 5:
--    Pendiente ← Programado, Abierta · En proceso ← En curso · En espera
--    Entregado ← Entregada, Cumplida, Aprobado · Cancelado ← Cancelada, No aplica, No procede
--    Se eliminan Triage y Backlog (sin ítems).

-- 1) Identificador único solo entre proyectos no eliminados
alter table pm.projects drop constraint if exists projects_workspace_id_identifier_key;
create unique index if not exists projects_workspace_identifier_live_key
  on pm.projects (workspace_id, identifier) where deleted_at is null;

-- 2) Estados de ítems
update pm.states set name = 'Cancelado'
where scope = 'work_item' and name = 'Cancelada'
  and not exists (select 1 from pm.states x where x.scope = 'work_item' and x.name = 'Cancelado');

create temp table _state_map on commit drop as
select s.id as src_id, d.id as dst_id
from (values
  ('Programado','Pendiente'),('Abierta','Pendiente'),
  ('En curso','En proceso'),
  ('Entregada','Entregado'),('Cumplida','Entregado'),('Aprobado','Entregado'),
  ('Cancelada','Cancelado'),('No aplica','Cancelado'),('No procede','Cancelado')
) m(src, dst)
join pm.states s on s.scope = 'work_item' and s.name = m.src
join pm.states d on d.scope = 'work_item' and d.name = m.dst and d.workspace_id = s.workspace_id;

update pm.work_items w   set state_id      = m.dst_id from _state_map m where w.state_id      = m.src_id;
update pm.state_changes c set from_state_id = m.dst_id from _state_map m where c.from_state_id = m.src_id;
update pm.state_changes c set to_state_id   = m.dst_id from _state_map m where c.to_state_id   = m.src_id;

delete from pm.states
where scope = 'work_item'
  and name in ('Programado','Abierta','En curso','Entregada','Cumplida','Aprobado',
               'No aplica','No procede','Cancelada','Triage','Backlog');

update pm.states set sequence = case name
  when 'Pendiente' then 0 when 'En proceso' then 1 when 'En espera' then 2
  when 'Entregado' then 3 when 'Cancelado' then 4 end
where scope = 'work_item';
