// Parses a Microsoft Project "Cronograma" PDF export into a work-item tree,
// keeping only rows whose "Responsables (empresa)" column contains a target
// code (default GDIS) plus their ancestor phases/subphases.
//
// The layout is positional: columns are x-ranges, hierarchy is the indentation
// (x0) of the task-name column. Validated against the Sinara schedule.
//
// `scheduleFromPages` is the pure, environment-agnostic core: it takes text
// fragments already extracted (per page) and returns the tree. Both the browser
// and the (legacy) Node path feed it, so the extraction engine can differ while
// the parsing logic stays identical.

export interface Frag {
  x: number;
  y: number;
  s: string;
}

export interface ParsedNode {
  title: string;
  level: 'phase' | 'subphase' | 'task' | 'subtask';
  start: string | null; // ISO yyyy-mm-dd
  end: string | null;
  durationDays: number | null;
  isMilestone: boolean;
  responsible: string;
  children: ParsedNode[];
}

export interface ParsedSchedule {
  projectName: string;
  responsibleCode: string;
  nodes: ParsedNode[]; // top-level phases
  taskCount: number;
}

interface Row {
  name: string;
  nameX: number | null;
  durStart: string;
  fin: string;
  resp: string;
  level: number;
  start: string | null;
  end: string | null;
  dur: number | null;
  path: number[];
}

const LEVELS = ['phase', 'subphase', 'task', 'subtask'] as const;

function isoDate(d: string | undefined): string | null {
  if (!d) return null;
  const m = d.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  const [, dd, mm, yy] = m;
  let year = parseInt(yy, 10);
  if (year < 80) year += 2000;
  else if (year < 100) year += 1900;
  return `${year}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
}
function lastDate(s: string): string | null {
  const all = s.match(/\d{1,2}\/\d{1,2}\/\d{2,4}/g);
  return all ? isoDate(all[all.length - 1]) : null;
}
function durOf(s: string): number | null {
  const m = s.match(/(\d+)\s*d[ií]as/);
  return m ? parseInt(m[1], 10) : null;
}

export function scheduleFromPages(pages: Frag[][], responsibleCode = 'GDIS'): ParsedSchedule {
  const rows: Row[] = [];
  let projectName = 'Proyecto importado';

  for (const frags of pages) {
    const left = frags.filter((f) => f.x < 309); // drop the gantt-bar region
    left.sort((a, b) => (Math.abs(a.y - b.y) > 2.5 ? b.y - a.y : a.x - b.x));

    const clusters: { y: number; items: Frag[] }[] = [];
    for (const f of left) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(last.y - f.y) <= 2.5) last.items.push(f);
      else clusters.push({ y: f.y, items: [f] });
    }

    for (const c of clusters) {
      const cell = { id: '', name: '', nameX: null as number | null, durStart: '', fin: '', resp: '' };
      for (const f of c.items.sort((a, b) => a.x - b.x)) {
        if (f.x < 48) cell.id += f.s;
        else if (f.x < 145) {
          cell.name = (cell.name + ' ' + f.s).trim();
          if (cell.nameX === null) cell.nameX = f.x;
        } else if (f.x < 186) cell.durStart += ' ' + f.s;
        else if (f.x < 222) cell.fin += ' ' + f.s;
        else if (f.x < 274) {
          /* predecessors — ignored */
        } else cell.resp += ' ' + f.s;
      }
      if (!/^\d+$/.test(cell.id.trim())) continue;
      if (rows.length === 0 && cell.name.toUpperCase().includes('PROYECTO')) projectName = cell.name;
      rows.push({
        name: cell.name,
        nameX: cell.nameX,
        durStart: cell.durStart,
        fin: cell.fin,
        resp: cell.resp.trim(),
        level: 0,
        start: lastDate(cell.durStart),
        end: lastDate(cell.fin),
        dur: durOf(cell.durStart),
        path: [],
      });
    }
  }

  // hierarchy level from name indentation (cluster x0 values)
  const xs = Array.from(new Set(rows.filter((r) => r.nameX !== null).map((r) => Math.round(r.nameX!)))).sort(
    (a, b) => a - b,
  );
  const buckets: number[] = [];
  for (const x of xs) if (!buckets.length || x - buckets[buckets.length - 1] > 2) buckets.push(x);
  const levelOf = (x: number | null) => {
    if (x === null) return 0;
    let best = 0;
    let bd = Infinity;
    buckets.forEach((bx, i) => {
      const d = Math.abs(bx - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  rows.forEach((r) => (r.level = levelOf(r.nameX)));

  const stack: number[] = [];
  rows.forEach((r, i) => {
    while (stack.length && rows[stack[stack.length - 1]].level >= r.level) stack.pop();
    r.path = [...stack];
    stack.push(i);
  });

  const code = responsibleCode.toUpperCase();
  const keep = new Set<number>();
  let taskCount = 0;
  rows.forEach((r, i) => {
    if (r.resp.toUpperCase().includes(code)) {
      taskCount++;
      keep.add(i);
      r.path.forEach((a) => keep.add(a));
    }
  });

  const roots: ParsedNode[] = [];
  const nodeStack: { level: number; node: ParsedNode }[] = [];
  rows.forEach((r, i) => {
    if (!keep.has(i) || r.level === 0) return;
    let start = r.start;
    let end = r.end;
    if (!start && end) start = end;
    if (!end && start) end = start;
    const isMs = (r.dur === 0 || r.dur === null) && !!start && start === end;
    const node: ParsedNode = {
      title: r.name,
      level: LEVELS[Math.min(r.level - 1, 3)],
      start,
      end,
      durationDays: r.dur,
      isMilestone: isMs,
      responsible: r.resp,
      children: [],
    };
    while (nodeStack.length && nodeStack[nodeStack.length - 1].level >= r.level) nodeStack.pop();
    if (nodeStack.length) nodeStack[nodeStack.length - 1].node.children.push(node);
    else roots.push(node);
    nodeStack.push({ level: r.level, node });
  });

  const fill = (n: ParsedNode): [string | null, string | null] => {
    if (!n.children.length) return [n.start, n.end];
    let s = n.start;
    let e = n.end;
    for (const c of n.children) {
      const [cs, ce] = fill(c);
      if (cs && (!s || cs < s)) s = cs;
      if (ce && (!e || ce > e)) e = ce;
    }
    n.start = s;
    n.end = e;
    return [s, e];
  };
  roots.forEach(fill);

  return { projectName, responsibleCode: code, nodes: roots, taskCount };
}

// Node/server path (kept for small files / server use). Browser path lives in
// parseScheduleClient.ts.
export async function parseScheduleBuffer(
  data: Uint8Array,
  responsibleCode = 'GDIS',
): Promise<ParsedSchedule> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;
  const pages: Frag[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const frags: Frag[] = [];
    for (const it of content.items) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const item = it as any;
      const s = (item.str || '').trim();
      if (s) frags.push({ x: item.transform[4], y: item.transform[5], s });
    }
    pages.push(frags);
  }
  return scheduleFromPages(pages, responsibleCode);
}
