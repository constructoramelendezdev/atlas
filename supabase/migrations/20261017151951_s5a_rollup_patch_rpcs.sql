-- Sprint 5a: árbol coherente (roll-up de fechas para cualquier padre) y operaciones
-- de varias filas en una sola transacción con control de concurrencia (updated_at).
-- 1. Roll-up para cualquier padre (capítulo o tarea con subtareas) -------------------------
create or replace function pm.rollup_item(p_item uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_item is null then return; end if;
  update pm.work_items w
     set start_date = a.s, target_date = a.e,
         actual_start = coalesce(a.a_s, w.actual_start),
         actual_end = case when a.all_done then a.a_e else w.actual_end end
    from (select min(c.start_date) s, max(c.target_date) e, min(c.actual_start) a_s, max(c.actual_end) a_e,
                 bool_and(c.actual_end is not null) all_done, count(*) n
            from pm.work_items c where c.parent_id = p_item and c.deleted_at is null) a
   where w.id = p_item and a.n > 0
     and (w.start_date, w.target_date) is distinct from (a.s, a.e);
end $$;

create or replace function pm.rollup_module_dates(p_module uuid) returns void
language sql set search_path = '' as $$
  update pm.modules m set start_date = x.s, target_date = x.e
    from (select min(start_date) s, max(target_date) e from pm.work_items where module_id = p_module and deleted_at is null) x
   where m.id = p_module and x.s is not null and (m.start_date, m.target_date) is distinct from (x.s, x.e)
$$;

-- Al cambiar fechas, padre o etapa de un ítem, sus ancestros y su etapa se recalculan.
create or replace function pm.work_items_rollup_trg() returns trigger
language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() > 30 then return null; end if;
  if tg_op <> 'INSERT' then
    perform pm.rollup_item(old.parent_id);
    if old.module_id is not null then perform pm.rollup_module_dates(old.module_id); end if;
  end if;
  if tg_op <> 'DELETE' then
    if tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id then perform pm.rollup_item(new.parent_id); end if;
    if new.module_id is not null and (tg_op = 'INSERT' or new.module_id is distinct from old.module_id
        or (new.start_date, new.target_date) is distinct from (old.start_date, old.target_date)) then
      perform pm.rollup_module_dates(new.module_id);
    end if;
  end if;
  return null;
end $$;
create or replace trigger work_items_rollup
  after insert or delete or update of start_date, target_date, actual_start, actual_end, parent_id, module_id, deleted_at
  on pm.work_items for each row execute function pm.work_items_rollup_trg();

create or replace function pm.rollup_module(p_module uuid) returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  -- de abajo hacia arriba: primero los padres más profundos
  for r in
    with recursive tree as (
      select w.id, 0 depth from pm.work_items w where w.module_id = p_module and w.parent_id is null and w.deleted_at is null
      union all
      select c.id, tree.depth + 1 from pm.work_items c join tree on c.parent_id = tree.id where c.deleted_at is null
    )
    select t.id from tree t where exists (select 1 from pm.work_items c where c.parent_id = t.id and c.deleted_at is null)
     order by t.depth desc
  loop
    perform pm.rollup_item(r.id);
  end loop;
  update pm.modules m
     set start_date = x.s, target_date = x.e,
         actual_start = coalesce(x.a_s, m.actual_start),
         actual_end = case when x.all_done then x.a_e else m.actual_end end
    from (select min(start_date) s, max(target_date) e, min(actual_start) a_s, max(actual_end) a_e,
                 bool_and(actual_end is not null) all_done
            from pm.work_items where module_id = p_module and deleted_at is null) x
   where m.id = p_module and x.s is not null;
end $$;

-- coherencia inmediata de todos los árboles existentes
do $$ declare m uuid; begin
  for m in select id from pm.modules where deleted_at is null loop perform pm.rollup_module(m); end loop;
end $$;

-- 2. Operaciones de varias filas en una sola transacción, con control de concurrencia --------
-- p_patches: [{id, expected?, module_id?, parent_id?, sort_order?, state_id?, progress?, deleted?}]
create or replace function pm.patch_work_items(p_patches jsonb) returns int
language plpgsql set search_path = '' as $$
declare r jsonb; n int; total int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_patches, '[]')) loop
    update pm.work_items w set
      module_id  = case when r ? 'module_id'  then (r->>'module_id')::uuid else w.module_id end,
      parent_id  = case when r ? 'parent_id'  then (r->>'parent_id')::uuid else w.parent_id end,
      sort_order = case when r ? 'sort_order' then (r->>'sort_order')::numeric else w.sort_order end,
      state_id   = case when r ? 'state_id'   then (r->>'state_id')::uuid else w.state_id end,
      progress   = case when r ? 'progress'   then (r->>'progress')::numeric else w.progress end,
      deleted_at = case when r ? 'deleted' then (case when (r->>'deleted')::boolean then now() end) else w.deleted_at end
     where w.id = (r->>'id')::uuid
       and (not r ? 'expected' or date_trunc('milliseconds', w.updated_at) = date_trunc('milliseconds', (r->>'expected')::timestamptz));
    get diagnostics n = row_count;
    if n = 0 then
      raise exception using errcode = '40001', message = 'conflicto: otra persona modificó el ítem ' || (r->>'id') || ' o no tienes permiso';
    end if;
    total := total + n;
  end loop;
  return total;
end $$;

-- Eliminar (o restaurar) una etapa con todos sus ítems, de forma atómica.
create or replace function pm.delete_module(p_module uuid, p_restore boolean default false) returns int
language plpgsql set search_path = '' as $$
declare n int; v_at timestamptz;
begin
  if p_restore then
    select deleted_at into v_at from pm.modules where id = p_module;
    update pm.modules set deleted_at = null where id = p_module;
    update pm.work_items set deleted_at = null where module_id = p_module and deleted_at >= v_at - interval '5 seconds';
  else
    update pm.modules set deleted_at = now() where id = p_module and deleted_at is null;
    update pm.work_items set deleted_at = now() where module_id = p_module and deleted_at is null;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

