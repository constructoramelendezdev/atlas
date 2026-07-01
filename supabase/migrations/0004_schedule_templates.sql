-- Atlas 0004 — schedule templates (a saved work-item tree) + demo RLS for it.
-- Run after 0003. Safe to re-run.

alter table public.phase_templates
  add column if not exists kind  text default 'workflow',   -- 'workflow' | 'schedule'
  add column if not exists nodes jsonb;                     -- tree for 'schedule'

-- assignments table already exists (0003); make sure the demo policy is present.
do $$
begin
  execute 'alter table public.assignments enable row level security';
  execute 'drop policy if exists "demo_all" on public.assignments';
  execute 'create policy "demo_all" on public.assignments for all to anon, authenticated using (true) with check (true)';
exception when others then null;
end $$;
