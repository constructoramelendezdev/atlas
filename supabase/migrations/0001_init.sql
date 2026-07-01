-- ===========================================================================
-- Atlas — rastreador de proyectos arquitectónicos (Constructora Meléndez)
-- Schema + Row Level Security.
-- Run this in the Supabase SQL editor (or `supabase db push`).
-- ===========================================================================

-- Extensions ----------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ===========================================================================
-- Tables
-- ===========================================================================

-- Staff. `auth_id` links a staff row to a Supabase Auth user (nullable so the
-- Project Manager can pre-create people before they have logged in). `access`
-- is the app role that RLS keys off of: admin / staff / viewer.
create table if not exists public.staff (
  id          uuid primary key default gen_random_uuid(),
  auth_id     uuid unique references auth.users (id) on delete set null,
  name        text not null,
  role        text,
  email       text unique,
  access      text not null default 'staff' check (access in ('admin','staff','viewer')),
  capacity    int  not null default 40,
  color       text default '#52617A',
  created_at  timestamptz not null default now()
);

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  code        text unique,
  name        text not null,
  client      text,
  category    text,
  status      text not null default 'Active' check (status in ('Active','Paused','Completed')),
  color       text default 'red',
  start_date  date,
  end_date    date,
  created_at  timestamptz not null default now()
);

create table if not exists public.phases (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects (id) on delete cascade,
  key         text,
  name        text,
  start_date  date,
  end_date    date,
  progress    int not null default 0,
  sort        int not null default 0
);

create table if not exists public.milestones (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects (id) on delete cascade,
  phase_key   text,
  title       text,
  due_date    date,
  done        boolean not null default false
);

create table if not exists public.deliverables (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects (id) on delete cascade,
  phase_key   text,
  title       text,
  due_date    date,
  done        boolean not null default false,
  assignee    uuid references public.staff (id) on delete set null
);

create table if not exists public.allocations (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid references public.staff (id) on delete cascade,
  project_id  uuid references public.projects (id) on delete cascade,
  week        date,
  hours       numeric not null default 0
);

-- Global phase configuration + templates (single design workflow for the org).
create table if not exists public.workflow_phases (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  name        text not null,
  weight      numeric not null default 0.2,
  sort        int not null default 0
);

create table if not exists public.phase_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  phases      jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

-- ===========================================================================
-- Helper: is the current auth user an Atlas admin?
-- SECURITY DEFINER so the policy check can read `staff` without recursing
-- through staff's own RLS policies.
-- ===========================================================================
create or replace function public.current_access()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select access from public.staff where auth_id = auth.uid() limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_access() = 'admin', false);
$$;

-- Can the current user write (admin or staff, i.e. not viewer / not anon)?
create or replace function public.can_edit()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_access() in ('admin','staff'), false);
$$;

-- ===========================================================================
-- Row Level Security
-- ===========================================================================
alter table public.staff            enable row level security;
alter table public.projects         enable row level security;
alter table public.phases           enable row level security;
alter table public.milestones       enable row level security;
alter table public.deliverables     enable row level security;
alter table public.allocations      enable row level security;
alter table public.workflow_phases  enable row level security;
alter table public.phase_templates  enable row level security;

-- Read: any authenticated user (admin / staff / viewer) can read everything.
do $$
declare t text;
begin
  foreach t in array array[
    'staff','projects','phases','milestones','deliverables',
    'allocations','workflow_phases','phase_templates'
  ]
  loop
    execute format($f$
      drop policy if exists "read_authenticated" on public.%1$I;
      create policy "read_authenticated" on public.%1$I
        for select to authenticated using (true);
    $f$, t);
  end loop;
end $$;

-- Writes on config-heavy tables: ADMIN only.
--   staff, projects, phases, workflow_phases, phase_templates
do $$
declare t text;
begin
  foreach t in array array['staff','projects','phases','workflow_phases','phase_templates']
  loop
    execute format($f$
      drop policy if exists "write_admin" on public.%1$I;
      create policy "write_admin" on public.%1$I
        for all to authenticated
        using (public.is_admin())
        with check (public.is_admin());
    $f$, t);
  end loop;
end $$;

-- Writes on operational tables: ADMIN or STAFF (editors) can mutate;
-- viewers cannot. Milestones, deliverables and allocations.
do $$
declare t text;
begin
  foreach t in array array['milestones','deliverables','allocations']
  loop
    execute format($f$
      drop policy if exists "write_editor" on public.%1$I;
      create policy "write_editor" on public.%1$I
        for all to authenticated
        using (public.can_edit())
        with check (public.can_edit());
    $f$, t);
  end loop;
end $$;

-- Let a staff member update their OWN row (name/color/capacity) even if not
-- admin — but not escalate their access level. Enforced app-side + here:
drop policy if exists "update_self" on public.staff;
create policy "update_self" on public.staff
  for update to authenticated
  using (auth_id = auth.uid())
  with check (auth_id = auth.uid() and access = public.current_access());

-- ===========================================================================
-- Auto-provision a staff row when a new auth user signs up, if one with the
-- matching email was pre-created by the PM, link it; otherwise create a
-- viewer-level placeholder.
-- ===========================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.staff
     set auth_id = new.id
   where email = new.email and auth_id is null;

  if not found then
    insert into public.staff (auth_id, name, email, access)
    values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email, 'viewer')
    on conflict (email) do update set auth_id = excluded.auth_id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
