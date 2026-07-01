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

export type DepType = 'FS' | 'SS' | 'FF' | 'SF';
export interface Dep {
  srcId: string; // MS Project row id of the predecessor (resolved to a uuid on persist)
  type: DepType;
  lag: number; // days
}

export interface ParsedNode {
  title: string;
  level: 'phase' | 'subphase' | 'task' | 'subtask';
  start: string | null; // ISO yyyy-mm-dd
  end: string | null;
  durationDays: number | null;
  isMilestone: boolean;
  responsible: string;
  srcId: string; // MS Project row id
  deps: Dep[]; // predecessors (only those also imported)
  children: ParsedNode[];
}

export interface ParsedSchedule {
  projectName: string;
  responsibleCode: string;
  nodes: ParsedNode[]; // top-level phases
  taskCount: number;
}

interface Row {
  id: string;
  name: string;
  nameX: number | null;
  durStart: string;
  fin: string;
  pred: string;
  resp: string;
  level: number;
  start: string | null;
  end: string | null;
  dur: number | null;
  path: number[];
}

const DEP_TYPE: Record<string, DepType> = { FC: 'FS', CC: 'SS', FF: 'FF', CF: 'SF' };
function parsePred(s: string): Dep[] {
  return (s || '')
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((tok) => {
      const m = tok.match(/^(\d+)\s*(FC|CC|FF|CF)?\s*([+-]\s*\d+)?/i);
      if (!m) return null;
      return { srcId: m[1], type: DEP_TYPE[(m[2] || 'FC').toUpperCase()] || 'FS', lag: m[3] ? parseInt(m[3].replace(/\s/g, ''), 10) : 0 };
    })
    .filter((d): d is Dep => !!d);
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

// Detect column x-boundaries from the header row ("Nombre de tarea", …) so the
// parser adapts to different MS Project exports (extra ✓/ⓘ columns, separate
// vs merged Duración/Comienzo columns, different page widths).
interface Columns {
  bounds: { field: 'id' | 'name' | 'dur' | 'com' | 'fin' | 'pred' | 'resp'; x: number }[];
  timelineX: number;
}
const MONTH_RE = /^(20\d\d|tri|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b/i;

function detectColumns(pages: Frag[][]): Columns | null {
  for (const frags of pages) {
    const nameHdr = frags.find((f) => f.s.toLowerCase().includes('nombre de tarea'));
    if (!nameHdr) continue;
    const rowFrags = frags.filter((f) => Math.abs(f.y - nameHdr.y) <= 3);
    const find = (pred: (s: string) => boolean) => {
      const m = rowFrags.filter((f) => pred(f.s.toLowerCase())).sort((a, b) => a.x - b.x)[0];
      return m ? m.x : undefined;
    };
    const nameX = nameHdr.x;
    const durX = find((s) => s.includes('duraci'));
    // "Comienzo" only counts as its own column when NOT merged into the Duración cell
    const comX = find((s) => s.includes('comienzo') && !s.includes('duraci'));
    const finX = rowFrags.filter((f) => /\bfin\b/i.test(f.s) && f.x > (durX ?? nameX)).sort((a, b) => a.x - b.x)[0]?.x;
    const predX = find((s) => s.includes('predecesor'));
    const respX = find((s) => s.includes('responsab'));
    if (respX === undefined || (durX === undefined && comX === undefined)) return null;

    const bounds: Columns['bounds'] = [{ field: 'id', x: 0 }, { field: 'name', x: nameX }];
    if (durX !== undefined) bounds.push({ field: 'dur', x: durX });
    if (comX !== undefined) bounds.push({ field: 'com', x: comX });
    if (finX !== undefined) bounds.push({ field: 'fin', x: finX });
    if (predX !== undefined) bounds.push({ field: 'pred', x: predX });
    bounds.push({ field: 'resp', x: respX });
    bounds.sort((a, b) => a.x - b.x);

    // timeline starts at the first year/month header to the right of Responsables
    const tl = frags.filter((f) => f.x > respX + 15 && MONTH_RE.test(f.s.trim())).sort((a, b) => a.x - b.x)[0];
    const timelineX = tl ? tl.x - 4 : respX + 140;
    return { bounds, timelineX };
  }
  return null;
}

export function scheduleFromPages(pages: Frag[][], responsibleCode = 'GDIS'): ParsedSchedule {
  const rows: Row[] = [];
  let projectName = 'Proyecto importado';

  const cols = detectColumns(pages);
  if (!cols) return { projectName, responsibleCode: responsibleCode.toUpperCase(), nodes: [], taskCount: 0 };
  const fieldAt = (x: number) => {
    let f = cols.bounds[0].field;
    for (const b of cols.bounds) if (x >= b.x - 1) f = b.field;
    return f;
  };

  for (const frags of pages) {
    const left = frags.filter((f) => f.x < cols.timelineX); // drop the gantt-bar region
    left.sort((a, b) => (Math.abs(a.y - b.y) > 2.5 ? b.y - a.y : a.x - b.x));

    const clusters: { y: number; items: Frag[] }[] = [];
    for (const f of left) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(last.y - f.y) <= 2.5) last.items.push(f);
      else clusters.push({ y: f.y, items: [f] });
    }

    for (const c of clusters) {
      const cell = { id: '', name: '', nameX: null as number | null, dur: '', com: '', fin: '', pred: '', resp: '' };
      for (const f of c.items.sort((a, b) => a.x - b.x)) {
        const field = fieldAt(f.x);
        if (field === 'name') {
          cell.name = (cell.name + ' ' + f.s).trim();
          if (cell.nameX === null) cell.nameX = f.x;
        } else if (field === 'id') cell.id += f.s;
        else if (field === 'dur') cell.dur += ' ' + f.s;
        else if (field === 'com') cell.com += ' ' + f.s;
        else if (field === 'fin') cell.fin += ' ' + f.s;
        else if (field === 'pred') cell.pred += ' ' + f.s;
        else if (field === 'resp') cell.resp += ' ' + f.s;
      }
      const idDigits = (cell.id.match(/\d+/) || [])[0];
      if (!idDigits || !cell.name.trim()) continue;
      if (rows.length === 0 && cell.name.toUpperCase().includes('PROYECTO')) projectName = cell.name;
      const startCell = cell.com.trim() || cell.dur; // start date is in Comienzo, or merged into Duración
      rows.push({
        id: idDigits,
        name: cell.name.replace(/^[^\p{L}\d]+/u, '').trim(),
        nameX: cell.nameX,
        durStart: cell.dur,
        fin: cell.fin,
        pred: cell.pred.trim(),
        resp: cell.resp.trim(),
        level: 0,
        start: lastDate(startCell),
        end: lastDate(cell.fin),
        dur: durOf(cell.dur),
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
  // src-ids of kept rows, so cross-team dependencies can be dropped
  const keptSrcIds = new Set<string>();
  rows.forEach((r, i) => { if (keep.has(i)) keptSrcIds.add(r.id); });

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
      srcId: r.id,
      deps: parsePred(r.pred).filter((d) => keptSrcIds.has(d.srcId)),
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
