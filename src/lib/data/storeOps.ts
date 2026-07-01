// Pure helpers that operate on the Store — timeline layout and progress rollups.
// Ported from the prototype's layoutPhases / recomputeProgress / phaseWeight.

import { isoFromAbs } from './dates';
import type { Project, Store } from './types';

export function phaseWeight(store: Store, key: string): number {
  const p = store.phases.find((x) => x.key === key);
  return p ? p.w : 0.2;
}

// Re-distribute a project's phases across [sAbs, eAbs] proportional to weights.
export function layoutPhases(store: Store, pr: Project, sAbs: number, eAbs: number): void {
  const span = Math.max(0.5, eAbs - sAbs);
  let cur = sAbs;
  let totW = 0;
  pr.phases.forEach((ph) => (totW += phaseWeight(store, ph.key)));
  pr.phases.forEach((ph) => {
    const w = phaseWeight(store, ph.key);
    const pe = cur + span * (w / totW);
    ph.sAbs = cur;
    ph.eAbs = pe;
    ph.start = isoFromAbs(cur);
    ph.end = isoFromAbs(pe);
    cur = pe;
  });
}

// Recompute per-phase progress from deliverable completion, then roll up to the
// project's overall progress weighted by phase weight.
export function recomputeProgress(store: Store): void {
  store.projects.forEach((pr) => {
    pr.phases.forEach((ph) => {
      const dels = store.deliverables.filter((d) => d.pid === pr.id && d.phase === ph.key);
      if (dels.length) {
        ph.progress = Math.round((dels.filter((d) => d.done).length / dels.length) * 100);
      }
    });
    let totW = 0;
    let acc = 0;
    pr.phases.forEach((ph) => {
      const w = phaseWeight(store, ph.key);
      totW += w;
      acc += ph.progress * w;
    });
    pr.overall = totW ? Math.round(acc / totW) : 0;
  });
}

export function nextCode(store: Store): string {
  const codes = store.projects.map((p) => parseInt(p.code)).filter((n) => !isNaN(n));
  return String(Math.max(25000, ...codes) + 1);
}

// Recompute the overall timeline bounds from all project spans.
export function recomputeTimeline(store: Store): void {
  if (!store.projects.length) return;
  store.tlStart = Math.min(...store.projects.map((p) => Math.floor(p.sAbs)));
  store.tlEnd = Math.max(...store.projects.map((p) => Math.ceil(p.eAbs))) + 1;
}
