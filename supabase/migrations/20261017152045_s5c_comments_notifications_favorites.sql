-- 5. Comentarios en actividad + notificaciones (Bandeja) -------------------------------------
create or replace trigger work_item_comments_activity after insert or update or delete on pm.work_item_comments
  for each row execute function pm.log_activity('work_item', 'work_item_id');

create table if not exists pm.notifications (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references pm.workspaces (id) on delete cascade,
  recipient_id  uuid not null references pm.people (id) on delete cascade,
  kind          text not null check (kind in ('assign','support','comment','mention','status')),
  work_item_id  uuid references pm.work_items (id) on delete cascade,
  project_id    uuid references pm.projects (id) on delete cascade,
  actor_id      uuid references pm.people (id) on delete set null,
  comment_id    uuid references pm.work_item_comments (id) on delete cascade,
  title         text,
  snippet       text,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists notifications_recipient_idx on pm.notifications (recipient_id, created_at desc);
alter table pm.notifications enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'pm' and tablename = 'notifications' and policyname = 'notifications_own_read') then
    create policy notifications_own_read on pm.notifications for select to authenticated using (recipient_id = pm.current_person_id());
    create policy notifications_own_update on pm.notifications for update to authenticated
      using (recipient_id = pm.current_person_id()) with check (recipient_id = pm.current_person_id());
  end if;
end $$;
grant select, update on pm.notifications to authenticated;

create or replace function pm.notify(p_recipients uuid[], p_kind text, p_item uuid, p_title text, p_snippet text, p_comment uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := pm.current_person_id(); v_proj uuid; v_ws uuid;
begin
  if pg_trigger_depth() = 0 then raise exception 'pm.notify solo se usa desde disparadores'; end if;
  select w.project_id, p.workspace_id into v_proj, v_ws from pm.work_items w join pm.projects p on p.id = w.project_id where w.id = p_item;
  if v_ws is null then return; end if;
  insert into pm.notifications (workspace_id, recipient_id, kind, work_item_id, project_id, actor_id, comment_id, title, snippet)
  select v_ws, r, p_kind, p_item, v_proj, v_actor, p_comment, p_title, left(p_snippet, 280)
    from (select distinct unnest(p_recipients) r) x
   where r is not null and r is distinct from v_actor;
end $$;

create or replace function pm.notify_assignee_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('pm.source', true) in ('import', 'purge') then return null; end if;
  perform pm.notify(array[new.person_id], case when new.kind = 'support' then 'support' else 'assign' end, new.work_item_id,
    (select name from pm.work_items where id = new.work_item_id),
    case when new.kind = 'support' then 'te agregó como apoyo' else 'te asignó como responsable' end);
  return null;
end $$;
create or replace trigger work_item_assignees_notify after insert on pm.work_item_assignees for each row execute function pm.notify_assignee_trg();

create or replace function pm.notify_comment_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_mentions uuid[]; v_watchers uuid[];
begin
  select coalesce(array_agg(distinct m[1]::uuid), '{}') into v_mentions
    from regexp_matches(new.body, '\(person:([0-9a-fA-F-]{36})\)', 'g') m;
  select coalesce(array_agg(distinct x), '{}') into v_watchers from (
    select person_id x from pm.work_item_assignees where work_item_id = new.work_item_id
    union select person_id from pm.work_item_subscribers where work_item_id = new.work_item_id
    union select author_id from pm.work_item_comments where work_item_id = new.work_item_id and deleted_at is null
  ) s where x is not null and not (x = any (v_mentions));
  perform pm.notify(v_mentions, 'mention', new.work_item_id, (select name from pm.work_items where id = new.work_item_id), new.body, new.id);
  perform pm.notify(v_watchers, 'comment', new.work_item_id, (select name from pm.work_items where id = new.work_item_id), new.body, new.id);
  return null;
end $$;
create or replace trigger work_item_comments_notify after insert on pm.work_item_comments for each row execute function pm.notify_comment_trg();

create or replace function pm.notify_status_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('pm.source', true) in ('import', 'purge') or new.deleted_at is not null then return null; end if;
  perform pm.notify(array(select person_id from pm.work_item_assignees where work_item_id = new.id), 'status', new.id, new.name,
    'cambió el estado a «' || (select name from pm.states where id = new.state_id) || '»');
  return null;
end $$;
create or replace trigger work_items_notify_status after update of state_id on pm.work_items
  for each row when (old.state_id is distinct from new.state_id) execute function pm.notify_status_trg();

-- 6. Favoritos ------------------------------------------------------------------------------------
create table if not exists pm.favorites (
  person_id   uuid not null references pm.people (id) on delete cascade,
  entity      text not null check (entity in ('project','work_item','dashboard')),
  entity_id   uuid not null,
  created_at  timestamptz not null default now(),
  primary key (person_id, entity, entity_id)
);
alter table pm.favorites enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'pm' and tablename = 'favorites' and policyname = 'favorites_own') then
    create policy favorites_own on pm.favorites for all to authenticated
      using (person_id = pm.current_person_id()) with check (person_id = pm.current_person_id());
  end if;
end $$;
grant select, insert, delete on pm.favorites to authenticated;

-- 7. Calibración de factores (datos reales vs planeados por nivel) -----------------------------
create or replace view pm.v_factor_calibration with (security_invoker = true) as
with s as (
  select p.workspace_id, p.complexity_level, p.segment_id,
         pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, w.actual_end)::numeric act,
         pm.workdays_between(pm.project_calendar(w.project_id), w.start_date, coalesce(d.committed_due, w.target_date))::numeric plan
    from pm.work_items w
    join pm.projects p on p.id = w.project_id and p.deleted_at is null
    left join pm.deliverable_details d on d.work_item_id = w.id
   where w.deleted_at is null and w.class not in ('epic','milestone')
     and w.start_date is not null and w.actual_end is not null and coalesce(d.committed_due, w.target_date) is not null
), r as (select *, act / nullif(plan, 0) ratio from s where plan > 0)
select f.id as factor_id, f.workspace_id, f.dimension, f.complexity_level, f.segment_id, f.factor, f.is_calibrated,
       count(r.ratio) as samples,
       round((percentile_cont(0.5) within group (order by r.ratio))::numeric, 2) as median_ratio,
       case when count(r.ratio) >= 8 then round((percentile_cont(0.5) within group (order by r.ratio))::numeric, 2) end as suggested
  from pm.duration_factors f
  left join r on r.workspace_id = f.workspace_id
             and ((f.dimension = 'complexity' and r.complexity_level = f.complexity_level)
               or (f.dimension = 'segment' and r.segment_id = f.segment_id))
 where f.module_type_id is null and f.template_item_id is null
 group by f.id;
grant select on pm.v_factor_calibration to authenticated;

-- 8. Versión en la configuración de widgets y vistas (los migradores viven en la app) -------------
update pm.dashboard_widgets set config = config || '{"v":1}'::jsonb where type = 'query' and not (config ? 'v');
update pm.views set display = display || '{"v":1}'::jsonb where not (display ? 'v');

-- 9. Tableros: plantilla de proyecto = scope 'project' sin project_id; propio = cualquier fila con project_id
comment on column pm.dashboards.project_id is 'Tablero propio de un proyecto (copia personalizada). La plantilla común es scope=project sin project_id.';
