'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DONE, fmtDate, itemTitle, personName, todayIso, useLookups, usePm, workdaysBetween,
  type Module, type PmData, type Priority, type Project, type StateGroup, type WorkItem,
} from '@/lib/pm/data';
import Board from '@/components/pm/Board';
import GanttView from '@/components/pm/Gantt';
import {
  Avatar, Empty, Field, FilterChips, GROUP_COLOR, GROUP_LABEL, Icon, Modal, Pill, PRIORITY_LABEL,
  PriorityIcon, StateIcon, Tag,
} from '@/components/pm/ui';

type Tab = 'home' | 'items' | 'timeline' | 'details';
type ItemFilter = 'open' | 'done' | 'all';
type Pm = ReturnType<typeof usePm>;
type Lk = ReturnType<typeof useLookups>;

const CLASS_LABEL: Record<string, string> = { epic: 'Capítulo', task: 'Tarea', milestone: 'Hito', deliverable: 'Entregable', issue: 'Incidencia' };

// Variación en días hábiles entre la fecha planillada y la real (o hoy, si sigue abierto y vencido).
function variance(d: PmData, w: WorkItem, done: boolean) {
  const planned = d.deliverables.get(w.id)?.committed_due || null;
  const today = todayIso();
  if (planned && w.actual_end) return { kind: 'real' as const, days: workdaysBetween(planned, w.actual_end, d.holidays), planned };
  if (planned && !done && planned < today) return { kind: 'late' as const, days: workdaysBetween(planned, today, d.holidays), planned };
  if (!planned && !done && w.target_date && w.target_date < today) return { kind: 'late' as const, days: workdaysBetween(w.target_date, today, d.holidays), planned: w.target_date };
  return null;
}
function VarianceTag({ v, done, hasPlan }: { v: ReturnType<typeof variance>; done: boolean; hasPlan: boolean }) {
  if (v?.kind === 'late') return <Tag base="#B42318">Vencido {v.days} d</Tag>;
  if (v?.kind === 'real') {
    if (v.days > 0) return <Tag base="#C2410C">+{v.days} d hábiles</Tag>;
    if (v.days < 0) return <Tag base="#2F7D4F">{v.days} d hábiles</Tag>;
    return <Tag base="#2F7D4F">A tiempo</Tag>;
  }
  if (done && !hasPlan) return <Tag>Sin fecha planillada</Tag>;
  return null;
}

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pmc = usePm();
  const { data } = pmc;
  const L = useLookups();
  const [tab, setTab] = useState<Tab>(params.get('etapa') || params.get('item') ? 'items' : (params.get('tab') as Tab) || 'home');
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [selected, setSelected] = useState<string | null>(params.get('item'));
  const [dragId, setDragId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [newModule, setNewModule] = useState(false);
  const focusModule = params.get('etapa');

  useEffect(() => { if (focusModule) setTab('items'); }, [focusModule]);
  useEffect(() => { const it = params.get('item'); if (it) { setSelected(it); setTab('items'); } }, [params]);

  const project = data?.projects.find((p) => p.id === id);
  const modules = useMemo(() => (data?.modules || [])
    .filter((m) => m.project_id === id)
    .sort((a, b) => (L.mtype.get(a.module_type_id)?.sort_order ?? 0) - (L.mtype.get(b.module_type_id)?.sort_order ?? 0) || a.iteration - b.iteration),
  [data, id, L]);
  const items = useMemo(() => (data?.items || []).filter((w) => w.project_id === id), [data, id]);

  if (!data) return null;
  if (!project) return <Empty title="Proyecto no encontrado"><Link href="/proyectos" className="pm-btn" style={{ marginTop: 10 }}>Volver a proyectos</Link></Empty>;

  const isDone = (w: WorkItem) => DONE.includes(L.groupOf(w.state_id));
  const leaves = items.filter((w) => w.class !== 'epic');
  const counts = { open: leaves.filter((w) => !isDone(w)).length, done: leaves.filter(isDone).length, all: leaves.length };
  const sel = items.find((w) => w.id === selected) || null;
  const ops = makeOps({ pmc, L, project, items, modules, picked, setPicked, anchor, onSelect: setSelected });

  return (
    <>
      <header className="pm-header">
        <Link href="/proyectos" className="pm-crumb">Proyectos</Link>
        <span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>›</span>
        <h1 className="truncate" style={{ maxWidth: 360 }}>{project.name}</h1>
        <button type="button" className="mono pm-idchip" title="Cambiar el prefijo de los códigos" onClick={() => { setTab('details'); setTimeout(() => document.getElementById('p-ident')?.focus(), 50); }}>{project.identifier}</button>
        <Pill base={GROUP_COLOR[L.groupOf(project.state_id)]}><StateIcon group={L.groupOf(project.state_id)} size={12} />{L.state.get(project.state_id)?.name}</Pill>
        <div role="tablist" aria-label="Vistas del proyecto" className="pm-chips" style={{ marginLeft: 8 }}>
          {([['home', 'Inicio'], ['items', 'Ítems'], ['timeline', 'Cronograma'], ['details', 'Detalles']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" className="pm-chip" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="pm-btn primary" onClick={() => setNewModule(true)}>Nueva etapa</button>
        </div>
      </header>

      {tab === 'home' && (() => {
        const home = data.dashboards.find((b) => b.project_id === project.id) || data.dashboards.find((b) => b.scope === 'project');
        return home ? <Board key={home.id} dashboard={home} projectId={project.id} embedded /> : <Empty title="No hay tablero de inicio de proyecto" />;
      })()}
      {tab === 'items' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <section aria-label="Ítems por etapa" style={{ flex: '999 1 520px', minWidth: 0, overflow: 'auto', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 20px', borderBottom: '1px solid var(--line)' }}>
              <FilterChips<ItemFilter> label="Filtrar ítems" value={filter} onChange={setFilter} options={[
                { key: 'open', label: 'Abiertos', count: counts.open, dot: GROUP_COLOR.started },
                { key: 'done', label: 'Terminados', count: counts.done, dot: GROUP_COLOR.completed },
                { key: 'all', label: 'Todos', count: counts.all },
              ]} />
              {focusModule && (
                <button type="button" className="pm-btn" style={{ marginLeft: 'auto' }} onClick={() => router.push(`/proyectos/${id}`)}>
                  Ver todas las etapas
                </button>
              )}
            </div>
            {picked.size > 0 && <BulkBar ops={ops} picked={picked} modules={modules} items={items} L={L} pmc={pmc} />}
            {!modules.length && !items.length && <Empty title="Este proyecto aún no tiene etapas">Crea la primera con «Nueva etapa».</Empty>}
            {modules.filter((m) => !focusModule || m.id === focusModule).map((m) => (
              <ModuleGroup key={m.id} m={m} project={project} items={items.filter((w) => w.module_id === m.id)} filter={filter}
                selected={selected} onSelect={setSelected} pmc={pmc} L={L} dragId={dragId} setDragId={setDragId} allItems={items} ops={ops} picked={picked}
                defaultOpen={focusModule ? m.id === focusModule : !DONE.includes(L.groupOf(m.state_id))} />
            ))}
            {!focusModule && (items.some((w) => !w.module_id) || dragId) && (
              <ModuleGroup m={null} project={project} items={items.filter((w) => !w.module_id)} filter={filter}
                selected={selected} onSelect={setSelected} pmc={pmc} L={L} defaultOpen dragId={dragId} setDragId={setDragId} allItems={items} ops={ops} picked={picked} />
            )}
            {!focusModule && (
              <button type="button" className="pm-add-stage" onClick={() => setNewModule(true)}>
                <Icon d="M8 3.5v9M3.5 8h9" size={14} /> Agregar etapa (sprint) — vacía o desde plantilla
              </button>
            )}
          </section>
          {sel && <ItemPanel key={sel.id} w={sel} project={project} modules={modules} pmc={pmc} L={L} onClose={() => setSelected(null)} />}
        </div>
      )}
      {tab === 'timeline' && <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}><GanttView projectId={project.id} /></div>}
      {tab === 'details' && <Details project={project} pmc={pmc} L={L} />}
      {newModule && <NewModule project={project} modules={modules} pmc={pmc} L={L} onClose={() => setNewModule(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
function ModuleGroup({ m, project, items, filter, selected, onSelect, pmc, L, defaultOpen, dragId, setDragId, allItems, ops, picked }: {
  m: Module | null; project: Project; items: WorkItem[]; filter: ItemFilter; selected: string | null;
  onSelect: (id: string) => void; pmc: Pm; L: Lk; defaultOpen: boolean;
  dragId: string | null; setDragId: (id: string | null) => void; allItems: WorkItem[]; ops: Ops; picked: Set<string>;
}) {
  const { data, mutate, sb, reload, toast } = pmc;
  const [open, setOpen] = useState(defaultOpen);
  const [closedEpics, setClosedEpics] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<{ parent: string | null; kind: 'task' | 'epic' } | null>(null);
  const [title, setTitle] = useState('');
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [factor, setFactor] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { if (defaultOpen) setOpen(true); }, [defaultOpen]);
  if (!data) return null;
  const label = m ? L.moduleName(m) : 'Sin etapa';
  const g: StateGroup = m ? L.groupOf(m.state_id) : 'unstarted';
  const repeatable = !!m && !!L.mtype.get(m.module_type_id)?.is_repeatable;
  const isDone = (w: WorkItem) => DONE.includes(L.groupOf(w.state_id));
  const visible = items.filter((w) => w.class === 'epic' || filter === 'all' || (filter === 'done' ? isDone(w) : !isDone(w)));

  // árbol plano con profundidad (capítulos → tareas); los capítulos se pliegan
  const byParent = new Map<string | null, WorkItem[]>();
  visible.forEach((w) => {
    const parent = w.parent_id && visible.some((x) => x.id === w.parent_id) ? w.parent_id : null;
    byParent.set(parent, [...(byParent.get(parent) || []), w]);
  });
  const flat: { w: WorkItem; depth: number; kids: number }[] = [];
  const walk = (pid: string | null, depth: number) =>
    (byParent.get(pid) || []).sort((a, b) => a.sort_order - b.sort_order || a.sequence_id - b.sequence_id).forEach((w) => {
      const kids = (byParent.get(w.id) || []).length;
      flat.push({ w, depth, kids });
      if (!closedEpics.has(w.id)) walk(w.id, depth + 1);
    });
  walk(null, 0);

  const span = m ? ([m.start_date, m.target_date].some(Boolean) ? `${fmtDate(m.start_date)} – ${fmtDate(m.target_date)}` : 'Sin fechas') : '';
  const leaves = items.filter((w) => w.class !== 'epic');
  const openCount = leaves.filter((w) => !isDone(w)).length;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name || !adding) return;
    setTitle('');
    const row = { id: crypto.randomUUID(), project_id: project.id, module_id: m?.id ?? null, parent_id: adding.parent, class: adding.kind, name, sort_order: 9999, start_date: todayIso() };
    const st = L.statesOf('work_item').find((s) => s.is_default)?.id;
    await mutate(
      (d) => {
        const seq = Math.max(0, ...d.items.filter((w) => w.project_id === project.id).map((w) => w.sequence_id)) + 1;
        d.items.push({ ...row, sequence_id: seq, description: null, state_id: st || '', priority: 'none', target_date: null,
          actual_end: null, progress: 0, created_at: new Date().toISOString() } as WorkItem);
      },
      (pm) => pm.from('work_items').insert(row),
      adding.kind === 'epic' ? 'No se pudo crear el capítulo' : 'No se pudo crear el ítem',
    );
    if (adding.kind === 'epic') setAdding(null);
    void reload();
  };
  const repeat = async (epic: WorkItem) => {
    if (!sb) return;
    const { error } = await sb.schema('pm').rpc('repeat_epic', { p_item: epic.id, p_start: todayIso(), p_note: 'Repetición desde la app' });
    if (error) { toast(`No se pudo repetir el capítulo: ${error.message}`); return; }
    toast(`Capítulo «${epic.name}» repetido como nueva iteración`);
    void reload();
  };
  const startAdd = (parent: string | null, kind: 'task' | 'epic') => { setOpen(true); setAdding({ parent, kind }); setMenu(false); };

  // Arrastrar filas: soltar sobre un capítulo lo incluye; sobre el encabezado de
  // la etapa lo deja suelto en ella; sobre otra fila lo pone junto a esa fila.
  const descendants = (id: string): string[] => allItems.filter((x) => x.parent_id === id).flatMap((x) => [x.id, ...descendants(x.id)]);
  const moveTo = (id: string, target: { parent: string | null; before?: WorkItem }) => {
    const w = allItems.find((x) => x.id === id);
    if (!w) return;
    if (target.parent === id || (target.parent && descendants(id).includes(target.parent))) { toast('No se puede mover un capítulo dentro de sí mismo.'); return; }
    const sibs = allItems.filter((x) => x.parent_id === target.parent && x.module_id === (m?.id ?? null) && x.id !== id).sort((a, b) => a.sort_order - b.sort_order);
    const sort_order = target.before
      ? (() => { const i = sibs.findIndex((x) => x.id === target.before!.id); const prev = sibs[i - 1]; return prev ? (prev.sort_order + target.before!.sort_order) / 2 : target.before!.sort_order - 1; })()
      : (sibs[sibs.length - 1]?.sort_order ?? 0) + 1;
    const patch = { module_id: m?.id ?? null, parent_id: target.parent, sort_order };
    if (w.module_id === patch.module_id && w.parent_id === patch.parent_id && !target.before) return;
    const kids = w.module_id !== patch.module_id ? descendants(id) : [];
    void mutate((d) => {
      const x = d.items.find((y) => y.id === id); if (x) Object.assign(x, patch);
      d.items.forEach((y) => { if (kids.includes(y.id)) y.module_id = patch.module_id; });
    }, async (pm) => {
      const r = await pm.from('work_items').update(patch).eq('id', id);
      if (r.error || !kids.length) return r;
      return pm.from('work_items').update({ module_id: patch.module_id }).in('id', kids);
    }, 'No se pudo mover el ítem').then((ok) => {
      if (!ok) return;
      const dest = target.parent ? allItems.find((x) => x.id === target.parent)?.name : label;
      toast(`${project.identifier}-${w.sequence_id} movido a «${dest}»`, () => void mutate((d) => {
        const x = d.items.find((y) => y.id === id); if (x) Object.assign(x, { module_id: w.module_id, parent_id: w.parent_id, sort_order: w.sort_order });
        d.items.forEach((y) => { if (kids.includes(y.id)) y.module_id = w.module_id; });
      }, async (pm) => {
        const r = await pm.from('work_items').update({ module_id: w.module_id, parent_id: w.parent_id, sort_order: w.sort_order }).eq('id', id);
        if (r.error || !kids.length) return r;
        return pm.from('work_items').update({ module_id: w.module_id }).in('id', kids);
      }, 'No se pudo deshacer'));
    });
  };
  const dropProps = (key: string, target: () => { parent: string | null; before?: WorkItem }) => ({
    onDragOver: (e: React.DragEvent) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== key) setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain') || dragId; setDragId(null); if (id) moveTo(id, target()); },
  });
  const setModuleState = (v: string, closeItems: boolean) => {
    if (!m) return;
    const openIds = closeItems ? leaves.filter((w) => !isDone(w)).map((w) => w.id) : [];
    const doneState = L.statesOf('work_item').find((s) => s.group === 'completed')?.id;
    void mutate((d) => {
      const x = d.modules.find((y) => y.id === m.id); if (x) x.state_id = v;
      if (doneState) d.items.forEach((y) => { if (openIds.includes(y.id)) { y.state_id = doneState; y.progress = 100; } });
    }, async (pm) => {
      const r = await pm.from('modules').update({ state_id: v }).eq('id', m.id);
      if (r.error || !openIds.length || !doneState) return r;
      return pm.from('work_items').update({ state_id: doneState, progress: 100 }).in('id', openIds);
    }, 'No se pudo cambiar el estado de la etapa');
    if (openIds.length) toast(`${openIds.length} ítem${openIds.length === 1 ? '' : 's'} cerrado${openIds.length === 1 ? '' : 's'} con la etapa`);
  };

  return (
    <div>
      <div className={`pm-group ${over === 'head' ? 'is-drop' : ''}`} {...dropProps('head', () => ({ parent: null }))}>
        <button type="button" className={`pm-twisty ${open ? 'is-open' : ''}`} aria-expanded={open} aria-label={`${open ? 'Plegar' : 'Desplegar'} ${label}`} onClick={() => setOpen((o) => !o)}>
          <Icon d="M6 4l4 4-4 4" size={12} sw={1.8} />
        </button>
        <StateIcon group={g} size={14} label={GROUP_LABEL[g]} />
        <button type="button" onClick={() => setOpen((o) => !o)} style={{ border: 0, background: 'transparent', padding: 0, fontWeight: 600 }}>{label}</button>
        {m && (
          <select className="pm-select" aria-label={`Estado de ${label}`} value={m.state_id} style={{ color: 'var(--ink-3)' }}
            onChange={(e) => {
              const v = e.target.value;
              if (L.state.get(v)?.group === 'completed' && openCount > 0) setClosing(v); else setModuleState(v, false);
            }}>
            {L.statesOf('module').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{leaves.length ? `${openCount} abierto${openCount === 1 ? '' : 's'} de ${leaves.length}` : 'sin ítems'}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-3)' }}>{span}</span>
        <span style={{ position: 'relative' }}>
          <button type="button" className="pm-btn" style={{ height: 26 }} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
            <Icon d="M8 3.5v9M3.5 8h9" size={13} /> Agregar
          </button>
          {menu && (
            <div className="pm-menu" role="menu" onMouseLeave={() => setMenu(false)}>
              <button type="button" role="menuitem" onClick={() => startAdd(null, 'task')}>Ítem en {label}</button>
              <button type="button" role="menuitem" onClick={() => startAdd(null, 'epic')}>Capítulo en {label}</button>
            </div>
          )}
        </span>
        {m && (
          <span style={{ position: 'relative' }}>
            <button type="button" className="pm-icon-btn" aria-label={`Más acciones de ${label}`} title="Más acciones" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((x) => !x)}>
              <Icon size={15}><circle cx="3.5" cy="8" r="1" fill="currentColor" /><circle cx="8" cy="8" r="1" fill="currentColor" /><circle cx="12.5" cy="8" r="1" fill="currentColor" /></Icon>
            </button>
            {more && (
              <div className="pm-menu" role="menu" onMouseLeave={() => setMore(false)}>
                <button type="button" role="menuitem" onClick={() => { setMore(false); setFactor(true); }}>Factor de duración{m.duration_factor != null ? ` (×${Number(m.duration_factor)})` : ''}…</button>
                <button type="button" role="menuitem" style={{ color: 'var(--red)' }} onClick={() => { setMore(false); ops.deleteModule(m, items); }}>Eliminar etapa{items.length ? ` y sus ${items.length} ítems` : ''}</button>
              </div>
            )}
          </span>
        )}
      </div>
      {open && (
        <>
          {flat.map(({ w, depth, kids }) => {
            const done = isDone(w);
            const epic = w.class === 'epic';
            const v = epic ? null : variance(data, w, done);
            const who = (data.assignees.get(w.id) || []).map((pid) => L.person.get(pid)).filter(Boolean)[0];
            const helpers = (data.support.get(w.id) || []).map((pid) => L.person.get(pid)).filter((p): p is NonNullable<typeof p> => !!p);
            const t = itemTitle(w, label);
            const closed = closedEpics.has(w.id);
            return (
              <div key={w.id} data-id={w.id} className={`pm-row ${selected === w.id ? 'is-selected' : ''} ${picked.has(w.id) ? 'is-picked' : ''} ${epic ? 'is-epic' : ''} ${over === w.id ? (epic ? 'is-drop' : 'is-drop-line') : ''} ${dragId === w.id ? 'is-dragging' : ''}`} role="button" tabIndex={0}
                draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', w.id); e.dataTransfer.effectAllowed = 'move'; setDragId(w.id); }}
                onDragEnd={() => { setDragId(null); setOver(null); }}
                {...dropProps(w.id, () => (epic && dragId !== w.id ? { parent: w.id } : { parent: w.parent_id, before: w }))}
                title={epic ? 'Arrastra ítems aquí para incluirlos en el capítulo' : undefined}
                onClick={(e) => ops.click(e, w)} onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter') onSelect(w.id);
                  if (e.key === 'Tab') { e.preventDefault(); ops.indent(picked.has(w.id) ? [...picked] : [w.id], e.shiftKey ? -1 : 1); }
                  if (e.key === 'Escape') ops.clear();
                }} aria-pressed={selected === w.id} aria-selected={picked.has(w.id)}>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{project.identifier}-{w.sequence_id}</span>
                <StateIcon group={L.groupOf(w.state_id)} label={L.state.get(w.state_id)?.name} />
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: depth * 18, minWidth: 0 }}>
                  {(epic || kids > 0) ? (
                    <button type="button" className={`pm-twisty ${closed ? '' : 'is-open'}`} aria-expanded={!closed} aria-label={`${closed ? 'Desplegar' : 'Plegar'} ${epic ? 'capítulo' : 'subtareas'}`}
                      onClick={(e) => { e.stopPropagation(); setClosedEpics((s) => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; }); }}>
                      <Icon d="M6 4l4 4-4 4" size={11} sw={1.8} />
                    </button>
                  ) : <span style={{ width: 16, flex: 'none' }} />}
                  {w.class === 'milestone' && <span aria-hidden="true" style={{ color: 'var(--ink-3)' }}>◆</span>}
                  <span className="truncate" style={{ fontWeight: epic ? 600 : 400, color: done && !epic ? 'var(--ink-3)' : undefined }}>{t}</span>
                  {epic && <span style={{ fontSize: 11.5, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>· {kids} ítem{kids === 1 ? '' : 's'}</span>}
                  {!epic && kids > 0 && <span style={{ fontSize: 11.5, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>· {kids} subtarea{kids === 1 ? '' : 's'}</span>}
                </span>
                <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {epic ? (
                    <>
                      <button type="button" className="pm-icon-btn" style={{ width: 24, height: 24 }} aria-label="Agregar ítem al capítulo" title="Agregar ítem al capítulo"
                        onClick={(e) => { e.stopPropagation(); startAdd(w.id, 'task'); }}><Icon d="M8 3.5v9M3.5 8h9" size={13} /></button>
                      {repeatable && (
                        <button type="button" className="pm-icon-btn" style={{ width: 24, height: 24 }} aria-label="Repetir capítulo" title="Repetir capítulo (nueva iteración por reproceso)"
                          onClick={(e) => { e.stopPropagation(); void repeat(w); }}><Icon d="M3 8a5 5 0 0 1 8.5-3.5L13 6M13 2.5V6H9.5M13 8a5 5 0 0 1-8.5 3.5L3 10M3 13.5V10h3.5" size={13} /></button>
                      )}
                    </>
                  ) : (
                    <>
                      <VarianceTag v={v} done={done} hasPlan={!!data.deliverables.get(w.id)?.committed_due} />
                      <button type="button" className="pm-icon-btn pm-row-add" style={{ width: 24, height: 24 }} aria-label="Agregar subtarea" title="Agregar subtarea"
                        onClick={(e) => { e.stopPropagation(); setClosedEpics((x) => { const n = new Set(x); n.delete(w.id); return n; }); startAdd(w.id, 'task'); }}><Icon d="M8 3.5v9M3.5 8h9" size={13} /></button>
                    </>
                  )}
                </span>
                <span style={{ fontSize: 12, color: v?.kind === 'late' ? 'var(--red)' : 'var(--ink-2)', whiteSpace: 'nowrap' }}>{fmtDate(w.target_date)}</span>
                <span className="pm-avs" title={[who ? `Responsable: ${personName(who)}` : '', helpers.length ? `Apoyo: ${helpers.map(personName).join(', ')}` : ''].filter(Boolean).join(' · ')}>
                  {who ? <Avatar name={personName(who)} id={who.id} color={who.color} size={20} /> : null}
                  {helpers.slice(0, 2).map((h) => <Avatar key={h.id} name={personName(h)} id={h.id} color={h.color} size={20} />)}
                  {helpers.length > 2 && <span className="pm-avmore">+{helpers.length - 2}</span>}
                </span>
              </div>
            );
          })}
          {!flat.length && !adding && (
            <div style={{ padding: '10px 20px 10px 118px', color: 'var(--ink-3)', fontSize: 12.5, borderBottom: '1px solid var(--grid-line)' }}>
              {items.length ? 'Nada con este filtro.' : 'Sin ítems.'}{' '}
              <button type="button" className="pm-crumb" style={{ border: 0, background: 'transparent', textDecoration: 'underline' }} onClick={() => startAdd(null, 'task')}>Agregar ítem</button>
              {' · '}
              <button type="button" className="pm-crumb" style={{ border: 0, background: 'transparent', textDecoration: 'underline' }} onClick={() => startAdd(null, 'epic')}>Agregar capítulo</button>
            </div>
          )}
          {factor && m && <FactorModal m={m} project={project} pmc={pmc} L={L} onClose={() => setFactor(false)} />}
          {closing && m && (
            <Modal title={`Terminar «${label}»`} onClose={() => setClosing(null)}>
              <p style={{ margin: '0 0 14px', color: 'var(--ink-2)' }}>
                La etapa tiene {openCount} ítem{openCount === 1 ? '' : 's'} abierto{openCount === 1 ? '' : 's'}. Si la marcas como terminada sin cerrarlos, seguirán contando como vencidos o pendientes en los tableros.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="pm-btn" onClick={() => { setModuleState(closing, false); setClosing(null); }}>Solo la etapa</button>
                <button type="button" className="pm-btn primary" onClick={() => { setModuleState(closing, true); setClosing(null); }}>Cerrar también los {openCount} ítems</button>
              </div>
            </Modal>
          )}
          {adding && (
            <form onSubmit={add} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 20px 6px 108px', borderBottom: '1px solid var(--grid-line)' }}>
              <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
                {adding.kind === 'epic' ? 'Nuevo capítulo' : adding.parent ? `${items.find((x) => x.id === adding.parent)?.class === 'epic' ? 'Ítem' : 'Subtarea'} en «${items.find((x) => x.id === adding.parent)?.name ?? ''}»` : 'Nuevo ítem'}
              </span>
              <input className="pm-input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nombre y Enter (Esc para cerrar)"
                onKeyDown={(e) => { if (e.key === 'Escape') setAdding(null); }} onBlur={() => !title && setAdding(null)} aria-label="Nombre" />
            </form>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function ItemPanel({ w, project, modules, pmc, L, onClose }: { w: WorkItem; project: Project; modules: Module[]; pmc: Pm; L: Lk; onClose: () => void }) {
  const { data, mutate, toast } = pmc;
  if (!data) return null;
  const mod = modules.find((m) => m.id === w.module_id);
  const deliv = data.deliverables.get(w.id);
  const done = DONE.includes(L.groupOf(w.state_id));
  const v = variance(data, w, done);
  const assignee = (data.assignees.get(w.id) || [])[0] || '';
  const support = data.support.get(w.id) || [];
  const addSupport = (pid: string) => {
    if (!pid || support.includes(pid) || pid === assignee) return;
    void mutate((d) => { d.support.set(w.id, [...(d.support.get(w.id) || []), pid]); },
      (pm) => pm.from('work_item_assignees').insert({ work_item_id: w.id, person_id: pid, kind: 'support' }), 'No se pudo agregar el apoyo');
  };
  const removeSupport = (pid: string) =>
    void mutate((d) => { d.support.set(w.id, (d.support.get(w.id) || []).filter((x) => x !== pid)); },
      (pm) => pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('person_id', pid).eq('kind', 'support'), 'No se pudo quitar el apoyo');
  const upd = (patch: Partial<WorkItem>, label = 'No se pudo guardar') =>
    mutate((d) => { const x = d.items.find((y) => y.id === w.id); if (x) Object.assign(x, patch); },
      (pm) => pm.from('work_items').update(patch).eq('id', w.id), label);
  const updDeliv = (patch: Record<string, unknown>) =>
    mutate((d) => { const cur = d.deliverables.get(w.id); if (cur) d.deliverables.set(w.id, { ...cur, ...patch }); },
      (pm) => pm.from('deliverable_details').update(patch).eq('work_item_id', w.id), 'No se pudo guardar el entregable');
  const holidaysIn = (() => {
    if (!v) return [];
    const [a, b] = [v.planned, v.kind === 'real' ? w.actual_end! : todayIso()].sort();
    return [...data.holidays].filter((h) => h > a && h <= b).sort();
  })();
  const remove = () => {
    void upd({ deleted_at: new Date().toISOString() } as Partial<WorkItem>, 'No se pudo eliminar').then((ok) => {
      if (!ok) return;
      void pmc.reload();
      onClose();
      toast(`Ítem ${project.identifier}-${w.sequence_id} eliminado`, () => {
        void pmc.sb?.schema('pm').from('work_items').update({ deleted_at: null }).eq('id', w.id).then(() => pmc.reload());
      });
    });
  };

  return (
    <aside className="pm-panel" aria-label="Detalle del ítem" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{project.identifier}-{w.sequence_id} · {CLASS_LABEL[w.class] || w.class}</span>
        <button type="button" className="pm-icon-btn" style={{ marginLeft: 'auto' }} aria-label="Eliminar ítem" title="Eliminar ítem" onClick={remove}>
          <Icon d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
        </button>
        <button type="button" className="pm-icon-btn" aria-label="Cerrar detalle" onClick={onClose}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
      </div>
      <div>
        <input className="pm-ghost-input" aria-label="Nombre" defaultValue={w.name} style={{ fontSize: 16, fontWeight: 600 }}
          onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== w.name) void upd({ name }); }} />
        <textarea className="pm-ghost-input" aria-label="Descripción" defaultValue={w.description || ''} rows={4} placeholder="Agregar descripción…"
          style={{ marginTop: 4, resize: 'vertical', lineHeight: 1.5, color: 'var(--ink-2)' }}
          onBlur={(e) => { const description = e.target.value.trim() || null; if (description !== w.description) void upd({ description }); }} />
      </div>

      <dl className="pm-props">
        <dt>Tipo</dt>
        <dd>
          <select className="pm-select" aria-label="Tipo" value={data.itemTypes.find((t) => t.class === w.class)?.id || ''} onChange={(e) => {
            const t = data.itemTypes.find((x) => x.id === e.target.value); if (!t || !pmc.sb) return;
            if (w.class === 'deliverable' && t.class !== 'deliverable' && (deliv?.committed_due || deliv?.sheets_planned)) {
              if (!window.confirm('Al dejar de ser Entregable se pierden la fecha planillada y el conteo de planos. ¿Continuar?')) return;
            }
            void pmc.sb.schema('pm').rpc('set_item_type', { p_item: w.id, p_type: t.id }).then(({ error }) => {
              if (error) toast(`No se pudo cambiar el tipo: ${error.message}`); else { toast(`Ahora es ${t.name}`); void pmc.reload(); }
            });
          }}>
            {data.itemTypes.filter((t) => t.class !== 'epic' || w.class === 'epic').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </dd>
        <dt>Estado</dt>
        <dd style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <StateIcon group={L.groupOf(w.state_id)} />
          <select className="pm-select" aria-label="Estado" value={w.state_id} onChange={(e) => {
            const st = L.state.get(e.target.value);
            void upd({ state_id: e.target.value, ...(st?.group === 'completed' ? { progress: 100 } : {}) });
          }}>
            {L.statesOf('work_item').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </dd>
        <dt>Prioridad</dt>
        <dd style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <PriorityIcon p={w.priority} />
          <select className="pm-select" aria-label="Prioridad" value={w.priority} onChange={(e) => void upd({ priority: e.target.value as Priority })}>
            {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
        </dd>
        <dt>Responsable</dt>
        <dd>
          <select className="pm-select" aria-label="Responsable" value={assignee} onChange={(e) => {
            const pid = e.target.value;
            void mutate((d) => { d.assignees.set(w.id, pid ? [pid] : []); if (pid) d.support.set(w.id, (d.support.get(w.id) || []).filter((x) => x !== pid)); },
              async (pm) => {
                const del = await pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('kind', 'owner');
                if (del.error || !pid) return del;
                if (support.includes(pid)) {
                  const ds = await pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('person_id', pid);
                  if (ds.error) return ds;
                }
                return pm.from('work_item_assignees').insert({ work_item_id: w.id, person_id: pid, kind: 'owner' });
              }, 'No se pudo cambiar el responsable');
          }}>
            <option value="">Sin asignar</option>
            {data.people.map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
        </dd>
        <dt>Apoyo</dt>
        <dd style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', padding: '3px 0' }}>
          {support.map((pid) => { const p = L.person.get(pid); return (
            <span key={pid} className="pm-person-chip">
              <Avatar name={personName(p)} id={pid} color={p?.color} size={16} />{personName(p)}
              <button type="button" aria-label={`Quitar a ${personName(p)} del apoyo`} onClick={() => removeSupport(pid)}>×</button>
            </span>
          ); })}
          <select className="pm-select" aria-label="Agregar apoyo" value="" onChange={(e) => addSupport(e.target.value)} style={{ color: 'var(--ink-3)' }}>
            <option value="">{support.length ? '+ Agregar' : 'Agregar persona de apoyo'}</option>
            {data.people.filter((p) => p.id !== assignee && !support.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
        </dd>
        <dt>Etapa</dt>
        <dd>
          <select className="pm-select" aria-label="Etapa" value={w.module_id || ''} onChange={(e) => void upd({ module_id: e.target.value || null })}>
            <option value="">Sin etapa</option>
            {modules.map((m) => <option key={m.id} value={m.id}>{L.moduleName(m)}</option>)}
          </select>
        </dd>
      </dl>

      <div className="pm-card">
        <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginBottom: 8 }}>Fechas</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', rowGap: 6, alignItems: 'center' }}>
          {deliv && (<>
            <label htmlFor="d-plan">Planillada (línea base)</label>
            <input id="d-plan" type="date" className="pm-input" defaultValue={deliv.committed_due || ''}
              onBlur={(e) => { const v2 = e.target.value || null; if (v2 !== deliv.committed_due) void updDeliv({ committed_due: v2 }); }} />
          </>)}
          <label htmlFor="d-start">Inicio</label>
          <input id="d-start" type="date" className="pm-input" defaultValue={w.start_date || ''}
            onBlur={(e) => { const v2 = e.target.value || null; if (v2 !== w.start_date) void upd({ start_date: v2 }); }} />
          <label htmlFor="d-target">Vigente</label>
          <input id="d-target" type="date" className="pm-input" defaultValue={w.target_date || ''}
            onBlur={(e) => { const v2 = e.target.value || null; if (v2 !== w.target_date) void upd({ target_date: v2 }); }} />
          <label htmlFor="d-real">Entrega real</label>
          <input id="d-real" type="date" className="pm-input" defaultValue={w.actual_end || ''}
            onBlur={(e) => { const v2 = e.target.value || null; if (v2 !== w.actual_end) void upd({ actual_end: v2 }); }} />
        </div>
        {v && (
          <>
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--grid-line)', display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-3)' }}>{v.kind === 'late' ? 'Atraso a hoy' : 'Variación'}</span>
              <b style={{ color: v.days > 0 ? (v.kind === 'late' ? 'var(--red)' : 'var(--orange)') : 'var(--green)' }}>
                {v.days > 0 ? '+' : ''}{v.days} días hábiles
              </b>
            </div>
            {holidaysIn.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>No cuenta{holidaysIn.length > 1 ? 'n' : ''} {holidaysIn.map((h) => fmtDate(h)).join(', ')} (festivo).</div>}
          </>
        )}
        {done && !w.actual_end && <div style={{ fontSize: 11.5, color: 'var(--orange)', marginTop: 8 }}>Terminado sin fecha real de entrega.</div>}
      </div>

      {deliv && (
        <div className="pm-card">
          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginBottom: 8 }}>Planos</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {([['sheets_planned', 'Planeados'], ['sheets_delivered', 'Entregados'], ['sheets_changed', 'Con cambios']] as const).map(([k, label]) => (
              <Field key={k} label={label}>
                <input type="number" min={0} className="pm-input" defaultValue={deliv[k] ?? ''}
                  onBlur={(e) => { const n = e.target.value === '' ? null : Number(e.target.value); if (n !== deliv[k]) void updDeliv({ [k]: n }); }} />
              </Field>
            ))}
          </div>
        </div>
      )}
      {mod && <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Etapa {L.moduleName(mod)} · {L.state.get(mod.state_id)?.name}</div>}
    </aside>
  );
}

// ---------------------------------------------------------------------------
function Details({ project, pmc, L }: { project: Project; pmc: Pm; L: Lk }) {
  const { data, mutate, toast } = pmc;
  const router = useRouter();
  if (!data) return null;
  const upd = (patch: Partial<Project>) =>
    mutate((d) => { const x = d.projects.find((y) => y.id === project.id); if (x) Object.assign(x, patch); },
      (pm) => pm.from('projects').update(patch).eq('id', project.id), 'No se pudo guardar el proyecto');
  const sel = (label: string, value: string | null, options: { id: string; name: string }[], key: keyof Project) => (
    <Field label={label}>
      <select className="pm-input" value={value || ''} onChange={(e) => void upd({ [key]: e.target.value || null } as Partial<Project>)}>
        <option value="">—</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Field>
  );
  const lk = (kind: string) => data.lookups.filter((l) => l.kind === kind).map((l) => ({ id: l.id, name: l.name }));
  const archive = () => {
    void upd({ deleted_at: new Date().toISOString() } as Partial<Project>).then((ok) => {
      if (!ok) return;
      toast(`Proyecto «${project.name}» eliminado`, () => {
        void pmc.sb?.schema('pm').from('projects').update({ deleted_at: null }).eq('id', project.id).then(() => pmc.reload());
      });
      void pmc.reload();
      router.push('/proyectos');
    });
  };
  return (
    <div className="pm-page">
      <div style={{ maxWidth: 760, padding: '20px', display: 'grid', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <Field label="Nombre"><input className="pm-input" defaultValue={project.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== project.name) void upd({ name: v }); }} /></Field>
          <Field label="Prefijo de códigos (TFE2 → TFE2-14)"><input id="p-ident" className="pm-input mono" defaultValue={project.identifier} maxLength={10}
            onBlur={(e) => {
              const v = e.target.value.trim().toUpperCase();
              if (!v || v === project.identifier) return;
              if (!/^[A-Z][A-Z0-9]{1,9}$/.test(v)) { toast('El prefijo debe empezar con letra y tener de 2 a 10 letras o números, sin espacios.'); e.target.value = project.identifier; return; }
              if (data.projects.some((p) => p.id !== project.id && p.identifier === v)) { toast(`El prefijo ${v} ya lo usa otro proyecto.`); e.target.value = project.identifier; return; }
              void upd({ identifier: v }).then((ok) => { if (ok) toast(`Los códigos de este proyecto ahora empiezan por ${v}-. El número de cada ítem no cambia.`); });
            }} /></Field>
          <Field label="Código"><input className="pm-input" defaultValue={project.code || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.code) void upd({ code: v }); }} /></Field>
          {sel('Estado', project.state_id, L.statesOf('project').map((s) => ({ id: s.id, name: s.name })), 'state_id')}
          <Field label="Prioridad">
            <select className="pm-input" value={project.priority} onChange={(e) => void upd({ priority: e.target.value as Priority })}>
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </Field>
          {sel('Líder', project.lead_id, data.people.map((p) => ({ id: p.id, name: personName(p) })), 'lead_id')}
          {sel('Macroproyecto', project.macroproject_id, data.macroprojects, 'macroproject_id')}
          {sel('Tipo de proyecto', project.project_type_id, lk('project_type'), 'project_type_id')}
          {sel('Segmento', project.segment_id, lk('segment'), 'segment_id')}
          <Field label="Complejidad">
            <select className="pm-input" value={project.complexity_level ?? ''} onChange={(e) => void upd({ complexity_level: e.target.value ? Number(e.target.value) : null })}>
              <option value="">—</option>
              {data.complexity.map((c) => <option key={c.level} value={c.level}>{c.level} · {c.name}{c.description ? ` (${c.description})` : ''}</option>)}
            </select>
          </Field>
          <Field label="Inicio"><input type="date" className="pm-input" defaultValue={project.start_date || ''} onBlur={(e) => { const v = e.target.value || null; if (v !== project.start_date) void upd({ start_date: v }); }} /></Field>
          <Field label="Fecha objetivo"><input type="date" className="pm-input" defaultValue={project.target_date || ''} onBlur={(e) => { const v = e.target.value || null; if (v !== project.target_date) void upd({ target_date: v }); }} /></Field>
        </div>
        <Field label="Nota de complejidad"><input className="pm-input" defaultValue={project.complexity_note || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.complexity_note) void upd({ complexity_note: v }); }} /></Field>
        <Field label="Descripción"><textarea className="pm-input" rows={4} defaultValue={project.description || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.description) void upd({ description: v }); }} /></Field>
        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>La complejidad y el segmento ajustan la duración estándar de las tareas al aplicar plantillas de etapa.</div>
        <RenumberCard project={project} pmc={pmc} />
        <div><button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={archive}>Eliminar proyecto</button></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function NewModule({ project, modules, pmc, L, onClose }: { project: Project; modules: Module[]; pmc: Pm; L: Lk; onClose: () => void }) {
  const { data, sb, reload } = pmc;
  const router = useRouter();
  const [type, setType] = useState(data?.moduleTypes[0]?.id || '');
  const [template, setTemplate] = useState('');
  const [start, setStart] = useState(todayIso());
  const [factor, setFactor] = useState('');
  const [projFactor, setProjFactor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!sb || !type) return;
    void sb.schema('pm').rpc('duration_factor', { p_project: project.id, p_module_type: type }).then(({ data: f }) => setProjFactor(f == null ? 1 : Number(f)));
  }, [sb, type, project.id]);
  const [err, setErr] = useState<string | null>(null);
  if (!data || !sb) return null;
  const templates = data.templates.filter((t) => t.module_type_id === type && t.version_id);
  const mt = L.mtype.get(type);
  const existing = modules.filter((m) => m.module_type_id === type);
  const blocked = existing.length > 0 && !mt?.is_repeatable;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const pm = sb.schema('pm');
    let moduleId: string | null = null;
    if (template) {
      const t = templates.find((x) => x.id === template)!;
      const { data: mid, error } = await pm.rpc('instantiate_template', { p_project: project.id, p_version: t.version_id, p_start: start });
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = mid as string;
      const f = factor.trim() ? Number(factor.replace(',', '.')) : null;
      if (f && f !== projFactor) {
        const { error: e2 } = await pm.rpc('apply_module_factor', { p_module: moduleId, p_factor: f });
        if (e2) setErr(`La etapa se creó, pero no se pudo aplicar el factor: ${e2.message}`);
      }
    } else {
      const iteration = Math.max(0, ...existing.map((m) => m.iteration)) + 1;
      const { data: ins, error } = await pm.from('modules').insert({ project_id: project.id, module_type_id: type, iteration, start_date: start }).select('id').single();
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = ins.id;
    }
    await reload();
    setBusy(false);
    onClose();
    if (moduleId) router.push(`/proyectos/${project.id}?etapa=${moduleId}`);
  };
  return (
    <Modal title="Nueva etapa" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Tipo de etapa">
          <select className="pm-input" value={type} onChange={(e) => { setType(e.target.value); setTemplate(''); }}>
            {data.moduleTypes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        {existing.length > 0 && (
          <div style={{ fontSize: 12.5, color: blocked ? 'var(--red)' : 'var(--ink-3)' }}>
            {blocked ? 'Este proyecto ya tiene esta etapa y el tipo no se repite.' : `Se creará la iteración ${Math.max(...existing.map((m) => m.iteration)) + 1} (repetición).`}
          </div>
        )}
        <Field label="Plantilla">
          <select className="pm-input" value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value="">Etapa vacía</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Fecha de inicio"><input type="date" className="pm-input" value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        {template && (
          <>
            <Field label={`Factor de duración (el del proyecto es ×${projFactor ?? '…'})`}>
              <input className="pm-input" type="number" step="0.05" min="0.1" max="5" value={factor} onChange={(e) => setFactor(e.target.value)} placeholder={`Usar ×${projFactor ?? 1} del proyecto`} />
            </Field>
            <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cada tarea dura su duración estándar × el factor (redondeado hacia arriba, en días hábiles) y se programa con sus predecesoras desde la fecha de inicio. Puedes cambiar el factor después desde el menú ⋯ de la etapa.</div>
          </>
        )}
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || blocked}>{busy ? 'Creando…' : 'Crear etapa'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Selección múltiple y operaciones sobre varias filas
// ---------------------------------------------------------------------------
type Ops = ReturnType<typeof makeOps>;
function makeOps({ pmc, L, project, items, modules, picked, setPicked, anchor, onSelect }: {
  pmc: Pm; L: Lk; project: Project; items: WorkItem[]; modules: Module[];
  picked: Set<string>; setPicked: (s: Set<string>) => void; anchor: React.MutableRefObject<string | null>; onSelect: (id: string | null) => void;
}) {
  const { mutate, toast, reload, sb } = pmc;
  const byId = new Map(items.map((w) => [w.id, w]));
  const descendants = (id: string): string[] => items.filter((x) => x.parent_id === id).flatMap((x) => [x.id, ...descendants(x.id)]);
  const ancestors = (w: WorkItem) => { const out: string[] = []; let p = w.parent_id ? byId.get(w.parent_id) : undefined; while (p) { out.push(p.id); p = p.parent_id ? byId.get(p.parent_id) : undefined; } return out; };
  const siblings = (w: WorkItem) => items.filter((x) => x.module_id === w.module_id && x.parent_id === w.parent_id).sort((a, b) => a.sort_order - b.sort_order || a.sequence_id - b.sequence_id);
  const code = (w: WorkItem) => `${project.identifier}-${w.sequence_id}`;
  type Patch = { id: string; module_id?: string | null; parent_id?: string | null; sort_order?: number };
  // Aplica parches (y su inverso para deshacer) en una sola escritura optimista
  const apply = async (patches: Patch[], label: string, msg: string) => {
    if (!patches.length) return;
    const before: Patch[] = patches.map((p) => { const w = byId.get(p.id)!; return { id: p.id, module_id: w.module_id, parent_id: w.parent_id, sort_order: w.sort_order }; });
    const run = (ps: Patch[]) => mutate((d) => { ps.forEach((p) => { const x = d.items.find((y) => y.id === p.id); if (x) Object.assign(x, p); }); },
      async (pm) => {
        const res = await Promise.all(ps.map(({ id, ...rest }) => pm.from('work_items').update(rest).eq('id', id)));
        return { error: res.find((r) => r.error)?.error ?? null };
      }, label);
    if (await run(patches)) toast(msg, () => void run(before));
  };
  return {
    click(e: React.MouseEvent, w: WorkItem) {
      if (e.shiftKey && anchor.current) {
        const rows = [...document.querySelectorAll<HTMLElement>('.pm-row[data-id]')].map((el) => el.dataset.id!);
        const a = rows.indexOf(anchor.current), b = rows.indexOf(w.id);
        if (a >= 0 && b >= 0) { setPicked(new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1))); e.preventDefault(); return; }
      }
      if (e.metaKey || e.ctrlKey) {
        const n = new Set(picked);
        if (n.size === 0 && anchor.current && anchor.current !== w.id) n.add(anchor.current);
        if (n.has(w.id)) n.delete(w.id); else n.add(w.id);
        anchor.current = w.id; setPicked(n); return;
      }
      anchor.current = w.id; setPicked(new Set()); onSelect(w.id);
    },
    clear() { setPicked(new Set()); },
    // Tab: la fila pasa a ser hija de la fila anterior de su mismo nivel. Shift+Tab: sube un nivel.
    indent(ids: string[], dir: 1 | -1) {
      const ws = ids.map((id) => byId.get(id)).filter((w): w is WorkItem => !!w)
        .filter((w) => !ancestors(w).some((a) => ids.includes(a))); // si el padre también va, viaja con él
      if (!ws.length) return;
      if (dir === 1) {
        const first = siblings(ws[0]);
        const sameLevel = ws.filter((w) => w.parent_id === ws[0].parent_id && w.module_id === ws[0].module_id);
        const idx = Math.min(...sameLevel.map((w) => first.findIndex((x) => x.id === w.id)));
        const prev = first.slice(0, idx).reverse().find((x) => !ids.includes(x.id));
        if (!prev) { toast('No hay una fila arriba en el mismo nivel para meterla dentro.'); return; }
        if (sameLevel.some((w) => w.class === 'epic') && prev.class !== 'epic') { toast('Un capítulo solo puede ir dentro de otro capítulo.'); return; }
        const base = Math.max(0, ...items.filter((x) => x.parent_id === prev.id).map((x) => x.sort_order));
        void apply(sameLevel.map((w, i) => ({ id: w.id, parent_id: prev.id, sort_order: base + i + 1 })), 'No se pudo cambiar el nivel',
          `${sameLevel.length === 1 ? code(sameLevel[0]) : `${sameLevel.length} ítems`} dentro de «${itemTitle(prev)}»`);
      } else {
        const movable = ws.filter((w) => w.parent_id);
        if (!movable.length) { toast('Ya está en el primer nivel de la etapa.'); return; }
        void apply(movable.map((w, i) => { const parent = byId.get(w.parent_id!)!; return { id: w.id, parent_id: parent.parent_id, sort_order: parent.sort_order + 0.01 * (i + 1) }; }),
          'No se pudo cambiar el nivel', `${movable.length === 1 ? code(movable[0]) : `${movable.length} ítems`} subió un nivel`);
      }
    },
    moveMany(ids: string[], moduleId: string | null, parentId: string | null) {
      const ws = ids.map((id) => byId.get(id)).filter((w): w is WorkItem => !!w)
        .filter((w) => !ancestors(w).some((a) => ids.includes(a)) && w.id !== parentId);
      if (parentId && ws.some((w) => descendants(w.id).includes(parentId))) { toast('No se puede mover un ítem dentro de sus propias subtareas.'); return; }
      const base = Math.max(0, ...items.filter((x) => x.parent_id === parentId && x.module_id === moduleId).map((x) => x.sort_order));
      const patches: Patch[] = [];
      ws.forEach((w, i) => {
        patches.push({ id: w.id, module_id: moduleId, parent_id: parentId, sort_order: base + i + 1 });
        if (w.module_id !== moduleId) descendants(w.id).forEach((k) => patches.push({ id: k, module_id: moduleId }));
      });
      const dest = parentId ? itemTitle(byId.get(parentId)!) : moduleId ? L.moduleName(modules.find((m) => m.id === moduleId)!) : 'Sin etapa';
      void apply(patches, 'No se pudieron mover los ítems', `${ws.length} ítem${ws.length === 1 ? '' : 's'} movido${ws.length === 1 ? '' : 's'} a «${dest}»`);
      setPicked(new Set());
    },
    setMany(ids: string[], patch: Partial<WorkItem>, msg: string) {
      const before = ids.map((id) => ({ id, state_id: byId.get(id)?.state_id }));
      void mutate((d) => { d.items.forEach((x) => { if (ids.includes(x.id)) Object.assign(x, patch); }); },
        (pm) => pm.from('work_items').update(patch).in('id', ids), 'No se pudieron actualizar los ítems').then((ok) => {
        if (ok) toast(msg, patch.state_id ? () => void Promise.all(before.map((b) => mutate((d) => { const x = d.items.find((y) => y.id === b.id); if (x && b.state_id) x.state_id = b.state_id; }, (pm) => pm.from('work_items').update({ state_id: b.state_id }).eq('id', b.id), 'No se pudo deshacer'))) : undefined);
      });
    },
    deleteMany(ids: string[]) {
      const all = [...new Set(ids.flatMap((id) => [id, ...descendants(id)]))];
      const stamp = new Date().toISOString();
      void mutate((d) => { d.items = d.items.filter((x) => !all.includes(x.id)); },
        (pm) => pm.from('work_items').update({ deleted_at: stamp }).in('id', all), 'No se pudieron eliminar').then((ok) => {
        if (!ok) return;
        setPicked(new Set()); onSelect(null);
        toast(`${all.length} ítem${all.length === 1 ? '' : 's'} eliminado${all.length === 1 ? '' : 's'}`, () => {
          void sb?.schema('pm').from('work_items').update({ deleted_at: null }).in('id', all).then(() => reload());
        });
      });
    },
    deleteModule(m: Module, its: WorkItem[]) {
      const ids = its.map((w) => w.id);
      const stamp = new Date().toISOString();
      void mutate((d) => { d.modules = d.modules.filter((x) => x.id !== m.id); d.items = d.items.filter((x) => !ids.includes(x.id)); },
        async (pm) => {
          if (ids.length) { const r = await pm.from('work_items').update({ deleted_at: stamp }).in('id', ids); if (r.error) return r; }
          return pm.from('modules').update({ deleted_at: stamp }).eq('id', m.id);
        }, 'No se pudo eliminar la etapa').then((ok) => {
        if (!ok) return;
        toast(`Etapa «${L.moduleName(m)}» eliminada${ids.length ? ` con ${ids.length} ítems` : ''}`, () => {
          void (async () => {
            const pm = sb?.schema('pm'); if (!pm) return;
            await pm.from('modules').update({ deleted_at: null }).eq('id', m.id);
            if (ids.length) await pm.from('work_items').update({ deleted_at: null }).in('id', ids);
            await reload();
          })();
        });
      });
    },
  };
}

function BulkBar({ ops, picked, modules, items, L, pmc }: { ops: Ops; picked: Set<string>; modules: Module[]; items: WorkItem[]; L: Lk; pmc: Pm }) {
  const ids = [...picked];
  const targets: { v: string; l: string }[] = [];
  modules.forEach((m) => {
    targets.push({ v: `${m.id}|`, l: `${L.moduleName(m)} — sin capítulo` });
    items.filter((w) => w.module_id === m.id && w.class === 'epic' && !picked.has(w.id))
      .sort((a, b) => a.sort_order - b.sort_order).forEach((e) => targets.push({ v: `${m.id}|${e.id}`, l: `${L.moduleName(m)} › ${itemTitle(e)}` }));
  });
  return (
    <div className="pm-bulk" role="toolbar" aria-label="Acciones sobre la selección">
      <b>{ids.length} seleccionado{ids.length === 1 ? '' : 's'}</b>
      <select className="pm-input" value="" aria-label="Mover a" onChange={(e) => { const [mid, pid] = e.target.value.split('|'); if (mid) ops.moveMany(ids, mid || null, pid || null); }}>
        <option value="">Mover a etapa o capítulo…</option>
        {targets.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
      </select>
      <select className="pm-input" value="" aria-label="Cambiar estado" onChange={(e) => { const st = L.state.get(e.target.value); if (st) ops.setMany(ids, { state_id: st.id, ...(st.group === 'completed' ? { progress: 100 } : {}) }, `Estado cambiado a «${st.name}»`); }}>
        <option value="">Cambiar estado…</option>
        {L.statesOf('work_item').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <button type="button" className="pm-btn" onClick={() => ops.indent(ids, -1)} title="Shift+Tab">← Subir nivel</button>
      <button type="button" className="pm-btn" onClick={() => ops.indent(ids, 1)} title="Tab">Bajar nivel →</button>
      <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={() => ops.deleteMany(ids)}>Eliminar</button>
      <button type="button" className="pm-btn" onClick={() => ops.clear()} style={{ marginLeft: 'auto' }}>Cancelar (Esc)</button>
      <span className="pm-help" style={{ width: '100%' }}>Shift+clic selecciona un rango; Ctrl/Cmd+clic agrega o quita filas. Con una fila enfocada, Tab la mete dentro de la anterior y Shift+Tab la sube un nivel.</span>
      {void pmc}
    </div>
  );
}

function FactorModal({ m, project, pmc, L, onClose }: { m: Module; project: Project; pmc: Pm; L: Lk; onClose: () => void }) {
  const { sb, toast, reload, data } = pmc;
  const [projFactor, setProjFactor] = useState<number | null>(null);
  const [custom, setCustom] = useState(m.duration_factor != null);
  const [val, setVal] = useState(m.duration_factor != null ? String(Number(m.duration_factor)) : '1');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void sb?.schema('pm').rpc('duration_factor', { p_project: project.id, p_module_type: m.module_type_id }).then(({ data: f }) => setProjFactor(f == null ? 1 : Number(f)));
  }, [sb, project.id, m.module_type_id]);
  const cx = data?.complexity.find((c) => c.level === project.complexity_level);
  const seg = data?.lookups.find((l) => l.id === project.segment_id);
  const save = async () => {
    if (!sb) return;
    const f = custom ? Number(val.replace(',', '.')) : null;
    if (custom && (!f || f < 0.1 || f > 5)) { toast('El factor debe estar entre 0,1 y 5.'); return; }
    setBusy(true);
    const { data: n, error } = await sb.schema('pm').rpc('apply_module_factor', { p_module: m.id, p_factor: f });
    setBusy(false);
    if (error) { toast(`No se pudo aplicar el factor: ${error.message}`); return; }
    toast(`Factor ×${f ?? projFactor} aplicado a ${n} tarea${n === 1 ? '' : 's'}; la etapa se reprogramó.`);
    await reload(); onClose();
  };
  return (
    <Modal title={`Factor de duración · ${L.moduleName(m)}`} onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="pm-help">Cada tarea creada desde plantilla guarda su duración estándar ideal. Su duración real = estándar × factor, redondeada hacia arriba en días hábiles; luego la etapa se reprograma con las predecesoras. Las tareas ya entregadas y las creadas a mano (sin duración estándar) no cambian.</p>
        <label className="pm-check"><input type="radio" checked={!custom} onChange={() => setCustom(false)} />
          Usar el del proyecto: <b>×{projFactor ?? '…'}</b>
          <span style={{ color: 'var(--ink-3)' }}>({cx ? `complejidad ${cx.level} · ${cx.name}` : 'sin complejidad'}, {seg ? seg.name : 'sin segmento'})</span>
        </label>
        <label className="pm-check"><input type="radio" checked={custom} onChange={() => setCustom(true)} />Personalizado para esta etapa
          <input className="pm-input" style={{ width: 90 }} type="number" step="0.05" min="0.1" max="5" value={val} disabled={!custom} onChange={(e) => setVal(e.target.value)} aria-label="Factor personalizado" />
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pm-btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Aplicando…' : 'Aplicar y reprogramar'}</button>
        </div>
      </div>
    </Modal>
  );
}

function RenumberCard({ project, pmc }: { project: Project; pmc: Pm }) {
  const { data, sb, toast, reload } = pmc;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const live = data.items.filter((w) => w.project_id === project.id);
  const max = Math.max(0, ...live.map((w) => w.sequence_id));
  const run = async () => {
    if (!sb) return;
    setBusy(true);
    const { data: n, error } = await sb.schema('pm').rpc('renumber_project', { p_project: project.id });
    setBusy(false); setConfirm(false);
    if (error) { toast(`No se pudo renumerar: ${error.message}`); return; }
    toast(`Códigos renumerados: ${project.identifier}-1 a ${project.identifier}-${n}`);
    await reload();
  };
  return (
    <div className="pm-card" style={{ display: 'grid', gap: 8 }}>
      <b style={{ fontSize: 13 }}>Códigos de los ítems</b>
      <span className="pm-help">
        Hay {live.length} ítems y el código más alto es {project.identifier}-{max}. Los números no se reutilizan: los saltos vienen de ítems y etapas eliminados.
        Renumerar los deja de {project.identifier}-1 a {project.identifier}-{live.length} en el orden de la lista. Hazlo solo antes de que los códigos se usen en correos, planos o actas: después rompería esas referencias.
      </span>
      <div><button type="button" className="pm-btn" disabled={live.length === max} onClick={() => setConfirm(true)}>Renumerar códigos…</button></div>
      {confirm && (
        <Modal title="Renumerar códigos" onClose={() => setConfirm(false)}>
          <p style={{ margin: '0 0 14px', color: 'var(--ink-2)' }}>Todos los ítems de {project.name} cambiarán de código. Esta acción no se puede deshacer desde la app.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="pm-btn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="pm-btn primary" disabled={busy} onClick={() => void run()}>{busy ? 'Renumerando…' : 'Renumerar'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
