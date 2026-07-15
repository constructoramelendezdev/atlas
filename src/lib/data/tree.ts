// Shared work-item tree math (used by repository, store and seed).

import type { WorkItem } from './types';

// Container (phase/subphase) dates follow their descendants: start = earliest
// child start, end = latest child end. Keeps phase bars honest after task edits.
export function rollupDates(n: WorkItem): { s: string | null; e: string | null } {
  if (!n.children.length) return { s: n.start, e: n.end };
  let s: string | null = null;
  let e: string | null = null;
  n.children.forEach((c) => {
    const r = rollupDates(c);
    if (r.s && (!s || r.s < s)) s = r.s;
    if (r.e && (!e || r.e > e)) e = r.e;
  });
  if (s) n.start = s;
  if (e) n.end = e;
  return { s: n.start, e: n.end };
}
