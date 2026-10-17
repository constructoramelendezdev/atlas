-- Atlas 0005 — PM rules (task dependencies) + role configuration.
-- Run after 0004. Safe to re-run.

-- Task dependencies: [{ id: <work_item uuid>, type: 'FS'|'SS'|'FF'|'SF', lag: int }]
alter table public.work_items
  add column if not exists deps jsonb not null default '[]'::jsonb;

-- Default owning role per workflow phase
alter table public.workflow_phases
  add column if not exists default_role text;

-- Editable list of team roles
create table if not exists public.roles (
  id   uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort int not null default 0
);
insert into public.roles (name, sort) values
  ('Principal', 0), ('Director de Proyecto', 1), ('Arquitecto de Proyecto', 2),
  ('Diseñador', 3), ('Practicante', 4)
on conflict (name) do nothing;

-- Default weekly hours a role spends in a phase (capacity planning + prefill)
create table if not exists public.role_phase_hours (
  id        uuid primary key default gen_random_uuid(),
  role      text not null,
  phase_key text not null,
  hours     numeric not null default 0,
  unique (role, phase_key)
);

-- Demo-open RLS for the new tables
do $$
declare t text;
begin
  foreach t in array array['roles','role_phase_hours'] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "demo_all" on public.%I;', t);
    execute format('create policy "demo_all" on public.%I for all to anon, authenticated using (true) with check (true);', t);
  end loop;
end $$;
