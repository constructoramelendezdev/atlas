// Store builder. Given base entities (projects, staff, workflow phases,
// templates) it derives the timeline phases, milestones, deliverables and
// capacity allocations — a faithful port of the prototype's seed(). Used for
// both the local sample data and to hydrate a freshly-seeded Supabase project.

import { DEFAULT_PHASES, DELS, TODAY, type PhaseDef } from '../design/tokens';
import type {
  Deliverable,
  Milestone,
  Phase,
  PhaseTemplate,
  Project,
  Staff,
  Store,
} from './types';
import { emailFromName, initials, isoFromAbs, mfloat } from './dates';
import { rollupDates } from './tree';

export interface ProjectInput {
  id?: string;
  code: string;
  name: string;
  client: string;
  cat: string;
  color: string;
  status: 'Active' | 'Paused' | 'Completed';
  start: string;
  end: string;
}

export interface StaffInput {
  id?: string;
  name: string;
  role: string;
  access: 'admin' | 'staff' | 'viewer';
  color: string;
  capacity: number;
  email?: string;
}

export const PROJ_SEED: ProjectInput[] = [
  { code: '25001', name: 'Torre Meléndez Norte', client: 'Meléndez Vivienda', cat: 'Residencial', color: 'red', status: 'Active', start: '2026-01-05', end: '2027-03-15' },
  { code: '25002', name: 'Bosques de Pance', client: 'Pance Living', cat: 'Residencial', color: 'teal', status: 'Active', start: '2025-11-03', end: '2026-12-20' },
  { code: '25003', name: 'Edificio Río Lili', client: 'Inversiones Lili', cat: 'Multifamiliar', color: 'blue', status: 'Active', start: '2026-03-02', end: '2027-06-30' },
  { code: '25004', name: 'C.C. Ciudad Jardín', client: 'Jardín Retail', cat: 'Comercial', color: 'amber', status: 'Active', start: '2025-09-01', end: '2026-10-30' },
  { code: '25005', name: 'Valle del Lili Etapa II', client: 'Meléndez Vivienda', cat: 'Urbanización', color: 'violet', status: 'Paused', start: '2026-02-16', end: '2027-08-15' },
  { code: '25006', name: 'Torres de Nápoles', client: 'Nápoles S.A.', cat: 'Residencial', color: 'magenta', status: 'Active', start: '2026-04-06', end: '2027-09-30' },
  { code: '25007', name: 'Parque Ceibas', client: 'Ceibas Urbana', cat: 'Urbanización', color: 'green', status: 'Active', start: '2026-05-04', end: '2027-07-12' },
  { code: '25008', name: 'Plaza Versalles', client: 'Versalles Dev', cat: 'Comercial', color: 'slate', status: 'Completed', start: '2025-06-02', end: '2026-05-29' },
  { code: '25009', name: 'Altos de Menga', client: 'Menga Living', cat: 'Residencial', color: 'amber', status: 'Active', start: '2026-06-01', end: '2027-11-30' },
  { code: '25010', name: 'Bodegas Yumbo', client: 'Yumbo Industrial', cat: 'Industrial', color: 'teal', status: 'Active', start: '2026-01-19', end: '2026-12-14' },
];

export const STAFF_SEED: StaffInput[] = [
  { name: 'Daniela Restrepo', role: 'Principal', access: 'admin', color: '#D81E27', capacity: 40 },
  { name: 'Andrés Calle', role: 'Director de Proyecto', access: 'admin', color: '#2563C9', capacity: 40 },
  { name: 'Mariana López', role: 'Arquitecto de Proyecto', access: 'staff', color: '#0E8A6E', capacity: 40 },
  { name: 'Felipe Gómez', role: 'Arquitecto de Proyecto', access: 'staff', color: '#6D3BD1', capacity: 40 },
  { name: 'Carolina Díaz', role: 'Diseñador', access: 'staff', color: '#C2348A', capacity: 40 },
  { name: 'Juan Pablo Ruiz', role: 'Diseñador', access: 'staff', color: '#D98200', capacity: 40 },
  { name: 'Santiago Mejía', role: 'Diseñador', access: 'staff', color: '#4F9A1C', capacity: 40 },
  { name: 'Valentina Ortiz', role: 'Practicante', access: 'staff', color: '#52617A', capacity: 24 },
  { name: 'Camilo Herrera', role: 'Practicante', access: 'staff', color: '#0E8A6E', capacity: 24 },
  { name: 'Laura Vargas', role: 'Director de Proyecto', access: 'admin', color: '#6D3BD1', capacity: 40 },
  { name: 'Sebastián Ríos', role: 'Diseñador', access: 'staff', color: '#2563C9', capacity: 40 },
  { name: 'Daniela Mesa', role: 'Arquitecto de Proyecto', access: 'staff', color: '#C2348A', capacity: 40 },
];

const DEFAULT_TEMPLATES: PhaseTemplate[] = [
  { id: 't1', name: 'Arquitectura estándar', phases: DEFAULT_PHASES.map((p) => ({ ...p })) },
  { id: 't2', name: 'Proyecto express', phases: [ { key: 'PreD', name: 'Prediseño', w: 0.2 }, { key: 'DD', name: 'Desarrollo de Diseño', w: 0.45 }, { key: 'DC', name: 'Documentación de Construcción', w: 0.35 } ] },
  { id: 't3', name: 'Interiorismo', phases: [ { key: 'DE', name: 'Concepto', w: 0.3 }, { key: 'DD', name: 'Desarrollo', w: 0.4 }, { key: 'AO', name: 'Montaje en obra', w: 0.3 } ] },
];

export interface BuildOptions {
  workflowPhases?: PhaseDef[];
  templates?: PhaseTemplate[];
}

export function buildStore(
  projInput: ProjectInput[],
  staffInput: StaffInput[],
  opts: BuildOptions = {},
): Store {
  const workflowPhases = opts.workflowPhases?.length
    ? opts.workflowPhases
    : DEFAULT_PHASES.map((p) => ({ ...p }));
  const templates = opts.templates?.length ? opts.templates : DEFAULT_TEMPLATES.map((t) => ({ ...t }));

  const allStarts = projInput.map((p) => Math.floor(mfloat(p.start)));
  const allEnds = projInput.map((p) => Math.ceil(mfloat(p.end)));
  const tlStart = allStarts.length ? Math.min(...allStarts) : 2026 * 12;
  const tlEnd = (allEnds.length ? Math.max(...allEnds) : 2027 * 12) + 1;
  const todayAbs = mfloat(TODAY);
  const totW = workflowPhases.reduce((a, x) => a + x.w, 0);

  const projects: Project[] = projInput.map((p, i) => {
    const sAbs = mfloat(p.start);
    const eAbs = mfloat(p.end);
    const span = eAbs - sAbs;
    let cur = sAbs;
    const phases: Phase[] = workflowPhases.map((ph) => {
      const ps = cur;
      const pe = cur + span * (ph.w / totW);
      cur = pe;
      let prog: number;
      if (p.status === 'Completed') prog = 100;
      else if (todayAbs >= pe) prog = 88 + Math.round((i * 7) % 12);
      else if (todayAbs <= ps) prog = 0;
      else
        prog = Math.max(
          2,
          Math.min(96, Math.round(((todayAbs - ps) / (pe - ps)) * 100) - ((i + ph.w * 10) % 14)),
        );
      return { key: ph.key, start: isoFromAbs(ps), end: isoFromAbs(pe), sAbs: ps, eAbs: pe, progress: prog };
    });
    const overall = Math.round(
      phases.reduce((a, ph, j) => a + ph.progress * workflowPhases[j].w, 0) / totW,
    );
    return {
      id: p.id || 'p' + i,
      code: p.code,
      name: p.name,
      client: p.client,
      cat: p.cat,
      color: p.color,
      status: p.status,
      start: p.start,
      end: p.end,
      sAbs,
      eAbs,
      phases,
      overall,
      assigned: 0,
      tree: [],
    };
  });

  const staff: Staff[] = staffInput.map((s, i) => ({
    id: s.id || 's' + i,
    name: s.name,
    role: s.role,
    access: s.access,
    color: s.color,
    capacity: s.capacity,
    initials: initials(s.name),
    email: s.email || emailFromName(s.name),
    assign: [],
    pct: [],
  }));

  const milestones: Milestone[] = [];
  const deliverables: Deliverable[] = [];
  projects.forEach((pr) => {
    pr.phases.forEach((ph, pi) => {
      if (ph.key === 'DE')
        milestones.push({ id: 'm' + milestones.length, pid: pr.id, phase: 'DE', title: 'Aprobación de Diseño Esquemático', due: ph.end, done: ph.progress >= 100 });
      if (ph.key === 'DD')
        milestones.push({ id: 'm' + milestones.length, pid: pr.id, phase: 'DD', title: 'Revisión DD 50%', due: isoFromAbs((ph.sAbs + ph.eAbs) / 2), done: ph.progress >= 55 });
      if (ph.key === 'DC') {
        milestones.push({ id: 'm' + milestones.length, pid: pr.id, phase: 'DC', title: 'Hito DC 50%', due: isoFromAbs((ph.sAbs + ph.eAbs) / 2), done: ph.progress >= 55 });
        milestones.push({ id: 'm' + milestones.length, pid: pr.id, phase: 'DC', title: 'Radicación de licencia', due: ph.end, done: ph.progress >= 100 });
      }
      const arr = DELS[ph.key] || [];
      arr.forEach((t, di) => {
        const done = ph.progress > ((di + 1) / (arr.length + 1)) * 100;
        deliverables.push({
          id: 'd' + deliverables.length,
          pid: pr.id,
          phase: ph.key,
          title: t,
          due: isoFromAbs(ph.sAbs + (ph.eAbs - ph.sAbs) * ((di + 1) / (arr.length + 1))),
          done,
          assignee: staff.length ? staff[(pi * 3 + di) % staff.length].id : '',
        });
      });
    });
  });

  // capacity weeks — 9 weeks from 2026-06-29
  const wk: Date[] = [];
  let dt = new Date(2026, 5, 29);
  for (let i = 0; i < 9; i++) {
    wk.push(new Date(dt));
    dt = new Date(dt.getTime() + 7 * 864e5);
  }
  const weekDates = wk.map((d) => d.toISOString().slice(0, 10));

  let sd = 99;
  const rnd = () => {
    sd = (sd * 1103515245 + 12345) & 0x7fffffff;
    return sd / 0x7fffffff;
  };
  const activeProjects = projects.filter((p) => p.status !== 'Completed');
  staff.forEach((st) => {
    if (!activeProjects.length) {
      st.pct = wk.map(() => 0);
      return;
    }
    const n = 1 + Math.floor(rnd() * 2.4);
    const picks: number[] = [];
    let guard = 0;
    while (picks.length < n && guard < 20) {
      const pi = Math.floor(rnd() * activeProjects.length);
      if (!picks.includes(pi)) picks.push(pi);
      guard++;
    }
    st.assign = picks.map((pi) => {
      const proj = activeProjects[pi];
      const base = 8 + Math.floor(rnd() * 16);
      const phaseKey = workflowPhases[Math.floor(rnd() * workflowPhases.length)].key;
      const hrs = wk.map(() => Math.max(0, base + Math.round((rnd() - 0.45) * 9)));
      return { pid: proj.id, code: proj.code, name: proj.name, color: proj.color, phase: phaseKey, hours: hrs };
    });
    st.pct = wk.map((_, wi) =>
      Math.round((st.assign.reduce((a, as) => a + as.hours[wi], 0) / st.capacity) * 100),
    );
  });
  projects.forEach((pr) => {
    pr.assigned = staff.filter((s) => s.assign.some((a) => a.pid === pr.id)).length;
  });

  return {
    projects,
    staff,
    milestones,
    deliverables,
    phases: workflowPhases.map((p) => ({ ...p })),
    templates,
    assignments: [],
    roles: ['Principal', 'Director de Proyecto', 'Arquitecto de Proyecto', 'Diseñador', 'Practicante'].map((name, i) => ({ id: 'r' + i, name, sort: i, overheadPct: 0 })),
    rolePhaseHours: [],
    overhead: [],
    weekDates,
    tlStart,
    tlEnd,
    billableHoursPerWeek: 42,
  };
}

export function buildSeedStore(): Store {
  const s = buildStore(PROJ_SEED, STAFF_SEED);
  // Small demo schedule on the first project so tree features (tasks, deps,
  // milestones) are visible when running without a backend.
  const p = s.projects[0];
  if (p) {
    const mk = (
      id: string,
      level: 'phase' | 'task',
      title: string,
      start: string,
      end: string,
      opts: { parentId?: string; progress?: number; ms?: boolean; deps?: { id: string; type: 'FS'; lag: number }[] } = {},
    ) => ({
      id, projectId: p.id, parentId: opts.parentId || null, level, title, start, end,
      progress: opts.progress || 0, isMilestone: !!opts.ms, assignee: null,
      responsible: 'GDIS', deps: opts.deps || [], sort: 0, children: [] as never[],
    });
    const phase = mk('wf1', 'phase', 'FASE DEMO', '2026-06-01', '2026-08-31');
    const t1 = mk('wt1', 'task', 'Tarea A (completada)', '2026-06-01', '2026-06-15', { parentId: 'wf1', progress: 100 });
    const t2 = mk('wt2', 'task', 'Tarea B (depende de A)', '2026-06-16', '2026-07-15', { parentId: 'wf1', deps: [{ id: 'wt1', type: 'FS', lag: 0 }] });
    const m1 = mk('wm1', 'task', 'Hito demo', '2026-07-20', '2026-07-20', { parentId: 'wf1', ms: true });
    (phase.children as unknown[]).push(t1, t2, m1);
    p.tree = [phase as unknown as Store['projects'][0]['tree'][0]];
    p.tree.forEach(rollupDates); // container dates follow the tasks
    p.phases = [{ key: 'FASE D', name: 'FASE DEMO', start: p.tree[0].start!, end: p.tree[0].end!, sAbs: mfloat(p.tree[0].start!), eAbs: mfloat(p.tree[0].end!), progress: 33 }];
    p.start = p.phases[0].start;
    p.end = p.phases[0].end;
    p.sAbs = p.phases[0].sAbs;
    p.eAbs = p.phases[0].eAbs;
    // demo assignments so "Mi día" has content without a backend
    if (s.staff[0]) s.assignments.push({ id: 'as1', projectId: p.id, staffId: s.staff[0].id, workItemId: null, hoursPerWeek: 12 });
    if (s.staff[1]) s.assignments.push({ id: 'as2', projectId: p.id, staffId: s.staff[1].id, workItemId: 'wf1', hoursPerWeek: 8 });
  }
  return s;
}
