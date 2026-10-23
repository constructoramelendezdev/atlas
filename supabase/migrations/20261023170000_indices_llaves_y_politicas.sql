-- Fase 3 de la deuda técnica (base de datos): D16, D17 (parcial) y D18.

-- D16 · Índice para cada llave foránea que no tiene uno que la cubra -----------------------------
-- Borrar o actualizar una fila padre recorre toda la tabla hija si falta el índice; hoy son
-- 20 MB y no se nota, pero crece con los ítems. Se crean solo los que faltan (idempotente).
do $$
declare
  r record;
  v_name text;
begin
  for r in
    select c.oid as con_oid, c.conname, c.conrelid, c.conkey,
           c.conrelid::regclass::text as tbl,
           (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols
      from pg_constraint c
      join pg_namespace n on n.oid = c.connamespace
     where c.contype = 'f' and n.nspname = 'pm'
       and not exists (            -- ya cubierta: algún índice empieza por las mismas columnas
         select 1 from pg_index i
          where i.indrelid = c.conrelid and i.indisvalid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey)
  loop
    v_name := left(replace(r.conname, '_fkey', ''), 52) || '_' || left(md5(r.conname), 6) || '_ix';
    execute format('create index if not exists %I on %s (%s)', v_name, r.tbl, r.cols);
  end loop;
end $$;

-- D17 · people: la sesión se evalúa una vez por consulta, no por fila -----------------------------
drop policy if exists people_read on pm.people;
create policy people_read on pm.people for select to authenticated
  using (
    exists (select 1 from pm.workspace_members m
             where m.person_id = people.id and pm.is_ws_member(m.workspace_id))
    or auth_id = (select auth.uid())
  );

drop policy if exists people_self on pm.people;
create policy people_self on pm.people for update to authenticated
  using (auth_id = (select auth.uid()))
  with check (auth_id = (select auth.uid()));

-- D18 · import_map: registro del importador (idempotencia por fuente y clave) ---------------------
-- No la usa la app. Sin políticas, nadie con rol de la API la lee: se vuelve explícito.
comment on table pm.import_map is
  'Registro del importador: qué clave de la fuente ya se convirtió en qué entidad. No la usa la app; sin acceso desde la API.';
drop policy if exists import_map_sin_acceso on pm.import_map;
create policy import_map_sin_acceso on pm.import_map for all to anon, authenticated
  using (false) with check (false);
