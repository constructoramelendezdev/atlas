'use client';

// Datos de la interfaz nueva, leídos directamente del esquema `pm`.
// Un solo proveedor carga el espacio de trabajo (es pequeño: decenas de
// proyectos, cientos de ítems) y expone lecturas derivadas y escrituras.
// Toda escritura pasa por RLS en la base; aquí solo se refleja en pantalla.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBrowserSupabase } from '@/lib/supabase/client';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type StateGroup = 'backlog' | 'triage' | 'unstarted' | 'started' | 'paused' | 'completed' | 'cancelled';
export type Priority = 'none' | 'urgent' | 'high' | 'medium' | 'low';
export type ItemClass = 'epic' | 'task' | 'milestone' | 'deliverable' | 'issue';

export interface State { id: string; scope: 'project' | 'module' | 'work_item'; name: string; group: StateGroup; color: string | null; sequence: number; is_default: boolean }
export interface Lookup { id: string; kind: string; name: string; sort_order: number }
export interface ModuleType { id: string; name: string; sort_order: number; is_repeatable: boolean }
export interface Person { id: string; full_name: string; display_name: string | null; email: string | null; role_id: string | null; capacity_pct: number | null; color: string | null; active: boolean; auth_id: string | null }
export interface Role { id: string; name: string }
export interface Project {
  id: string; identifier: string; code: string | null; name: string; description: string | null;
  macroproject_id: string | null; project_type_id: string | null; segment_id: string | null;
  complexity_level: number | null; complexity_note: string | null; state_id: string; priority: Priority;
  lead_id: string | null; start_date: string | null; target_date: string | null; created_at: string;
}
export interface Module {
  id: string; project_id: string; module_type_id: string; iteration: number; name: string | null;
  state_id: string; lead_id: string | null; start_date: string | null; target_date: string | null;
  actual_start: string | null; actual_end: string | null; sort_order: number; duration_factor: number | null;
}
export interface WorkItem {
  id: string; project_id: string; module_id: string | null; parent_id: string | null; sequence_id: number;
  class: ItemClass; name: string; description: string | null; state_id: string; priority: Priority;
  start_date: string | null; target_date: string | null; actual_end: string | null; progress: number;
  sort_order: number; created_at: string;
}
export interface Deliverable { work_item_id: string; committed_due: string | null; sheets_planned: number | null; sheets_delivered: number | null; sheets_changed: number | null }
export interface Assignment { id: string; project_id: string; module_id: string | null; person_id: string; allocation_pct: number; start_date: string | null; end_date: string | null; status: string; notes: string | null }
export interface Dashboard { id: string; name: string; owner_id: string | null; is_shared: boolean; is_default: boolean; sort_order: number; scope: 'workspace' | 'project'; project_id: string | null }
export type WidgetType = 'kpi' | 'bar' | 'list' | 'capacity' | 'trend' | 'query';
export interface Widget { id: string; dashboard_id: string; type: WidgetType; title: string | null; config: Record<string, any>; position: number; width: number; x: number; y: number; w: number; h: number }
export interface Snapshot { week_start: string; person_id: string; project_id: string; allocation_pct: number }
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
  me: Person | null;
}

// ---------------------------------------------------------------------------
// Fechas en días hábiles (lunes a viernes menos festivos del calendario)
// ---------------------------------------------------------------------------
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const todayIso = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
};
export function isWorkday(day: string, holidays: Set<string>) {
  const wd = new Date(day + 'T12:00:00Z').getUTCDay();
  return wd !== 0 && wd !== 6 && !holidays.has(day);
}
// Días hábiles de a → b (positivo si b es posterior). Cuenta los días después de a hasta b inclusive.
export function workdaysBetween(a: string, b: string, holidays: Set<string>) {
  if (a === b) return 0;
  const sign = b > a ? 1 : -1;
  const [from, to] = sign > 0 ? [a, b] : [b, a];
  let n = 0;
  const d = new Date(from + 'T12:00:00Z');
  while (true) {
    d.setUTCDate(d.getUTCDate() + 1);
    const s = iso(d);
    if (s > to) break;
    if (isWorkday(s, holidays)) n++;
  }
  return n * sign;
}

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

async function loadAll(sb: SupabaseClient): Promise<PmData> {
  const pm = sb.schema('pm');
  const ws = (await q(pm.from('workspaces').select('id').order('created_at').limit(1)))[0];
  if (!ws) throw new Error('Tu cuenta no pertenece a ningún espacio de trabajo.');
  const wsId = ws.id as string;
  const { data: auth } = await sb.auth.getUser();

  const [teams, states, lookups, macros, mtypes, projects, modules, items, delivs, assignees, people, roles, members, asg, tpls, versions, cals, cx, dashes, widgets, snaps, itypes] =
    await Promise.all([
      q(pm.from('teams').select('id').eq('workspace_id', wsId).limit(1)),
      q<State>(pm.from('states').select('id,scope,name,group,color,sequence,is_default').eq('workspace_id', wsId).order('sequence')),
      q<Lookup>(pm.from('lookups').select('id,kind,name,sort_order').eq('workspace_id', wsId).order('sort_order')),
      q(pm.from('macroprojects').select('id,name').eq('workspace_id', wsId).order('name')),
      q<ModuleType>(pm.from('module_types').select('id,name,sort_order,is_repeatable').eq('workspace_id', wsId).is('archived_at', null).order('sort_order')),
      q<Project>(pm.from('projects').select('id,identifier,code,name,description,macroproject_id,project_type_id,segment_id,complexity_level,complexity_note,state_id,priority,lead_id,start_date,target_date,created_at')
        .eq('workspace_id', wsId).is('deleted_at', null).order('name')),
      q<Module>(pm.from('modules').select('id,project_id,module_type_id,iteration,name,state_id,lead_id,start_date,target_date,actual_start,actual_end,sort_order,duration_factor').is('deleted_at', null)),
      q<WorkItem>(pm.from('work_items').select('id,project_id,module_id,parent_id,sequence_id,class,name,description,state_id,priority,start_date,target_date,actual_end,progress,sort_order,created_at')
        .is('deleted_at', null).order('sequence_id').range(0, 9999)),
      q<Deliverable>(pm.from('deliverable_details').select('work_item_id,committed_due,sheets_planned,sheets_delivered,sheets_changed').range(0, 9999)),
      q(pm.from('work_item_assignees').select('work_item_id,person_id,kind').range(0, 9999)),
      q<Person>(pm.from('people').select('id,full_name,display_name,email,role_id,capacity_pct,color,active,auth_id').order('full_name')),
      q<Role>(pm.from('roles').select('id,name').eq('workspace_id', wsId).eq('active', true).order('sort_order')),
      q(pm.from('workspace_members').select('person_id,role,is_active').eq('workspace_id', wsId)),
      q<Assignment>(pm.from('assignments').select('id,project_id,module_id,person_id,allocation_pct,start_date,end_date,status,notes')),
      q(pm.from('templates').select('id,name,module_type_id').eq('workspace_id', wsId).is('archived_at', null)),
      q(pm.from('template_versions').select('id,template_id').eq('is_current', true)),
      q(pm.from('calendars').select('id,is_default').eq('workspace_id', wsId)),
      q(pm.from('complexity_levels').select('level,name,description').eq('workspace_id', wsId).order('level')),
      q<Dashboard>(pm.from('dashboards').select('id,name,owner_id,is_shared,is_default,sort_order,scope,project_id').eq('workspace_id', wsId).order('sort_order')),
      q<Widget>(pm.from('dashboard_widgets').select('id,dashboard_id,type,title,config,position,width,x,y,w,h').order('position').range(0, 9999)),
      q<Snapshot>(pm.from('capacity_snapshots').select('week_start,person_id,project_id,allocation_pct').eq('workspace_id', wsId)
        .gte('week_start', new Date(Date.now() - 26 * 7 * 864e5).toISOString().slice(0, 10)).range(0, 99999)),
      q(pm.from('work_item_types').select('id,name,class,sort_order').eq('workspace_id', wsId).order('sort_order')),
    ]);

  const cal = cals.find((c) => c.is_default) || cals[0];
  const hol = cal
    ? await q(pm.from('calendar_exceptions').select('day').eq('calendar_id', cal.id).eq('is_workday', false).range(0, 9999))
    : [];

  const assigneeMap = new Map<string, string[]>();
  const supportMap = new Map<string, string[]>();
  assignees.forEach((a) => {
    const m = a.kind === 'support' ? supportMap : assigneeMap;
    m.set(a.work_item_id, [...(m.get(a.work_item_id) || []), a.person_id]);
  });
  const memberMap = new Map<string, { role: string; is_active: boolean }>(members.map((m) => [m.person_id, { role: m.role, is_active: m.is_active }]));

  return {
    wsId,
    teamId: teams[0]?.id ?? null,
    states, lookups, macroprojects: macros, moduleTypes: mtypes, itemTypes: itypes, projects, modules, items,
    deliverables: new Map(delivs.map((d) => [d.work_item_id, d])),
    assignees: assigneeMap,
    support: supportMap,
    people: people
      .filter((p) => p.active && memberMap.get(p.id)?.is_active !== false)
      .map((p) => ({ ...p, capacity_pct: p.capacity_pct == null ? null : Number(p.capacity_pct) })),
    roles,
    members: memberMap,
    assignments: asg.map((a) => ({ ...a, allocation_pct: Number(a.allocation_pct) || 0 })),
    templates: tpls.map((t) => ({ ...t, version_id: versions.find((v) => v.template_id === t.id)?.id ?? null })),
    holidays: new Set(hol.map((h) => h.day as string)),
    complexity: cx,
    dashboards: dashes.sort((a, b) => Number(b.is_default) - Number(a.is_default) || Number(a.sort_order) - Number(b.sort_order) || a.name.localeCompare(b.name)),
    widgets: widgets.map((w) => ({ ...w, position: Number(w.position), width: Number(w.width), x: Number(w.x), y: Number(w.y), w: Number(w.w), h: Number(w.h) })),
    snapshots: snaps.map((x) => ({ ...x, allocation_pct: Number(x.allocation_pct) || 0 })),
    me: people.find((p) => p.auth_id && p.auth_id === auth.user?.id) || null,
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
}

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
  const toast = useCallback((msg: string, undo?: () => void) => {
    const id = seq.current++;
    setToasts((t) => [...t.slice(-2), { id, msg, undo }]);
    window.setTimeout(() => dismiss(id), 7000);
  }, [dismiss]);

  const reload = useCallback(async () => {
    if (!sb) { setError('Supabase no está configurado.'); setLoading(false); return; }
    try {
      setData(await loadAll(sb));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [sb]);

  useEffect(() => { void reload(); }, [reload]);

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
      toast(`${label}: ${err.message}`);
      void reload();
      return false;
    }
    return true;
  }, [sb, toast, reload]);

  const value = useMemo(() => ({ data, error, loading, reload, sb, toasts, toast, dismiss, mutate }),
    [data, error, loading, reload, sb, toasts, toast, dismiss, mutate]);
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
export function personLoad(d: PmData, personId: string, day = todayIso()) {
  return d.assignments
    .filter((a) => a.person_id === personId && a.status === 'active' && (!a.end_date || a.end_date >= day) && (!a.start_date || a.start_date <= day))
    .reduce((s, a) => s + a.allocation_pct, 0);
}
