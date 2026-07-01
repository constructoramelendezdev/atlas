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
import { insertRow, loadStore, updateRow } from '@/lib/data/repository';
import { buildSeedStore } from '@/lib/data/seed';
import type { Deliverable, Milestone, Staff, Store } from '@/lib/data/types';
import type { Access } from '@/lib/design/tokens';
import { initials, isoFromAbs, mfloat } from '@/lib/data/dates';
import {
  layoutPhases,
  nextCode,
  phaseWeight,
  recomputeProgress,
  recomputeTimeline,
} from '@/lib/data/storeOps';
import { TODAY } from '@/lib/design/tokens';

export type ModalKind = 'project' | 'staff' | 'newItem' | 'connect' | null;
export type ItemKind = 'milestone' | 'deliverable';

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
  phase?: string;
  assignee?: string;
}

interface StoreContextValue {
  store: Store;
  loading: boolean;
  source: 'supabase' | 'local';
  currentUser: Staff;
  role: Access;
  isAdmin: boolean;
  isViewer: boolean;
  canEdit: boolean;

  // modal + form
  modal: ModalKind;
  form: FormState;
  itemKind: ItemKind;
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  setForm: (patch: Partial<FormState>) => void;
  openModal: (kind: ModalKind, form?: FormState) => void;
  closeModal: () => void;
  openNewProject: () => void;
  openEditProject: (id: string) => void;
  openNewStaff: () => void;
  openEditStaff: (id: string) => void;
  openNewItem: (kind: ItemKind, phaseKey?: string) => void;
  openConnect: () => void;

  // mutations
  toggleDeliverable: (id: string) => void;
  submitProject: () => string | null;
  submitStaff: () => void;
  submitItem: () => void;
  renamePhase: (idx: number, v: string) => void;
  setPhaseWeight: (idx: number, v: string) => void;
  removePhase: (idx: number) => void;
  addPhase: (key: string, name: string) => void;
  applyTemplate: (id: string) => void;
  saveTemplate: (name: string) => void;

  nextCode: () => string;
  reload: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within <StoreProvider>');
  return ctx;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const sbRef = useRef<SupabaseClient | null>(null);
  if (sbRef.current === null) sbRef.current = getBrowserSupabase();
  const sb = sbRef.current;

  const [store, setStore] = useState<Store>(() => buildSeedStore());
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<'supabase' | 'local'>('local');
  const [currentUser, setCurrentUser] = useState<Staff | null>(null);

  const [modal, setModal] = useState<ModalKind>(null);
  const [form, setFormState] = useState<FormState>({});
  const [itemKind, setItemKind] = useState<ItemKind>('milestone');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // bump to force recompute-driven re-render after in-place store mutation
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  const load = useCallback(async () => {
    setLoading(true);
    const { store: loaded, source: src } = await loadStore(sb);
    setStore(loaded);
    setSource(src);

    // resolve the authenticated user's staff row -> real role
    if (sb) {
      const {
        data: { user },
      } = await sb.auth.getUser();
      if (user) {
        const match =
          loaded.staff.find((s) => s.email === user.email) || loaded.staff[0] || null;
        if (match) setCurrentUser(match);
        else
          setCurrentUser({
            id: 'me',
            name: user.email?.split('@')[0] || 'Usuario',
            role: 'Invitado',
            access: 'viewer',
            color: '#52617A',
            capacity: 40,
            initials: initials(user.email || 'U'),
            email: user.email || '',
            assign: [],
            pct: [],
          });
      } else {
        setCurrentUser(loaded.staff[0] || null);
      }
    } else {
      // local mode: act as the principal (admin) so the app is fully usable
      setCurrentUser(loaded.staff[0] || null);
    }
    setLoading(false);
  }, [sb]);

  useEffect(() => {
    void load();
  }, [load]);

  const role: Access = sb ? currentUser?.access || 'viewer' : 'admin';
  const isAdmin = role === 'admin';
  const isViewer = role === 'viewer';
  const canEdit = !isViewer;

  const cu = currentUser || store.staff[0];

  // ---- form / modal ----
  const setForm = useCallback((patch: Partial<FormState>) => {
    setFormState((f) => ({ ...f, ...patch }));
  }, []);
  const openModal = useCallback((kind: ModalKind, f?: FormState) => {
    setFormState(f || {});
    setModal(kind);
  }, []);
  const closeModal = useCallback(() => setModal(null), []);

  const openNewProject = useCallback(() => {
    if (!isAdmin) return;
    openModal('project', {
      color: 'red',
      category: 'Residencial',
      start: '2026-07-01',
      end: '2027-09-30',
      code: nextCode(store),
    });
  }, [isAdmin, openModal, store]);

  const openEditProject = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      const p = store.projects.find((x) => x.id === id);
      if (!p) return;
      openModal('project', {
        id: p.id,
        code: p.code,
        name: p.name,
        client: p.client,
        category: p.cat,
        color: p.color,
        status: p.status,
        start: p.start,
        end: p.end,
      });
    },
    [isAdmin, openModal, store],
  );

  const openNewStaff = useCallback(() => {
    if (!isAdmin) return;
    openModal('staff', { role: 'Diseñador', capacity: 40, access: 'staff', scolor: '#2563C9' });
  }, [isAdmin, openModal]);

  const openEditStaff = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      const s = store.staff.find((x) => x.id === id);
      if (!s) return;
      openModal('staff', {
        id: s.id,
        name: s.name,
        email: s.email,
        role: s.role,
        capacity: s.capacity,
        access: s.access,
        scolor: s.color,
      });
    },
    [isAdmin, openModal, store],
  );

  const openNewItem = useCallback(
    (kind: ItemKind, phaseKey?: string) => {
      if (!canEdit) return;
      setItemKind(kind);
      const ph = phaseKey || store.phases[Math.min(1, store.phases.length - 1)]?.key || '';
      setFormState(
        kind === 'deliverable'
          ? { phase: ph, start: TODAY, assignee: store.staff[0]?.id }
          : { phase: ph, start: TODAY },
      );
      setModal('newItem');
    },
    [canEdit, store],
  );

  const openConnect = useCallback(() => {
    openModal('connect', {});
  }, [openModal]);

  // ---- mutations ----
  const toggleDeliverable = useCallback(
    (id: string) => {
      if (isViewer) return;
      const d = store.deliverables.find((x) => x.id === id);
      if (!d) return;
      d.done = !d.done;
      recomputeProgress(store);
      updateRow(sb, 'deliverables', { id: d.id }, { done: d.done });
      bump();
    },
    [isViewer, sb, store, bump],
  );

  const submitProject = useCallback((): string | null => {
    const f = form;
    if (f.id) {
      const pr = store.projects.find((x) => x.id === f.id);
      if (!pr) return null;
      pr.code = f.code || pr.code;
      pr.name = f.name || pr.name;
      pr.client = f.client || pr.client;
      pr.cat = f.category || pr.cat;
      pr.color = f.color || pr.color;
      pr.status = (f.status as typeof pr.status) || pr.status;
      if (f.start && f.end) {
        const sAbs = mfloat(f.start);
        const eAbs = mfloat(f.end);
        pr.start = f.start;
        pr.end = f.end;
        pr.sAbs = sAbs;
        pr.eAbs = eAbs;
        layoutPhases(store, pr, sAbs, eAbs);
      }
      recomputeTimeline(store);
      updateRow(
        sb,
        'projects',
        { id: pr.id },
        {
          code: pr.code,
          name: pr.name,
          client: pr.client,
          category: pr.cat,
          status: pr.status,
          color: pr.color,
          start_date: pr.start,
          end_date: pr.end,
        },
      );
      setModal(null);
      bump();
      return pr.id;
    }
    if (!f.name) return null;
    const sAbs = mfloat(f.start || '2026-01-01');
    const eAbs = mfloat(f.end || '2026-12-31');
    const span = Math.max(0.5, eAbs - sAbs);
    let cur = sAbs;
    const phases = store.phases.map((ph) => {
      const ps = cur;
      const pe = cur + span * ph.w;
      cur = pe;
      return {
        key: ph.key,
        start: isoFromAbs(ps),
        end: isoFromAbs(pe),
        sAbs: ps,
        eAbs: pe,
        progress: 0,
      };
    });
    const id = 'p' + Date.now();
    const pr = {
      id,
      code: f.code || nextCode(store),
      name: f.name,
      client: f.client || '—',
      cat: f.category || 'Residencial',
      color: f.color || 'red',
      status: 'Active' as const,
      start: f.start || isoFromAbs(sAbs),
      end: f.end || isoFromAbs(eAbs),
      sAbs,
      eAbs,
      phases,
      overall: 0,
      assigned: 0,
    };
    store.projects.unshift(pr);
    recomputeTimeline(store);
    insertRow(sb, 'projects', {
      code: pr.code,
      name: pr.name,
      client: pr.client,
      category: pr.cat,
      status: pr.status,
      color: pr.color,
      start_date: pr.start,
      end_date: pr.end,
    });
    setModal(null);
    bump();
    return id;
  }, [form, sb, store, bump]);

  const submitStaff = useCallback(() => {
    const f = form;
    if (!f.name) return;
    if (f.id) {
      const s = store.staff.find((x) => x.id === f.id);
      if (s) {
        s.name = f.name;
        s.email = f.email || s.email;
        s.role = f.role || s.role;
        s.capacity = Number(f.capacity) || s.capacity;
        s.access = (f.access as Access) || s.access;
        s.color = f.scolor || s.color;
        s.initials = initials(f.name);
        updateRow(
          sb,
          'staff',
          { id: s.id },
          {
            role: s.role,
            email: s.email,
            capacity: s.capacity,
            access: s.access,
            color: s.color,
            name: s.name,
          },
        );
      }
      setModal(null);
      bump();
      return;
    }
    const st: Staff = {
      id: 's' + Date.now(),
      name: f.name,
      role: f.role || 'Diseñador',
      access: (f.access as Access) || 'staff',
      color: f.scolor || '#2563C9',
      capacity: Number(f.capacity) || 40,
      initials: initials(f.name),
      email: f.email || '',
      assign: [],
      pct: store.weekDates.map(() => 0),
    };
    store.staff.push(st);
    insertRow(sb, 'staff', {
      name: st.name,
      role: st.role,
      email: st.email,
      access: st.access,
      capacity: st.capacity,
      color: st.color,
    });
    setModal(null);
    bump();
  }, [form, sb, store, bump]);

  const submitItem = useCallback(() => {
    const f = form;
    const pid = selectedProjectId;
    if (!f.name || !pid) return;
    const ph = f.phase || store.phases[0].key;
    if (itemKind === 'milestone') {
      const m: Milestone = {
        id: 'm' + Date.now(),
        pid,
        phase: ph,
        title: f.name,
        due: f.start || TODAY,
        done: false,
      };
      store.milestones.push(m);
      insertRow(sb, 'milestones', {
        project_id: pid,
        phase_key: m.phase,
        title: m.title,
        due_date: m.due,
        done: false,
      });
    } else {
      const d: Deliverable = {
        id: 'd' + Date.now(),
        pid,
        phase: ph,
        title: f.name,
        due: f.start || TODAY,
        done: false,
        assignee: f.assignee || store.staff[0]?.id || '',
      };
      store.deliverables.push(d);
      recomputeProgress(store);
      insertRow(sb, 'deliverables', {
        project_id: pid,
        phase_key: d.phase,
        title: d.title,
        due_date: d.due,
        done: false,
        assignee: d.assignee || null,
      });
    }
    setModal(null);
    bump();
  }, [form, itemKind, selectedProjectId, sb, store, bump]);

  const renamePhase = useCallback(
    (idx: number, v: string) => {
      if (!isAdmin) return;
      store.phases[idx].name = v;
      updateRow(sb, 'workflow_phases', { key: store.phases[idx].key }, { name: v });
      bump();
    },
    [isAdmin, sb, store, bump],
  );

  const setPhaseWeightFn = useCallback(
    (idx: number, v: string) => {
      if (!isAdmin) return;
      const n = Number(v);
      if (!isNaN(n) && n > 0) {
        store.phases[idx].w = n / 100;
        updateRow(sb, 'workflow_phases', { key: store.phases[idx].key }, { weight: n / 100 });
      }
      bump();
    },
    [isAdmin, sb, store, bump],
  );

  const removePhase = useCallback(
    (idx: number) => {
      if (!isAdmin || store.phases.length <= 1) return;
      const removed = store.phases.splice(idx, 1)[0];
      if (sb) sb.from('workflow_phases').delete().match({ key: removed.key }).then(() => {}, () => {});
      bump();
    },
    [isAdmin, sb, store, bump],
  );

  const addPhase = useCallback(
    (key: string, name: string) => {
      if (!isAdmin || !name) return;
      const k = (key || name.slice(0, 3)).toUpperCase().replace(/\s/g, '');
      store.phases.push({ key: k, name, w: 0.15 });
      insertRow(sb, 'workflow_phases', { key: k, name, weight: 0.15, sort: store.phases.length });
      bump();
    },
    [isAdmin, sb, store, bump],
  );

  const applyTemplate = useCallback(
    (id: string) => {
      if (!isAdmin) return;
      const t = store.templates.find((x) => x.id === id);
      if (!t) return;
      store.phases = t.phases.map((p) => ({ ...p }));
      bump();
    },
    [isAdmin, store, bump],
  );

  const saveTemplate = useCallback(
    (name: string) => {
      if (!isAdmin || !name) return;
      const tpl = {
        id: 't' + Date.now(),
        name,
        phases: store.phases.map((p) => ({ ...p })),
      };
      store.templates.push(tpl);
      insertRow(sb, 'phase_templates', { name: tpl.name, phases: tpl.phases });
      bump();
    },
    [isAdmin, sb, store, bump],
  );

  const value: StoreContextValue = useMemo(
    () => ({
      store,
      loading,
      source,
      currentUser: cu,
      role,
      isAdmin,
      isViewer,
      canEdit,
      modal,
      form,
      itemKind,
      selectedProjectId,
      setSelectedProjectId,
      setForm,
      openModal,
      closeModal,
      openNewProject,
      openEditProject,
      openNewStaff,
      openEditStaff,
      openNewItem,
      openConnect,
      toggleDeliverable,
      submitProject,
      submitStaff,
      submitItem,
      renamePhase,
      setPhaseWeight: setPhaseWeightFn,
      removePhase,
      addPhase,
      applyTemplate,
      saveTemplate,
      nextCode: () => nextCode(store),
      reload: () => void load(),
    }),
    [
      store,
      loading,
      source,
      cu,
      role,
      isAdmin,
      isViewer,
      canEdit,
      modal,
      form,
      itemKind,
      selectedProjectId,
      setForm,
      openModal,
      closeModal,
      openNewProject,
      openEditProject,
      openNewStaff,
      openEditStaff,
      openNewItem,
      openConnect,
      toggleDeliverable,
      submitProject,
      submitStaff,
      submitItem,
      renamePhase,
      setPhaseWeightFn,
      removePhase,
      addPhase,
      applyTemplate,
      saveTemplate,
      load,
    ],
  );

  if (!cu) {
    return null;
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

// re-export helpers used by views
export { phaseWeight };
