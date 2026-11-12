'use client';

// Datos de la interfaz nueva, leídos directamente del esquema `pm`.
// Un solo proveedor carga el espacio de trabajo (es pequeño: decenas de
// proyectos, cientos de ítems) y expone lecturas derivadas y escrituras.
// Toda escritura pasa por RLS en la base; aquí solo se refleja en pantalla.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBrowserSupabase } from '@/lib/supabase/client';
import { migrateWidgetConfig } from './migrations';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type StateGroup = 'backlog' | 'triage' | 'unstarted' | 'started' | 'paused' | 'completed' | 'cancelled';
export type Priority = 'none' | 'urgent' | 'high' | 'medium' | 'low';
export type ItemClass = 'epic' | 'task' | 'milestone' | 'deliverable' | 'issue';

export interface State { id: string; scope: 'project' | 'module' | 'work_item'; name: string; group: StateGroup; color: string | null; sequence: number; is_default: boolean }
export interface Lookup { id: string; kind: string; name: string; sort_order: number; active?: boolean }
export interface ModuleType { id: string; name: string; sort_order: number; is_repeatable: boolean }
export interface Person { id: string; full_name: string; display_name: string | null; email: string | null; role_id: string | null; capacity_pct: number | null; color: string | null; active: boolean; auth_id: string | null }
export interface Role { id: string; name: string }
export interface Project {
  id: string; identifier: string; code: string | null; name: string; description: string | null;
  macroproject_id: string | null; project_type_id: string | null; segment_id: string | null;
  complexity_level: number | null; complexity_note: string | null; state_id: string; priority: Priority;
  lead_id: string | null; start_date: string | null; target_date: string | null; created_at: string; updated_at: string;
  /** Proyecto desistido del que proviene (reestructuración que cambió de producto). */
  predecessor_id: string | null;
}
export interface Module {
  id: string; project_id: string; module_type_id: string; iteration: number; name: string | null;
  state_id: string; lead_id: string | null; start_date: string | null; target_date: string | null;
  actual_start: string | null; actual_end: string | null; sort_order: number; duration_factor: number | null; updated_at: string;
  /** Repetición de la etapa (iteración 2 o más): etapa anterior, motivo, área y nota del reproceso. */
  previous_module_id: string | null; rework_reason_id: string | null; rework_area_id: string | null; rework_note: string | null;
}
export interface WorkItem {
  id: string; project_id: string; module_id: string | null; parent_id: string | null; sequence_id: number;
  class: ItemClass; name: string; description: string | null; state_id: string; priority: Priority;
  start_date: string | null; target_date: string | null; actual_start: string | null; actual_end: string | null; progress: number;
  sheets_delivered: number | null; sheets_changed: number | null; original_target: string | null; published_target: string | null; published_version: number; published_drift_wd: number | null;
  sort_order: number; created_at: string; updated_at: string; standard_workdays: number | null; duration_workdays: number | null;
  /** Tipo (p. ej. «Escenario» para capítulos). */
  type_id: string | null;
  /** Revisión: iteración (R1, R2…), capítulo que repite, motivo, área y nota del reproceso. */
  iteration: number; repeats_id: string | null; rework_reason_id: string | null; rework_area_id: string | null; rework_note: string | null;
}
export interface CriticalInfo { work_item_id: string; project_id: string; late_finish: string | null; float_wd: number | null; is_critical: boolean }
export interface Deliverable { work_item_id: string; sheets_planned: number | null }
export interface Assignment { id: string; project_id: string; module_id: string | null; person_id: string; allocation_pct: number; start_date: string | null; end_date: string | null; status: string; notes: string | null }
export interface Dashboard { id: string; name: string; owner_id: string | null; is_shared: boolean; is_default: boolean; sort_order: number; scope: 'workspace' | 'project'; project_id: string | null }
export type WidgetType = 'kpi' | 'bar' | 'list' | 'capacity' | 'trend' | 'query';
export interface Widget { id: string; dashboard_id: string; type: WidgetType; title: string | null; config: Record<string, any>; position: number; width: number; x: number; y: number; w: number; h: number }
export interface Snapshot { week_start: string; person_id: string; project_id: string; allocation_pct: number }
export interface ItemSchedule { work_item_id: string; planned: string | null; duration_wd: number | null; variance_wd: number | null; late_wd: number | null }
export interface Notification {
  id: string; kind: 'assign' | 'support' | 'comment' | 'mention' | 'status'; work_item_id: string | null; project_id: string | null;
  actor_id: string | null; comment_id: string | null; title: string | null; snippet: string | null; read_at: string | null; created_at: string;
}
/** Publicación de fechas (P1, P2…): agrupa las versiones nuevas de varios ítems. */
export interface DateRelease { id: string; project_id: string; module_id: string | null; number: number; kind: 'initial' | 'publish'; area_id: string | null; reason: string | null; published_by: string | null; created_at: string }
/** Versión publicada del fin de un ítem (V1, V2…). */
export interface ReleaseItem { release_id: string; work_item_id: string; version: number; start_date: string | null; target_date: string; prev_target: string | null; delta_wd: number | null; drift_wd: number | null }
export interface Template { id: string; name: string; module_type_id: string; version_id: string | null }

export interface PmData {
  wsId: string;
  teamId: string | null;
  states: State[];
  lookups: Lookup[];
  macroprojects: { id: string; name: string }[];
  moduleTypes: ModuleType[];
  itemTypes: { id: string; name: string; class: ItemClass }[];
  projects: Project[];
  modules: Module[];
  items: WorkItem[];
  deliverables: Map<string, Deliverable>;
  /** Responsable(s) por ítem (kind = owner). */
  assignees: Map<string, string[]>;
  /** Apoyo por ítem (kind = support). */
  support: Map<string, string[]>;
  people: Person[];
  roles: Role[];
  members: Map<string, { role: string; is_active: boolean }>;
  assignments: Assignment[];
  templates: Template[];
  holidays: Set<string>;
  complexity: { level: number; name: string; description: string | null }[];
  dashboards: Dashboard[];
  widgets: Widget[];
  snapshots: Snapshot[];
  /** Publicaciones de fechas y versiones de cada ítem. */
  releases: DateRelease[];
  releaseItems: ReleaseItem[];
  /** Fechas, duración y variación en días hábiles calculadas por la base (pm.v_item_schedule). */
  schedule: Map<string, ItemSchedule>;
  /** Holgura y ruta crítica por ítem abierto (pm.critical_path). */
  critical: Map<string, CriticalInfo>;
  favorites: Set<string>; // `${entity}:${id}`
  notifications: Notification[];
  me: Person | null;
  truncated: string[];
}

// ---------------------------------------------------------------------------
// Fechas (los días hábiles los calcula la base: pm.v_item_schedule / pm.workdays_many)
// ---------------------------------------------------------------------------
export const todayIso = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
};
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function fmtDate(d: string | null | undefined, withYear?: boolean) {
  if (!d) return '—';
  const [y, m, day] = d.split('-');
  const sameYear = y === todayIso().slice(0, 4);
  return `${Number(day)} ${MONTHS[Number(m) - 1]}${withYear || !sameYear ? ` ${y}` : ''}`;
}

export const personName = (p?: Person | null) => (p ? p.display_name || p.full_name : '—');
export const initials = (name: string) =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const PALETTE = ['#2F6FDB', '#1E8A6E', '#B7791F', '#7A4BC9', '#C2410C', '#0F766E', '#BE185D', '#475569'];
export function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ---------------------------------------------------------------------------
// Carga
// ---------------------------------------------------------------------------
async function q<T = any>(p: PromiseLike<{ data: any; error: any }>): Promise<T[]> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return (data || []) as T[];
}

// PostgREST devuelve como máximo 1000 filas por consulta: se pagina hasta traerlo todo.
const PAGE = 1000;
const HARD_LIMIT = 50000;
async function all<T = any>(make: (from: number, to: number) => PromiseLike<{ data: any; error: any }>, label: string, truncated: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < HARD_LIMIT; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data || []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
  truncated.push(label);
  return out;
}

// --- Frescura de filas -------------------------------------------------------
// Una lectura lenta (recarga completa o refresco de proyecto) puede terminar
// después de un guardado que la base ya registró. Si se aplica tal cual, pisa en
// memoria el updated_at nuevo con uno viejo, y el siguiente guardado choca contra
// la verificación de concurrencia aunque nadie más haya tocado la fila.
// Por eso, al aplicar una lectura, se conserva la versión más reciente de cada fila.
const stampMs = (s?: string | null) => (s ? Date.parse(s.replace(/(\.\d{3})\d+/, '$1')) : NaN);
/** true si `a` es estrictamente más reciente que `b` (comparación al milisegundo, como en la base). */
export const isNewer = (a?: string | null, b?: string | null) => {
  const x = stampMs(a), y = stampMs(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x > y;
};
/** Aplica una lectura completa sin perder filas que en memoria ya son más recientes. */
function keepFresher<T extends { id: string; updated_at: string }>(loaded: T[], current: T[] | undefined): T[] {
  if (!current?.length) return loaded;
  const cur = new Map(current.map((x) => [x.id, x]));
  return loaded.map((x) => { const c = cur.get(x.id); return c && isNewer(c.updated_at, x.updated_at) ? c : x; });
}

/** Traduce las restricciones de la base a un mensaje que el usuario entienda. */
const DB_RULES: Record<string, string> = {
  work_items_check1: 'el fin no puede ser anterior al inicio',
  work_items_check2: 'la entrega real no puede ser anterior al inicio real',
  projects_workspace_identifier_live_key: 'ese identificador ya lo usa otro proyecto; elige otro',
  projects_identifier_check: 'el identificador debe empezar con letra y tener de 2 a 10 letras o números, sin espacios',
};
export function friendlyDbError(msg: string) {
  const rule = Object.keys(DB_RULES).find((k) => msg.includes(`"${k}"`));
  return rule ? DB_RULES[rule] : msg;
}

async function loadAll(sb: SupabaseClient): Promise<PmData> {
  const truncated: string[] = [];
  const pm = sb.schema('pm');
  const ws = (await q(pm.from('workspaces').select('id').order('created_at').limit(1)))[0];
  if (!ws) throw new Error('Tu cuenta no pertenece a ningún espacio de trabajo.');
  const wsId = ws.id as string;
  const { data: auth } = await sb.auth.getUser();

  const [teams, states, lookups, macros, mtypes, projects, modules, items, delivs, assignees, people, roles, members, asg, tpls, versions, cals, cx, dashes, widgets, snaps, itypes, sched, favs, notifs, rels, relItems, crit] =
    await Promise.all([
      q(pm.from('teams').select('id').eq('workspace_id', wsId).limit(1)),
      q<State>(pm.from('states').select('id,scope,name,group,color,sequence,is_default').eq('workspace_id', wsId).order('sequence')),
      q<Lookup>(pm.from('lookups').select('id,kind,name,sort_order,active').eq('workspace_id', wsId).order('sort_order')),
      q(pm.from('macroprojects').select('id,name').eq('workspace_id', wsId).order('name')),
      q<ModuleType>(pm.from('module_types').select('id,name,sort_order,is_repeatable').eq('workspace_id', wsId).is('archived_at', null).order('sort_order')),
      all<Project>((a, b) => pm.from('projects').select('id,identifier,code,name,description,macroproject_id,project_type_id,segment_id,complexity_level,complexity_note,state_id,priority,lead_id,start_date,target_date,created_at,updated_at,predecessor_id')
        .eq('workspace_id', wsId).is('deleted_at', null).order('name').order('id').range(a, b), 'proyectos', truncated),
      all<Module>((a, b) => pm.from('modules').select('id,project_id,module_type_id,iteration,name,state_id,lead_id,start_date,target_date,actual_start,actual_end,sort_order,duration_factor,updated_at,previous_module_id,rework_reason_id,rework_area_id,rework_note').is('deleted_at', null).order('id').range(a, b), 'etapas', truncated),
      all<WorkItem>((a, b) => pm.from('work_items').select('id,project_id,module_id,parent_id,sequence_id,class,name,description,state_id,priority,start_date,target_date,actual_start,actual_end,progress,sheets_delivered,sheets_changed,original_target,published_target,published_version,published_drift_wd,sort_order,created_at,updated_at,standard_workdays,duration_workdays,type_id,iteration,repeats_id,rework_reason_id,rework_area_id,rework_note')
        .is('deleted_at', null).order('id').range(a, b), 'ítems', truncated),
      all<Deliverable>((a, b) => pm.from('deliverable_details').select('work_item_id,sheets_planned').order('work_item_id').range(a, b), 'entregables', truncated),
      all((a, b) => pm.from('work_item_assignees').select('work_item_id,person_id,kind').order('work_item_id').order('person_id').range(a, b), 'asignados', truncated),
      q<Person>(pm.from('people').select('id,full_name,display_name,email,role_id,capacity_pct,color,active,auth_id').order('full_name')),
      q<Role>(pm.from('roles').select('id,name').eq('workspace_id', wsId).eq('active', true).order('sort_order')),
      q(pm.from('workspace_members').select('person_id,role,is_active').eq('workspace_id', wsId)),
      all<Assignment>((a, b) => pm.from('assignments').select('id,project_id,module_id,person_id,allocation_pct,start_date,end_date,status,notes').order('id').range(a, b), 'asignaciones', truncated),
      q(pm.from('templates').select('id,name,module_type_id').eq('workspace_id', wsId).is('archived_at', null)),
      q(pm.from('template_versions').select('id,template_id').eq('is_current', true)),
      q(pm.from('calendars').select('id,is_default').eq('workspace_id', wsId)),
      q(pm.from('complexity_levels').select('level,name,description').eq('workspace_id', wsId).order('level')),
      q<Dashboard>(pm.from('dashboards').select('id,name,owner_id,is_shared,is_default,sort_order,scope,project_id').eq('workspace_id', wsId).order('sort_order')),
      all<Widget>((a, b) => pm.from('dashboard_widgets').select('id,dashboard_id,type,title,config,position,width,x,y,w,h').order('id').range(a, b), 'widgets', truncated),
      all<Snapshot>((a, b) => pm.from('capacity_snapshots').select('week_start,person_id,project_id,allocation_pct').eq('workspace_id', wsId)
        .gte('week_start', new Date(Date.now() - 26 * 7 * 864e5).toISOString().slice(0, 10)).order('week_start').order('person_id').order('project_id').range(a, b), 'historial', truncated),
      q(pm.from('work_item_types').select('id,name,class,sort_order').eq('workspace_id', wsId).order('sort_order')),
      all<ItemSchedule>((a, b) => pm.from('v_item_schedule').select('work_item_id,planned,duration_wd,variance_wd,late_wd').order('work_item_id').range(a, b), 'fechas', truncated),
      q(pm.from('favorites').select('entity,entity_id')),
      q<Notification>(pm.from('notifications').select('id,kind,work_item_id,project_id,actor_id,comment_id,title,snippet,read_at,created_at').order('created_at', { ascending: false }).limit(300)),
      all<DateRelease>((a, b) => pm.from('date_releases').select('id,project_id,module_id,number,kind,area_id,reason,published_by,created_at').order('id').range(a, b), 'publicaciones', truncated),
      all<ReleaseItem>((a, b) => pm.from('date_release_items').select('release_id,work_item_id,version,start_date,target_date,prev_target,delta_wd,drift_wd').order('release_id').order('work_item_id').range(a, b), 'versiones', truncated),
      // Si la función aún no existe (migración sin aplicar) o falla, el resto de la app sigue funcionando.
      all<CriticalInfo>((a, b) => pm.rpc('critical_path').order('work_item_id').range(a, b), 'ruta crítica', truncated).catch(() => [] as CriticalInfo[]),
    ]);

  const cal = cals.find((c) => c.is_default) || cals[0];
  const hol = cal
    ? await all((a, b) => pm.from('calendar_exceptions').select('day').eq('calendar_id', cal.id).eq('is_workday', false).order('day').range(a, b), 'festivos', truncated)
    : [];

  const assigneeMap = new Map<string, string[]>();
  const supportMap = new Map<string, string[]>();
  assignees.forEach((a) => {
    const m = a.kind === 'support' ? supportMap : assigneeMap;
    m.set(a.work_item_id, [...(m.get(a.work_item_id) || []), a.person_id]);
  });
  const memberMap = new Map<string, { role: string; is_active: boolean }>(members.map((m) => [m.person_id, { role: m.role, is_active: m.is_active }]));

  // Lo que cuelga de un proyecto eliminado no se muestra en ninguna vista
  // (ítems sueltos con código «?-131», dedicación a «Proyecto eliminado», etc.).
  const liveProjects = new Set(projects.map((p) => p.id));
  const liveModules = modules.filter((m) => liveProjects.has(m.project_id));
  const liveItems = items.filter((w) => liveProjects.has(w.project_id));

  return {
    wsId,
    teamId: teams[0]?.id ?? null,
    states, lookups, macroprojects: macros, moduleTypes: mtypes, itemTypes: itypes, projects, modules: liveModules, items: liveItems,
    deliverables: new Map(delivs.map((d) => [d.work_item_id, d])),
    assignees: assigneeMap,
    support: supportMap,
    people: people
      .filter((p) => p.active && memberMap.get(p.id)?.is_active !== false)
      .map((p) => ({ ...p, capacity_pct: p.capacity_pct == null ? null : Number(p.capacity_pct) })),
    roles,
    members: memberMap,
    assignments: asg.filter((a) => liveProjects.has(a.project_id)).map((a) => ({ ...a, allocation_pct: Number(a.allocation_pct) || 0 })),
    templates: tpls.map((t) => ({ ...t, version_id: versions.find((v) => v.template_id === t.id)?.id ?? null })),
    holidays: new Set(hol.map((h) => h.day as string)),
    complexity: cx,
    dashboards: dashes.sort((a, b) => Number(b.is_default) - Number(a.is_default) || Number(a.sort_order) - Number(b.sort_order) || a.name.localeCompare(b.name)),
    widgets: widgets.map((w) => ({ ...w, config: w.type === 'query' ? migrateWidgetConfig(w.config) : w.config, position: Number(w.position), width: Number(w.width), x: Number(w.x), y: Number(w.y), w: Number(w.w), h: Number(w.h) }))
      .sort((a, b) => a.position - b.position),
    snapshots: snaps.map((x) => ({ ...x, allocation_pct: Number(x.allocation_pct) || 0 })),
    releases: rels.filter((r) => liveProjects.has(r.project_id)).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    releaseItems: relItems,
    schedule: new Map(sched.map((x) => [x.work_item_id, x])),
    critical: new Map(crit.map((x) => [x.work_item_id, x])),
    favorites: new Set(favs.map((f) => `${f.entity}:${f.entity_id}`)),
    notifications: notifs,
    me: people.find((p) => p.auth_id && p.auth_id === auth.user?.id) || null,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// Proveedor
// ---------------------------------------------------------------------------
interface Toast { id: number; msg: string; undo?: () => void }

interface Ctx {
  data: PmData | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  sb: SupabaseClient | null;
  toasts: Toast[];
  toast: (msg: string, undo?: () => void) => void;
  dismiss: (id: number) => void;
  /** Escritura optimista: aplica `local` y luego `remote`; si falla, recarga y avisa. */
  mutate: (local: (d: PmData) => void, remote: (pm: ReturnType<SupabaseClient['schema']>) => PromiseLike<{ error: any }>, errorLabel: string) => Promise<boolean>;
  /**
   * Guarda cambios en una fila verificando que nadie la haya cambiado desde
   * que se cargó (columna updated_at). Si hubo cambio ajeno, no escribe,
   * recarga y avisa. Después refresca las fechas del proyecto (roll-up).
   */
  saveRow: (table: 'work_items' | 'projects' | 'modules', id: string, patch: Record<string, unknown>, errorLabel: string, opts?: { undo?: boolean }) => Promise<boolean>;
  /** Deshace la última acción (Ctrl+Z). */
  undo: () => void;
  /** Llama una función RPC; si falla por conflicto (PT409 → HTTP 409) recarga y avisa. */
  rpc: (fn: string, args: Record<string, unknown>, errorLabel: string) => Promise<{ ok: boolean; data: any }>;
  /** Vuelve a leer fechas, updated_at y variación de los ítems de un proyecto (tras roll-ups de la base). */
  refreshProject: (projectId: string) => Promise<void>;
  /** Marca o desmarca un favorito (proyecto, ítem o tablero) del usuario actual. */
  toggleFavorite: (entity: 'project' | 'work_item' | 'dashboard', id: string) => Promise<void>;
  /** Vuelve a leer las notificaciones (Bandeja). */
  refreshNotifications: () => Promise<void>;
  /** Marca notificaciones como leídas (true) o no leídas (false). */
  markRead: (ids: string[], read: boolean) => Promise<void>;
}

const FIELD_NAME: Record<string, string> = {
  name: 'nombre', description: 'descripción', state_id: 'estado', priority: 'prioridad', start_date: 'inicio', target_date: 'fin vigente',
  actual_start: 'inicio real', actual_end: 'entrega real', module_id: 'etapa', progress: 'avance', sheets_delivered: 'planos entregados', sheets_changed: 'planos con cambios',
  lead_id: 'líder', segment_id: 'segmento', project_type_id: 'tipo', complexity_level: 'complejidad', macroproject_id: 'macroproyecto', identifier: 'prefijo',
};

const PmContext = createContext<Ctx | null>(null);

export function PmProvider({ children }: { children: React.ReactNode }) {
  const sbRef = useRef<SupabaseClient | null>(null);
  if (sbRef.current === null) sbRef.current = getBrowserSupabase();
  const sb = sbRef.current;
  const [data, setData] = useState<PmData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  // Pila de deshacer (Ctrl+Z): toda acción con «Deshacer» en su aviso y cada
  // cambio de campo guardado con saveRow. Se vacía al recargar la página.
  const undoStack = useRef<{ label: string; run: () => void }[]>([]);
  const toast = useCallback((msg: string, undo?: () => void) => {
    const id = seq.current++;
    let wrapped: (() => void) | undefined;
    if (undo) {
      const entry = { label: msg, run: () => undo() };
      undoStack.current = [...undoStack.current.slice(-29), entry];
      // si se deshace desde el botón del aviso, sale de la pila
      wrapped = () => { undoStack.current = undoStack.current.filter((x) => x !== entry); undo(); };
    }
    setToasts((t) => [...t.slice(-2), { id, msg, undo: wrapped }]);
    window.setTimeout(() => dismiss(id), 7000);
  }, [dismiss]);

  const reload = useCallback(async () => {
    if (!sb) { setError('Supabase no está configurado.'); setLoading(false); return; }
    try {
      const fresh = await loadAll(sb);
      // No pisar filas que se guardaron mientras esta lectura estaba en curso.
      setData((cur) => (cur ? {
        ...fresh,
        projects: keepFresher(fresh.projects, cur.projects),
        modules: keepFresher(fresh.modules, cur.modules),
        items: keepFresher(fresh.items, cur.items),
      } : fresh));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [sb]);

  useEffect(() => { void reload(); }, [reload]);

  const conflict = useCallback(() => {
    toast('Otra persona cambió esto mientras lo editabas. Se recargaron los datos: revisa y vuelve a aplicar tu cambio.');
    void reload();
  }, [toast, reload]);

  const mutate = useCallback<Ctx['mutate']>(async (local, remote, label) => {
    if (!sb) return false;
    setData((d) => {
      if (!d) return d;
      const next = { ...d, projects: [...d.projects], modules: [...d.modules], items: [...d.items], assignments: [...d.assignments],
        people: [...d.people], dashboards: [...d.dashboards], widgets: [...d.widgets], deliverables: new Map(d.deliverables), assignees: new Map(d.assignees), support: new Map(d.support) };
      local(next);
      return next;
    });
    const { error: err } = await remote(sb.schema('pm'));
    if (err) {
      if (err.code === 'PT409') { conflict(); return false; }
      toast(`${label}: ${err.message}`);
      void reload();
      return false;
    }
    return true;
  }, [sb, toast, reload, conflict]);

  const dataRef = useRef<PmData | null>(null);
  dataRef.current = data;

  const refreshProject = useCallback<Ctx['refreshProject']>(async (projectId) => {
    if (!sb) return;
    const pm = sb.schema('pm');
    const [{ data: its }, { data: mods }, { data: sch }, { data: crit }] = await Promise.all([
      pm.from('work_items').select('id,start_date,target_date,actual_start,actual_end,updated_at,duration_workdays,original_target,published_target,published_version,published_drift_wd').eq('project_id', projectId).is('deleted_at', null),
      pm.from('modules').select('id,start_date,target_date,actual_start,actual_end,updated_at').eq('project_id', projectId).is('deleted_at', null),
      pm.from('v_item_schedule').select('work_item_id,planned,duration_wd,variance_wd,late_wd').in('work_item_id', (dataRef.current?.items || []).filter((w) => w.project_id === projectId).map((w) => w.id)),
      Promise.resolve(pm.rpc('critical_path', { p_project: projectId })).then((r) => (r.error ? { data: null } : r)),
    ]);
    setData((d) => {
      if (!d) return d;
      const im = new Map((its || []).map((x: any) => [x.id, x]));
      const mm = new Map((mods || []).map((x: any) => [x.id, x]));
      const schedule = new Map(d.schedule);
      (sch || []).forEach((x: any) => schedule.set(x.work_item_id, x));
      const critical = new Map(d.critical);
      if (crit) {
        [...critical.values()].forEach((x) => { if (x.project_id === projectId) critical.delete(x.work_item_id); });
        (crit as CriticalInfo[]).forEach((x) => critical.set(x.work_item_id, x));
      }
      return {
        ...d, schedule, critical,
        // Solo se aplica la lectura si no es más vieja que lo que ya hay en memoria.
        items: d.items.map((w) => { const x = im.get(w.id) as WorkItem | undefined; return x && !isNewer(w.updated_at, x.updated_at) ? { ...w, ...x } : w; }),
        modules: d.modules.map((m) => { const x = mm.get(m.id) as Module | undefined; return x && !isNewer(m.updated_at, x.updated_at) ? { ...m, ...x } : m; }),
      };
    });
  }, [sb]);

  const saveRow = useCallback<Ctx['saveRow']>(async (table, id, patch, label, opts) => {
    if (!sb) return false;
    const d = dataRef.current;
    const list: any[] = table === 'work_items' ? d?.items || [] : table === 'projects' ? d?.projects || [] : d?.modules || [];
    const row = list.find((x) => x.id === id);
    const known = row?.updated_at as string | undefined;
    const key = table === 'work_items' ? 'items' : table;
    setData((cur) => {
      if (!cur) return cur;
      return { ...cur, [key]: (cur as any)[key].map((x: any) => (x.id === id ? { ...x, ...patch } : x)) } as PmData;
    });
    let qb = sb.schema('pm').from(table).update(patch).eq('id', id);
    if (known) qb = qb.eq('updated_at', known);
    const { data: res, error: err } = await qb.select('updated_at');
    if (err) {
      // Deshace de inmediato el cambio optimista: la pantalla no debe mostrar un valor que la base rechazó
      // mientras termina la recarga (que tarda varios segundos).
      if (row) {
        const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k] ?? null]));
        setData((cur) => (cur ? { ...cur, [key]: (cur as any)[key].map((x: any) => (x.id === id ? { ...x, ...prev } : x)) } as PmData : cur));
      }
      toast(`${label}: ${friendlyDbError(err.message)}`);
      void reload();
      return false;
    }
    if (!res || !res.length) { conflict(); return false; }
    const stamp = (res[0] as any).updated_at;
    setData((cur) => (cur ? { ...cur, [key]: (cur as any)[key].map((x: any) => (x.id === id ? { ...x, updated_at: stamp } : x)) } as PmData : cur));
    const projectId = table === 'projects' ? id : row?.project_id;
    if (projectId && table !== 'projects') void refreshProject(projectId);
    if (row && opts?.undo !== false) {
      const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k] ?? null]));
      const what = Object.keys(patch).map((k) => FIELD_NAME[k] || k).join(', ');
      const name = row.name ? `«${String(row.name).slice(0, 40)}»` : '';
      undoStack.current = [...undoStack.current.slice(-29), {
        label: `${what} de ${name || (table === 'projects' ? 'el proyecto' : table === 'modules' ? 'la etapa' : 'el ítem')}`,
        run: () => { void saveRowRef.current?.(table, id, prev, 'No se pudo deshacer', { undo: false }); },
      }];
    }
    return true;
  }, [sb, toast, reload, conflict, refreshProject]);
  const saveRowRef = useRef<Ctx['saveRow'] | null>(null);
  saveRowRef.current = saveRow;

  const undo = useCallback(() => {
    const last = undoStack.current[undoStack.current.length - 1];
    if (!last) { toast('No hay nada que deshacer en esta sesión.'); return; }
    undoStack.current = undoStack.current.slice(0, -1);
    last.run();
    toast(`Deshecho: ${last.label}`);
  }, [toast]);

  // Ctrl+Z / Cmd+Z fuera de campos de texto. Si la pantalla tiene su propio deshacer
  // (editor de plantillas, tablero en edición) y lo usa, este no actúa.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      window.setTimeout(() => { if (!e.defaultPrevented) undo(); }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  const rpc = useCallback<Ctx['rpc']>(async (fn, args, label) => {
    if (!sb) return { ok: false, data: null };
    const { data: res, error: err } = await sb.schema('pm').rpc(fn, args);
    if (err) {
      if (err.code === 'PT409' || /conflicto/.test(err.message)) conflict();
      else { toast(`${label}: ${err.message}`); void reload(); }
      return { ok: false, data: null };
    }
    return { ok: true, data: res };
  }, [sb, toast, reload, conflict]);

  const toggleFavorite = useCallback<Ctx['toggleFavorite']>(async (entity, id) => {
    const me = dataRef.current?.me; if (!sb || !me) return;
    const key = `${entity}:${id}`;
    const on = dataRef.current?.favorites.has(key);
    setData((d) => { if (!d) return d; const f = new Set(d.favorites); if (on) f.delete(key); else f.add(key); return { ...d, favorites: f }; });
    const pm = sb.schema('pm');
    const { error: err } = on
      ? await pm.from('favorites').delete().eq('person_id', me.id).eq('entity', entity).eq('entity_id', id)
      : await pm.from('favorites').insert({ person_id: me.id, entity, entity_id: id });
    if (err) { toast(`No se pudo actualizar favoritos: ${err.message}`); void reload(); }
  }, [sb, toast, reload]);

  const refreshNotifications = useCallback(async () => {
    if (!sb) return;
    const { data: rows } = await sb.schema('pm').from('notifications').select('id,kind,work_item_id,project_id,actor_id,comment_id,title,snippet,read_at,created_at').order('created_at', { ascending: false }).limit(300);
    if (rows) setData((d) => (d ? { ...d, notifications: rows as Notification[] } : d));
  }, [sb]);

  const markRead = useCallback<Ctx['markRead']>(async (ids, read) => {
    if (!sb || !ids.length) return;
    const at = read ? new Date().toISOString() : null;
    const set = new Set(ids);
    setData((d) => (d ? { ...d, notifications: d.notifications.map((n) => (set.has(n.id) ? { ...n, read_at: at } : n)) } : d));
    const { error: err } = await sb.schema('pm').from('notifications').update({ read_at: at }).in('id', ids);
    if (err) toast(`No se pudo marcar: ${err.message}`);
  }, [sb, toast]);

  // Avisos en tiempo real (Supabase Realtime sobre pm.notifications; la RLS deja pasar solo los propios).
  // Si el canal no conecta, la bandeja vuelve a consultarse cada minuto; con el canal activo basta un
  // repaso cada 5 minutos por si se perdió algún evento.
  const meId = data?.me?.id ?? null;
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!sb || !meId) return;
    let t: number | undefined;
    const bump = () => { window.clearTimeout(t); t = window.setTimeout(() => void refreshNotifications(), 400); };
    const ch = sb.channel(`pm-notifications-${meId}`)
      .on('postgres_changes', { event: '*', schema: 'pm', table: 'notifications', filter: `recipient_id=eq.${meId}` }, bump)
      .subscribe((status) => {
        const ok = status === 'SUBSCRIBED';
        setLive(ok);
        if (ok) bump(); // al (re)conectar, se ponen al día los que llegaron mientras tanto
      });
    return () => { window.clearTimeout(t); setLive(false); void sb.removeChannel(ch); };
  }, [sb, meId, refreshNotifications]);
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshNotifications(); }, live ? 300000 : 60000);
    return () => window.clearInterval(t);
  }, [refreshNotifications, live]);

  const value = useMemo(() => ({ data, error, loading, reload, sb, toasts, toast, dismiss, mutate, saveRow, rpc, refreshProject, toggleFavorite, refreshNotifications, markRead, undo }),
    [data, error, loading, reload, sb, toasts, toast, dismiss, mutate, saveRow, rpc, refreshProject, toggleFavorite, refreshNotifications, markRead, undo]);
  return <PmContext.Provider value={value}>{children}</PmContext.Provider>;
}

export function usePm() {
  const c = useContext(PmContext);
  if (!c) throw new Error('usePm debe usarse dentro de <PmProvider>');
  return c;
}

// ---------------------------------------------------------------------------
// Lecturas derivadas
// ---------------------------------------------------------------------------
export function useLookups() {
  const { data } = usePm();
  return useMemo(() => {
    const d = data;
    const state = new Map((d?.states || []).map((s) => [s.id, s]));
    const person = new Map((d?.people || []).map((p) => [p.id, p]));
    const mtype = new Map((d?.moduleTypes || []).map((m) => [m.id, m]));
    const lookup = new Map((d?.lookups || []).map((l) => [l.id, l]));
    const macro = new Map((d?.macroprojects || []).map((m) => [m.id, m]));
    const role = new Map((d?.roles || []).map((r) => [r.id, r]));
    const statesOf = (scope: State['scope']) => (d?.states || []).filter((s) => s.scope === scope);
    const groupOf = (stateId: string | null | undefined): StateGroup => (stateId && state.get(stateId)?.group) || 'unstarted';
    const moduleName = (m: Module) => {
      const t = mtype.get(m.module_type_id)?.name || 'Etapa';
      return m.name || (m.iteration > 1 ? `${t} (${m.iteration})` : t);
    };
    const itemKey = (w: WorkItem) => {
      const p = d?.projects.find((x) => x.id === w.project_id);
      return `${p?.identifier || '?'}-${w.sequence_id}`;
    };
    return { state, person, mtype, lookup, macro, role, statesOf, groupOf, moduleName, itemKey };
  }, [data]);
}

export const DONE: StateGroup[] = ['completed', 'cancelled'];

// Título legible de un ítem: si el nombre es solo el de la etapa (herencia de la
// importación), se usa la primera frase de la descripción.
export function itemTitle(w: WorkItem, moduleLabel?: string) {
  const generic = !w.name || (moduleLabel && w.name.trim().toLowerCase() === moduleLabel.trim().toLowerCase());
  if (generic && w.description) {
    const first = w.description.split(/ — | · |\.\s(?=[A-ZÁÉÍÓÚÑ])/)[0].trim();
    return first.length > 110 ? first.slice(0, 107) + '…' : first;
  }
  return w.name;
}

export interface ProjectStats {
  total: number; done: number; late: number; dueSoon: number; progress: number;
  currentModule: Module | null; nextDue: string | null;
}
export function projectStats(d: PmData, p: Project, groupOf: (id: string) => StateGroup, mtypeOrder: Map<string, number>): ProjectStats {
  const today = todayIso();
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const items = d.items.filter((w) => w.project_id === p.id && w.class !== 'epic');
  const open = items.filter((w) => !DONE.includes(groupOf(w.state_id)));
  const mods = d.modules.filter((m) => m.project_id === p.id)
    .sort((a, b) => (mtypeOrder.get(a.module_type_id) ?? 0) - (mtypeOrder.get(b.module_type_id) ?? 0) || a.iteration - b.iteration);
  const current = mods.find((m) => groupOf(m.state_id) === 'started') || mods.find((m) => !DONE.includes(groupOf(m.state_id))) || mods[mods.length - 1] || null;
  const progress = items.length ? Math.round(items.reduce((a, w) => a + (DONE.includes(groupOf(w.state_id)) ? 100 : w.progress || 0), 0) / items.length) : 0;
  const nextDue = open.map((w) => w.target_date).filter((x): x is string => !!x && x >= today).sort()[0] || null;
  return {
    total: items.length,
    done: items.length - open.length,
    late: open.filter((w) => w.target_date && w.target_date < today).length,
    dueSoon: open.filter((w) => w.target_date && w.target_date >= today && w.target_date <= soon).length,
    progress, currentModule: current, nextDue,
  };
}

// Carga de cada persona = suma de dedicación de asignaciones activas vigentes.
// Proyectos terminados o cancelados no suman carga aunque la asignación siga abierta.
export function closedProjects(d: PmData) {
  const closed = new Set(d.states.filter((s) => s.group === 'completed' || s.group === 'cancelled').map((s) => s.id));
  return new Set(d.projects.filter((p) => closed.has(p.state_id)).map((p) => p.id));
}
export function personLoad(d: PmData, personId: string, day = todayIso()) {
  const closed = closedProjects(d);
  return d.assignments
    .filter((a) => a.person_id === personId && a.status === 'active' && !closed.has(a.project_id) && (!a.end_date || a.end_date >= day) && (!a.start_date || a.start_date <= day))
    .reduce((s, a) => s + a.allocation_pct, 0);
}
