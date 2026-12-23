# Atlas — Rastreador de proyectos arquitectónicos

Production implementation of the **Atlas** design prototype for **Constructora
Meléndez**: a role-based tool to track architectural projects, milestones,
deliverables, timelines and team capacity. Built in **Next.js (App Router) +
React + TypeScript** with its own backend on **PostgreSQL** (cuentas propias + Row Level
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

Access is enforced by **PostgreSQL Row Level Security**, keyed off each user's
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

### 2. Conectar la base (Postgres en Dokploy)

1. Abre el túnel SSH en una terminal y déjala abierta:
   ```bash
   ssh -N -L 5433:172.19.0.3:5432 -p 65022 USUARIO@SERVIDOR
   ```
2. Copia `.env.example` a `.env.local` y escribe la contraseña en `DATABASE_URL`.
   Es una variable solo del servidor: nunca le pongas el prefijo `NEXT_PUBLIC_`.

### 3. Crear la estructura (solo en una base vacía)

Ejecuta con el usuario dueño, en orden: `db/01_esquema.sql` y `db/02_acceso.sql`.
El segundo crea cuentas, sesiones, archivos y las políticas de permisos (RLS), que
se aplican también al dueño de las tablas. `supabase/migrations/` queda como historia.

### 4. Cuentas

```bash
npm run usuario -- correo@constructoramelendez.com
```

Crea la cuenta o le pone una contraseña temporal nueva. En una base vacía, sin datos
por copiar, agrega `--inicial "Nombre Completo"` para crear el espacio y su administrador.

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
    db/                 # conexión, sesiones y cliente de datos
    design/tokens.ts    # colors, phases, labels, constants
    data/               # types, dates, seed/build, storeOps, repository
  middleware.ts         # session refresh + route protection
db/                     # estructura y permisos de la base
supabase/migrations/    # historia (Supabase)
```
