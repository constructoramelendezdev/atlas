-- Importar el cronograma de un proyecto (PDF o XML de Project) directamente en una
-- etapa del proyecto, sin pasar por las plantillas.
--
-- La app lee el archivo en el navegador (solo filas del responsable de diseño, p. ej.
-- GDIS), la persona revisa qué filas entran y quién es responsable, y esta función
-- crea los ítems en una sola transacción:
--   * conserva las fechas del cronograma (no las reprograma);
--   * los nodos con hijos se crean como capítulos; los de duración 0 como hitos;
--   * duración en días hábiles según el calendario del proyecto;
--   * predecesoras entre filas importadas (FS/SS/FF/SF con desfase);
--   * responsable por fila (por defecto el que elija la persona, normalmente el
--     líder del proyecto).
-- Las fechas quedan como fechas de trabajo; se publican después con «Publicar fechas».
--
-- p_items: [{ key, parent_key, class ('epic'|'task'|'milestone'), name, start, end,
--             owner (uuid|null), deps: [{ key, type ('fs'|'ss'|'ff'|'sf'), lag }] }]
--          en orden de aparición (los padres antes que los hijos).

create or replace function pm.import_schedule(p_project uuid, p_module uuid, p_items jsonb,
                                              p_owner uuid default null, p_source text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_cal uuid := pm.project_calendar(p_project);
  v_base numeric;
  v_n int;
  r jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_id uuid; v_parent uuid; v_cls pm.item_class; v_s date; v_e date; v_dur int; v_owner uuid;
  v_i int := 0;
begin
  perform pm.assert_can_edit(p_project);
  if not exists (select 1 from pm.modules where id = p_module and project_id = p_project and deleted_at is null) then
    raise exception 'La etapa elegida no es de este proyecto';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay filas para importar';
  end if;
  if jsonb_array_length(p_items) > 1000 then
    raise exception 'Demasiadas filas (máximo 1.000)';
  end if;
  if p_owner is not null and not exists (select 1 from pm.people where id = p_owner) then
    raise exception 'Responsable no válido';
  end if;

  -- los ítems importados van después de los que ya tenga la etapa
  select coalesce(max(sort_order), 0) into v_base from pm.work_items where module_id = p_module and deleted_at is null;

  for r in select * from jsonb_array_elements(p_items) loop
    v_i := v_i + 1;
    if coalesce(btrim(r->>'name'), '') = '' then raise exception 'Fila % sin nombre', v_i; end if;
    if r->>'key' is null or v_ids ? (r->>'key') then raise exception 'Fila % con clave vacía o repetida', v_i; end if;

    v_cls := coalesce(nullif(r->>'class', ''), 'task')::pm.item_class;
    if v_cls not in ('epic', 'task', 'milestone') then raise exception 'Tipo % no admitido en la importación', v_cls; end if;

    v_parent := null;
    if r->>'parent_key' is not null then
      if not v_ids ? (r->>'parent_key') then raise exception 'La fila «%» aparece antes que su capítulo', r->>'name'; end if;
      v_parent := (v_ids->>(r->>'parent_key'))::uuid;
    end if;

    v_s := nullif(r->>'start', '')::date;
    v_e := nullif(r->>'end', '')::date;
    if v_s is null then v_s := v_e; end if;
    if v_e is null then v_e := v_s; end if;
    if v_e < v_s then v_e := v_s; end if;
    if v_cls = 'milestone' then v_s := v_e; end if;
    v_dur := case when v_cls = 'milestone' then 0
                  when v_cls = 'epic' or v_s is null then null
                  else greatest(1, pm.workdays_between(v_cal, v_s, v_e) + 1) end;

    insert into pm.work_items (project_id, module_id, parent_id, class, name, start_date, target_date,
                               duration_workdays, sort_order, created_by)
    values (p_project, p_module, v_parent, v_cls, btrim(r->>'name'), v_s, v_e,
            v_dur, v_base + v_i, pm.current_person_id())
    returning id into v_id;
    v_ids := v_ids || jsonb_build_object(r->>'key', v_id);

    v_owner := coalesce(nullif(r->>'owner', '')::uuid, p_owner);
    if v_cls <> 'epic' and v_owner is not null then
      insert into pm.work_item_assignees (work_item_id, person_id, kind) values (v_id, v_owner, 'owner')
      on conflict do nothing;
    end if;
  end loop;

  -- predecesoras (solo entre filas importadas; las de otras áreas ya vienen filtradas)
  insert into pm.work_item_relations (from_id, to_id, type, lag_workdays)
  select (v_ids->>(d->>'key'))::uuid, (v_ids->>(it->>'key'))::uuid,
         lower(coalesce(d->>'type', 'fs'))::pm.relation_type, coalesce((d->>'lag')::int, 0)
    from jsonb_array_elements(p_items) it
    cross join lateral jsonb_array_elements(coalesce(it->'deps', '[]')) d
   where v_ids ? (d->>'key') and d->>'key' <> it->>'key'
     and lower(coalesce(d->>'type', 'fs')) in ('fs', 'ss', 'ff', 'sf')
  on conflict do nothing;

  -- capítulos y etapa abarcan las fechas importadas; no se reprograma nada
  perform pm.rollup_module(p_module);

  -- cada ítem creado ya queda en pm.activity por el trigger de work_items
  select count(*) into v_n from jsonb_object_keys(v_ids);
  return v_n;
end $$;

revoke all on function pm.import_schedule(uuid, uuid, jsonb, uuid, text) from public, anon;
grant execute on function pm.import_schedule(uuid, uuid, jsonb, uuid, text) to authenticated;
