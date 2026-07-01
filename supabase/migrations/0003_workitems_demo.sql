-- ===========================================================================
-- Atlas 0003 — work_items tree, assignments, settings + DEMO mode
-- Run this in the Supabase SQL editor (ATLAS PMO project).
-- ===========================================================================

-- 1) Recursive work-item tree (phase → subphase → task → subtask) -----------
create table if not exists public.work_items (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid references public.projects(id) on delete cascade,
  parent_id    uuid references public.work_items(id) on delete cascade,
  level        text not null default 'task',   -- phase | subphase | task | subtask
  title        text not null,
  start_date   date,
  end_date     date,
  progress     int not null default 0,
  is_milestone boolean not null default false,
  assignee_id  uuid references public.staff(id) on delete set null,
  responsible  text,                           -- source code, e.g. 'GDIS'
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists work_items_project_idx on public.work_items(project_id);
create index if not exists work_items_parent_idx  on public.work_items(parent_id);

-- 2) Real project ↔ staff assignments with weekly hours ---------------------
create table if not exists public.assignments (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid references public.projects(id) on delete cascade,
  staff_id      uuid references public.staff(id) on delete cascade,
  work_item_id  uuid references public.work_items(id) on delete cascade,  -- null = whole project
  role_on_project text,
  hours_per_week numeric not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists assignments_project_idx on public.assignments(project_id);
create index if not exists assignments_staff_idx   on public.assignments(staff_id);

-- 3) Global settings --------------------------------------------------------
create table if not exists public.settings (
  key   text primary key,
  value jsonb not null
);
insert into public.settings(key, value) values
  ('billable_hours_per_week', '42'::jsonb)
on conflict (key) do nothing;

-- 4) DEMO MODE: no auth. Open Row Level Security to the anon role. ----------
--    ⚠️  DEMO ONLY — re-lock with Supabase Auth + role policies before launch.
do $$
declare t text;
begin
  foreach t in array array[
    'staff','projects','phases','milestones','deliverables','allocations',
    'workflow_phases','phase_templates','work_items','assignments','settings'
  ]
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "read_authenticated" on public.%I;', t);
    execute format('drop policy if exists "write_admin" on public.%I;', t);
    execute format('drop policy if exists "write_editor" on public.%I;', t);
    execute format('drop policy if exists "update_self" on public.%I;', t);
    execute format('drop policy if exists "demo_all" on public.%I;', t);
    execute format($p$create policy "demo_all" on public.%I
      for all to anon, authenticated using (true) with check (true);$p$, t);
  end loop;
end $$;

-- 5) Wipe the mock/demo data — start empty. ---------------------------------
truncate table
  public.assignments, public.work_items, public.allocations,
  public.deliverables, public.milestones, public.phases,
  public.projects, public.staff
restart identity cascade;
