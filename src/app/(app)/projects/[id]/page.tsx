'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { ACCENT, MW, TODAY, colf } from '@/lib/design/tokens';
import { fmtShort, mfloat, monthCols as buildMonthCols } from '@/lib/data/dates';
import type { WorkDep, WorkItem } from '@/lib/data/types';
import { computeRules, reschedulePatches, STATUS_COLOR, STATUS_ES, type TaskStatus } from '@/lib/pm/rules';
import DatePicker from '@/components/DatePicker';

function countLeaves(nodes: WorkItem[]): { total: number; done: number; ms: number; msDone: number } {
  let total = 0, done = 0, ms = 0, msDone = 0;
  const walk = (arr: WorkItem[]) =>
    arr.forEach((n) => {
      if (n.children.length) walk(n.children);
      else if (n.isMilestone) {
        ms++;
        if (n.progress >= 100) msDone++;
      } else {
        total++;
        if (n.progress >= 100) done++;
      }
    });
  walk(nodes);
  return { total, done, ms, msDone };
}

interface EditorState {
  mode: 'add' | 'edit';
  itemId?: string;
  parentId: string | null;
  level: WorkItem['level'];
  title: string;
  start: string;
  end: string;
  isMilestone: boolean;
  deps: string[]; // predecessor item ids
}

export default function ProjectDetail() {
  const params = useParams();
  const id = String(params.id);
  const router = useRouter();
  const {
    store, openEditProject, toggleWorkItem, deleteWorkItem, updateWorkItem, addWorkItem,
    addAssignment, removeAssignment, setDeps, applyReschedule, deleteProject,
  } = useStore();
  const proj = store.projects.find((p) => p.id === id);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [asgStaff, setAsgStaff] = useState('');
  const [asgHours, setAsgHours] = useState('8');
  const [asgPhases, setAsgPhases] = useState<string[]>([]); // empty = whole project
  const [asgOpen, setAsgOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [detail, setDetail] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  // auto-scroll the phase strip so "today" sits in view (hook must run before
  // the early return below)
  useEffect(() => {
    const el = stripRef.current;
    if (!el || !proj || !proj.phases.length) return;
    const base = Math.floor(Math.min(...proj.phases.map((x) => x.sAbs)));
    const x = (mfloat(TODAY) - base) * MW;
    el.scrollLeft = Math.max(0, x - el.clientWidth * 0.35);
  }, [id, proj]);

  // Computed fresh each render — the store mutates in place (same object refs),
  // so memoizing on `proj` would go stale after edits. Trees are small.
  const rules: ReturnType<typeof computeRules> = proj ? computeRules(proj.tree, TODAY) : new Map();
  const pendingReschedule = proj ? reschedulePatches(proj.tree, TODAY).length : 0;
  const byId = (() => {
    const m = new Map<string, WorkItem>();
    const w = (a: WorkItem[]) => a.forEach((n) => { m.set(n.id, n); w(n.children); });
    if (proj) w(proj.tree);
    return m;
  })();
  const allLeaves = (() => {
    const out: WorkItem[] = [];
    const walk = (arr: WorkItem[]) => arr.forEach((n) => (n.children.length ? walk(n.children) : out.push(n)));
    if (proj) walk(proj.tree);
    return out;
  })();
  const statusCounts = (() => {
    const c: Record<string, number> = {};
    allLeaves.forEach((n) => { const s = rules.get(n.id)?.status; if (s) c[s] = (c[s] || 0) + 1; });
    return c;
  })();

  if (!proj) return <div style={{ padding: 40, color: '#a39e97' }}>Proyecto no encontrado.</div>;

  const cc = colf(proj.color);
  const todayAbs = mfloat(TODAY);
  const stats = countLeaves(proj.tree);
  const cardStyle: React.CSSProperties = { background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px' };

  const hasTree = proj.phases.length > 0;
  const dStart = hasTree ? Math.min(...proj.phases.map((p) => p.sAbs)) : proj.sAbs;
  const dEnd = hasTree ? Math.max(...proj.phases.map((p) => p.eAbs)) : proj.eAbs;
  const dBase = Math.floor(dStart);
  const dW = (Math.ceil(dEnd) + 1 - dBase) * MW;
  const dTodayX = (todayAbs - dBase) * MW;
  const dCols = buildMonthCols(dBase, Math.ceil(dEnd) + 1, MW);

  const isOpen = (nid: string, def = false) => open[nid] ?? def;
  const toggle = (nid: string) => setOpen((o) => ({ ...o, [nid]: !isOpen(nid) }));

  const childLevel = (l: WorkItem['level']): WorkItem['level'] =>
    l === 'phase' ? 'subphase' : l === 'subphase' ? 'task' : 'subtask';
  const openEdit = (n: WorkItem) =>
    setEditor({ mode: 'edit', itemId: n.id, parentId: n.parentId, level: n.level, title: n.title, start: n.start || '', end: n.end || '', isMilestone: n.isMilestone, deps: (n.deps || []).map((d) => d.id) });
  const openAddChild = (n: WorkItem) =>
    setEditor({ mode: 'add', parentId: n.id, level: childLevel(n.level), title: '', start: '', end: '', isMilestone: false, deps: [] });
  const openAddPhase = () =>
    setEditor({ mode: 'add', parentId: null, level: 'phase', title: '', start: '', end: '', isMilestone: false, deps: [] });
  const saveEditor = () => {
    if (!editor || !editor.title.trim()) return;
    // a milestone has exactly one date
    const start = editor.isMilestone ? editor.start || editor.end : editor.start;
    const end = editor.isMilestone ? editor.start || editor.end : editor.end;
    if (editor.mode === 'edit' && editor.itemId) {
      updateWorkItem(proj.id, editor.itemId, { title: editor.title, start: start || null, end: end || null, isMilestone: editor.isMilestone });
      const deps: WorkDep[] = editor.deps.map((pid) => ({ id: pid, type: 'FS', lag: 0 }));
      setDeps(proj.id, editor.itemId, deps);
    } else addWorkItem(proj.id, editor.parentId, editor.level, editor.title, start || null, end || null);
    setEditor(null);
  };

  // Clicking a bar/diamond in the Gantt expands the tree down to that item,
  // scrolls it into view and flashes it — the strip becomes the navigator.
  const revealItem = (targetId: string, showDetail = false) => {
    const upd: Record<string, boolean> = {};
    let cur: WorkItem | undefined = byId.get(targetId);
    while (cur) {
      if (cur.children.length) upd[cur.id] = true;
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    setOpen((o) => ({ ...o, ...upd }));
    setStatusFilter('all'); // make sure no filter hides it
    if (showDetail) setDetail((m) => ({ ...m, [targetId]: true }));
    setFocusId(targetId);
    window.setTimeout(() => document.getElementById('wi-' + targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    window.setTimeout(() => setFocusId((f) => (f === targetId ? null : f)), 2400);
  };

  // status filter visibility
  const matchesFilter = (n: WorkItem): boolean => {
    if (statusFilter === 'all') return true;
    if (n.children.length) return n.children.some(matchesFilter);
    return rules.get(n.id)?.status === statusFilter;
  };

  const iconBtn = (bg: string, col: string): React.CSSProperties =>
    ({ width: 26, height: 26, border: `1px solid ${bg}`, borderRadius: 7, background: '#fff', color: col, cursor: 'pointer', fontSize: 11, flex: '0 0 26px' });

  const staffById = (sid: string) => store.staff.find((s) => s.id === sid);

  // milestone leaves under a top-level phase (for the timeline diamonds)
  const milestonesOfPhase = (phaseName: string): WorkItem[] => {
    if (!proj) return [];
    const root = proj.tree.find((n) => n.title === phaseName);
    if (!root) return [];
    const out: WorkItem[] = [];
    const walk = (a: WorkItem[]) => a.forEach((x) => { if (!x.children.length && x.isMilestone && x.end) out.push(x); walk(x.children); });
    walk(root.children);
    return out;
  };
  const projAssignments = store.assignments.filter((a) => a.projectId === proj.id);
  // phases + subphases a person can be assigned to (multi-select)
  const assignChoices: { n: WorkItem; depth: number }[] = [];
  proj.tree.forEach((ph) => {
    if (!ph.children.length && ph.level !== 'phase') return;
    assignChoices.push({ n: ph, depth: 0 });
    ph.children.filter((c) => c.children.length).forEach((sub) => assignChoices.push({ n: sub, depth: 1 }));
  });
  const titleOfChoice = (wid: string) => assignChoices.find((c) => c.n.id === wid)?.n.title || '';

  const durDays = (n: WorkItem) => (n.start && n.end ? Math.max(0, Math.round((Date.parse(n.end) - Date.parse(n.start)) / 86400000)) : null);
  const dateChip = (n: WorkItem, big = false) => {
    const overdue = rules.get(n.id)?.status === 'overdue';
    const d = durDays(n);
    if (!n.start && !n.end) return null;
    return (
      <span className="mono" title={overdue ? 'Fecha de fin vencida' : ''}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: big ? 11 : 10.5, fontWeight: 600, color: overdue ? '#9A1118' : '#6b6760', background: overdue ? '#FCE7E8' : '#F4F2ED', borderRadius: 6, padding: '2px 7px', whiteSpace: 'nowrap' }}>
        {n.isMilestone ? (n.end ? fmtShort(n.end) : '—') : `${n.start ? fmtShort(n.start) : '—'} → ${n.end ? fmtShort(n.end) : '—'}`}
        {!n.isMilestone && d !== null && <span style={{ color: '#a39e97', fontWeight: 500 }}>· {d}d</span>}
      </span>
    );
  };

  const statusReason = (n: WorkItem): string => {
    const c = rules.get(n.id);
    if (!c) return '';
    if (c.status === 'blocked') {
      const preds = (n.deps || []).map((d) => byId.get(d.id)).filter((p) => p && p.progress < 100).map((p) => p!.title);
      return preds.length ? `Bloqueada por: ${preds.join(', ')}` : 'Bloqueada por una tarea previa';
    }
    if (c.status === 'overdue') return `Vencida — fin planeado ${n.end ? fmtShort(n.end) : ''}${c.delayDays ? ` · +${c.delayDays}d` : ''}`;
    if (c.status === 'at_risk') return `En riesgo${c.delayDays ? ` · retraso proyectado ${c.delayDays}d` : ' · una predecesora se está atrasando'}`;
    return STATUS_ES[c.status] + (c.delayDays ? ` · +${c.delayDays}d` : '');
  };

  const statusBadge = (n: WorkItem) => {
    const c = rules.get(n.id);
    if (!c) return null;
    const [fg, bg] = STATUS_COLOR[c.status];
    return (
      <span title={statusReason(n)} style={{ fontSize: 9.5, fontWeight: 700, color: fg, background: bg, borderRadius: 5, padding: '2px 6px', flex: '0 0 auto', whiteSpace: 'nowrap', cursor: 'default' }}>
        {STATUS_ES[c.status]}{c.delayDays ? ` +${c.delayDays}d` : ''}
      </span>
    );
  };

  const renderNode = (n: WorkItem, depth: number): React.ReactNode => {
    if (!matchesFilter(n)) return null;
    const hasKids = n.children.length > 0;
    const opened = isOpen(n.id, depth === 0);
    if (hasKids) {
      return (
        <div key={n.id} id={'wi-' + n.id} style={{ borderBottom: depth === 0 ? '1px solid #F0EEE9' : 'none' }}>
          <div onClick={() => toggle(n.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: `11px 18px 11px ${18 + depth * 20}px`, cursor: 'pointer', background: focusId === n.id ? cc.soft : undefined, transition: 'background .5s' }}>
            <span style={{ color: '#bdb8b1', fontSize: 11, transform: `rotate(${opened ? 90 : 0}deg)`, transition: 'transform .15s' }}>▸</span>
            <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: depth === 0 ? cc.base : '#a8a39c', borderRadius: 6, padding: '3px 7px', flex: '0 0 auto', textTransform: 'uppercase' }}>
              {n.level === 'phase' ? 'Fase' : 'Sub'}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: depth === 0 ? 700 : 600 }}>{n.title}</div>
              <div style={{ marginTop: 3 }}>{dateChip(n, true)}</div>
            </div>
            <div style={{ width: 110 }}>
              <div style={{ height: 6, borderRadius: 4, background: '#EDEBE6', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${n.progress}%`, background: cc.base, borderRadius: 4 }} />
              </div>
            </div>
            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: cc.base, width: 38, textAlign: 'right' }}>{n.progress}%</span>
            {statusBadge(n)}
            <button onClick={(e) => { e.stopPropagation(); openAddChild(n); }} title="Agregar dentro" style={iconBtn('#E2E0DB', '#6b6760')}>+</button>
            <button onClick={(e) => { e.stopPropagation(); openEdit(n); }} title="Editar" style={iconBtn('#E2E0DB', '#6b6760')}>✎</button>
            <button onClick={(e) => { e.stopPropagation(); deleteWorkItem(proj.id, n.id); }} title="Eliminar y su contenido" style={iconBtn('#EFE3E3', '#C0392B')}>✕</button>
          </div>
          {opened && <div>{n.children.map((c) => renderNode(c, depth + 1))}</div>}
        </div>
      );
    }
    return (
      renderLeaf(n, depth)
    );
  };

  // Minimal leaf row: check/diamond + title + status dot + end date + ⓘ details.
  function renderLeaf(n: WorkItem, depth: number) {
    if (!proj) return null; // narrowing doesn't reach closures
    const c = rules.get(n.id);
    const done = n.progress >= 100;
    const overdue = c?.status === 'overdue';
    const showDetail = !!detail[n.id];
    const preds = (n.deps || []).map((d) => byId.get(d.id)).filter((p): p is WorkItem => !!p);
    return (
      <div key={n.id} id={'wi-' + n.id}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: `8px 18px 8px ${30 + depth * 20}px`, borderBottom: showDetail ? 'none' : '1px solid #F4F2ED', background: focusId === n.id ? cc.soft : undefined, transition: 'background .5s' }}>
          {n.isMilestone ? (
            <button onClick={() => toggleWorkItem(proj.id, n.id)} title={done ? 'Marcar hito pendiente' : 'Marcar hito cumplido'}
              style={{ width: 18, height: 18, border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 18px', padding: 0 }}>
              <span style={{ width: 13, height: 13, background: done ? cc.base : '#fff', border: `2px solid ${done ? cc.base : cc.deep}`, transform: 'rotate(45deg)', borderRadius: 2, display: 'block' }} />
            </button>
          ) : (
            <button onClick={() => toggleWorkItem(proj.id, n.id)} title={done ? 'Marcar pendiente' : 'Marcar completada'}
              style={{ width: 18, height: 18, borderRadius: 6, border: `1.5px solid ${done ? cc.base : '#D8D5CF'}`, background: done ? cc.base : '#fff', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 18px' }}>
              {done ? '✓' : ''}
            </button>
          )}
          <span style={{ fontSize: 12.5, fontWeight: 500, flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...(done && !n.isMilestone ? { color: '#a8a39c', textDecoration: 'line-through' } : { color: '#1A1A1A' }) }}>
            {n.title}
          </span>
          {c && <span title={statusReason(n)} style={{ width: 8, height: 8, borderRadius: '50%', background: STATUS_COLOR[c.status][0], flex: '0 0 8px', cursor: 'default' }} />}
          <span className="mono" style={{ fontSize: 10.5, fontWeight: 600, color: overdue ? '#9A1118' : '#a39e97', flex: '0 0 auto' }}>{n.end ? fmtShort(n.end) : ''}</span>
          <button onClick={() => setDetail((m) => ({ ...m, [n.id]: !showDetail }))} title="Ver detalles"
            style={{ width: 24, height: 24, border: `1px solid ${showDetail ? '#1A1A1A' : '#E7E5E0'}`, borderRadius: 7, background: showDetail ? '#1A1A1A' : '#fff', color: showDetail ? '#fff' : '#9a958e', cursor: 'pointer', fontSize: 11, flex: '0 0 24px' }}>ⓘ</button>
        </div>
        {showDetail && (
          <div style={{ margin: `0 18px 8px ${58 + depth * 20}px`, background: '#FAFAF8', border: '1px solid #F0EEE9', borderRadius: 10, padding: '12px 14px', fontSize: 12, display: 'grid', gap: 7 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {statusBadge(n)}
              <span style={{ color: '#6b6760' }}>{statusReason(n)}</span>
            </div>
            <div><span style={{ color: '#9a958e', fontWeight: 700 }}>Fechas: </span><span className="mono">{n.start ? fmtShort(n.start) : '—'} → {n.end ? fmtShort(n.end) : '—'}</span>{durDays(n) !== null && !n.isMilestone && <span style={{ color: '#a39e97' }}> · {durDays(n)} días</span>}{n.isMilestone && <span style={{ color: '#a39e97' }}> · hito</span>}</div>
            {c && c.delayDays > 0 && (
              <div><span style={{ color: '#9a958e', fontWeight: 700 }}>Proyectado: </span><span className="mono">{c.projectedStart ? fmtShort(c.projectedStart) : '—'} → {c.projectedEnd ? fmtShort(c.projectedEnd) : '—'}</span><span style={{ color: '#9A1118', fontWeight: 700 }}> · +{c.delayDays}d de retraso</span></div>
            )}
            {preds.length > 0 && (
              <div>
                <span style={{ color: '#9a958e', fontWeight: 700 }}>Depende de: </span>
                {preds.map((p, i) => (
                  <span key={p.id}>{i > 0 && ', '}<span style={{ color: p.progress >= 100 ? '#0A6553' : '#8F2566', fontWeight: 600 }}>{p.progress >= 100 ? '✓ ' : '✗ '}{p.title}</span></span>
                ))}
              </div>
            )}
            {n.responsible && <div><span style={{ color: '#9a958e', fontWeight: 700 }}>Responsable: </span>{n.responsible}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 3 }}>
              <button onClick={() => openEdit(n)} style={{ height: 28, padding: '0 12px', border: '1px solid #E2E0DB', borderRadius: 7, background: '#fff', fontSize: 11.5, fontWeight: 600, color: '#1A1A1A', cursor: 'pointer' }}>✎ Editar</button>
              <button onClick={() => deleteWorkItem(proj.id, n.id)} style={{ height: 28, padding: '0 12px', border: '1px solid #EFE3E3', borderRadius: 7, background: '#fff', fontSize: 11.5, fontWeight: 600, color: '#C0392B', cursor: 'pointer' }}>✕ Eliminar</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ padding: '22px 24px 48px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 700, letterSpacing: 0.4 }}>RESUMEN DEL PROYECTO</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => openEditProject(proj.id)} title="Editar código, nombre, cliente, color y estado"
            style={{ height: 36, padding: '0 14px', border: '1px solid #E2E0DB', borderRadius: 9, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#1A1A1A', cursor: 'pointer' }}>
            ⚙ Editar proyecto
          </button>
          <button onClick={() => { deleteProject(proj.id); router.push('/'); }}
            title="Eliminar proyecto (podrás deshacer)"
            style={{ height: 36, padding: '0 14px', border: '1px solid #EFE3E3', borderRadius: 9, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#C0392B', cursor: 'pointer' }}>
            🗑 Eliminar
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ position: 'relative', width: 52, height: 52, borderRadius: '50%', background: `conic-gradient(${cc.base} ${proj.overall * 3.6}deg,#EDEBE6 0)` }}>
              <div className="mono" style={{ position: 'absolute', inset: 7, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800 }}>{proj.overall}%</div>
            </div>
            <div><div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>AVANCE</div><div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>General</div></div>
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>CRONOGRAMA</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 7 }}>{fmtShort(proj.start)} → {fmtShort(proj.end)}</div>
          <div style={{ fontSize: 11, color: '#a39e97', marginTop: 3 }}>{Math.max(1, Math.round(proj.eAbs - proj.sAbs))} meses</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>TAREAS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">{stats.done}<span style={{ fontSize: 14, color: '#bdb8b1' }}>/{stats.total}</span></div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>completadas</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>HITOS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">{stats.msDone}<span style={{ fontSize: 14, color: '#bdb8b1' }}>/{stats.ms}</span></div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>cumplidos</div>
        </div>
      </div>

      {hasTree && (
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px', marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Cronograma de fases</div>
          <div ref={stripRef} style={{ overflowX: 'auto' }}>
            <div style={{ position: 'relative', width: dW, minWidth: dW }}>
              <div style={{ display: 'flex', height: 24, marginBottom: 6, position: 'relative' }}>
                {dCols.map((m, i) => (
                  <div key={i} style={{ position: 'absolute', left: m.x, top: 0, width: MW, fontSize: 10.5, fontWeight: 600, color: '#9a958e', paddingLeft: 8 }}>
                    {m.yr && <span style={{ fontWeight: 800, color: '#1A1A1A', marginRight: 5 }}>{m.year}</span>}{m.label}
                  </div>
                ))}
                <div title="Hoy" style={{ position: 'absolute', left: dTodayX, top: 0, width: 2, height: '100%', background: ACCENT }} />
              </div>
              {proj.phases.map((ph) => {
                const left = (ph.sAbs - dBase) * MW;
                const w = Math.max(40, (ph.eAbs - ph.sAbs) * MW);
                const current = ph.sAbs <= todayAbs && todayAbs <= ph.eAbs;
                return (
                  <div key={ph.key + ph.start} style={{ position: 'relative', height: 34, display: 'flex', alignItems: 'center' }}>
                    {dCols.map((g, i) => (<div key={i} style={{ position: 'absolute', left: g.x, top: 0, width: 1, height: '100%', background: g.yr ? '#E7E5E0' : '#F4F2ED' }} />))}
                    <div title={`${ph.name} · ${fmtShort(ph.start)} → ${fmtShort(ph.end)} · ${ph.progress}%${current ? ' · en curso' : ''} — clic para ver sus tareas`}
                      onClick={() => { const root = proj.tree.find((x) => x.title === ph.name); if (root) revealItem(root.id); }}
                      style={{ position: 'absolute', left, width: w, height: 30, background: cc.base, borderRadius: 16, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', overflow: 'hidden', cursor: 'pointer', boxShadow: current ? `0 0 0 2px ${cc.deep}` : 'none' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap' }}>{ph.name}</span>
                      <span style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${ph.progress}%`, background: cc.deep }} />
                    </div>
                    {milestonesOfPhase(ph.name || '').map((m) => (
                      <div key={m.id} title={`◆ ${m.title} · ${m.end ? fmtShort(m.end) : ''}${m.progress >= 100 ? ' · cumplido ✓' : ' · pendiente'} — clic para ver detalle`}
                        onClick={() => revealItem(m.id, true)}
                        style={{ position: 'absolute', left: (mfloat(m.end!) - dBase) * MW - 6, top: 11, width: 12, height: 12, background: m.progress >= 100 ? cc.deep : '#fff', border: `2px solid ${cc.deep}`, transform: 'rotate(45deg)', borderRadius: 2, zIndex: 3, cursor: 'pointer' }} />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* tasks (left, right under the Gantt) + team (right column) */}
      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 560px', minWidth: 0, background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 18px', borderBottom: '1px solid #ECEAE5', flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>Fases, subfases y tareas</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginLeft: 6 }}>
            {(['all', 'overdue', 'blocked', 'at_risk', 'in_progress', 'ready', 'done'] as const).map((s) => {
              const n = s === 'all' ? allLeaves.length : statusCounts[s] || 0;
              if (s !== 'all' && !n) return null;
              const on = statusFilter === s;
              const label = s === 'all' ? 'Todas' : STATUS_ES[s as TaskStatus];
              return (
                <button key={s} onClick={() => setStatusFilter(s)}
                  style={{ border: '1px solid ' + (on ? '#1A1A1A' : '#E7E5E0'), background: on ? '#1A1A1A' : '#fff', color: on ? '#fff' : '#6b6760', borderRadius: 7, padding: '4px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>
                  {label} <span style={{ opacity: 0.6 }}>{n}</span>
                </button>
              );
            })}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            {pendingReschedule > 0 && (
              <button onClick={() => applyReschedule(proj.id)}
                title="Ajustar fechas de las tareas afectadas por dependencias y retrasos (podrás deshacer)"
                style={{ height: 32, padding: '0 12px', border: 'none', borderRadius: 8, background: ACCENT, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                ↻ Reprogramar ({pendingReschedule})
              </button>
            )}
            <button onClick={openAddPhase} style={{ height: 32, padding: '0 12px', border: '1px solid #E2E0DB', borderRadius: 8, background: '#fff', fontSize: 12, fontWeight: 600, color: '#6b6760', cursor: 'pointer' }}>+ Fase</button>
          </div>
        </div>
        {proj.tree.length ? (
          proj.tree.map((n) => renderNode(n, 0))
        ) : (
          <div style={{ padding: 36, textAlign: 'center', color: '#a39e97', fontSize: 13 }}>
            Este proyecto no tiene cronograma todavía. Créalo importando el PDF de MS Project al crear el proyecto.
          </div>
        )}
      </div>

      {/* team / assignments — compact side card */}
      <div style={{ flex: '1 1 280px', maxWidth: 400, background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Equipo del proyecto</div>
        <div style={{ display: 'grid', gap: 8, marginBottom: projAssignments.length ? 14 : 0 }}>
          <select value={asgStaff} onChange={(e) => setAsgStaff(e.target.value)} style={{ width: '100%', height: 36, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 10px', fontSize: 13, background: '#fff' }}>
            <option value="">Elegir persona…</option>
            {store.staff.map((s) => (<option key={s.id} value={s.id}>{s.name} · {s.role}</option>))}
          </select>
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setAsgOpen((o) => !o)}
              style={{ width: '100%', height: 36, border: `1px solid ${asgOpen ? '#1A1A1A' : '#E2E0DB'}`, borderRadius: 8, padding: '0 10px', fontSize: 13, background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', textAlign: 'left' }}
            >
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {asgPhases.length === 0 ? 'Proyecto completo' : asgPhases.length === 1 ? titleOfChoice(asgPhases[0]) : `${asgPhases.length} fases seleccionadas`}
              </span>
              <span style={{ color: '#a39e97', fontSize: 10 }}>▾</span>
            </button>
            {asgOpen && (
              <>
                <div onClick={() => setAsgOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 41, background: '#fff', border: '1px solid #E7E5E0', borderRadius: 10, boxShadow: '0 14px 40px rgba(20,18,16,.16)', padding: 6, maxHeight: 260, overflowY: 'auto' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', fontSize: 12.5, cursor: 'pointer', fontWeight: 600 }}>
                    <input type="checkbox" checked={!asgPhases.length} onChange={() => setAsgPhases([])} /> Proyecto completo
                  </label>
                  <div style={{ height: 1, background: '#F0EEE9', margin: '2px 0' }} />
                  {assignChoices.map(({ n, depth }) => (
                    <label key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: `5px 8px 5px ${8 + depth * 16}px`, fontSize: 12.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={asgPhases.includes(n.id)}
                        onChange={(e) => setAsgPhases((prev) => (e.target.checked ? [...prev, n.id] : prev.filter((x) => x !== n.id)))}
                      />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: depth === 0 ? 600 : 400 }}>{n.title}</span>
                    </label>
                  ))}
                  {!assignChoices.length && <div style={{ fontSize: 11.5, color: '#a39e97', padding: 8 }}>Sin fases; se asignará al proyecto completo.</div>}
                </div>
              </>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input value={asgHours} onChange={(e) => setAsgHours(e.target.value)} type="number" className="mono" style={{ width: 64, height: 36, border: '1px solid #E2E0DB', borderRadius: 8, textAlign: 'center', fontSize: 13 }} />
            <span style={{ fontSize: 12, color: '#a39e97' }}>h/sem{asgPhases.length > 1 ? ' · por fase' : ''}</span>
            <button
              onClick={() => {
                if (!asgStaff) return;
                const hrs = Number(asgHours) || 0;
                const exists = (wid: string | null) => store.assignments.some((a) => a.projectId === proj.id && a.staffId === asgStaff && a.workItemId === wid);
                if (!asgPhases.length) {
                  if (!exists(null)) addAssignment(proj.id, asgStaff, hrs, null);
                } else asgPhases.forEach((wid) => { if (!exists(wid)) addAssignment(proj.id, asgStaff, hrs, wid); });
                setAsgStaff('');
                setAsgPhases([]);
                setAsgOpen(false);
              }}
              style={{ marginLeft: 'auto', height: 36, padding: '0 16px', border: 'none', borderRadius: 8, background: ACCENT, color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
            >
              Asignar
            </button>
          </div>
        </div>
        {projAssignments.map((a) => {
          const s = staffById(a.staffId);
          if (!s) return null;
          const phaseName = a.workItemId ? proj.tree.flatMap(function f(n): WorkItem[] { return [n, ...n.children.flatMap(f)]; }).find((n) => n.id === a.workItemId)?.title || '' : 'Proyecto completo';
          return (
            <div key={a.id} style={{ padding: '9px 0', borderBottom: '1px solid #F4F2ED' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 30, height: 30, borderRadius: '50%', background: s.color, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 30px' }}>{s.initials}</div>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div><div style={{ fontSize: 11, color: '#a39e97' }}>{s.role}</div></div>
                <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 5, padding: '2px 7px', flex: '0 0 auto' }}>{a.hoursPerWeek}h/sem</span>
                <button onClick={() => removeAssignment(a.id)} title="Quitar del proyecto" style={iconBtn('#EFE3E3', '#C0392B')}>✕</button>
              </div>
              <div title={phaseName} style={{ margin: '3px 0 0 40px', fontSize: 11, color: '#8d8983', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{phaseName}</div>
            </div>
          );
        })}
        {!projAssignments.length && <div style={{ fontSize: 12, color: '#a39e97' }}>Nadie asignado todavía.</div>}
      </div>
      </div>

      {editor && (
        <div onClick={() => setEditor(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(20,18,16,.42)', backdropFilter: 'blur(2px)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: '24px 26px', width: 520, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 70px rgba(0,0,0,.3)' }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 16 }}>
              {editor.mode === 'edit' ? 'Editar' : 'Agregar'} {editor.level === 'phase' ? 'fase' : editor.level === 'subphase' ? 'subfase' : 'tarea'}
            </div>
            <div style={{ display: 'grid', gap: 13 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#6b6760', marginBottom: 6 }}>Título</label>
                <input value={editor.title} onChange={(e) => setEditor({ ...editor, title: e.target.value })} autoFocus style={{ width: '100%', height: 40, border: '1px solid #E2E0DB', borderRadius: 9, padding: '0 12px', fontSize: 13.5 }} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#6b6760', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editor.isMilestone}
                  onChange={(e) => {
                    const on = e.target.checked;
                    const d = editor.start || editor.end;
                    setEditor({ ...editor, isMilestone: on, ...(on ? { start: d, end: d } : {}) });
                  }}
                />
                Es un hito (fecha única)
              </label>
              {editor.isMilestone ? (
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#6b6760', marginBottom: 6 }}>Fecha del hito</label>
                  <DatePicker value={editor.start || editor.end} onChange={(v) => setEditor({ ...editor, start: v, end: v })} placeholder="Elegir fecha" />
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#6b6760', marginBottom: 6 }}>Inicio</label>
                    <DatePicker
                      value={editor.start}
                      onChange={(v) => setEditor({ ...editor, start: v, end: editor.end && v && editor.end < v ? '' : editor.end })}
                      placeholder="Elegir inicio"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#6b6760', marginBottom: 6 }}>Fin</label>
                    <DatePicker value={editor.end} min={editor.start || undefined} onChange={(v) => setEditor({ ...editor, end: v })} placeholder="Elegir fin" />
                  </div>
                </div>
              )}
              {editor.mode === 'edit' && (editor.level === 'task' || editor.level === 'subtask') && (
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#6b6760', marginBottom: 4 }}>Predecesoras (deben terminar antes)</label>
                  <div style={{ fontSize: 10.5, color: '#a39e97', marginBottom: 6 }}>
                    La casilla marca la dependencia · <span style={{ color: '#0A6553', fontWeight: 700 }}>✓ verde</span> = esa tarea ya está completada
                  </div>
                  <div style={{ maxHeight: 200, overflow: 'auto', border: '1px solid #EDEBE6', borderRadius: 8, padding: 6 }}>
                    {allLeaves
                      .filter((t) => t.id !== editor.itemId)
                      .slice()
                      .sort((a, b) => Number(editor.deps.includes(b.id)) - Number(editor.deps.includes(a.id)))
                      .map((t) => {
                        const on = editor.deps.includes(t.id);
                        const done = t.progress >= 100;
                        const st = rules.get(t.id)?.status;
                        return (
                          <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 4px', fontSize: 12, cursor: 'pointer', background: on ? '#FAF7F2' : 'transparent', borderRadius: 6 }}>
                            <input type="checkbox" checked={on} onChange={(e) => setEditor({ ...editor, deps: e.target.checked ? [...editor.deps, t.id] : editor.deps.filter((x) => x !== t.id) })} />
                            <span
                              title={done ? 'Ya completada' : st ? STATUS_ES[st] : ''}
                              style={{ width: 13, textAlign: 'center', flex: '0 0 13px', fontWeight: 800, fontSize: 11, color: done ? '#0A6553' : st ? STATUS_COLOR[st][0] : '#c4bfb8', lineHeight: 1 }}
                            >
                              {done ? '✓' : '●'}
                            </span>
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, color: done ? '#8d8983' : '#1A1A1A' }}>{t.title}</span>
                            {t.end && <span className="mono" style={{ fontSize: 10.5, color: '#a39e97', flex: '0 0 auto' }}>{fmtShort(t.end)}</span>}
                          </label>
                        );
                      })}
                    {allLeaves.filter((t) => t.id !== editor.itemId).length === 0 && <div style={{ fontSize: 11.5, color: '#a39e97', padding: 4 }}>No hay otras tareas.</div>}
                  </div>
                </div>
              )}
              {editor.mode === 'edit' && (editor.level === 'phase' || editor.level === 'subphase') && (
                <div style={{ fontSize: 11.5, color: '#8d8983', background: '#F6F5F2', borderRadius: 8, padding: '9px 11px', lineHeight: 1.5 }}>
                  Las dependencias se definen por tarea, no por {editor.level === 'phase' ? 'fase' : 'subfase'}. El estado y las fechas de{' '}
                  <b>{editor.title || 'esta ' + (editor.level === 'phase' ? 'fase' : 'subfase')}</b> se calculan automáticamente a partir de sus tareas.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
              <button onClick={() => setEditor(null)} style={{ height: 40, padding: '0 16px', border: '1px solid #E2E0DB', borderRadius: 9, background: '#fff', fontSize: 13, fontWeight: 600, color: '#6b6760', cursor: 'pointer' }}>Cancelar</button>
              <button onClick={saveEditor} style={{ height: 40, padding: '0 18px', border: 'none', borderRadius: 9, background: ACCENT, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Guardar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
