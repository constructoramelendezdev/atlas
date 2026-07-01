// Project-management rules engine (pure). Given a work-item tree with
// dependencies, task completion and "today", it derives each task's status and
// a projected schedule (slip / carry-over propagation).

import type { WorkItem } from '../data/types';

export type TaskStatus = 'done' | 'blocked' | 'overdue' | 'at_risk' | 'in_progress' | 'ready';

export interface TaskComputed {
  status: TaskStatus;
  projectedStart: string | null;
  projectedEnd: string | null;
  delayDays: number; // projected end − planned end, clamped ≥ 0
}

const DAY = 86400000;
const toDays = (iso: string | null): number | null => (iso ? Math.floor(Date.parse(iso) / DAY) : null);
const fromDays = (d: number): string => new Date(d * DAY).toISOString().slice(0, 10);

// severity for rolling a container's status up from its children
const SEVERITY: TaskStatus[] = ['overdue', 'blocked', 'at_risk', 'in_progress', 'ready', 'done'];
const worse = (a: TaskStatus, b: TaskStatus) => (SEVERITY.indexOf(a) <= SEVERITY.indexOf(b) ? a : b);

export function flattenItems(tree: WorkItem[]): WorkItem[] {
  const out: WorkItem[] = [];
  const walk = (arr: WorkItem[]) => arr.forEach((n) => { out.push(n); walk(n.children); });
  walk(tree);
  return out;
}

export function computeRules(tree: WorkItem[], todayISO: string): Map<string, TaskComputed> {
  const items = flattenItems(tree);
  const byId = new Map(items.map((n) => [n.id, n]));
  const today = toDays(todayISO)!;
  const result = new Map<string, TaskComputed>();
  const leafMemo = new Map<string, TaskComputed>();
  const visiting = new Set<string>();

  const isLeaf = (n: WorkItem) => n.children.length === 0;

  function computeLeaf(n: WorkItem): TaskComputed {
    const cached = leafMemo.get(n.id);
    if (cached) return cached;
    if (visiting.has(n.id)) {
      // dependency cycle — fall back to planned dates
      return { status: 'ready', projectedStart: n.start, projectedEnd: n.end, delayDays: 0 };
    }
    visiting.add(n.id);

    const pStart = toDays(n.start);
    const pEnd = toDays(n.end);
    const dur = pStart !== null && pEnd !== null ? Math.max(0, pEnd - pStart) : 0;
    const done = n.progress >= 100;

    // predecessor projected ends
    let earliest = pStart ?? today;
    let anyPredIncomplete = false;
    let anyPredOverdue = false;
    for (const d of n.deps || []) {
      const pred = byId.get(d.id);
      if (!pred) continue;
      const pc = isLeaf(pred) ? computeLeaf(pred) : null;
      const predEnd = pc ? toDays(pc.projectedEnd) : toDays(pred.end);
      const predStart = pc ? toDays(pc.projectedStart) : toDays(pred.start);
      const base = d.type === 'SS' ? (predStart ?? earliest) : (predEnd ?? earliest);
      earliest = Math.max(earliest, base + (d.lag || 0));
      if (pred.progress < 100) anyPredIncomplete = true;
      if (pred.progress < 100 && toDays(pred.end) !== null && toDays(pred.end)! < today) anyPredOverdue = true;
    }

    let ps: number | null;
    let pe: number | null;
    if (done) {
      ps = pStart;
      pe = pEnd;
    } else {
      ps = pStart !== null ? Math.max(pStart, earliest) : earliest;
      pe = ps + dur;
      if (pe < today) pe = today; // carry over unfinished work to at least today
    }

    let status: TaskStatus;
    if (done) status = 'done';
    else if (anyPredIncomplete) status = 'blocked';
    else if (pEnd !== null && pEnd < today) status = 'overdue';
    else if (anyPredOverdue || (pStart !== null && ps !== null && ps > pStart)) status = 'at_risk';
    else if (n.progress > 0) status = 'in_progress';
    else status = 'ready';

    const delayDays = pEnd !== null && pe !== null ? Math.max(0, pe - pEnd) : 0;
    const out: TaskComputed = {
      status,
      projectedStart: ps !== null ? fromDays(ps) : n.start,
      projectedEnd: pe !== null ? fromDays(pe) : n.end,
      delayDays,
    };
    visiting.delete(n.id);
    leafMemo.set(n.id, out);
    return out;
  }

  // leaves first
  items.filter(isLeaf).forEach((n) => result.set(n.id, computeLeaf(n)));

  // roll containers up from their descendant leaves
  function rollup(n: WorkItem): TaskComputed {
    if (isLeaf(n)) return result.get(n.id)!;
    const kids = n.children.map(rollup);
    let status = kids.reduce((acc, k) => worse(acc, k.status), 'done' as TaskStatus);
    // a container with no started work is 'ready', not 'done'
    if (status === 'done' && n.progress < 100) status = 'ready';
    const ends = kids.map((k) => toDays(k.projectedEnd)).filter((x): x is number => x !== null);
    const starts = kids.map((k) => toDays(k.projectedStart)).filter((x): x is number => x !== null);
    const delay = Math.max(0, ...kids.map((k) => k.delayDays));
    const out: TaskComputed = {
      status,
      projectedStart: starts.length ? fromDays(Math.min(...starts)) : n.start,
      projectedEnd: ends.length ? fromDays(Math.max(...ends)) : n.end,
      delayDays: delay,
    };
    result.set(n.id, out);
    return out;
  }
  tree.forEach(rollup);

  return result;
}

// Patches (leaf tasks whose projected schedule differs from the planned one).
export function reschedulePatches(
  tree: WorkItem[],
  todayISO: string,
): { id: string; start: string | null; end: string | null }[] {
  const computed = computeRules(tree, todayISO);
  return flattenItems(tree)
    .filter((n) => n.children.length === 0)
    .map((n) => {
      const c = computed.get(n.id)!;
      return { id: n.id, start: c.projectedStart, end: c.projectedEnd, changed: c.projectedStart !== n.start || c.projectedEnd !== n.end };
    })
    .filter((p) => p.changed)
    .map(({ id, start, end }) => ({ id, start, end }));
}

export const STATUS_ES: Record<TaskStatus, string> = {
  done: 'Completada',
  blocked: 'Bloqueada',
  overdue: 'Vencida',
  at_risk: 'En riesgo',
  in_progress: 'En curso',
  ready: 'Lista',
};

export const STATUS_COLOR: Record<TaskStatus, [string, string]> = {
  done: ['#0A6553', '#E8F5EF'],
  blocked: ['#8F2566', '#FADEF0'],
  overdue: ['#9A1118', '#FCE7E8'],
  at_risk: ['#9A5A00', '#FBEFD8'],
  in_progress: ['#1B4894', '#DEE8FA'],
  ready: ['#52617A', '#EDEFF2'],
};
