'use client';

// Loads the Store straight from Supabase (no fabrication): projects + their
// work_items tree, staff, workflow phases, templates, settings. Falls back to
// local sample data only when Supabase isn't configured.

import type { SupabaseClient } from '@supabase/supabase-js';
import { buildSeedStore } from './seed';
import { mfloat } from './dates';
import { rollupDates } from './tree';
import type { Phase, PhaseTemplate, Project, Staff, Store, WorkItem } from './types';
import type { ParsedNode } from '../import/parseSchedule';

export interface LoadResult {
  store: Store;
  source: 'supabase' | 'local';
}

// 9 rolling weeks from this week's Monday, for the capacity grid header.
function currentWeeks(): string[] {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - day);
  const out: string[] = [];
  for (let i = 0; i < 9; i++) {
    out.push(new Date(d.getTime() + i * 7 * 864e5).toISOString().slice(0, 10));
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildTree(rows: any[]): WorkItem[] {
  const map = new Map<string, WorkItem>();
  rows.forEach((r) =>
    map.set(r.id, {
      id: r.id,
      projectId: r.project_id,
      parentId: r.parent_id,
      level: r.level,
      title: r.title,
      start: r.start_date,
      end: r.end_date,
      progress: r.progress ?? 0,
      isMilestone: !!r.is_milestone,
      assignee: r.assignee_id,
      responsible: r.responsible,
      deps: Array.isArray(r.deps) ? r.deps : [],
      sort: r.sort ?? 0,
      children: [],
    }),
  );
  const roots: WorkItem[] = [];
  map.forEach((n) => {
    if (n.parentId && map.has(n.parentId)) map.get(n.parentId)!.children.push(n);
    else roots.push(n);
  });
  const sortRec = (arr: WorkItem[]) => {
    arr.sort((a, b) => a.sort - b.sort);
    arr.forEach((c) => sortRec(c.children));
  };
  sortRec(roots);
  return roots;
}

// Roll a tree's progress upward (avg of children); leaves keep their own value.
function rollup(n: WorkItem): number {
  if (!n.children.length) return n.progress;
  let sum = 0;
  n.children.forEach((c) => (sum += rollup(c)));
  n.progress = Math.round(sum / n.children.length);
  return n.progress;
}

function phasesFromTree(tree: WorkItem[]): Phase[] {
  return tree
    .filter((n) => n.start && n.end)
    .map((n) => ({
      key: n.title.slice(0, 6),
      name: n.title,
      start: n.start!,
      end: n.end!,
      sAbs: mfloat(n.start!),
      eAbs: mfloat(n.end!),
      progress: n.progress,
    }));
}

export async function loadStore(sb: SupabaseClient | null): Promise<LoadResult> {
  if (!sb) return { store: buildSeedStore(), source: 'local' };
  try {
    const [projRes, staffRes, wfRes, tplRes, wiRes, setRes, asgRes, rolesRes, rphRes, ohRes] = await Promise.all([
      sb.from('projects').select('*').order('code', { ascending: true }),
      sb.from('staff').select('*').order('created_at', { ascending: true }),
      sb.from('workflow_phases').select('*').order('sort', { ascending: true }),
      sb.from('phase_templates').select('*').order('created_at', { ascending: true }),
      sb.from('work_items').select('*').order('sort', { ascending: true }),
      sb.from('settings').select('*'),
      sb.from('assignments').select('*'),
      sb.from('roles').select('*').order('sort', { ascending: true }),
      sb.from('role_phase_hours').select('*'),
      sb.from('overhead').select('*'),
    ]);
    if (projRes.error) throw projRes.error;

    const wiByProject = new Map<string, unknown[]>();
    (wiRes.data || []).forEach((r) => {
      const arr = wiByProject.get(r.project_id) || [];
      arr.push(r);
      wiByProject.set(r.project_id, arr);
    });

    const projects: Project[] = (projRes.data || []).map((p) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tree = buildTree((wiByProject.get(p.id) as any[]) || []);
      tree.forEach(rollup);
      tree.forEach(rollupDates);
      const phases = phasesFromTree(tree);
      // when a schedule exists, the project span follows the actual tasks —
      // the projects row's start/end go stale after task edits (the 2015 bug)
      const start = phases.length
        ? phases.reduce((m, x) => (x.start < m ? x.start : m), phases[0].start)
        : p.start_date || '2026-01-01';
      const end = phases.length
        ? phases.reduce((m, x) => (x.end > m ? x.end : m), phases[0].end)
        : p.end_date || '2026-12-31';
      const sAbs = phases.length ? Math.min(...phases.map((x) => x.sAbs)) : mfloat(start);
      const eAbs = phases.length ? Math.max(...phases.map((x) => x.eAbs)) : mfloat(end);
      const overall = phases.length
        ? Math.round(phases.reduce((a, x) => a + x.progress, 0) / phases.length)
        : 0;
      return {
        id: p.id,
        code: p.code || '',
        name: p.name,
        client: p.client || '—',
        cat: p.category || 'Residencial',
        color: p.color || 'red',
        status: (p.status || 'Active') as Project['status'],
        start,
        end,
        sAbs,
        eAbs,
        phases,
        overall,
        assigned: 0,
        tree,
      };
    });

    const weekDates = currentWeeks();
    const assignments = (asgRes.data || []).map((a) => ({
      id: a.id,
      projectId: a.project_id,
      staffId: a.staff_id,
      workItemId: a.work_item_id,
      hoursPerWeek: Number(a.hours_per_week) || 0,
    }));
    const projById = new Map(projects.map((p) => [p.id, p]));
    const wiTitleById = new Map<string, string>();
    projects.forEach((p) => {
      const walk = (arr: WorkItem[]) => arr.forEach((n) => { wiTitleById.set(n.id, n.title); walk(n.children); });
      walk(p.tree);
    });

    const staff: Staff[] = (staffRes.data || []).map((s) => {
      const capacity = s.capacity ?? 42;
      const mine = assignments.filter((a) => a.staffId === s.id);
      const assign = mine.map((a) => {
        const pr = projById.get(a.projectId);
        return {
          pid: a.projectId,
          code: pr?.code || '',
          name: pr?.name || '—',
          color: pr?.color || 'slate',
          phase: a.workItemId ? wiTitleById.get(a.workItemId) || '' : 'Proyecto completo',
          hours: weekDates.map(() => a.hoursPerWeek),
        };
      });
      const totalH = mine.reduce((x, a) => x + a.hoursPerWeek, 0);
      const util = capacity ? Math.round((totalH / capacity) * 100) : 0;
      return {
        id: s.id,
        name: s.name,
        role: s.role || 'Diseñador',
        access: (s.access || 'staff') as Staff['access'],
        color: s.color || '#52617A',
        capacity,
        initials: (s.name || '?').trim().split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase(),
        email: s.email || '',
        assign,
        pct: weekDates.map(() => util),
      };
    });
    projects.forEach((p) => {
      p.assigned = new Set(assignments.filter((a) => a.projectId === p.id).map((a) => a.staffId)).size;
    });

    const templates: PhaseTemplate[] = (tplRes.data || []).map((t) => ({
      id: t.id,
      name: t.name,
      phases: Array.isArray(t.phases) ? t.phases : [],
      kind: (t.kind as 'workflow' | 'schedule') || 'workflow',
      nodes: Array.isArray(t.nodes) ? t.nodes : undefined,
    }));

    const settingRow = (setRes.data || []).find((r) => r.key === 'billable_hours_per_week');
    const billable = settingRow ? Number(settingRow.value) || 42 : 42;

    const spans = projects.flatMap((p) => [Math.floor(p.sAbs), Math.ceil(p.eAbs)]);
    const tlStart = spans.length ? Math.min(...spans) : 2025 * 12;
    const tlEnd = (spans.length ? Math.max(...spans) : 2028 * 12) + 1;

    return {
      store: {
        projects,
        staff,
        milestones: [],
        deliverables: [],
        phases: (wfRes.data || []).map((w) => ({ key: w.key, name: w.name, w: Number(w.weight), defaultRole: w.default_role || undefined })),
        templates,
        assignments,
        roles: (rolesRes.data || []).map((r) => ({ id: r.id, name: r.name, sort: r.sort ?? 0, overheadPct: Number(r.overhead_pct) || 0 })),
        rolePhaseHours: (rphRes.data || []).map((r) => ({ role: r.role, phaseKey: r.phase_key, hours: Number(r.hours) || 0 })),
        overhead: (ohRes.data || []).map((o) => ({ id: o.id, staffId: o.staff_id, start: o.start_date, end: o.end_date, pct: Number(o.pct) || 0, note: o.note || '' })),
        weekDates,
        tlStart,
        tlEnd,
        billableHoursPerWeek: billable,
      },
      source: 'supabase',
    };
  } catch {
    return { store: buildSeedStore(), source: 'local' };
  }
}

// ---- write helpers (best-effort; UI is optimistic) -------------------------
const swallow = () => {};
export function insertRow(sb: SupabaseClient | null, table: string, row: Record<string, unknown>) {
  if (sb) sb.from(table).insert(row).then(swallow, swallow);
}
// Batch insert in one request — rows must be ordered parents-first when the
// table has a self-referencing FK (work_items.parent_id).
export function insertRows(sb: SupabaseClient | null, table: string, rows: Record<string, unknown>[]) {
  if (sb && rows.length) sb.from(table).insert(rows).then(swallow, swallow);
}
export function updateRow(
  sb: SupabaseClient | null,
  table: string,
  match: Record<string, unknown>,
  patch: Record<string, unknown>,
) {
  if (sb) sb.from(table).update(patch).match(match).then(swallow, swallow);
}
export function deleteRow(sb: SupabaseClient | null, table: string, match: Record<string, unknown>) {
  if (sb) sb.from(table).delete().match(match).then(swallow, swallow);
}

// Persist an imported project + its parsed tree. Returns the new project id.
export async function persistImportedProject(
  sb: SupabaseClient,
  project: { code: string; name: string; client: string; category: string; color: string; start: string; end: string },
  nodes: ParsedNode[],
): Promise<string> {
  const { data, error } = await sb
    .from('projects')
    .insert({
      code: project.code,
      name: project.name,
      client: project.client,
      category: project.category,
      color: project.color,
      status: 'Active',
      start_date: project.start,
      end_date: project.end,
    })
    .select('id')
    .single();
  if (error) throw error;
  const projectId = data.id as string;

  // pass 1: assign a uuid to each node + map its MS Project src-id
  const idOf = new Map<ParsedNode, string>();
  const bySrc = new Map<string, string>();
  const walkIds = (arr: ParsedNode[]) => arr.forEach((n) => { const u = crypto.randomUUID(); idOf.set(n, u); if (n.srcId) bySrc.set(n.srcId, u); walkIds(n.children); });
  walkIds(nodes);

  // pass 2: flatten with resolved dependencies
  const flat: Record<string, unknown>[] = [];
  const walk = (arr: ParsedNode[], parentId: string | null) => {
    arr.forEach((n, i) => {
      const id = idOf.get(n)!;
      const deps = (n.deps || [])
        .map((d) => ({ id: bySrc.get(d.srcId), type: d.type, lag: d.lag }))
        .filter((d) => d.id);
      flat.push({
        id, project_id: projectId, parent_id: parentId, level: n.level, title: n.title,
        start_date: n.start, end_date: n.end, progress: 0, is_milestone: n.isMilestone,
        responsible: n.responsible, deps, sort: i,
      });
      walk(n.children, id);
    });
  };
  walk(nodes, null);
  if (flat.length) {
    const { error: wiErr } = await sb.from('work_items').insert(flat);
    if (wiErr) throw wiErr;
  }
  return projectId;
}
