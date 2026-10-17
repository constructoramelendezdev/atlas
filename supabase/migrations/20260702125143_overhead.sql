-- Atlas 0006 — overhead (non-billable time). Run after 0005. Safe to re-run.

-- Default overhead % per role (baseline meetings/admin)
alter table public.roles add column if not exists overhead_pct numeric not null default 0;

-- Per-employee dated overhead entries (a week, a multi-month span, etc.)
create table if not exists public.overhead (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid references public.staff(id) on delete cascade,
  start_date date not null,
  end_date   date not null,
  pct        numeric not null default 0,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists overhead_staff_idx on public.overhead(staff_id);

alter table public.overhead enable row level security;
drop policy if exists "demo_all" on public.overhead;
create policy "demo_all" on public.overhead for all to anon, authenticated using (true) with check (true);
