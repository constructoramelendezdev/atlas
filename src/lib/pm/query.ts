// Motor de consultas de los widgets: cada widget es una consulta configurable
// (datos → filtros → agrupación → medida → gráfico), como el visor BIM.
// Los conjuntos de datos se derivan de PmData en el cliente.

import { closedProjects, DONE, itemTitle, personLoad, todayIso, type PmData, type StateGroup } from './data';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type FieldType = 'text' | 'num' | 'date';
export interface FieldDef { key: string; label: string; type: FieldType; multi?: boolean }
export type Row = Record<string, any> & { _id: string; _project?: string; _href?: string };

export type SourceKey = 'items' | 'projects' | 'people' | 'assignments' | 'history' | 'versions';
export const SOURCES: { key: SourceKey; label: string; help: string }[] = [
  { key: 'items', label: 'Ítems', help: 'Tareas, entregables, hitos e incidencias' },
  { key: 'projects', label: 'Proyectos', help: 'Un registro por proyecto' },
  { key: 'people', label: 'Personas', help: 'Equipo con su carga actual' },
  { key: 'assignments', label: 'Asignaciones', help: 'Persona × proyecto con % de dedicación vigente' },
  { key: 'history', label: 'Historial semanal', help: 'Foto de asignaciones de cada lunes' },
  { key: 'versions', label: 'Versiones de fechas', help: 'Cada versión publicada del fin de un ítem (V1 y reprogramaciones)' },
];

const STAGE_LABEL: Partial<Record<StateGroup, string>> = {
  backlog: 'Pendiente', triage: 'Pendiente', unstarted: 'Pendiente', started: 'En curso', paused: 'En pausa', completed: 'Terminado', cancelled: 'Cancelado',
};
const GROUP_ORDER = ['Pendiente', 'En curso', 'En pausa', 'Terminado', 'Cancelado'];
const CLASS_LABEL: Record<string, string> = { epic: 'Capítulo', task: 'Tarea', milestone: 'Hito', deliverable: 'Entregable', issue: 'Incidencia' };
const PRIO_LABEL: Record<string, string> = { none: 'Sin prioridad', urgent: 'Urgente', high: 'Alta', medium: 'Media', low: 'Baja' };
const PRIO_ORDER = ['Urgente', 'Alta', 'Media', 'Baja', 'Sin prioridad'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const monthLabel = (iso: string | null | undefined) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : null);

export const FIELDS: Record<SourceKey, FieldDef[]> = {
  items: [
    { key: 'key', label: 'Código', type: 'text' },
    { key: 'title', label: 'Ítem', type: 'text' },
    { key: 'project', label: 'Proyecto', type: 'text' },
    { key: 'macro', label: 'Macroproyecto', type: 'text' },
    { key: 'stage', label: 'Etapa', type: 'text' },
    { key: 'module', label: 'Etapa (con iteración)', type: 'text' },
    { key: 'chapter', label: 'Capítulo', type: 'text' },
    { key: 'class', label: 'Clase', type: 'text' },
    { key: 'state', label: 'Estado', type: 'text' },
    { key: 'stategroup', label: 'Grupo de estado', type: 'text' },
    { key: 'open', label: 'Abierto', type: 'text' },
    { key: 'vencido', label: 'Vencido', type: 'text' },
    { key: 'priority', label: 'Prioridad', type: 'text' },
    { key: 'owner', label: 'Responsable', type: 'text' },
    { key: 'support', label: 'Apoyo', type: 'text', multi: true },
    { key: 'people', label: 'Personas (responsable + apoyo)', type: 'text', multi: true },
    { key: 'npeople', label: 'N.° de personas', type: 'num' },
    { key: 'start', label: 'Inicio', type: 'date' },
    { key: 'target', label: 'Fecha objetivo', type: 'date' },
    { key: 'committed', label: 'Fin original', type: 'date' },
    { key: 'actual', label: 'Entrega real', type: 'date' },
    { key: 'target_month', label: 'Mes objetivo', type: 'text' },
    { key: 'actual_month', label: 'Mes de entrega', type: 'text' },
    { key: 'ontime', label: 'Puntualidad', type: 'text' },
    { key: 'ontime_pct', label: 'A tiempo (100/0)', type: 'num' },
    { key: 'variance', label: 'Variación (días hábiles)', type: 'num' },
    { key: 'duration', label: 'Duración (días hábiles)', type: 'num' },
    { key: 'float_wd', label: 'Holgura (días hábiles)', type: 'num' },
    { key: 'critical', label: 'Ruta crítica', type: 'text' },
    { key: 'sheets', label: 'Planos entregados', type: 'num' },
    { key: 'sheets_changed', label: 'Planos con cambios', type: 'num' },
    { key: 'published', label: 'Fin publicado', type: 'date' },
    { key: 'version', label: 'Versión publicada', type: 'num' },
    { key: 'reprog', label: 'Veces reprogramado', type: 'num' },
    { key: 'drift', label: 'Desviación vs V1 (días hábiles)', type: 'num' },
    { key: 'unpublished', label: 'Fin sin publicar', type: 'text' },
    { key: 'segment', label: 'Segmento', type: 'text' },
    { key: 'complexity', label: 'Complejidad', type: 'text' },
  ],
  projects: [
    { key: 'project', label: 'Proyecto', type: 'text' },
    { key: 'identifier', label: 'Prefijo', type: 'text' },
    { key: 'state', label: 'Estado', type: 'text' },
    { key: 'stategroup', label: 'Grupo de estado', type: 'text' },
    { key: 'stage', label: 'Etapa actual', type: 'text' },
    { key: 'macro', label: 'Macroproyecto', type: 'text' },
    { key: 'segment', label: 'Segmento', type: 'text' },
    { key: 'complexity', label: 'Complejidad', type: 'text' },
    { key: 'lead', label: 'Líder', type: 'text' },
    { key: 'open_items', label: 'Ítems abiertos', type: 'num' },
    { key: 'late_items', label: 'Ítems vencidos', type: 'num' },
    { key: 'progress', label: 'Avance %', type: 'num' },
    { key: 'start', label: 'Inicio', type: 'date' },
    { key: 'target', label: 'Fin', type: 'date' },
    { key: 'target_month', label: 'Mes de fin', type: 'text' },
  ],
  people: [
    { key: 'person', label: 'Persona', type: 'text' },
    { key: 'role', label: 'Rol', type: 'text' },
    { key: 'capacity', label: 'Capacidad %', type: 'num' },
    { key: 'load', label: 'Asignado %', type: 'num' },
    { key: 'over', label: 'Sobre su capacidad', type: 'text' },
    { key: 'free', label: 'Sin asignación', type: 'text' },
    { key: 'projects', label: 'Proyectos activos', type: 'num' },
    { key: 'open_items', label: 'Ítems abiertos', type: 'num' },
  ],
  assignments: [
    { key: 'person', label: 'Persona', type: 'text' },
    { key: 'project', label: 'Proyecto', type: 'text' },
    { key: 'role', label: 'Rol', type: 'text' },
    { key: 'alloc', label: 'Dedicación %', type: 'num' },
    { key: 'start', label: 'Desde', type: 'date' },
    { key: 'end', label: 'Hasta', type: 'date' },
  ],
  history: [
    { key: 'week', label: 'Semana', type: 'text' },
    { key: 'person', label: 'Persona', type: 'text' },
    { key: 'project', label: 'Proyecto', type: 'text' },
    { key: 'alloc', label: 'Dedicación %', type: 'num' },
    { key: 'fte', label: 'Personas equivalentes', type: 'num' },
  ],
  versions: [
    { key: 'kind', label: 'Tipo', type: 'text' },
    { key: 'area', label: 'Área que originó el cambio', type: 'text' },
    { key: 'reason', label: 'Motivo', type: 'text' },
    { key: 'project', label: 'Proyecto', type: 'text' },
    { key: 'stage', label: 'Etapa', type: 'text' },
    { key: 'key', label: 'Código', type: 'text' },
    { key: 'title', label: 'Ítem', type: 'text' },
    { key: 'class', label: 'Clase', type: 'text' },
    { key: 'version', label: 'Versión', type: 'num' },
    { key: 'target', label: 'Fin publicado', type: 'date' },
    { key: 'prev', label: 'Fin anterior', type: 'date' },
    { key: 'delta', label: 'Cambio vs versión anterior (días hábiles)', type: 'num' },
    { key: 'drift', label: 'Desviación vs V1 (días hábiles)', type: 'num' },
    { key: 'published_at', label: 'Fecha de publicación', type: 'date' },
    { key: 'month', label: 'Mes de publicación', type: 'text' },
    { key: 'by', label: 'Publicó', type: 'text' },
    { key: 'release', label: 'Publicación', type: 'text' },
  ],
};
export const fieldOf = (src: SourceKey, key: string) => FIELDS[src].find((f) => f.key === key);

export interface Rule { k: string; op: string; v: string }
export type Viz = 'kpi' | 'barh' | 'col' | 'donut' | 'line' | 'table' | 'list';
export interface QueryCfg {
  src: SourceKey; filters?: Rule[]; logic?: 'all' | 'any';
  group?: string; g2?: string; agg?: 'count' | 'sum' | 'avg' | 'min' | 'max' | 'distinct'; field?: string;
  viz: Viz; top?: number; sort?: string; dir?: 1 | -1; cols?: string[]; ref?: number; unit?: string;
  tone?: 'bad' | 'warn'; ofTotal?: boolean; useBoard?: boolean;
}
export const VIZ: { key: Viz; label: string }[] = [
  { key: 'kpi', label: 'Número' }, { key: 'barh', label: 'Barras horizontales' }, { key: 'col', label: 'Columnas' },
  { key: 'donut', label: 'Dona' }, { key: 'line', label: 'Línea' }, { key: 'table', label: 'Tabla resumen' }, { key: 'list', label: 'Lista de registros' },
];
export const AGGS = [
  { key: 'count', label: 'Conteo' }, { key: 'sum', label: 'Suma' }, { key: 'avg', label: 'Promedio' },
  { key: 'min', label: 'Mínimo' }, { key: 'max', label: 'Máximo' }, { key: 'distinct', label: 'Valores distintos' },
] as const;

export const OPS: Record<FieldType, { key: string; label: string; needs?: 'value' | 'days' | 'date' }[]> = {
  text: [
    { key: '=', label: 'es', needs: 'value' }, { key: '≠', label: 'no es', needs: 'value' }, { key: 'contiene', label: 'contiene', needs: 'value' },
    { key: 'exists', label: 'tiene valor' }, { key: 'empty', label: 'está vacío' },
  ],
  num: [
    { key: '=', label: '=', needs: 'value' }, { key: '>', label: '>', needs: 'value' }, { key: '<', label: '<', needs: 'value' },
    { key: '≥', label: '≥', needs: 'value' }, { key: '≤', label: '≤', needs: 'value' }, { key: 'exists', label: 'tiene valor' }, { key: 'empty', label: 'está vacío' },
  ],
  date: [
    { key: 'past', label: 'antes de hoy' }, { key: 'next', label: 'en los próximos (días)', needs: 'days' },
    { key: 'last', label: 'en los últimos (días)', needs: 'days' }, { key: 'before', label: 'antes de', needs: 'date' },
    { key: 'after', label: 'después de', needs: 'date' }, { key: 'exists', label: 'tiene valor' }, { key: 'empty', label: 'está vacío' },
  ],
};

// Orden natural de algunas categorías (no alfabético).
export function naturalOrder(d: PmData, key: string): ((label: string) => number) | null {
  if (key === 'stategroup') return (l) => GROUP_ORDER.indexOf(l);
  if (key === 'priority') return (l) => PRIO_ORDER.indexOf(l);
  if (key === 'ontime') return (l) => ['A tiempo', 'Tarde', 'Sin fecha planeada'].indexOf(l);
  if (key === 'stage') { const o = new Map(d.moduleTypes.map((m) => [m.name, Number(m.sort_order)])); return (l) => o.get(l) ?? 999; }
  if (key === 'state') { const o = new Map(d.states.map((s) => [s.name, s.sequence])); return (l) => o.get(l) ?? 999; }
  return null;
}
// Orden de etiquetas de mes / semana: por la clave ISO guardada aparte.
export const SORT_KEY = '__sort';

/* -------------------------------------------------------------------------- */
/* Conjuntos de datos                                                          */
/* -------------------------------------------------------------------------- */
export function buildRows(d: PmData, src: SourceKey, projectId?: string | null): Row[] {
  const today = todayIso();
  const state = new Map(d.states.map((s) => [s.id, s]));
  const person = new Map(d.people.map((p) => [p.id, p]));
  const project = new Map(d.projects.map((p) => [p.id, p]));
  const mtype = new Map(d.moduleTypes.map((m) => [m.id, m]));
  const module = new Map(d.modules.map((m) => [m.id, m]));
  const lookup = new Map(d.lookups.map((l) => [l.id, l.name]));
  const macro = new Map(d.macroprojects.map((m) => [m.id, m.name]));
  const role = new Map(d.roles.map((r) => [r.id, r.name]));
  const cx = new Map(d.complexity.map((c) => [c.level, c.name]));
  const item = new Map(d.items.map((w) => [w.id, w]));
  const pname = (id?: string | null) => (id ? (person.get(id)?.display_name || person.get(id)?.full_name) ?? null : null);
  const groupOf = (id: string): StateGroup => state.get(id)?.group || 'unstarted';
  const inScope = (pid: string) => !projectId || pid === projectId;

  if (src === 'items') {
    return d.items.filter((w) => inScope(w.project_id)).map((w) => {
      const p = project.get(w.project_id);
      const m = w.module_id ? module.get(w.module_id) : undefined;
      const mt = m ? mtype.get(m.module_type_id) : undefined;
      const stage = mt?.name ?? null;
      const g = groupOf(w.state_id);
      const done = DONE.includes(g);
      const people = d.assignees.get(w.id) || [];
      const support = d.support.get(w.id) || [];
      const owner = people[0] ?? null;
      const committed = w.original_target ?? null;
      const plan = committed || w.target_date;
      const ontime = w.actual_end ? (plan ? (w.actual_end <= plan ? 'A tiempo' : 'Tarde') : 'Sin fecha planeada') : null;
      const sch = d.schedule.get(w.id);
      const cp = d.critical.get(w.id);
      const variance = sch ? (sch.variance_wd ?? sch.late_wd ?? null) : null;
      let parent = w.parent_id ? item.get(w.parent_id) : undefined;
      while (parent && parent.class !== 'epic' && parent.parent_id) parent = item.get(parent.parent_id);
      const all = [...new Set([...(owner ? [owner] : []), ...support])];
      return {
        _id: w.id, _project: w.project_id, _href: `/proyectos/${w.project_id}?item=${w.id}`,
        key: `${p?.identifier ?? '?'}-${w.sequence_id}`,
        title: itemTitle(w, stage ?? undefined),
        project: p?.name ?? null, macro: p?.macroproject_id ? macro.get(p.macroproject_id) ?? null : null,
        stage, module: m ? (m.name || (m.iteration > 1 ? `${stage} (${m.iteration})` : stage)) : null,
        chapter: parent?.class === 'epic' ? parent.name : null,
        class: CLASS_LABEL[w.class] ?? w.class,
        state: state.get(w.state_id)?.name ?? null, stategroup: STAGE_LABEL[g] ?? null,
        open: done ? 'No' : 'Sí',
        vencido: !done && w.class !== 'epic' && w.target_date && w.target_date < today ? 'Sí' : 'No',
        priority: PRIO_LABEL[w.priority],
        owner: pname(owner) ?? 'Sin asignar',
        support: support.map(pname).filter(Boolean),
        people: all.map(pname).filter(Boolean),
        npeople: all.length,
        start: w.start_date, target: w.target_date, committed, actual: w.actual_end,
        target_month: monthLabel(w.target_date), actual_month: monthLabel(w.actual_end),
        [`${SORT_KEY}target_month`]: w.target_date?.slice(0, 7), [`${SORT_KEY}actual_month`]: w.actual_end?.slice(0, 7),
        ontime, ontime_pct: ontime === 'A tiempo' ? 100 : ontime === 'Tarde' ? 0 : null,
        variance,
        duration: sch?.duration_wd ?? null,
        float_wd: cp?.float_wd ?? null,
        critical: cp ? (cp.is_critical ? 'Sí' : 'No') : null,
        sheets: w.sheets_delivered ?? null,
        sheets_changed: w.sheets_changed ?? null,
        published: w.published_target,
        version: w.class === 'epic' ? null : w.published_version,
        reprog: w.class === 'epic' ? null : Math.max(0, w.published_version - 1),
        drift: w.class === 'epic' || !w.published_version ? null : w.published_drift_wd ?? 0,
        unpublished: w.class === 'epic' || !w.target_date ? null : w.published_version === 0 ? 'Nunca publicado' : w.target_date !== w.published_target ? 'Cambió sin publicar' : 'No',
        segment: p?.segment_id ? lookup.get(p.segment_id) ?? null : null,
        complexity: p?.complexity_level != null ? cx.get(p.complexity_level) ?? String(p.complexity_level) : null,
      };
    });
  }
  if (src === 'projects') {
    const order = new Map(d.moduleTypes.map((m) => [m.id, Number(m.sort_order)]));
    return d.projects.filter((p) => inScope(p.id)).map((p) => {
      const its = d.items.filter((w) => w.project_id === p.id && w.class !== 'epic');
      const open = its.filter((w) => !DONE.includes(groupOf(w.state_id)));
      const mods = d.modules.filter((m) => m.project_id === p.id)
        .sort((a, b) => (order.get(a.module_type_id) ?? 0) - (order.get(b.module_type_id) ?? 0) || a.iteration - b.iteration);
      const cur = mods.find((m) => groupOf(m.state_id) === 'started') || mods.find((m) => !DONE.includes(groupOf(m.state_id))) || mods[mods.length - 1];
      const g = groupOf(p.state_id);
      return {
        _id: p.id, _project: p.id, _href: `/proyectos/${p.id}`,
        project: p.name, identifier: p.identifier, state: state.get(p.state_id)?.name ?? null, stategroup: STAGE_LABEL[g] ?? null,
        stage: cur ? mtype.get(cur.module_type_id)?.name ?? null : null,
        macro: p.macroproject_id ? macro.get(p.macroproject_id) ?? null : null,
        segment: p.segment_id ? lookup.get(p.segment_id) ?? null : null,
        complexity: p.complexity_level != null ? cx.get(p.complexity_level) ?? String(p.complexity_level) : null,
        lead: pname(p.lead_id),
        open_items: open.length,
        late_items: open.filter((w) => w.target_date && w.target_date < today).length,
        progress: its.length ? Math.round(((its.length - open.length) / its.length) * 100) : null,
        start: p.start_date, target: p.target_date, target_month: monthLabel(p.target_date), [`${SORT_KEY}target_month`]: p.target_date?.slice(0, 7),
      };
    });
  }
  const closedP = closedProjects(d);
  const activeAsg = d.assignments.filter((a) => a.status === 'active' && !closedP.has(a.project_id) && (!a.end_date || a.end_date >= today) && (!a.start_date || a.start_date <= today));
  if (src === 'people') {
    const inProject = projectId ? new Set(activeAsg.filter((a) => a.project_id === projectId).map((a) => a.person_id)) : null;
    return d.people.filter((p) => !inProject || inProject.has(p.id)).map((p) => {
      const load = personLoad(d, p.id);
      const cap = p.capacity_pct ?? 100;
      const openItems = d.items.filter((w) => !DONE.includes(groupOf(w.state_id)) && w.class !== 'epic' && (d.assignees.get(w.id) || []).includes(p.id) && inScope(w.project_id)).length;
      return {
        _id: p.id, _href: '/capacidad',
        person: p.display_name || p.full_name, role: p.role_id ? role.get(p.role_id) ?? null : null,
        capacity: cap, load, over: load > cap ? 'Sí' : 'No', free: load === 0 ? 'Sí' : 'No',
        projects: new Set(activeAsg.filter((a) => a.person_id === p.id).map((a) => a.project_id)).size,
        open_items: openItems,
      };
    });
  }
  if (src === 'assignments') {
    return activeAsg.filter((a) => inScope(a.project_id) && person.has(a.person_id)).map((a) => {
      const pr = person.get(a.person_id);
      return {
        _id: a.id, _project: a.project_id, _href: '/capacidad',
        person: pname(a.person_id), project: project.get(a.project_id)?.name ?? null,
        role: pr?.role_id ? role.get(pr.role_id) ?? null : null,
        alloc: a.allocation_pct, start: a.start_date, end: a.end_date,
      };
    });
  }
  if (src === 'versions') {
    const rel = new Map(d.releases.map((r) => [r.id, r]));
    return d.releaseItems.flatMap((x) => {
      const r = rel.get(x.release_id); const w = item.get(x.work_item_id);
      if (!r || !w || !inScope(w.project_id)) return [];
      const p = project.get(w.project_id);
      const m = w.module_id ? module.get(w.module_id) : undefined;
      const stage = m ? mtype.get(m.module_type_id)?.name ?? null : null;
      const at = r.created_at.slice(0, 10);
      return [{
        _id: `${x.release_id}-${x.work_item_id}`, _project: w.project_id, _href: `/proyectos/${w.project_id}?item=${w.id}`,
        kind: x.version === 1 ? 'Fin original (V1)' : 'Reprogramación',
        area: x.version === 1 ? null : r.area_id ? lookup.get(r.area_id) ?? '(área retirada)' : 'Sin área',
        reason: x.version === 1 ? null : r.reason,
        project: p?.name ?? null, stage, key: `${p?.identifier ?? '?'}-${w.sequence_id}`, title: itemTitle(w, stage ?? undefined),
        class: CLASS_LABEL[w.class] ?? w.class, version: x.version, target: x.target_date, prev: x.prev_target,
        delta: x.delta_wd, drift: x.drift_wd, published_at: at, month: monthLabel(at), [`${SORT_KEY}month`]: at.slice(0, 7),
        by: pname(r.published_by), release: `${p?.identifier ?? '?'} P${r.number}`,
      }];
    });
  }
  // history
  return d.snapshots.filter((s) => inScope(s.project_id)).map((s, i) => ({
    _id: `${s.week_start}-${s.person_id}-${s.project_id}-${i}`, _project: s.project_id,
    week: `${Number(s.week_start.slice(8, 10))} ${MONTHS[Number(s.week_start.slice(5, 7)) - 1]}`, [`${SORT_KEY}week`]: s.week_start,
    person: pname(s.person_id), project: project.get(s.project_id)?.name ?? null,
    alloc: s.allocation_pct, fte: s.allocation_pct / 100,
  }));
}

/* -------------------------------------------------------------------------- */
/* Filtros                                                                     */
/* -------------------------------------------------------------------------- */
const addDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export function testRule(src: SourceKey, r: Row, rule: Rule): boolean {
  const f = fieldOf(src, rule.k);
  if (!f) return true; // regla de otro conjunto (filtro del tablero): no aplica
  const raw = r[rule.k];
  const vals: any[] = Array.isArray(raw) ? raw : [raw];
  const has = vals.some((v) => v !== null && v !== undefined && v !== '');
  if (rule.op === 'exists') return has;
  if (rule.op === 'empty') return !has;
  if (rule.op === '≠') return !vals.some((v) => v !== null && v !== undefined && String(v).toLowerCase() === String(rule.v ?? '').toLowerCase());
  if (!has) return false;
  const today = todayIso();
  return vals.some((v) => {
    if (f.type === 'date') {
      const s = String(v);
      switch (rule.op) {
        case 'past': return s < today;
        case 'next': return s >= today && s <= addDays(Number(rule.v) || 0);
        case 'last': return s <= today && s >= addDays(-(Number(rule.v) || 0));
        case 'before': return !!rule.v && s < rule.v;
        case 'after': return !!rule.v && s > rule.v;
        case '=': return s === rule.v;
      }
      return true;
    }
    if (f.type === 'num') {
      const n = Number(v); const x = Number(rule.v);
      switch (rule.op) {
        case '=': return n === x; case '>': return n > x; case '<': return n < x; case '≥': return n >= x; case '≤': return n <= x;
      }
      return true;
    }
    const s = String(v).toLowerCase(); const x = String(rule.v ?? '').toLowerCase();
    switch (rule.op) {
      case '=': return s === x;
      case 'contiene': return s.includes(x);
    }
    return true;
  });
}
// Una regla que pide valor y no lo tiene se ignora (filtro a medio escribir).
export function ruleReady(type: FieldType | undefined, r: Rule) {
  const op = OPS[type || 'text'].find((o) => o.key === r.op);
  if (!op?.needs) return true;
  const v = String(r.v ?? '').trim();
  if (op.needs === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (op.needs === 'days') return v !== '' && !Number.isNaN(Number(v));
  return v !== '';
}
// Filtros de tablero por persona y por proyecto: una sola regla sintética que cada
// conjunto de datos traduce a sus propios campos (op «en», valores separados por «|»).
export const PERSON_RULE = '__person';
export const PROJECT_RULE = '__project';
const SYN_FIELDS: Record<string, Partial<Record<SourceKey, string[]>>> = {
  [PERSON_RULE]: { items: ['owner', 'support'], projects: ['lead'], people: ['person'], assignments: ['person'], history: ['person'] },
  [PROJECT_RULE]: { items: ['project'], projects: ['project'], assignments: ['project'], history: ['project'], versions: ['project'] },
};
export const packNames = (names: string[]) => names.join('|');
function synMatch(src: SourceKey, r: Row, rule: Rule) {
  const fields = SYN_FIELDS[rule.k]?.[src];
  if (!fields) return true; // el conjunto no tiene ese dato: el filtro no aplica
  const names = rule.v.split('|').filter(Boolean);
  if (!names.length) return true;
  return fields.some((f) => [].concat(r[f] ?? []).some((x) => names.includes(String(x))));
}
export function applyFilters(src: SourceKey, rows: Row[], rules: Rule[] = [], logic: 'all' | 'any' = 'all') {
  const syn = rules.filter((r) => r.k in SYN_FIELDS);
  if (syn.length) { rows = rows.filter((r) => syn.every((q) => synMatch(src, r, q))); rules = rules.filter((r) => !(r.k in SYN_FIELDS)); }
  const own = rules.filter((r) => { const f = fieldOf(src, r.k); return f && ruleReady(f.type, r); });
  if (!own.length) return rows;
  return rows.filter((r) => (logic === 'any' ? own.some((q) => testRule(src, r, q)) : own.every((q) => testRule(src, r, q))));
}
export function ruleText(src: SourceKey, r: Rule) {
  const f = fieldOf(src, r.k);
  const op = f ? OPS[f.type].find((o) => o.key === r.op) : undefined;
  return `${f?.label ?? r.k} ${op?.label ?? r.op}${op?.needs ? ` ${r.v}` : ''}`;
}

/* -------------------------------------------------------------------------- */
/* Agregación                                                                  */
/* -------------------------------------------------------------------------- */
export function aggregate(rows: Row[], agg: QueryCfg['agg'] = 'count', field?: string): number | null {
  if (agg === 'count' || !field) return rows.length;
  if (agg === 'distinct') return new Set(rows.flatMap((r) => [].concat(r[field] ?? [])).filter((v) => v !== null && v !== '')).size;
  const nums = rows.map((r) => r[field]).filter((v) => v !== null && v !== undefined && v !== '').map(Number).filter((n) => !Number.isNaN(n));
  if (!nums.length) return null;
  if (agg === 'sum') return nums.reduce((a, b) => a + b, 0);
  if (agg === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (agg === 'min') return Math.min(...nums);
  return Math.max(...nums);
}

export interface Group { label: string; value: number; rows: Row[]; parts: { label: string; value: number }[]; sort: string | number }
const NONE = 'Sin valor';
const keysOf = (r: Row, key: string): string[] => {
  const v = r[key];
  if (Array.isArray(v)) return v.length ? v.map(String) : [NONE];
  return v === null || v === undefined || v === '' ? [NONE] : [String(v)];
};
export function groupRows(d: PmData, rows: Row[], cfg: QueryCfg): { groups: Group[]; stacks: string[]; more: number } {
  const key = cfg.group!;
  const by = new Map<string, Row[]>();
  const sortOf = new Map<string, any>();
  rows.forEach((r) => keysOf(r, key).forEach((k) => {
    if (!by.has(k)) { by.set(k, []); sortOf.set(k, r[`${SORT_KEY}${key}`] ?? k); }
    by.get(k)!.push(r);
  }));
  const stacksAll = new Map<string, number>();
  let groups: Group[] = [...by].map(([label, rs]) => {
    const parts: Group['parts'] = [];
    if (cfg.g2) {
      const sub = new Map<string, Row[]>();
      rs.forEach((r) => keysOf(r, cfg.g2!).forEach((k) => { if (!sub.has(k)) sub.set(k, []); sub.get(k)!.push(r); }));
      sub.forEach((srs, k) => { const v = aggregate(srs, cfg.agg, cfg.field) ?? 0; parts.push({ label: k, value: v }); stacksAll.set(k, (stacksAll.get(k) || 0) + v); });
    }
    return { label, rows: rs, value: aggregate(rs, cfg.agg, cfg.field) ?? 0, parts, sort: sortOf.get(label) };
  });
  const nat = naturalOrder(d, key);
  const sort = cfg.sort || 'value';
  groups.sort((a, b) => {
    if (a.label === NONE) return 1; if (b.label === NONE) return -1;
    if (sort === 'natural' && nat) return nat(a.label) - nat(b.label);
    if (sort === 'label' || (sort === 'natural' && !nat)) return String(a.sort).localeCompare(String(b.sort), 'es', { numeric: true });
    return b.value - a.value;
  });
  let more = 0;
  if (cfg.top && cfg.top > 0 && groups.length > cfg.top) { more = groups.length - cfg.top; groups = groups.slice(0, cfg.top); }
  // Orden de las pilas: natural si existe, si no por tamaño. Máximo 8 colores + «Otros».
  const natS = cfg.g2 ? naturalOrder(d, cfg.g2) : null;
  let stacks = [...stacksAll.keys()].sort((a, b) => (natS ? natS(a) - natS(b) : (stacksAll.get(b)! - stacksAll.get(a)!)));
  if (stacks.length > 8 && !STACK_COLORS[cfg.g2 || '']) {
    const keep = new Set(stacks.slice(0, 7));
    groups.forEach((g) => {
      const other = g.parts.filter((p) => !keep.has(p.label)).reduce((s, p) => s + p.value, 0);
      g.parts = g.parts.filter((p) => keep.has(p.label));
      if (other) g.parts.push({ label: 'Otros', value: other });
    });
    stacks = [...keep, 'Otros'];
  }
  return { groups, stacks, more };
}

// Paleta categórica validada (orden fijo, nunca cíclica) y colores semánticos.
export const CAT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
export const OTHER = '#A2A19B';
export const STACK_COLORS: Record<string, Record<string, string>> = {
  ontime: { 'A tiempo': '#2F6FDB', Tarde: '#C2410C', 'Sin fecha planeada': '#A2A19B' },
  stategroup: { Pendiente: '#A2A19B', 'En curso': '#B7791F', 'En pausa': '#6E6D68', Terminado: '#2F7D4F', Cancelado: '#D6D5D0' },
  vencido: { Sí: '#C2410C', No: '#A2A19B' },
  over: { Sí: '#C2410C', No: '#A2A19B' },
};
export function colorOf(g2: string | undefined, label: string, stacks: string[]) {
  const sem = g2 ? STACK_COLORS[g2]?.[label] : undefined;
  if (sem) return sem;
  if (label === 'Otros' || label === NONE) return OTHER;
  const i = stacks.indexOf(label);
  return i >= 0 && i < CAT.length ? CAT[i] : OTHER;
}

export function fmtNum(n: number | null | undefined, unit?: string) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const r = Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(n) : Math.round(n * 10) / 10;
  return `${r.toLocaleString('es-CO')}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;
}

// Presets del catálogo («Agregar widget»): todos son consultas editables.
export const PRESETS: { label: string; help: string; size: [number, number]; cfg: QueryCfg }[] = [
  { label: 'Consulta en blanco', help: 'Empieza vacío: elige datos, filtros, agrupación, medida y gráfico.', size: [12, 12], cfg: { src: 'items', viz: 'kpi', agg: 'count', filters: [] } },
  { label: 'Ítems vencidos', help: 'Conteo con el desglose de los proyectos con más vencidos.', size: [12, 9], cfg: { src: 'items', viz: 'kpi', agg: 'count', filters: [{ k: 'vencido', op: '=', v: 'Sí' }], group: 'project', top: 3, tone: 'bad' } },
  { label: 'Vencen pronto', help: 'Ítems abiertos con fecha objetivo en los próximos días.', size: [12, 9], cfg: { src: 'items', viz: 'kpi', agg: 'count', filters: [{ k: 'target', op: 'next', v: '7' }, { k: 'open', op: '=', v: 'Sí' }], group: 'project', top: 3 } },
  { label: 'Entregas a tiempo', help: 'Porcentaje de entregas reales antes de la fecha planeada.', size: [12, 9], cfg: { src: 'items', viz: 'kpi', agg: 'avg', field: 'ontime_pct', unit: '%', filters: [{ k: 'actual', op: 'last', v: '90' }, { k: 'ontime', op: 'exists', v: '' }] } },
  { label: 'Personas sobre su capacidad', help: 'Quién tiene más dedicación asignada que su capacidad.', size: [12, 9], cfg: { src: 'people', viz: 'kpi', agg: 'count', filters: [{ k: 'over', op: '=', v: 'Sí' }], group: 'person', top: 3, ofTotal: true, tone: 'warn' } },
  { label: 'Entregas por mes', help: 'Columnas apiladas por puntualidad.', size: [24, 18], cfg: { src: 'items', viz: 'col', agg: 'count', group: 'actual_month', g2: 'ontime', sort: 'label', filters: [{ k: 'actual', op: 'last', v: '180' }] } },
  { label: 'Carga del equipo', help: 'Dedicación vigente por persona, apilada por proyecto, con la línea del 100 %.', size: [24, 18], cfg: { src: 'assignments', viz: 'barh', agg: 'sum', field: 'alloc', group: 'person', g2: 'project', ref: 100, unit: '%', filters: [] } },
  { label: 'Ítems abiertos por etapa', help: 'Barras por etapa del flujo.', size: [16, 18], cfg: { src: 'items', viz: 'barh', agg: 'count', group: 'stage', sort: 'natural', filters: [{ k: 'open', op: '=', v: 'Sí' }, { k: 'class', op: '≠', v: 'Capítulo' }] } },
  { label: 'Ítems por persona (responsable + apoyo)', help: 'Cuántos ítems abiertos tiene cada persona, como responsable o apoyo.', size: [16, 18], cfg: { src: 'items', viz: 'barh', agg: 'count', group: 'people', g2: 'stategroup', filters: [{ k: 'open', op: '=', v: 'Sí' }, { k: 'class', op: '≠', v: 'Capítulo' }] } },
  { label: 'Proyectos por estado', help: 'Dona con el grupo de estado de cada proyecto.', size: [14, 16], cfg: { src: 'projects', viz: 'donut', agg: 'count', group: 'stategroup', sort: 'natural', filters: [] } },
  { label: 'Asignación semanal', help: 'Personas equivalentes asignadas cada semana (fotos de los lunes).', size: [16, 16], cfg: { src: 'history', viz: 'line', agg: 'sum', field: 'fte', group: 'week', sort: 'label', filters: [] } },
  { label: 'Próximas entregas', help: 'Lista de ítems abiertos ordenados por fecha objetivo.', size: [16, 18], cfg: { src: 'items', viz: 'list', cols: ['key', 'title', 'project', 'target'], sort: 'target', top: 50, filters: [{ k: 'target', op: 'next', v: '14' }, { k: 'open', op: '=', v: 'Sí' }] } },
  { label: 'Tabla de proyectos', help: 'Una fila por proyecto con sus métricas.', size: [48, 16], cfg: { src: 'projects', viz: 'list', cols: ['project', 'stage', 'lead', 'open_items', 'late_items', 'progress', 'target'], sort: 'project', top: 200, filters: [] } },
];
