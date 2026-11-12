-- El estado de ítems «En proceso» pasa a llamarse «En curso», igual que la etiqueta del grupo
-- en el Gantt, los tableros y las vistas agrupadas (un solo nombre para lo mismo).
update pm.states s set name = 'En curso'
where s.scope = 'work_item' and s.name = 'En proceso'
  and not exists (select 1 from pm.states x
                  where x.workspace_id = s.workspace_id and x.scope = 'work_item' and x.name = 'En curso');
