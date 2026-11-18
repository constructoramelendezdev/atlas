# Atlas — Rastreador de proyectos arquitectónicos

Production implementation of the **Atlas** design prototype for **Constructora
Meléndez**: a role-based tool to track architectural projects, milestones,
deliverables, timelines and team capacity. Built in **Next.js (App Router) +
React + TypeScript** with a **Supabase** backend (Auth + Postgres + Row Level
Security).

The whole UI is in **Spanish**, matching the design. Clean white surface,
architectural-red accent (`#D81E27`), Archivo + JetBrains Mono type.

## Modules

- **Proyectos** — multi-project Gantt with per-project color coding, phase
  pills (Prediseño → Administración de Obra), milestone diamonds, progress %, a
  live "today" line, search and status filters.
- **Detalle de proyecto** — progress ring, timeline/milestone/deliverable
  summary cards, a phase-timeline strip, and an accordion of phases with
  checkable deliverables and milestones.
- **Capacidad** — weekly capacity-utilization heat grid (over-100% flagged
  red), expandable per-person project allocations, team-average row.
- **Equipo** — staff directory with role, capacity and active-project counts.
- **Ajustes** — rename/add/remove workflow phases, phase templates, and staff
  management (create users, edit role/capacity/access).
- **Crear/editar** flows for projects, staff, milestones and deliverables.
- **Tooltips** everywhere and a Supabase connection-status panel.

## Roles & access control

Access is enforced by **Supabase Row Level Security**, keyed off each user's
`staff.access` value:

| Role (`access`) | UI label | Capabilities |
| --------------- | -------- | ------------ |
| `admin`         | Admin    | Full: create/edit projects, staff, phases, templates |
| `staff`         | Editor   | Mark deliverables/milestones, manage their hours |
| `viewer`        | Lector   | Read-only |

The topbar shows the signed-in user's real role — it is **not** a demo switcher.
Changing someone's role is done by an admin in **Ajustes** (writes to
`staff.access`), and the RLS policies enforce it server-side.

## Getting started

### 1. Install

```bash
npm install
```

### 2. Configure Supabase

Copy `.env.example` to `.env.local` and fill in your project's **public**
values (the anon / publishable key — never the secret key):

```
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_xxx
```

> ⚠️ **Never put the `sb_secret_...` service-role key in this app** or any
> client-exposed variable — it bypasses RLS. It is only needed for one-off
> admin scripts run outside the browser.

#### Asistente IA (opcional)

El asistente (`/asistente`) responde preguntas sobre proyectos, ítems, fechas y
equipo con Claude. Necesita una llave de la API de Anthropic **solo en el
servidor**:

```
ANTHROPIC_API_KEY=sk-ant-xxx
```

En Vercel: *Settings → Environment Variables* → `ANTHROPIC_API_KEY` (Production
y Preview) y volver a desplegar. Sin la llave, la página muestra cómo
configurarla. La ruta `/api/chat` exige sesión y membresía del espacio de
trabajo; las herramientas del asistente son de solo lectura y corren en el
navegador con los permisos (RLS) de quien pregunta.

### 3. Run the database migrations

In the Supabase dashboard → **SQL Editor**, run in order:

1. `supabase/migrations/0001_init.sql` — tables, helper functions, RLS policies,
   and the trigger that auto-links a `staff` row when a user signs up.
2. `supabase/migrations/0002_seed.sql` — sample staff, projects, workflow phases
   and templates (idempotent; safe to re-run).

(Or, with the Supabase CLI: `supabase db push`.)

### 4. Create your first admin

Sign up through the app's `/login` screen. The signup trigger creates a `staff`
row for you. To make yourself an admin, run once in the SQL editor:

```sql
update public.staff set access = 'admin' where email = 'you@constructora.com';
```

Pre-creating staff by email (in **Ajustes**) means that when that person signs
up with the same email, their existing role is linked automatically.

### 5. Develop

```bash
npm run dev      # http://localhost:3000
npm run build    # production build
npm start        # serve the production build
```

## How data flows

- On load, the client reads `projects`, `staff`, `workflow_phases` and
  `phase_templates` from Supabase and **derives** each project's phase timeline,
  milestones, deliverables and capacity allocations (same algorithm as the
  design prototype). This keeps the seed light while giving a rich demo.
- Mutations update the UI optimistically and **write through** to Supabase
  (`projects`, `staff`, `milestones`, `deliverables`, `workflow_phases`,
  `phase_templates`). RLS rejects writes the current role isn't allowed to make.
- **Local fallback:** if the env vars are absent (or a load fails), the app runs
  entirely on in-memory sample data as `admin`, so it's usable with no backend.

## Notes / next steps

- Derived phases and allocations are computed client-side. If you want them
  persisted per-project, add writes for the `phases` and `allocations` tables in
  `src/lib/data/repository.ts` and read them back in `loadStore`.
- Email confirmation is on by default in Supabase Auth; disable it in
  Auth settings for a smoother internal-tool signup, or invite users instead.

## Project structure

```
src/
  app/
    login/              # auth screen
    (app)/              # authenticated shell + views
      page.tsx          # Proyectos (Gantt overview)
      projects/[id]/    # project detail
      staffing/         # capacity heat grid
      team/             # staff directory
      settings/         # Ajustes (phases, templates, staff)
    auth/signout/       # sign-out route handler
  components/           # Sidebar, Topbar, ModalLayer, Tooltips, ui tokens
  state/store.tsx       # client store: data, role, mutations, modal state
  lib/
    supabase/           # browser + server clients
    design/tokens.ts    # colors, phases, labels, constants
    data/               # types, dates, seed/build, storeOps, repository
  middleware.ts         # session refresh + route protection
supabase/migrations/    # 0001 schema+RLS, 0002 seed
```
