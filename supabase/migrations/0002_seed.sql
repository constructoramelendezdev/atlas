-- Atlas seed data (idempotent). Run AFTER 0001_init.sql.
-- Safe to re-run: uses ON CONFLICT on natural keys.

-- Workflow phases (global design flow)
insert into public.workflow_phases (key,name,weight,sort) values ('PreD','Prediseño',0.12,0)
  on conflict do nothing;
insert into public.workflow_phases (key,name,weight,sort) values ('DE','Diseño Esquemático',0.18,1)
  on conflict do nothing;
insert into public.workflow_phases (key,name,weight,sort) values ('DD','Desarrollo de Diseño',0.25,2)
  on conflict do nothing;
insert into public.workflow_phases (key,name,weight,sort) values ('DC','Documentación de Construcción',0.3,3)
  on conflict do nothing;
insert into public.workflow_phases (key,name,weight,sort) values ('AO','Administración de Obra',0.15,4)
  on conflict do nothing;

-- Phase templates
insert into public.phase_templates (name,phases) values ('Arquitectura estándar','[{"key":"PreD","name":"Prediseño","w":0.12},{"key":"DE","name":"Diseño Esquemático","w":0.18},{"key":"DD","name":"Desarrollo de Diseño","w":0.25},{"key":"DC","name":"Documentación de Construcción","w":0.3},{"key":"AO","name":"Administración de Obra","w":0.15}]'::jsonb)
  on conflict do nothing;
insert into public.phase_templates (name,phases) values ('Proyecto express','[{"key":"PreD","name":"Prediseño","w":0.2},{"key":"DD","name":"Desarrollo de Diseño","w":0.45},{"key":"DC","name":"Documentación de Construcción","w":0.35}]'::jsonb)
  on conflict do nothing;
insert into public.phase_templates (name,phases) values ('Interiorismo','[{"key":"DE","name":"Concepto","w":0.3},{"key":"DD","name":"Desarrollo","w":0.4},{"key":"AO","name":"Montaje en obra","w":0.3}]'::jsonb)
  on conflict do nothing;

-- Staff
insert into public.staff (name,role,email,access,capacity,color) values ('Daniela Restrepo','Principal','daniela.restrepo@constructora.com','admin',40,'#D81E27')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Andrés Calle','Director de Proyecto','andres.calle@constructora.com','admin',40,'#2563C9')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Mariana López','Arquitecto de Proyecto','mariana.lopez@constructora.com','staff',40,'#0E8A6E')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Felipe Gómez','Arquitecto de Proyecto','felipe.gomez@constructora.com','staff',40,'#6D3BD1')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Carolina Díaz','Diseñador','carolina.diaz@constructora.com','staff',40,'#C2348A')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Juan Pablo Ruiz','Diseñador','juan.pablo.ruiz@constructora.com','staff',40,'#D98200')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Santiago Mejía','Diseñador','santiago.mejia@constructora.com','staff',40,'#4F9A1C')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Valentina Ortiz','Practicante','valentina.ortiz@constructora.com','staff',24,'#52617A')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Camilo Herrera','Practicante','camilo.herrera@constructora.com','staff',24,'#0E8A6E')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Laura Vargas','Director de Proyecto','laura.vargas@constructora.com','admin',40,'#6D3BD1')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Sebastián Ríos','Diseñador','sebastian.rios@constructora.com','staff',40,'#2563C9')
  on conflict (email) do nothing;
insert into public.staff (name,role,email,access,capacity,color) values ('Daniela Mesa','Arquitecto de Proyecto','daniela.mesa@constructora.com','staff',40,'#C2348A')
  on conflict (email) do nothing;

-- Projects
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25001','Torre Meléndez Norte','Meléndez Vivienda','Residencial','Active','red','2026-01-05','2027-03-15')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25002','Bosques de Pance','Pance Living','Residencial','Active','teal','2025-11-03','2026-12-20')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25003','Edificio Río Lili','Inversiones Lili','Multifamiliar','Active','blue','2026-03-02','2027-06-30')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25004','C.C. Ciudad Jardín','Jardín Retail','Comercial','Active','amber','2025-09-01','2026-10-30')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25005','Valle del Lili Etapa II','Meléndez Vivienda','Urbanización','Paused','violet','2026-02-16','2027-08-15')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25006','Torres de Nápoles','Nápoles S.A.','Residencial','Active','magenta','2026-04-06','2027-09-30')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25007','Parque Ceibas','Ceibas Urbana','Urbanización','Active','green','2026-05-04','2027-07-12')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25008','Plaza Versalles','Versalles Dev','Comercial','Completed','slate','2025-06-02','2026-05-29')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25009','Altos de Menga','Menga Living','Residencial','Active','amber','2026-06-01','2027-11-30')
  on conflict do nothing;
insert into public.projects (code,name,client,category,status,color,start_date,end_date) values ('25010','Bodegas Yumbo','Yumbo Industrial','Industrial','Active','teal','2026-01-19','2026-12-14')
  on conflict do nothing;

-- NOTE: phases, milestones, deliverables and allocations are derived by the
-- app from the project dates + workflow phases the first time it loads. You can
-- also seed them from the app's "Cargar datos de ejemplo" action once connected.
