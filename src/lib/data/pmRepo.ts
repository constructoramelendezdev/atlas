'use client';

// Acceso a datos sobre el modelo `pm` (ver supabase/migrations/2026101619*).
// La interfaz actual sigue usando los tipos de src/lib/data/types.ts; este
// módulo traduce en ambos sentidos:
//   proyecto      ← pm.projects
//   árbol         ← pm.modules (nivel "fase") + pm.work_items (padre/hijo)
//   equipo        ← pm.people + pm.workspace_members + pm.roles
//   asignaciones  ← pm.assignments (allocation_pct ↔ horas/semana)
//   configuración ← pm.module_types, pm.settings, pm.templates
// Nada de negocio queda fijo aquí: estados, tipos y catálogos se leen de la base.

import type { SupabaseClient } from '@supabase/supabase-js';
import { mfloat } from './dates';
import { rollupDates } from './tree';
import type {
  Overhead, Phase, PhaseTemplate, Project, ProjectAssignment, Role, RolePhaseHours, Staff, Store,
  WorkDep, WorkItem, WorkLevel,
} from './types';
import type { ColorKey, Status } from '../design/tokens';
import type { ParsedNode } from '../import/parseSchedule';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
type StateGroup = 'backlog' | 'triage' | 'unstarted' | 'started' | 'paused' | 'completed' | 'cancelled';

// Claves de pm.settings que usa esta interfaz.
const K = {
  billable: 'billable_hours_per_week',
  phaseConfig: 'ui_phase_config', // { [module_type_id]: { w, defaultRole } }
  rolePhaseHours: 'ui_role_phase_hours', // RolePhaseHours[]
  overhead: 'ui_overhead', // Overhead[]
  templates: 'ui_templates', // PhaseTemplate[] guardadas desde la interfaz
} as const;

const PALETTE: ColorKey[] = ['red', 'blue', 'teal', 'amber', 'violet', 'green', 'magenta', 'slate'];
function colorFor(id: string): ColorKey {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
const initialsOf = (name: string) =>
  (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function currentWeeks(): string[] {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 9 }, (_, i) => new Date(d.getTime() + i * 7 * 864e5).toISOString().slice(0, 10));
}

export interface PmContext {
  wsId: string;
  teamId: string | null;
  billable: number;
  moduleIds: Set<string>; // nodos del árbol que son etapas (pm.modules)
  moduleOf: Map<string, string | null>; // work item → etapa
  stateByGroup: Record<'project' | 'module' | 'work_item', Partial<Record<StateGroup, string>>>;
  roleIdByName: Map<string, string>;
  settings: Map<string, unknown>;
}

export function emptyStore(): Store {
  return {
    projects: [], staff: [], milestones: [], deliverables: [], phases: [], templates: [], assignments: [],
    roles: [], rolePhaseHours: [], overhead: [], weekDates: currentWeeks(),
    tlStart: 2025 * 12, tlEnd: 2028 * 12, billableHoursPerWeek: 42,
  };
}

const STATUS_BY_GROUP: Record<string, Status> = {
  backlog: 'Active', triage: 'Active', unstarted: 'Active', started: 'Active',
  paused: 'Paused', completed: 'Completed', cancelled: 'Completed',
};
const GROUP_BY_STATUS: Record<Status, StateGroup> = { Active: 'started', Paused: 'paused', Completed: 'completed' };
const ACCESS_BY_ROLE: Record<string, Staff['access']> = { admin: 'admin', member: 'staff', guest: 'viewer' };
const ROLE_BY_ACCESS: Record<Staff['access'], string> = { admin: 'admin', staff: 'member', viewer: 'guest' };

function levelFor(parent: WorkLevel | null, cls: string): WorkLevel {
  const container = cls === 'epic';
  if (!parent) return container ? 'phase' : 'task';
  if (parent === 'phase' || parent === 'subphase') return container ? 'subphase' : 'task';
  return 'subtask';
}
function classFor(level: WorkLevel, isMilestone: boolean): string {
  // Nuevo ítem desde la interfaz: fase/subfase = capítulo (epic), resto = tarea.
  if (isMilestone) return 'milestone';
  return level === 'phase' || level === 'subphase' ? 'epic' : 'task';
}

function rollup(n: WorkItem): number {
  if (!n.children.length) return n.progress;
  let s = 0;
  n.children.forEach((c) => (s += rollup(c)));
  n.progress = Math.round(s / n.children.length);
  return n.progress;
}

// Suma de días hábiles (lunes a viernes) para previsualizar plantillas; las
// fechas definitivas las recalcula pm.schedule_module con el calendario real.
function addWorkdays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00');
  let left = Math.max(0, Math.round(n));
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

async function q<T = Row>(p: PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const { data, error } = await p;
  if (error) throw error;
  return data || [];
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------
export async function loadPmStore(sb: SupabaseClient): Promise<{ store: Store; ctx: PmContext }> {
  const pm = sb.schema('pm');
  const ws = (await q(pm.from('workspaces').select('id').order('created_at').limit(1)))[0];
  if (!ws) throw new Error('Tu cuenta no pertenece a ningún espacio de trabajo.');
  const wsId = ws.id as string;

  const [
    teams, states, lookups, macros, mtypes, projects, modules, items, rels, assignees,
    people, members, roles, asg, settings, tpls, tplVersions, tplItems,
  ] = await Promise.all([
    q(pm.from('teams').select('id').eq('workspace_id', wsId).limit(1)),
    q(pm.from('states').select('id,scope,group,is_default,sequence').eq('workspace_id', wsId)),
    q(pm.from('lookups').select('id,kind,name').eq('workspace_id', wsId)),
    q(pm.from('macroprojects').select('id,name').eq('workspace_id', wsId)),
    q(pm.from('module_types').select('id,name,sort_order').eq('workspace_id', wsId).order('sort_order')),
    q(pm.from('projects').select('id,identifier,code,name,macroproject_id,project_type_id,state_id,start_date,target_date,created_at')
      .eq('workspace_id', wsId).is('deleted_at', null).order('name')),
    q(pm.from('modules').select('id,project_id,module_type_id,iteration,name,start_date,target_date,sort_order')
      .is('deleted_at', null)),
    q(pm.from('work_items').select('id,project_id,module_id,parent_id,class,name,start_date,target_date,progress,sort_order,sequence_id')
      .is('deleted_at', null).order('sort_order').range(0, 9999)),
    q(pm.from('work_item_relations').select('from_id,to_id,type,lag_workdays').range(0, 9999)),
    q(pm.from('work_item_assignees').select('work_item_id,person_id').range(0, 9999)),
    q(pm.from('people').select('id,full_name,display_name,email,role_id,capacity_pct,color,active').eq('active', true)),
    q(pm.from('workspace_members').select('person_id,role,is_active').eq('workspace_id', wsId)),
    q(pm.from('roles').select('id,name,sort_order,overhead_pct').eq('workspace_id', wsId).eq('active', true).order('sort_order')),
    q(pm.from('assignments').select('id,project_id,module_id,person_id,allocation_pct,status').eq('status', 'active')),
    q(pm.from('settings').select('key,value').eq('workspace_id', wsId)),
    q(pm.from('templates').select('id,name,module_type_id').eq('workspace_id', wsId).is('archived_at', null)),
    q(pm.from('template_versions').select('id,template_id,is_current').eq('is_current', true)),
    q(pm.from('template_items').select('id,version_id,parent_id,class,title,offset_workdays,standard_workdays,sort_order').range(0, 9999)),
  ]);

  const settingsMap = new Map<string, unknown>(settings.map((s) => [s.key, s.value]));
  const billable = Number(settingsMap.get(K.billable)) || 42;

  const stateGroup = new Map<string, string>(states.map((s) => [s.id, s.group]));
  const stateByGroup: PmContext['stateByGroup'] = { project: {}, module: {}, work_item: {} };
  [...states]
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.sequence - b.sequence)
    .forEach((s) => {
      const bucket = stateByGroup[s.scope as keyof PmContext['stateByGroup']];
      if (bucket && !bucket[s.group as StateGroup]) bucket[s.group as StateGroup] = s.id;
    });
  const lookupName = new Map<string, string>(lookups.map((l) => [l.id, l.name]));
  const macroName = new Map<string, string>(macros.map((m) => [m.id, m.name]));
  const mtById = new Map<string, Row>(mtypes.map((m) => [m.id, m]));

  // Relaciones → dependencias del sucesor
  const depsOf = new Map<string, WorkDep[]>();
  rels.forEach((r) => {
    const t = String(r.type).toUpperCase();
    if (!['FS', 'SS', 'FF', 'SF'].includes(t)) return;
    const arr = depsOf.get(r.to_id) || [];
    arr.push({ id: r.from_id, type: t as WorkDep['type'], lag: r.lag_workdays || 0 });
    depsOf.set(r.to_id, arr);
  });
  const firstAssignee = new Map<string, string>();
  assignees.forEach((a) => { if (!firstAssignee.has(a.work_item_id)) firstAssignee.set(a.work_item_id, a.person_id); });

  // Árbol por proyecto
  const moduleIds = new Set<string>();
  const moduleOf = new Map<string, string | null>();
  const modsByProject = new Map<string, Row[]>();
  modules.forEach((m) => {
    moduleIds.add(m.id);
    const arr = modsByProject.get(m.project_id) || [];
    arr.push(m);
    modsByProject.set(m.project_id, arr);
  });
  const itemsByProject = new Map<string, Row[]>();
  items.forEach((w) => {
    moduleOf.set(w.id, w.module_id);
    const arr = itemsByProject.get(w.project_id) || [];
    arr.push(w);
    itemsByProject.set(w.project_id, arr);
  });

  const buildTree = (projectId: string): WorkItem[] => {
    const roots: WorkItem[] = [];
    const node = new Map<string, WorkItem>();
    const mods = (modsByProject.get(projectId) || []).sort((a, b) => {
      const sa = mtById.get(a.module_type_id)?.sort_order ?? 0;
      const sb2 = mtById.get(b.module_type_id)?.sort_order ?? 0;
      return sa - sb2 || a.iteration - b.iteration;
    });
    mods.forEach((m, i) => {
      const typeName = mtById.get(m.module_type_id)?.name || 'Etapa';
      const n: WorkItem = {
        id: m.id, projectId, parentId: null, level: 'phase',
        title: m.name || (m.iteration > 1 ? `${typeName} (${m.iteration})` : typeName),
        start: m.start_date, end: m.target_date, progress: 0, isMilestone: false,
        assignee: null, responsible: null, deps: [], sort: i, children: [],
      };
      node.set(m.id, n);
      roots.push(n);
    });
    const rows = itemsByProject.get(projectId) || [];
    rows.forEach((w) =>
      node.set(w.id, {
        id: w.id, projectId, parentId: w.parent_id || w.module_id || null, level: 'task',
        title: w.name, start: w.start_date, end: w.target_date, progress: w.progress ?? 0,
        isMilestone: w.class === 'milestone', assignee: firstAssignee.get(w.id) || null, responsible: null,
        deps: depsOf.get(w.id) || [], sort: Number(w.sort_order) || 0, children: [],
      }),
    );
    rows.forEach((w) => {
      const n = node.get(w.id)!;
      const parent = (w.parent_id && node.get(w.parent_id)) || (w.module_id && node.get(w.module_id)) || null;
      if (parent) parent.children.push(n);
      else roots.push(n);
    });
    const clsById = new Map(rows.map((w) => [w.id, w.class as string]));
    const setLevels = (arr: WorkItem[], parent: WorkLevel | null) =>
      arr.forEach((n) => {
        if (!moduleIds.has(n.id)) n.level = levelFor(parent, clsById.get(n.id) || 'task');
        if (n.children.length && n.level === 'task' && parent !== 'task') n.level = parent ? 'subphase' : 'phase';
        n.children.sort((a, b) => a.sort - b.sort);
        setLevels(n.children, n.level);
      });
    setLevels(roots, null);
    return roots;
  };

  const projectsOut: Project[] = projects.map((p) => {
    const tree = buildTree(p.id);
    tree.forEach(rollup);
    tree.forEach(rollupDates);
    const phases: Phase[] = tree
      .filter((n) => n.start && n.end)
      .map((n) => ({ key: n.id, name: n.title, start: n.start!, end: n.end!, sAbs: mfloat(n.start!), eAbs: mfloat(n.end!), progress: n.progress }));
    const start = phases.length ? phases.reduce((m, x) => (x.start < m ? x.start : m), phases[0].start) : p.start_date || '';
    const end = phases.length ? phases.reduce((m, x) => (x.end > m ? x.end : m), phases[0].end) : p.target_date || '';
    return {
      id: p.id,
      code: p.code || p.identifier || '',
      name: p.name,
      client: (p.macroproject_id && macroName.get(p.macroproject_id)) || '—',
      cat: (p.project_type_id && lookupName.get(p.project_type_id)) || '—',
      color: colorFor(p.id),
      status: STATUS_BY_GROUP[stateGroup.get(p.state_id) || 'started'] || 'Active',
      start, end,
      sAbs: phases.length ? Math.min(...phases.map((x) => x.sAbs)) : start ? mfloat(start) : 0,
      eAbs: phases.length ? Math.max(...phases.map((x) => x.eAbs)) : end ? mfloat(end) : 0,
      phases,
      overall: phases.length ? Math.round(phases.reduce((a, x) => a + x.progress, 0) / phases.length) : 0,
      assigned: 0,
      tree,
    };
  });

  const weekDates = currentWeeks();
  const assignments: ProjectAssignment[] = asg.map((a) => ({
    id: a.id, projectId: a.project_id, staffId: a.person_id, workItemId: a.module_id,
    hoursPerWeek: Math.round(((Number(a.allocation_pct) || 0) / 100) * billable * 10) / 10,
  }));

  const roleName = new Map<string, string>(roles.map((r) => [r.id, r.name]));
  const memberRole = new Map<string, Row>(members.map((m) => [m.person_id, m]));
  const projById = new Map(projectsOut.map((p) => [p.id, p]));
  const titleById = new Map<string, string>();
  projectsOut.forEach((p) => {
    const walk = (arr: WorkItem[]) => arr.forEach((n) => { titleById.set(n.id, n.title); walk(n.children); });
    walk(p.tree);
  });

  const staff: Staff[] = people
    .filter((s) => memberRole.get(s.id)?.is_active !== false)
    .map((s) => {
      const capacity = Math.round(((s.capacity_pct ?? 100) / 100) * billable * 10) / 10;
      const mine = assignments.filter((a) => a.staffId === s.id);
      const total = mine.reduce((x, a) => x + a.hoursPerWeek, 0);
      const util = capacity ? Math.round((total / capacity) * 100) : 0;
      const name = s.display_name || s.full_name;
      return {
        id: s.id, name,
        role: (s.role_id && roleName.get(s.role_id)) || '—',
        access: ACCESS_BY_ROLE[memberRole.get(s.id)?.role] || 'viewer',
        color: s.color || '#52617A', capacity, initials: initialsOf(name), email: s.email || '',
        assign: mine.map((a) => {
          const pr = projById.get(a.projectId);
          return {
            pid: a.projectId, code: pr?.code || '', name: pr?.name || '—', color: pr?.color || 'slate',
            phase: a.workItemId ? titleById.get(a.workItemId) || '' : 'Proyecto completo',
            hours: weekDates.map(() => a.hoursPerWeek),
          };
        }),
        pct: weekDates.map(() => util),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  projectsOut.forEach((p) => {
    p.assigned = new Set(assignments.filter((a) => a.projectId === p.id).map((a) => a.staffId)).size;
  });

  // Etapas como "fases" del flujo de trabajo (peso y rol por defecto en settings)
  const phaseCfg = (settingsMap.get(K.phaseConfig) as Record<string, { w?: number; defaultRole?: string }>) || {};
  const phasesCfg = mtypes.map((m) => ({
    key: m.id, name: m.name,
    w: phaseCfg[m.id]?.w ?? Math.round((1 / Math.max(mtypes.length, 1)) * 100) / 100,
    defaultRole: phaseCfg[m.id]?.defaultRole,
  }));

  // Plantillas: las de pm.templates (versión vigente) como cronograma, con fechas
  // tentativas desde hoy; más las guardadas desde la interfaz.
  const today = new Date().toISOString().slice(0, 10);
  const scheduleTemplates: PhaseTemplate[] = tpls.flatMap((t) => {
    const v = tplVersions.find((x) => x.template_id === t.id);
    if (!v) return [];
    const its = tplItems.filter((i) => i.version_id === v.id).sort((a, b) => a.sort_order - b.sort_order);
    const toNode = (i: Row, depth: number): ParsedNode => {
      const start = addWorkdays(today, i.offset_workdays || 0);
      const days = Number(i.standard_workdays) || 0;
      const kids = its.filter((c) => c.parent_id === i.id).map((c) => toNode(c, depth + 1));
      return {
        title: i.title,
        level: (['phase', 'subphase', 'task', 'subtask'] as const)[Math.min(depth, 3)],
        start, end: days ? addWorkdays(start, days - 1) : start, durationDays: days || null,
        isMilestone: i.class === 'milestone', responsible: '', srcId: i.id, deps: [], children: kids,
      };
    };
    return [{ id: t.id, name: t.name, phases: [], kind: 'schedule' as const, readonly: true,
      nodes: its.filter((i) => !i.parent_id).map((i) => toNode(i, 0)) }];
  });
  const uiTemplates = (settingsMap.get(K.templates) as PhaseTemplate[]) || [];

  const spans = projectsOut.filter((p) => p.sAbs && p.eAbs).flatMap((p) => [Math.floor(p.sAbs), Math.ceil(p.eAbs)]);

  const store: Store = {
    projects: projectsOut,
    staff,
    milestones: [],
    deliverables: [],
    phases: phasesCfg,
    templates: [...scheduleTemplates, ...uiTemplates],
    assignments,
    roles: roles.map((r): Role => ({ id: r.id, name: r.name, sort: Number(r.sort_order) || 0, overheadPct: Number(r.overhead_pct) || 0 })),
    rolePhaseHours: (settingsMap.get(K.rolePhaseHours) as RolePhaseHours[]) || [],
    overhead: (settingsMap.get(K.overhead) as Overhead[]) || [],
    weekDates,
    tlStart: spans.length ? Math.min(...spans) : 2025 * 12,
    tlEnd: (spans.length ? Math.max(...spans) : 2028 * 12) + 1,
    billableHoursPerWeek: billable,
  };

  return {
    store,
    ctx: {
      wsId, teamId: teams[0]?.id ?? null, billable, moduleIds, moduleOf, stateByGroup,
      roleIdByName: new Map(roles.map((r) => [r.name, r.id])), settings: settingsMap,
    },
  };
}

// ---------------------------------------------------------------------------
// Escritura. La interfaz es optimista: los errores se reportan por onError
// (aviso al usuario) en lugar de perderse en silencio.
// ---------------------------------------------------------------------------
export class PmWriter {
  constructor(
    private sb: SupabaseClient,
    private ctx: PmContext,
    private onError: (msg: string) => void,
  ) {}

  private get pm() { return this.sb.schema('pm'); }
  private run(label: string, p: PromiseLike<{ error: any }>) {
    return Promise.resolve(p).then(
      ({ error }) => { if (error) this.onError(`${label}: ${error.message}`); },
      (e) => this.onError(`${label}: ${(e as Error).message}`),
    );
  }
  isModule(id: string | null) { return !!id && this.ctx.moduleIds.has(id); }
  get billable() { return this.ctx.billable; }

  // ---- catálogos por nombre (crea si no existe; solo admin) ----
  private async lookupId(kind: string, name: string): Promise<string | null> {
    if (!name || name === '—') return null;
    const { data } = await this.pm.from('lookups').select('id').eq('workspace_id', this.ctx.wsId).eq('kind', kind).ilike('name', name).limit(1);
    if (data?.[0]) return data[0].id;
    const { data: ins } = await this.pm.from('lookups').insert({ workspace_id: this.ctx.wsId, kind, name }).select('id').single();
    return ins?.id ?? null;
  }
  private async macroId(name: string): Promise<string | null> {
    if (!name || name === '—') return null;
    const { data } = await this.pm.from('macroprojects').select('id').eq('workspace_id', this.ctx.wsId).ilike('name', name).limit(1);
    if (data?.[0]) return data[0].id;
    const { data: ins } = await this.pm.from('macroprojects').insert({ workspace_id: this.ctx.wsId, name }).select('id').single();
    return ins?.id ?? null;
  }
  private async roleId(name: string): Promise<string | null> {
    if (!name || name === '—') return null;
    const known = this.ctx.roleIdByName.get(name);
    if (known) return known;
    const { data } = await this.pm.from('roles').insert({ workspace_id: this.ctx.wsId, name }).select('id').single();
    if (data?.id) this.ctx.roleIdByName.set(name, data.id);
    return data?.id ?? null;
  }

  // ---- proyectos ----
  async saveProject(p: { id: string; code?: string; name: string; client?: string; cat?: string; status?: Status }, isNew: boolean) {
    const row: Row = {
      name: p.name, code: p.code || null,
      macroproject_id: await this.macroId(p.client || ''),
      project_type_id: await this.lookupId('project_type', p.cat || ''),
    };
    if (p.status) row.state_id = this.ctx.stateByGroup.project[GROUP_BY_STATUS[p.status]] ?? null;
    if (row.state_id === null) delete row.state_id;
    if (isNew) {
      await this.run('No se pudo crear el proyecto',
        this.pm.from('projects').insert({ id: p.id, workspace_id: this.ctx.wsId, team_id: this.ctx.teamId, ...row }));
    } else {
      await this.run('No se pudo guardar el proyecto', this.pm.from('projects').update(row).eq('id', p.id));
    }
  }
  setProjectDeleted(id: string, deleted: boolean) {
    return this.run('No se pudo eliminar el proyecto',
      this.pm.from('projects').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id));
  }

  // Proyecto nuevo desde un cronograma (PDF o plantilla): una etapa del primer
  // tipo de etapa + sus ítems + dependencias.
  async importProject(
    project: { code: string; name: string; client: string; category: string },
    nodes: ParsedNode[],
  ): Promise<string> {
    const id = crypto.randomUUID();
    await this.saveProject({ id, code: project.code, name: project.name, client: project.client, cat: project.category }, true);
    const { data: mt } = await this.pm.from('module_types').select('id').eq('workspace_id', this.ctx.wsId).order('sort_order').limit(1);
    let moduleId: string | null = null;
    if (mt?.[0]) {
      moduleId = crypto.randomUUID();
      const { error } = await this.pm.from('modules').insert({ id: moduleId, project_id: id, module_type_id: mt[0].id, iteration: 1 });
      if (error) throw error;
    }
    const idOf = new Map<ParsedNode, string>();
    const bySrc = new Map<string, string>();
    const walkIds = (arr: ParsedNode[]) => arr.forEach((n) => {
      const u = crypto.randomUUID(); idOf.set(n, u); if (n.srcId) bySrc.set(n.srcId, u); walkIds(n.children);
    });
    walkIds(nodes);
    const rows: Row[] = [];
    const rels: Row[] = [];
    const walk = (arr: ParsedNode[], parentId: string | null) =>
      arr.forEach((n, i) => {
        const wid = idOf.get(n)!;
        rows.push({
          id: wid, project_id: id, module_id: moduleId, parent_id: parentId,
          class: n.isMilestone ? 'milestone' : n.children.length ? 'epic' : 'task',
          name: n.title, start_date: n.start, target_date: n.end, sort_order: i,
          duration_workdays: n.durationDays ?? null,
        });
        (n.deps || []).forEach((d) => {
          const from = bySrc.get(d.srcId);
          if (from) rels.push({ from_id: from, to_id: wid, type: String(d.type).toLowerCase(), lag_workdays: d.lag || 0 });
        });
        walk(n.children, wid);
      });
    walk(nodes, null);
    if (rows.length) {
      const { error } = await this.pm.from('work_items').insert(rows);
      if (error) throw error;
    }
    if (rels.length) await this.run('No se pudieron guardar las dependencias', this.pm.from('work_item_relations').insert(rels));
    return id;
  }

  // ---- árbol ----
  setProgress(id: string, progress: number) {
    if (this.isModule(id)) return;
    const st = this.ctx.stateByGroup.work_item[progress >= 100 ? 'completed' : progress > 0 ? 'started' : 'unstarted'];
    return this.run('No se pudo actualizar el avance',
      this.pm.from('work_items').update({ progress, ...(st ? { state_id: st } : {}) }).eq('id', id));
  }
  // milestoneChanged: solo entonces se toca el tipo (no se pisa entregable/incidencia).
  updateNode(n: WorkItem, milestoneChanged = false) {
    if (this.isModule(n.id)) {
      return this.run('No se pudo guardar la etapa',
        this.pm.from('modules').update({ name: n.title, start_date: n.start, target_date: n.end }).eq('id', n.id));
    }
    const patch: Row = { name: n.title, start_date: n.start, target_date: n.end };
    if (milestoneChanged) Object.assign(patch, { class: n.isMilestone ? 'milestone' : 'task', type_id: null });
    return this.run('No se pudo guardar la tarea', this.pm.from('work_items').update(patch).eq('id', n.id));
  }
  setDates(id: string, start: string | null, end: string | null) {
    const table = this.isModule(id) ? 'modules' : 'work_items';
    return this.run('No se pudieron mover las fechas', this.pm.from(table).update({ start_date: start, target_date: end }).eq('id', id));
  }
  addNode(n: WorkItem) {
    const parentIsModule = this.isModule(n.parentId);
    const moduleId = parentIsModule ? n.parentId : n.parentId ? this.ctx.moduleOf.get(n.parentId) ?? null : null;
    this.ctx.moduleOf.set(n.id, moduleId);
    return this.run('No se pudo crear la tarea', this.pm.from('work_items').insert({
      id: n.id, project_id: n.projectId, module_id: moduleId, parent_id: parentIsModule ? null : n.parentId,
      class: classFor(n.level, n.isMilestone), name: n.title, start_date: n.start, target_date: n.end, sort_order: n.sort,
    }));
  }
  // Borrado lógico del nodo y sus descendientes (deshacer = deleted=false).
  setNodeDeleted(n: WorkItem, deleted: boolean) {
    const at = deleted ? new Date().toISOString() : null;
    const ids: string[] = [];
    const walk = (x: WorkItem) => { if (!this.isModule(x.id)) ids.push(x.id); x.children.forEach(walk); };
    walk(n);
    const jobs: PromiseLike<unknown>[] = [];
    if (this.isModule(n.id)) jobs.push(this.run('No se pudo eliminar la etapa', this.pm.from('modules').update({ deleted_at: at }).eq('id', n.id)));
    if (ids.length) jobs.push(this.run('No se pudo eliminar', this.pm.from('work_items').update({ deleted_at: at }).in('id', ids)));
    return Promise.all(jobs);
  }
  async setDeps(itemId: string, deps: WorkDep[]) {
    if (this.isModule(itemId)) return;
    const { error } = await this.pm.from('work_item_relations').delete().eq('to_id', itemId).in('type', ['fs', 'ss', 'ff', 'sf']);
    if (error) return this.onError(`No se pudieron guardar las dependencias: ${error.message}`);
    const rows = deps.filter((d) => !this.isModule(d.id)).map((d) => ({ from_id: d.id, to_id: itemId, type: d.type.toLowerCase(), lag_workdays: d.lag || 0 }));
    if (rows.length) await this.run('No se pudieron guardar las dependencias', this.pm.from('work_item_relations').insert(rows));
  }

  // ---- personas ----
  async savePerson(s: Staff, isNew: boolean) {
    const row: Row = {
      full_name: s.name, email: s.email || null, color: s.color,
      role_id: await this.roleId(s.role),
      capacity_pct: this.ctx.billable ? Math.round((s.capacity / this.ctx.billable) * 1000) / 10 : 100,
    };
    if (isNew) {
      const { error } = await this.pm.from('people').insert({ id: s.id, ...row });
      if (error) return this.onError(`No se pudo crear la persona: ${error.message}`);
    } else {
      await this.run('No se pudo guardar la persona', this.pm.from('people').update(row).eq('id', s.id));
    }
    await this.run('No se pudo guardar el acceso', this.pm.from('workspace_members').upsert(
      { workspace_id: this.ctx.wsId, person_id: s.id, role: ROLE_BY_ACCESS[s.access] || 'member', is_active: true },
      { onConflict: 'workspace_id,person_id' }));
  }
  setPersonActive(id: string, active: boolean) {
    return Promise.all([
      this.run('No se pudo actualizar la persona', this.pm.from('people').update({ active }).eq('id', id)),
      this.run('No se pudo actualizar el acceso', this.pm.from('workspace_members').update({ is_active: active }).eq('workspace_id', this.ctx.wsId).eq('person_id', id)),
    ]);
  }

  // ---- asignaciones ----
  addAssignment(a: ProjectAssignment) {
    return this.run('No se pudo asignar', this.pm.from('assignments').insert({
      id: a.id, project_id: a.projectId, person_id: a.staffId,
      module_id: this.isModule(a.workItemId) ? a.workItemId : null,
      allocation_pct: this.ctx.billable ? Math.round((a.hoursPerWeek / this.ctx.billable) * 1000) / 10 : 0,
      status: 'active',
    }));
  }
  setAssignmentActive(id: string, active: boolean) {
    return this.run('No se pudo actualizar la asignación',
      this.pm.from('assignments').update({ status: active ? 'active' : 'ended' }).eq('id', id));
  }

  // ---- roles ----
  async addRole(r: Role) {
    const { data, error } = await this.pm.from('roles').insert({ workspace_id: this.ctx.wsId, name: r.name, sort_order: r.sort }).select('id').single();
    if (error) return this.onError(`No se pudo crear el rol: ${error.message}`);
    this.ctx.roleIdByName.set(r.name, data.id);
    return data.id as string;
  }
  updateRole(id: string, patch: { name?: string; overheadPct?: number }) {
    const row: Row = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.overheadPct !== undefined) row.overhead_pct = patch.overheadPct;
    return this.run('No se pudo guardar el rol', this.pm.from('roles').update(row).eq('id', id));
  }
  deactivateRole(id: string) {
    return this.run('No se pudo quitar el rol', this.pm.from('roles').update({ active: false }).eq('id', id));
  }

  // ---- etapas (tipos) ----
  async addModuleType(name: string, sort: number): Promise<string | null> {
    const { data, error } = await this.pm.from('module_types').insert({ workspace_id: this.ctx.wsId, name, sort_order: sort }).select('id').single();
    if (error) { this.onError(`No se pudo crear la etapa: ${error.message}`); return null; }
    return data.id;
  }
  renameModuleType(id: string, name: string) {
    return this.run('No se pudo renombrar la etapa', this.pm.from('module_types').update({ name }).eq('id', id));
  }
  removeModuleType(id: string) {
    return this.run('No se pudo quitar la etapa (puede estar en uso)', this.pm.from('module_types').delete().eq('id', id));
  }

  // ---- ajustes ----
  putSetting(key: keyof typeof K, value: unknown) {
    this.ctx.settings.set(K[key], value);
    if (key === 'billable') this.ctx.billable = Number(value) || this.ctx.billable;
    return this.run('No se pudo guardar el ajuste', this.pm.from('settings').upsert(
      { workspace_id: this.ctx.wsId, key: K[key], value: value as any }, { onConflict: 'workspace_id,key' }));
  }
}
