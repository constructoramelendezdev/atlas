// Lee un cronograma de Microsoft Project guardado como XML (Archivo → Guardar
// como → XML). El .mpp es binario y no se puede leer en el navegador.
// Devuelve la misma estructura que el lector de PDF: fases → tareas, con
// dependencias, filtrando las filas cuyo responsable contiene el código dado
// (p. ej. GDIS) en un recurso asignado o en un campo personalizado.

import type { Dep, DepType, ParsedNode, ParsedSchedule } from './parseSchedule';

const TYPE: Record<string, DepType> = { '0': 'FF', '1': 'FS', '2': 'SF', '3': 'SS' };
const txt = (el: Element, tag: string) => el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
const day = (s: string) => (s ? s.slice(0, 10) : null);
// PT16H0M0S → 2 días de 8 h
function hours(d: string) {
  const m = /PT(\d+(?:\.\d+)?)H(\d+)M/.exec(d);
  return m ? Number(m[1]) + Number(m[2]) / 60 : 0;
}

export function parseMsProjectXml(xml: string, responsibleCode = 'GDIS'): ParsedSchedule & { matched: number } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un XML válido.');
  const root = doc.documentElement;
  if (!/Project/i.test(root.nodeName)) throw new Error('No parece un XML de Microsoft Project.');
  const projectName = txt(root, 'Title') || txt(root, 'Name') || 'Cronograma';
  const hpd = Number(txt(root, 'MinutesPerDay')) / 60 || 8;

  const resources = new Map<string, string>();
  [...root.getElementsByTagName('Resource')].forEach((r) => resources.set(txt(r, 'UID'), txt(r, 'Name')));
  const resOf = new Map<string, string[]>();
  [...root.getElementsByTagName('Assignment')].forEach((a) => {
    const t = txt(a, 'TaskUID'); const r = resources.get(txt(a, 'ResourceUID'));
    if (r) resOf.set(t, [...(resOf.get(t) || []), r]);
  });

  interface T { uid: string; id: string; name: string; level: number; summary: boolean; milestone: boolean; start: string | null; end: string | null; dur: number; resp: string; deps: Dep[] }
  const tasks: T[] = [];
  const tasksEl = root.getElementsByTagName('Tasks')[0];
  [...(tasksEl?.children || [])].filter((e) => e.nodeName === 'Task').forEach((t) => {
    const name = txt(t, 'Name');
    const level = Number(txt(t, 'OutlineLevel')) || 0;
    if (!name || level === 0) return; // tarea resumen del proyecto
    const ext = [...t.getElementsByTagName('ExtendedAttribute')].map((e) => txt(e, 'Value')).filter(Boolean);
    const uid = txt(t, 'UID');
    tasks.push({
      uid, id: txt(t, 'ID') || uid, name, level,
      summary: txt(t, 'Summary') === '1', milestone: txt(t, 'Milestone') === '1',
      start: day(txt(t, 'Start')), end: day(txt(t, 'Finish')),
      dur: Math.round(hours(txt(t, 'Duration')) / hpd),
      resp: [...(resOf.get(uid) || []), ...ext].join(' · '),
      deps: [...t.getElementsByTagName('PredecessorLink')].map((l) => ({
        srcId: txt(l, 'PredecessorUID'), type: TYPE[txt(l, 'Type')] || 'FS', lag: Math.round((Number(txt(l, 'LinkLag')) || 0) / 600 / hpd),
      })),
    });
  });

  // filtro por responsable + ancestros
  const code = responsibleCode.trim().toLowerCase();
  const keep = new Set<number>();
  let matched = 0;
  tasks.forEach((t, i) => {
    if (code && !t.resp.toLowerCase().includes(code)) return;
    if (t.summary && code) return;
    matched++;
    keep.add(i);
    let lvl = t.level;
    for (let j = i - 1; j >= 0 && lvl > 1; j--) if (tasks[j].level < lvl) { keep.add(j); lvl = tasks[j].level; }
  });
  const useAll = !code || matched === 0;
  const chosen = tasks.filter((_, i) => useAll || keep.has(i));
  const kept = new Set(chosen.map((t) => t.uid));

  const levelName = (t: T, hasKids: boolean): ParsedNode['level'] => (hasKids ? (t.level === 1 ? 'phase' : 'subphase') : t.level <= 2 ? 'task' : 'subtask');
  const roots: ParsedNode[] = [];
  const stack: { lvl: number; node: ParsedNode }[] = [];
  chosen.forEach((t, i) => {
    const hasKids = !!chosen[i + 1] && chosen[i + 1].level > t.level;
    const node: ParsedNode = {
      title: t.name, level: levelName(t, hasKids), start: t.start, end: t.end, durationDays: t.dur,
      isMilestone: t.milestone, responsible: t.resp, srcId: t.uid, deps: t.deps.filter((d) => kept.has(d.srcId)), children: [],
    };
    while (stack.length && stack[stack.length - 1].lvl >= t.level) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node); else roots.push(node);
    stack.push({ lvl: t.level, node });
  });
  return { projectName, responsibleCode: useAll ? '' : responsibleCode, nodes: roots, taskCount: chosen.filter((t) => !t.summary).length, matched };
}
