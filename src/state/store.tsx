'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBrowserSupabase } from '@/lib/supabase/client';
import {
  deleteRow,
  insertRow,
  loadStore,
  persistImportedProject,
  updateRow,
} from '@/lib/data/repository';
import { rollupDates } from '@/lib/data/tree';
import { buildSeedStore } from '@/lib/data/seed';
import type { Role, Staff, Store, WorkDep, WorkItem, WorkLevel } from '@/lib/data/types';
import { initials, mfloat } from '@/lib/data/dates';
import { ACCENT, TODAY } from '@/lib/design/tokens';
import type { ParsedNode, ParsedSchedule } from '@/lib/import/parseSchedule';
import { reschedulePatches } from '@/lib/pm/rules';

export type ModalKind = 'project' | 'staff' | null;

export interface FormState {
  id?: string;
  name?: string;
  code?: string;
  client?: string;
  category?: string;
  color?: string;
  status?: string;
  start?: string;
  end?: string;
  email?: string;
  role?: string;
  capacity?: number | string;
  access?: string;
  scolor?: string;
}

// Fixed identity for the no-auth demo. Everyone acts as this admin.
const DEMO_USER: Staff = {
  id: 'demo-admin',
  name: 'Administrador',
  role: 'Principal',
  access: 'admin',
  color: ACCENT,
  capacity: 42,
  initials: 'AD',
  email: '',
  assign: [],
  pct: [],
};

interface StoreContextValue {
  store: Store;
  loading: boolean;
  source: 'supabase' | 'local';
  currentUser: Staff;
  isAdmin: boolean;

  modal: ModalKind;
  form: FormState;
  importPreview: ParsedSchedule | null;
  importing: boolean;
  importError: string | null;

  setForm: (patch: Partial<FormState>) => void;
  openModal: (kind: ModalKind, form?: FormState) => void;
  closeModal: () => void;
  openNewProject: () => void;
  openEditProject: (id: string) => void;
  openNewStaff: () => void;
  openEditStaff: (id: string) => void;

  importSchedule: (file: File, code?: string) => Promise<void>;
  clearImport: () => void;
  submitProject: () => Promise<string | null>;
  submitStaff: () => void;
  deleteStaff: (id: string) => void;
  deleteProject: (id: string) => void;

  toggleWorkItem: (projectId: string, itemId: string) => void;
  deleteWorkItem: (projectId: string, itemId: string) => void;
  updateWorkItem: (projectId: string, itemId: string, patch: { title?: string; start?: string | null; end?: string | null; isMilestone?: boolean }) => void;
  addWorkItem: (projectId: string, parentId: string | null, level: WorkLevel, title: string, start: string | null, end: string | null) => void;

  addAssignment: (projectId: string, staffId: string, hoursPerWeek: number, workItemId: string | null) => void;
  removeAssignment: (id: string) => void;

  setDeps: (projectId: string, itemId: string, deps: WorkDep[]) => void;
  applyReschedule: (projectId: string) => void;

  addRole: (name: string) => void;
  renameRole: (id: string, name: string) => void;
  deleteRole: (id: string) => void;
  setRolePhaseHours: (role: string, phaseKey: string, hours: number) => void;
  setPhaseDefaultRole: (idx: number, role: string) => void;
  setRoleOverhead: (id: string, pct: number) => void;
  addOverhead: (staffId: string, start: string, end: string, pct: number, note: string) => void;
  removeOverhead: (id: string) => void;

  templatePreview: ParsedSchedule | null;
  importTemplate: (file: File, code?: string) => Promise<void>;
  clearTemplatePreview: () => void;
  saveScheduleTemplate: (name: string, nodes: ParsedNode[]) => void;
  useTemplateForProject: (templateId: string) => void;

  renamePhase: (idx: number, v: string) => void;
  setPhaseWeight: (idx: number, v: string) => void;
  removePhase: (idx: number) => void;
  addPhase: (key: string, name: string) => void;
  applyTemplate: (id: string) => void;
  saveTemplate: (name: string) => void;
  setBillableHours: (n: number) => void;

  nextCode: () => string;
  reload: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within <StoreProvider>');
  return ctx;
}

// tree helpers ---------------------------------------------------------------
function findNode(nodes: WorkItem[], id: string): WorkItem | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const f = findNode(n.children, id);
    if (f) return f;
  }
  return null;
}
function removeNode(nodes: WorkItem[], id: string): boolean {
  const i = nodes.findIndex((n) => n.id === id);
  if (i >= 0) {
    nodes.splice(i, 1);
    return true;
  }
  return nodes.some((n) => removeNode(n.children, id));
}
function rollup(n: WorkItem): number {
  if (!n.children.length) return n.progress;
  let s = 0;
  n.children.forEach((c) => (s += rollup(c)));
  n.progress = Math.round(s / n.children.length);
  return n.progress;
}
function recomputeProject(store: Store, projectId: string) {
  const p = store.projects.find((x) => x.id === projectId);
  if (!p) return;
  p.tree.forEach(rollup);
  p.tree.forEach(rollupDates); // phases/subphases follow their tasks' dates
  rebuildPhases(store, projectId); // strip bars pick up rolled-up dates + progress
  p.overall = p.phases.length
    ? Math.round(p.phases.reduce((a, x) => a + x.progress, 0) / p.phases.length)
    : 0;
}

// Rebuild a project's phase list (overview/strip bars) from its work-item tree.
function rebuildPhases(store: Store, projectId: string) {
  const p = store.projects.find((x) => x.id === projectId);
  if (!p) return;
  p.phases = p.tree
    .filter((n) => n.start && n.end)
    .map((n) => ({ key: n.title.slice(0, 6), name: n.title, start: n.start!, end: n.end!, sAbs: mfloat(n.start!), eAbs: mfloat(n.end!), progress: n.progress }));
  if (p.phases.length) {
    p.sAbs = Math.min(...p.phases.map((x) => x.sAbs));
    p.eAbs = Math.max(...p.phases.map((x) => x.eAbs));
    p.start = p.phases[0].start;
    p.end = p.phases[p.phases.length - 1].end;
  }
}

// Recompute per-staff utilization + project.assigned from store.assignments.
function recomputeCapacity(store: Store) {
  const byId = new Map(store.projects.map((p) => [p.id, p]));
  const titleById = new Map<string, string>();
  store.projects.forEach((p) => {
    const walk = (arr: WorkItem[]) => arr.forEach((n) => { titleById.set(n.id, n.title); walk(n.children); });
    walk(p.tree);
  });
  store.staff.forEach((s) => {
    const mine = store.assignments.filter((a) => a.staffId === s.id);
    s.assign = mine.map((a) => {
      const pr = byId.get(a.projectId);
      return { pid: a.projectId, code: pr?.code || '', name: pr?.name || '—', color: pr?.color || 'slate', phase: a.workItemId ? titleById.get(a.workItemId) || '' : 'Proyecto completo', hours: store.weekDates.map(() => a.hoursPerWeek) };
    });
    const total = mine.reduce((x, a) => x + a.hoursPerWeek, 0);
    const util = s.capacity ? Math.round((total / s.capacity) * 100) : 0;
    s.pct = store.weekDates.map(() => util);
  });
  store.projects.forEach((p) => {
    p.assigned = new Set(store.assignments.filter((a) => a.projectId === p.id).map((a) => a.staffId)).size;
  });
}

function nextCodeFrom(store: Store): string {
  const codes = store.projects.map((p) => parseInt(p.code)).filter((n) => !isNaN(n));
  return String(Math.max(25000, ...(codes.length ? codes : [25000])) + 1);
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const sbRef = useRef<SupabaseClient | null>(null);
  if (sbRef.current === null) sbRef.current = getBrowserSupabase();
  const sb = sbRef.current;

  const [store, setStore] = useState<Store>(() => buildSeedStore());
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<'supabase' | 'local'>('local');

  const [modal, setModal] = useState<ModalKind>(null);
  const [form, setFormState] = useState<FormState>({});
  const [importPreview, setImportPreview] = useState<ParsedSchedule | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [templatePreview, setTemplatePreview] = useState<ParsedSchedule | null>(null);

  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  const load = useCallback(async () => {
    setLoading(true);
    const { store: loaded, source: src } = await loadStore(sb);
    setStore(loaded);
    setSource(src);
    setLoading(false);
  }, [sb]);

  useEffect(() => {
    void load();
  }, [load]);

  const isAdmin = true; // no-auth demo

  const setForm = useCallback((patch: Partial<FormState>) => setFormState((f) => ({ ...f, ...patch })), []);
  const openModal = useCallback((kind: ModalKind, f?: FormState) => {
    setFormState(f || {});
    setImportPreview(null);
    setImportError(null);
    setModal(kind);
  }, []);
  const closeModal = useCallback(() => {
    setModal(null);
    setImportPreview(null);
    setImportError(null);
  }, []);

  const openNewProject = useCallback(() => {
    openModal('project', { color: 'red', category: 'Residencial', code: nextCodeFrom(store) });
  }, [openModal, store]);

  const openEditProject = useCallback(
    (id: string) => {
      const p = store.projects.find((x) => x.id === id);
      if (!p) return;
      openModal('project', {
        id: p.id, code: p.code, name: p.name, client: p.client,
        category: p.cat, color: p.color, status: p.status, start: p.start, end: p.end,
      });
    },
    [openModal, store],
  );

  const openNewStaff = useCallback(() => {
    openModal('staff', { role: 'Diseñador', capacity: store.billableHoursPerWeek, access: 'staff', scolor: '#2563C9' });
  }, [openModal, store.billableHoursPerWeek]);

  const openEditStaff = useCallback(
    (id: string) => {
      const s = store.staff.find((x) => x.id === id);
      if (!s) return;
      openModal('staff', {
        id: s.id, name: s.name, email: s.email, role: s.role,
        capacity: s.capacity, access: s.access, scolor: s.color,
      });
    },
    [openModal, store],
  );

  // ---- PDF import ----
  const importSchedule = useCallback(async (file: File, code = 'GDIS') => {
    setImporting(true);
    setImportError(null);
    setImportPreview(null);
    try {
      // Parse in the browser — no upload, so no serverless size limit.
      const { parseScheduleFile } = await import('@/lib/import/parseScheduleClient');
      const data = await parseScheduleFile(file, code);
      if (!data.taskCount) throw new Error(`No se encontraron tareas de "${code}" en el PDF.`);
      setImportPreview(data);
      setFormState((f) => ({ ...f, name: f.name || data.projectName }));
    } catch (e) {
      setImportError((e as Error).message || 'No se pudo leer el PDF.');
    } finally {
      setImporting(false);
    }
  }, []);
  const clearImport = useCallback(() => {
    setImportPreview(null);
    setImportError(null);
  }, []);

  // ---- create / edit project ----
  const submitProject = useCallback(async (): Promise<string | null> => {
    const f = form;
    // Edit
    if (f.id) {
      const pr = store.projects.find((x) => x.id === f.id);
      if (!pr) return null;
      pr.code = f.code || pr.code;
      pr.name = f.name || pr.name;
      pr.client = f.client || pr.client;
      pr.cat = f.category || pr.cat;
      pr.color = f.color || pr.color;
      pr.status = (f.status as typeof pr.status) || pr.status;
      updateRow(sb, 'projects', { id: pr.id }, {
        code: pr.code, name: pr.name, client: pr.client, category: pr.cat,
        status: pr.status, color: pr.color,
      });
      setModal(null);
      bump();
      return pr.id;
    }
    if (!f.name) return null;
    // Import-based create
    if (importPreview && sb) {
      const flat: string[] = [];
      const collect = (arr: ParsedSchedule['nodes']) =>
        arr.forEach((n) => {
          if (n.start) flat.push(n.start);
          if (n.end) flat.push(n.end);
          collect(n.children);
        });
      collect(importPreview.nodes);
      flat.sort();
      const id = await persistImportedProject(
        sb,
        {
          code: f.code || nextCodeFrom(store),
          name: f.name,
          client: f.client || '—',
          category: f.category || 'Residencial',
          color: f.color || 'red',
          start: flat[0] || '2025-01-01',
          end: flat[flat.length - 1] || '2025-12-31',
        },
        importPreview.nodes,
      );
      setModal(null);
      setImportPreview(null);
      await load();
      return id;
    }
    // Manual create (no schedule yet) — optimistic, insert with client id
    const id = crypto.randomUUID();
    const code = f.code || nextCodeFrom(store);
    store.projects.unshift({
      id, code, name: f.name, client: f.client || '—', cat: f.category || 'Residencial',
      color: f.color || 'red', status: 'Active', start: '', end: '', sAbs: 0, eAbs: 0,
      phases: [], overall: 0, assigned: 0, tree: [],
    });
    insertRow(sb, 'projects', {
      id, code, name: f.name, client: f.client || '—',
      category: f.category || 'Residencial', color: f.color || 'red', status: 'Active',
    });
    setModal(null);
    bump();
    return id;
  }, [form, importPreview, sb, store, bump, load]);

  // ---- staff ----
  const submitStaff = useCallback(() => {
    const f = form;
    if (!f.name) return;
    if (f.id) {
      const s = store.staff.find((x) => x.id === f.id);
      if (s) {
        s.name = f.name; s.email = f.email || s.email; s.role = f.role || s.role;
        s.capacity = Number(f.capacity) || s.capacity; s.access = (f.access as Staff['access']) || s.access;
        s.color = f.scolor || s.color; s.initials = initials(f.name);
        updateRow(sb, 'staff', { id: s.id }, {
          name: s.name, role: s.role, email: s.email, capacity: s.capacity, access: s.access, color: s.color,
        });
      }
      setModal(null);
      bump();
      return;
    }
    const st: Staff = {
      id: crypto.randomUUID(), name: f.name, role: f.role || 'Diseñador',
      access: (f.access as Staff['access']) || 'staff', color: f.scolor || '#2563C9',
      capacity: Number(f.capacity) || store.billableHoursPerWeek, initials: initials(f.name),
      email: f.email || '', assign: [], pct: store.weekDates.map(() => 0),
    };
    store.staff.push(st);
    // insert WITH the client id so later edits/deletes match; optimistic, no reload
    insertRow(sb, 'staff', {
      id: st.id, name: st.name, role: st.role, email: st.email, access: st.access,
      capacity: st.capacity, color: st.color,
    });
    setModal(null);
    bump();
  }, [form, sb, store, bump]);

  const deleteStaff = useCallback(
    (id: string) => {
      store.staff = store.staff.filter((s) => s.id !== id);
      deleteRow(sb, 'staff', { id });
      bump();
    },
    [sb, store, bump],
  );

  const deleteProject = useCallback(
    (id: string) => {
      store.projects = store.projects.filter((p) => p.id !== id);
      store.assignments = store.assignments.filter((a) => a.projectId !== id);
      deleteRow(sb, 'projects', { id }); // work_items + assignments cascade in DB
      recomputeCapacity(store);
      bump();
    },
    [sb, store, bump],
  );

  // ---- work items ----
  const toggleWorkItem = useCallback(
    (projectId: string, itemId: string) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p) return;
      const n = findNode(p.tree, itemId);
      if (!n || n.children.length) return; // only leaves toggle
      n.progress = n.progress >= 100 ? 0 : 100;
      updateRow(sb, 'work_items', { id: n.id }, { progress: n.progress });
      recomputeProject(store, projectId);
      bump();
    },
    [sb, store, bump],
  );

  const deleteWorkItem = useCallback(
    (projectId: string, itemId: string) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p) return;
      removeNode(p.tree, itemId);
      deleteRow(sb, 'work_items', { id: itemId }); // children cascade in DB
      rebuildPhases(store, projectId);
      recomputeProject(store, projectId);
      bump();
    },
    [sb, store, bump],
  );

  const updateWorkItem = useCallback(
    (projectId: string, itemId: string, patch: { title?: string; start?: string | null; end?: string | null; isMilestone?: boolean }) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p) return;
      const n = findNode(p.tree, itemId);
      if (!n) return;
      if (patch.title !== undefined) n.title = patch.title;
      if (patch.start !== undefined) n.start = patch.start || null;
      if (patch.end !== undefined) n.end = patch.end || null;
      if (patch.isMilestone !== undefined) n.isMilestone = patch.isMilestone;
      updateRow(sb, 'work_items', { id: itemId }, { title: n.title, start_date: n.start, end_date: n.end, is_milestone: n.isMilestone });
      rebuildPhases(store, projectId);
      recomputeProject(store, projectId);
      bump();
    },
    [sb, store, bump],
  );

  const addWorkItem = useCallback(
    (projectId: string, parentId: string | null, level: WorkLevel, title: string, start: string | null, end: string | null) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p || !title) return;
      const id = crypto.randomUUID();
      const node: WorkItem = { id, projectId, parentId, level, title, start, end, progress: 0, isMilestone: !!start && start === end, assignee: null, responsible: null, deps: [], sort: 999, children: [] };
      if (parentId) {
        const parent = findNode(p.tree, parentId);
        if (parent) parent.children.push(node);
      } else p.tree.push(node);
      insertRow(sb, 'work_items', { id, project_id: projectId, parent_id: parentId, level, title, start_date: start, end_date: end, is_milestone: node.isMilestone, sort: 999 });
      rebuildPhases(store, projectId);
      recomputeProject(store, projectId);
      bump();
    },
    [sb, store, bump],
  );

  // ---- assignments ----
  const addAssignment = useCallback(
    (projectId: string, staffId: string, hoursPerWeek: number, workItemId: string | null) => {
      const id = crypto.randomUUID();
      store.assignments.push({ id, projectId, staffId, workItemId, hoursPerWeek });
      insertRow(sb, 'assignments', { id, project_id: projectId, staff_id: staffId, work_item_id: workItemId, hours_per_week: hoursPerWeek });
      recomputeCapacity(store);
      bump();
    },
    [sb, store, bump],
  );
  const removeAssignment = useCallback(
    (id: string) => {
      store.assignments = store.assignments.filter((a) => a.id !== id);
      deleteRow(sb, 'assignments', { id });
      recomputeCapacity(store);
      bump();
    },
    [sb, store, bump],
  );

  // ---- dependencies + reschedule ----
  const setDeps = useCallback(
    (projectId: string, itemId: string, deps: WorkDep[]) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p) return;
      const n = findNode(p.tree, itemId);
      if (!n) return;
      n.deps = deps;
      updateRow(sb, 'work_items', { id: itemId }, { deps });
      bump();
    },
    [sb, store, bump],
  );

  const applyReschedule = useCallback(
    (projectId: string) => {
      const p = store.projects.find((x) => x.id === projectId);
      if (!p) return;
      const patches = reschedulePatches(p.tree, TODAY);
      patches.forEach((patch) => {
        const n = findNode(p.tree, patch.id);
        if (!n) return;
        n.start = patch.start;
        n.end = patch.end;
        updateRow(sb, 'work_items', { id: n.id }, { start_date: n.start, end_date: n.end });
      });
      rebuildPhases(store, projectId);
      recomputeProject(store, projectId);
      bump();
    },
    [sb, store, bump],
  );

  // ---- roles + role config ----
  const addRole = useCallback((name: string) => {
    if (!name.trim() || store.roles.some((r) => r.name === name)) return;
    const role: Role = { id: crypto.randomUUID(), name: name.trim(), sort: store.roles.length, overheadPct: 0 };
    store.roles.push(role);
    insertRow(sb, 'roles', { name: role.name, sort: role.sort });
    bump();
  }, [sb, store, bump]);
  const renameRole = useCallback((id: string, name: string) => {
    const r = store.roles.find((x) => x.id === id);
    if (!r || !name.trim()) return;
    const old = r.name;
    r.name = name.trim();
    updateRow(sb, 'roles', { id }, { name: r.name });
    // propagate to staff with the old role name
    store.staff.forEach((s) => { if (s.role === old) { s.role = r.name; updateRow(sb, 'staff', { id: s.id }, { role: r.name }); } });
    bump();
  }, [sb, store, bump]);
  const deleteRole = useCallback((id: string) => {
    store.roles = store.roles.filter((x) => x.id !== id);
    deleteRow(sb, 'roles', { id });
    bump();
  }, [sb, store, bump]);
  const setRolePhaseHours = useCallback((role: string, phaseKey: string, hours: number) => {
    const ex = store.rolePhaseHours.find((r) => r.role === role && r.phaseKey === phaseKey);
    if (ex) ex.hours = hours; else store.rolePhaseHours.push({ role, phaseKey, hours });
    if (sb) sb.from('role_phase_hours').upsert({ role, phase_key: phaseKey, hours }, { onConflict: 'role,phase_key' }).then(() => {}, () => {});
    bump();
  }, [sb, store, bump]);
  const setPhaseDefaultRole = useCallback((idx: number, role: string) => {
    store.phases[idx].defaultRole = role || undefined;
    updateRow(sb, 'workflow_phases', { key: store.phases[idx].key }, { default_role: role || null });
    bump();
  }, [sb, store, bump]);

  // ---- overhead (non-billable %) ----
  const setRoleOverhead = useCallback((id: string, pct: number) => {
    const r = store.roles.find((x) => x.id === id);
    if (!r) return;
    r.overheadPct = pct;
    updateRow(sb, 'roles', { id }, { overhead_pct: pct });
    bump();
  }, [sb, store, bump]);
  const addOverhead = useCallback((staffId: string, start: string, end: string, pct: number, note: string) => {
    if (!staffId || !start || !end) return;
    const id = crypto.randomUUID();
    store.overhead.push({ id, staffId, start, end, pct, note });
    insertRow(sb, 'overhead', { id, staff_id: staffId, start_date: start, end_date: end, pct, note });
    bump();
  }, [sb, store, bump]);
  const removeOverhead = useCallback((id: string) => {
    store.overhead = store.overhead.filter((o) => o.id !== id);
    deleteRow(sb, 'overhead', { id });
    bump();
  }, [sb, store, bump]);

  // ---- schedule templates from file ----
  const importTemplate = useCallback(async (file: File, code = 'GDIS') => {
    setImporting(true);
    setImportError(null);
    setTemplatePreview(null);
    try {
      const { parseScheduleFile } = await import('@/lib/import/parseScheduleClient');
      const data = await parseScheduleFile(file, code);
      if (!data.nodes.length) throw new Error(`No se encontraron elementos de "${code}" en el archivo.`);
      setTemplatePreview(data);
    } catch (e) {
      setImportError((e as Error).message || 'No se pudo leer el archivo.');
    } finally {
      setImporting(false);
    }
  }, []);
  const clearTemplatePreview = useCallback(() => { setTemplatePreview(null); setImportError(null); }, []);

  const saveScheduleTemplate = useCallback((name: string, nodes: ParsedNode[]) => {
    if (!name || !nodes.length) return;
    const tpl = { id: crypto.randomUUID(), name, phases: [], kind: 'schedule' as const, nodes };
    store.templates.push(tpl);
    insertRow(sb, 'phase_templates', { name, kind: 'schedule', nodes, phases: [] });
    setTemplatePreview(null);
    bump();
  }, [sb, store, bump]);

  // Load a saved schedule template into the New Project import preview.
  const useTemplateForProject = useCallback((templateId: string) => {
    const t = store.templates.find((x) => x.id === templateId);
    if (!t || t.kind !== 'schedule' || !t.nodes) return;
    const count = (arr: ParsedNode[]): number => arr.reduce((a, n) => a + (n.children.length ? count(n.children) : 1), 0);
    setImportPreview({ projectName: t.name, responsibleCode: 'GDIS', nodes: t.nodes, taskCount: count(t.nodes) });
    setFormState((f) => ({ ...f, name: f.name || t.name }));
  }, [store]);

  // ---- phase config (workflow_phases) ----
  const renamePhase = useCallback((idx: number, v: string) => {
    store.phases[idx].name = v;
    updateRow(sb, 'workflow_phases', { key: store.phases[idx].key }, { name: v });
    bump();
  }, [sb, store, bump]);
  const setPhaseWeight = useCallback((idx: number, v: string) => {
    const n = Number(v);
    if (!isNaN(n) && n > 0) {
      store.phases[idx].w = n / 100;
      updateRow(sb, 'workflow_phases', { key: store.phases[idx].key }, { weight: n / 100 });
    }
    bump();
  }, [sb, store, bump]);
  const removePhase = useCallback((idx: number) => {
    if (store.phases.length <= 1) return;
    const removed = store.phases.splice(idx, 1)[0];
    deleteRow(sb, 'workflow_phases', { key: removed.key });
    bump();
  }, [sb, store, bump]);
  const addPhase = useCallback((key: string, name: string) => {
    if (!name) return;
    const k = (key || name.slice(0, 3)).toUpperCase().replace(/\s/g, '');
    store.phases.push({ key: k, name, w: 0.15 });
    insertRow(sb, 'workflow_phases', { key: k, name, weight: 0.15, sort: store.phases.length });
    bump();
  }, [sb, store, bump]);
  const applyTemplate = useCallback((id: string) => {
    const t = store.templates.find((x) => x.id === id);
    if (t) {
      store.phases = t.phases.map((p) => ({ ...p }));
      bump();
    }
  }, [store, bump]);
  const saveTemplate = useCallback((name: string) => {
    if (!name) return;
    const tpl = { id: crypto.randomUUID(), name, phases: store.phases.map((p) => ({ ...p })) };
    store.templates.push(tpl);
    insertRow(sb, 'phase_templates', { name: tpl.name, phases: tpl.phases });
    bump();
  }, [sb, store, bump]);

  const setBillableHours = useCallback((n: number) => {
    if (!n || n <= 0) return;
    store.billableHoursPerWeek = n;
    if (sb) sb.from('settings').upsert({ key: 'billable_hours_per_week', value: n }).then(() => {}, () => {});
    bump();
  }, [sb, store, bump]);

  const value: StoreContextValue = useMemo(
    () => ({
      store, loading, source, currentUser: DEMO_USER, isAdmin,
      modal, form, importPreview, importing, importError,
      setForm, openModal, closeModal, openNewProject, openEditProject, openNewStaff, openEditStaff,
      importSchedule, clearImport, submitProject, submitStaff, deleteStaff, deleteProject,
      toggleWorkItem, deleteWorkItem, updateWorkItem, addWorkItem,
      addAssignment, removeAssignment,
      setDeps, applyReschedule,
      addRole, renameRole, deleteRole, setRolePhaseHours, setPhaseDefaultRole,
      setRoleOverhead, addOverhead, removeOverhead,
      templatePreview, importTemplate, clearTemplatePreview, saveScheduleTemplate, useTemplateForProject,
      renamePhase, setPhaseWeight, removePhase, addPhase, applyTemplate, saveTemplate, setBillableHours,
      nextCode: () => nextCodeFrom(store),
      reload: () => void load(),
    }),
    [
      tick, // in-place store mutations bump this so consumers re-render immediately
      store, loading, source, isAdmin, modal, form, importPreview, importing, importError,
      setForm, openModal, closeModal, openNewProject, openEditProject, openNewStaff, openEditStaff,
      importSchedule, clearImport, submitProject, submitStaff, deleteStaff, deleteProject, toggleWorkItem, deleteWorkItem,
      updateWorkItem, addWorkItem, addAssignment, removeAssignment,
      setDeps, applyReschedule, addRole, renameRole, deleteRole, setRolePhaseHours, setPhaseDefaultRole,
      setRoleOverhead, addOverhead, removeOverhead,
      templatePreview, importTemplate, clearTemplatePreview, saveScheduleTemplate, useTemplateForProject,
      renamePhase, setPhaseWeight, removePhase, addPhase, applyTemplate, saveTemplate, setBillableHours, load,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
