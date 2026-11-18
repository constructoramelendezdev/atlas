// Lee un cronograma hecho en Excel por otras áreas (ítems, fases, capítulos…)
// y devuelve el mismo árbol que los lectores de PDF y XML: solo las filas cuyo
// responsable es de diseño (p. ej. GDIS o «Diseño») y los capítulos que las
// contienen.
//
// Los cronogramas de Excel no tienen un formato fijo, así que todo se detecta:
//  - la hoja y la fila de encabezados (la que más títulos conocidos reúne);
//  - qué columna es nombre, inicio, fin, duración, responsable, predecesoras…;
//  - la jerarquía, en este orden: columna de nivel, numeración del ítem
//    (1, 1.2, 1.2.3), columnas de fase/capítulo, agrupación de filas de Excel,
//    sangría de la celda, espacios al inicio del nombre o filas en negrita.
// La persona ve lo detectado y puede corregir cualquier columna o la jerarquía.
//
// Este módulo es puro (no carga ExcelJS): recibe las filas ya leídas por
// readWorkbook.ts, así se puede probar en Node.

import type { Dep, DepType, ParsedNode, ParsedSchedule } from './parseSchedule';

export type Cell = string | number | Date | boolean | null;
export interface XRow {
  /** Número de fila en Excel (1-based). */
  n: number;
  cells: Cell[];
  /** Nivel de agrupación de la fila en Excel (Datos → Agrupar), 0 si no tiene. */
  outline: number;
  /** Sangría por celda (Inicio → Aumentar sangría). */
  indents: number[];
  /** Negrita por celda. */
  bold: boolean[];
}
export interface XSheet { name: string; rows: XRow[] }

export type Field = 'id' | 'wbs' | 'level' | 'name' | 'start' | 'end' | 'dur' | 'resp' | 'pred' | 'milestone';
export type Hierarchy = 'level' | 'wbs' | 'columns' | 'outline' | 'indent' | 'spaces' | 'bold' | 'flat';

export interface Layout {
  sheet: string;
  /** Índice (0-based) de la fila de encabezados dentro de sheet.rows. */
  headerIdx: number;
  /** Columna (0-based) de cada campo; -1 = no hay. */
  cols: Record<Field, number>;
  /** Columnas de jerarquía (fase, capítulo, subcapítulo…) de la más general a la más específica. */
  groupCols: number[];
  hierarchy: Hierarchy;
}

export const FIELD_LABEL: Record<Field, string> = {
  name: 'Nombre de la actividad', start: 'Inicio', end: 'Fin', dur: 'Duración', resp: 'Responsable / área',
  pred: 'Predecesoras', wbs: 'Ítem / numeración', id: 'Id', level: 'Nivel de esquema', milestone: 'Hito (sí/no)',
};
export const HIERARCHY_LABEL: Record<Hierarchy, string> = {
  level: 'Columna de nivel de esquema',
  wbs: 'Numeración del ítem (1, 1.2, 1.2.3)',
  columns: 'Columnas de fase / capítulo',
  outline: 'Agrupación de filas de Excel',
  indent: 'Sangría del nombre',
  spaces: 'Espacios al inicio del nombre',
  bold: 'Filas en negrita = capítulos',
  flat: 'Sin jerarquía (lista plana)',
};

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const str = (c: Cell | undefined): string => {
  if (c == null) return '';
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
};

// ---------------------------------------------------------------------------
// Encabezados
// ---------------------------------------------------------------------------
// El orden importa: «Nombre del responsable» es responsable, no nombre;
// «Fecha de inicio» es inicio aunque diga «fecha».
const HEADER_RULES: [Field | 'group', RegExp][] = [
  ['pred', /predeces|predecessor|depende de|^dependencias$/],
  ['resp', /responsab|^areas?\b|area (a cargo|responsable|encargada)|encargad|recurso|resource|owner|asignad|lider|disciplina|^dependencia$/],
  ['milestone', /^hito|milestone|^es hito/],
  ['level', /nivel|outline|esquema/],
  ['start', /inicio|comienzo|^start|desde|fecha ini/],
  ['end', /^fin\b|fin (planeado|previsto|programado)|^final|terminaci|finish|hasta|fecha (de )?(fin|entrega|termin)|^entrega$/],
  ['dur', /duraci|^dias|duration|^plazo/],
  ['id', /^(id|n[°º]|no\.?|nro\.?|#|num\.?)$/],
  ['wbs', /wbs|^edt|^item|codigo|numeraci|consecutivo/],
  ['group', /^(fase|etapa|capitulo|subcapitulo|subfase|grupo|paquete|frente|componente|modulo|sistema)\b/],
  ['name', /nombre|actividad|tarea|descripci|concepto|entregable|^task|^name|^detalle|^alcance/],
];

function classify(h: string): Field | 'group' | null {
  const t = norm(h);
  if (!t || t.length > 60) return null;
  for (const [f, re] of HEADER_RULES) if (re.test(t)) return f;
  return null;
}

function headerScore(row: XRow): number {
  const kinds = new Set<string>();
  row.cells.forEach((c) => {
    if (typeof c !== 'string') return;
    const k = classify(c);
    if (k) kinds.add(k);
  });
  let s = kinds.size;
  if (kinds.has('name')) s += 2;
  if (kinds.has('resp')) s += 1;
  return s;
}

const EMPTY_COLS = (): Record<Field, number> => ({ id: -1, wbs: -1, level: -1, name: -1, start: -1, end: -1, dur: -1, resp: -1, pred: -1, milestone: -1 });

function mapHeader(row: XRow): { cols: Record<Field, number>; groupCols: number[] } {
  const cols = EMPTY_COLS();
  const groupCols: number[] = [];
  row.cells.forEach((c, i) => {
    if (typeof c !== 'string') return;
    const k = classify(c);
    if (!k) return;
    if (k === 'group') { groupCols.push(i); return; }
    if (cols[k] === -1) cols[k] = i;
  });
  // Sin columna de nombre: la de grupo más a la derecha hace de nombre.
  if (cols.name === -1 && groupCols.length) cols.name = groupCols.pop()!;
  return { cols, groupCols };
}

// ---------------------------------------------------------------------------
// Detección de la hoja, encabezados y jerarquía
// ---------------------------------------------------------------------------
export function detectLayout(sheets: XSheet[], preferSheet?: string): Layout | null {
  let best: { sheet: XSheet; idx: number; score: number } | null = null;
  for (const sh of sheets) {
    if (preferSheet && sh.name !== preferSheet) continue;
    sh.rows.slice(0, 40).forEach((r, idx) => {
      const s = headerScore(r);
      if (s >= 3 && (!best || s > best.score)) best = { sheet: sh, idx, score: s };
    });
  }
  const b = best as { sheet: XSheet; idx: number; score: number } | null;
  if (!b) return null;
  const { cols, groupCols } = mapHeader(b.sheet.rows[b.idx]);
  if (cols.name === -1) return null;
  const layout: Layout = { sheet: b.sheet.name, headerIdx: b.idx, cols, groupCols, hierarchy: 'flat' };
  layout.hierarchy = detectHierarchy(b.sheet, layout);
  return layout;
}

/** Disposición tomando una fila concreta como encabezados (cuando la persona la corrige). */
export function layoutAt(sheet: XSheet, headerIdx: number): Layout {
  const { cols, groupCols } = mapHeader(sheet.rows[headerIdx] || { n: 0, cells: [], outline: 0, indents: [], bold: [] });
  const layout: Layout = { sheet: sheet.name, headerIdx, cols, groupCols, hierarchy: 'flat' };
  if (cols.name >= 0) layout.hierarchy = detectHierarchy(sheet, layout);
  return layout;
}

/** Opciones de jerarquía con datos que la respaldan en esta hoja (la primera es la sugerida). */
export function hierarchyOptions(sheet: XSheet, layout: Layout): Hierarchy[] {
  const body = bodyRows(sheet, layout);
  const out: Hierarchy[] = [];
  const nameCol = layout.cols.name;
  if (layout.cols.level >= 0 && body.filter((r) => /^\d+$/.test(str(r.cells[layout.cols.level]))).length >= body.length * 0.5) out.push('level');
  if (layout.cols.wbs >= 0 && body.filter((r) => /^\d+(\.\d+)+\.?$/.test(str(r.cells[layout.cols.wbs]))).length >= Math.max(2, body.length * 0.2)) out.push('wbs');
  if (layout.groupCols.length) out.push('columns');
  if (body.some((r) => r.outline > 0)) out.push('outline');
  if (body.some((r) => (r.indents[nameCol] || 0) > 0)) out.push('indent');
  if (body.some((r) => /^\s{2,}\S/.test(typeof r.cells[nameCol] === 'string' ? (r.cells[nameCol] as string) : ''))) out.push('spaces');
  const boldRows = body.filter((r) => r.bold[nameCol]).length;
  if (boldRows > 0 && boldRows < body.length * 0.6) out.push('bold');
  out.push('flat');
  return out;
}

function detectHierarchy(sheet: XSheet, layout: Layout): Hierarchy {
  return hierarchyOptions(sheet, layout)[0];
}

function bodyRows(sheet: XSheet, layout: Layout): XRow[] {
  return sheet.rows.slice(layout.headerIdx + 1).filter((r) => str(r.cells[layout.cols.name]) || layout.groupCols.some((g) => str(r.cells[g])));
}

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8,
  sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12,
};
const pad = (n: number) => String(n).padStart(2, '0');
const fullYear = (y: number) => (y < 100 ? (y < 80 ? 2000 + y : 1900 + y) : y);
const validIso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1980 && y <= 2100 ? `${y}-${pad(m)}-${pad(d)}` : null);

/** Fecha de Excel (Date, número de serie o texto en formato colombiano) → yyyy-mm-dd. */
export function toIsoDate(c: Cell | undefined): string | null {
  if (c == null || c === '') return null;
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10);
  if (typeof c === 'number') {
    if (c < 20000 || c > 80000) return null; // no es un número de serie de fecha razonable (1954–2119)
    return new Date(Date.UTC(1899, 11, 30) + Math.round(c) * 864e5).toISOString().slice(0, 10);
  }
  const s = norm(String(c));
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validIso(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // venía como mm/dd
    return validIso(fullYear(+m[3]), mo, d);
  }
  m = s.match(/(\d{1,2})[\s/.-]*(?:de\s+)?([a-z]{3})[a-z]*\.?[\s/.-]*(?:de\s+)?(\d{2,4})/);
  if (m && MONTHS[m[2]]) return validIso(fullYear(+m[3]), MONTHS[m[2]], +m[1]);
  return null;
}

function toDays(c: Cell | undefined): number | null {
  if (c == null || c === '') return null;
  if (typeof c === 'number') return Math.round(c);
  const s = norm(String(c));
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(h|hr|hora|d|dia|sem|w|mes|m)?/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  const u = m[2] || 'd';
  if (u.startsWith('h')) return Math.round(n / 8);
  if (u === 'sem' || u === 'w') return Math.round(n * 5);
  if (u === 'mes' || u === 'm') return Math.round(n * 20);
  return Math.round(n);
}

const truthy = (c: Cell | undefined) => {
  if (c === true) return true;
  if (typeof c === 'number') return c !== 0;
  return /^(si|yes|y|x|1|verdadero|true|hito)$/.test(norm(str(c)));
};

const DEP: Record<string, DepType> = { fc: 'FS', fs: 'FS', cc: 'SS', ss: 'SS', ff: 'FF', cf: 'SF', sf: 'SF' };
function parsePred(c: Cell | undefined): { ref: string; type: DepType; lag: number }[] {
  const s = str(c);
  if (!s) return [];
  return s.split(/[;,]/).map((t) => t.trim()).filter(Boolean).map((tok) => {
    const m = tok.match(/^([0-9]+(?:\.[0-9]+)*)\.?\s*(fc|fs|cc|ss|ff|cf|sf)?\s*([+-]\s*\d+)?/i);
    if (!m) return null;
    return { ref: m[1], type: DEP[(m[2] || 'fc').toLowerCase()] || 'FS', lag: m[3] ? parseInt(m[3].replace(/\s/g, ''), 10) : 0 };
  }).filter((d): d is { ref: string; type: DepType; lag: number } => !!d);
}

// ---------------------------------------------------------------------------
// Árbol
// ---------------------------------------------------------------------------
interface Flat {
  key: string; depth: number; name: string; start: string | null; end: string | null; dur: number | null;
  resp: string; milestone: boolean; preds: { ref: string; type: DepType; lag: number }[];
  id: string; wbs: string; synthetic: boolean;
}

/** Filas del Excel → lista con profundidad, según la estrategia de jerarquía. */
function flatten(sheet: XSheet, layout: Layout): Flat[] {
  const { cols } = layout;
  const body = bodyRows(sheet, layout);
  const out: Flat[] = [];
  const base = (r: XRow, name: string, depth: number): Flat => {
    const start = toIsoDate(r.cells[cols.start]);
    let end = toIsoDate(r.cells[cols.end]);
    const dur = cols.dur >= 0 ? toDays(r.cells[cols.dur]) : null;
    if (!end && start && dur === 0) end = start;
    const id = cols.id >= 0 ? str(r.cells[cols.id]) : '';
    const wbs = cols.wbs >= 0 ? str(r.cells[cols.wbs]).replace(/\.$/, '') : '';
    return {
      key: `r${r.n}`, depth, name, start, end: end && start && end < start ? start : end, dur,
      resp: cols.resp >= 0 ? str(r.cells[cols.resp]) : '',
      milestone: (cols.milestone >= 0 && truthy(r.cells[cols.milestone])) || dur === 0 || (/\bhito\b/i.test(name) && (!start || !end || start === end)),
      preds: cols.pred >= 0 ? parsePred(r.cells[cols.pred]) : [],
      id, wbs, synthetic: false,
    };
  };

  if (layout.hierarchy === 'columns') {
    const current: string[] = [];
    body.forEach((r) => {
      layout.groupCols.forEach((g, gi) => {
        const v = str(r.cells[g]);
        if (!v || norm(v) === norm(current[gi] || '')) return;
        current[gi] = v;
        current.length = gi + 1;
        out.push({ key: `g${r.n}-${gi}`, depth: gi + 1, name: v, start: null, end: null, dur: null, resp: '', milestone: false, preds: [], id: '', wbs: '', synthetic: true });
      });
      const name = str(r.cells[cols.name]);
      const depth = layout.groupCols.length + 1;
      // Fila que solo nombra el capítulo (sin actividad propia): ya se creó arriba.
      if (!name || current.some((c) => norm(c) === norm(name))) return;
      out.push(base(r, name, depth));
    });
    return out;
  }

  const spaceRanks = (() => {
    if (layout.hierarchy !== 'spaces') return null;
    const widths = [...new Set(body.map((r) => (String(r.cells[cols.name] ?? '').match(/^\s*/)?.[0].length ?? 0)))].sort((a, b) => a - b);
    return new Map(widths.map((w, i) => [w, i + 1]));
  })();
  const minLevel = layout.hierarchy === 'level'
    ? Math.min(...body.map((r) => Number(str(r.cells[cols.level]))).filter((n) => Number.isFinite(n)))
    : 0;

  body.forEach((r) => {
    const raw = r.cells[cols.name];
    const name = str(raw);
    if (!name) return;
    let depth = 1;
    switch (layout.hierarchy) {
      case 'level': { const lv = Number(str(r.cells[cols.level])); depth = Number.isFinite(lv) ? lv - minLevel + 1 : 1; break; }
      case 'wbs': { const w = str(r.cells[cols.wbs]).replace(/\.$/, ''); depth = w ? w.split('.').length : 1; break; }
      case 'outline': depth = r.outline + 1; break;
      case 'indent': depth = (r.indents[cols.name] || 0) + 1; break;
      case 'spaces': depth = spaceRanks!.get((String(raw ?? '').match(/^\s*/)?.[0].length ?? 0)) || 1; break;
      case 'bold': depth = r.bold[cols.name] ? 1 : 2; break;
      default: depth = 1;
    }
    out.push(base(r, name, Math.max(1, depth)));
  });
  return out;
}

export interface ExcelResult extends ParsedSchedule {
  matched: number;
  /** Responsables distintos encontrados (para ayudar cuando no hay coincidencias). */
  respValues: string[];
  rowCount: number;
}

/**
 * Construye el árbol a partir de una hoja y su disposición.
 * `codes`: textos del responsable de diseño (p. ej. ['GDIS', 'DISEÑO']); vacío = todas las filas.
 * Una fila sin responsable hereda el de su capítulo.
 */
export function scheduleFromSheet(sheet: XSheet, layout: Layout, codes: string[]): ExcelResult {
  const flat = flatten(sheet, layout);
  // Repara saltos de nivel (de 1 a 3 sin un 2): la fila cuelga de la anterior.
  for (let i = 0; i < flat.length; i++) {
    const prev = i ? flat[i - 1].depth : 0;
    if (flat[i].depth > prev + 1) flat[i].depth = prev + 1;
  }
  const isSummary = (i: number) => !!flat[i + 1] && flat[i + 1].depth > flat[i].depth;

  // responsable efectivo (hereda del capítulo)
  const eff: string[] = [];
  const stack: { depth: number; resp: string }[] = [];
  flat.forEach((f, i) => {
    while (stack.length && stack[stack.length - 1].depth >= f.depth) stack.pop();
    eff[i] = f.resp || stack[stack.length - 1]?.resp || '';
    stack.push({ depth: f.depth, resp: eff[i] });
  });

  const wanted = codes.map(norm).filter(Boolean);
  const matches = (s: string) => { const t = norm(s); return wanted.some((w) => t.includes(w)); };
  const keep = new Set<number>();
  let matched = 0;
  flat.forEach((f, i) => {
    if (isSummary(i)) return;
    if (wanted.length && !matches(eff[i])) return;
    matched++;
    keep.add(i);
    let d = f.depth;
    for (let j = i - 1; j >= 0 && d > 1; j--) if (flat[j].depth < d) { keep.add(j); d = flat[j].depth; }
  });
  const chosen = flat.map((f, i) => ({ f, i })).filter(({ i }) => keep.has(i));

  // predecesoras: por Id o por numeración del ítem, solo entre filas importadas
  const byRef = new Map<string, string>();
  chosen.forEach(({ f }) => {
    if (f.id) byRef.set(f.id, f.key);
    if (f.wbs && !byRef.has(f.wbs)) byRef.set(f.wbs, f.key);
  });
  const deps = (f: Flat): Dep[] => f.preds
    .map((p) => ({ srcId: byRef.get(p.ref) || '', type: p.type, lag: p.lag }))
    .filter((d) => d.srcId && d.srcId !== f.key);

  const levelName = (depth: number, kids: boolean): ParsedNode['level'] => (kids ? (depth === 1 ? 'phase' : 'subphase') : depth <= 2 ? 'task' : 'subtask');
  const roots: ParsedNode[] = [];
  const st: { depth: number; node: ParsedNode }[] = [];
  chosen.forEach(({ f }, k) => {
    const kids = !!chosen[k + 1] && chosen[k + 1].f.depth > f.depth;
    const node: ParsedNode = {
      title: f.name, level: levelName(f.depth, kids), start: f.start, end: f.end, durationDays: f.dur,
      isMilestone: !kids && f.milestone, responsible: f.resp, srcId: f.key, deps: kids ? [] : deps(f), children: [],
    };
    while (st.length && st[st.length - 1].depth >= f.depth) st.pop();
    if (st.length) st[st.length - 1].node.children.push(node); else roots.push(node);
    st.push({ depth: f.depth, node });
  });

  // Fechas de capítulos: si el Excel no las trae, van del primer inicio al último fin de sus filas.
  const roll = (n: ParsedNode): [string | null, string | null] => {
    if (!n.children.length) return [n.start, n.end];
    let s: string | null = null, e: string | null = null;
    n.children.forEach((c) => { const [a, b] = roll(c); if (a && (!s || a < s)) s = a; if (b && (!e || b > e)) e = b; });
    n.start = n.start || s; n.end = n.end || e;
    return [n.start, n.end];
  };
  roots.forEach(roll);

  const respCount = new Map<string, number>();
  flat.forEach((f) => { const r = f.resp.trim(); if (r) respCount.set(r, (respCount.get(r) || 0) + 1); });
  return {
    projectName: sheet.name,
    responsibleCode: wanted.length ? codes.join(', ') : '',
    nodes: roots,
    taskCount: chosen.filter(({ i }) => !isSummary(i)).length,
    matched,
    respValues: [...respCount.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r).slice(0, 12),
    rowCount: flat.filter((f) => !f.synthetic).length,
  };
}

/** Separa «GDIS, Diseño; DIS» en códigos. */
export const splitCodes = (s: string) => s.split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
