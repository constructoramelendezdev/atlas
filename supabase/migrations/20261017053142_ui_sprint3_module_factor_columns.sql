alter table pm.modules add column if not exists duration_factor numeric(5,3) check (duration_factor is null or duration_factor between 0.1 and 5);
comment on column pm.modules.duration_factor is 'Factor manual de la etapa. Null = factores del proyecto (complejidad × segmento).';
alter table pm.dashboards add column if not exists project_id uuid references pm.projects (id) on delete cascade;
create unique index if not exists dashboards_project_own_uq on pm.dashboards (project_id) where project_id is not null;
alter table pm.module_types add column if not exists archived_at timestamptz;
