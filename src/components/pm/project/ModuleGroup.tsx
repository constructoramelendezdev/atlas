'use client';

import { useEffect, useState } from 'react';
import { DONE, fmtDate, itemTitle, personName, todayIso, type Module, type Project, type StateGroup, type WorkItem } from '@/lib/pm/data';
import { Avatar, GROUP_LABEL, Icon, Modal, StateIcon } from '@/components/pm/ui';
import { VarianceTag, variance, type ItemFilter, type Lk, type Pm } from './shared';
import { FactorModal } from './NewModule';
import type { Ops } from './ItemOps';
import { Select } from '../Select';
import { canPublish, isChange, isPending } from './Releases';
import { RepeatChapterModal, StateReasonModal, revisionLabel, reworkSummary, stateChangeNeedsReason, type PendingState } from './Rework';

// ---------------------------------------------------------------------------
export function ModuleGroup({ m, project, items, filter, selected, onSelect, pmc, L, defaultOpen, dragId, setDragId, allItems, ops, picked, onPublish }: {
  m: Module | null; project: Project; items: WorkItem[]; filter: ItemFilter; selected: string | null;
  onSelect: (id: string) => void; pmc: Pm; L: Lk; defaultOpen: boolean;
  dragId: string | null; setDragId: (id: string | null) => void; allItems: WorkItem[]; ops: Ops; picked: Set<string>;
  onPublish?: (moduleId: string | null) => void;
}) {
  const { data, mutate, reload, toast } = pmc;
  const [open, setOpen] = useState(defaultOpen);
  const [closedEpics, setClosedEpics] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<{ parent: string | null; kind: 'task' | 'epic' } | null>(null);
  const [title, setTitle] = useState('');
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [factor, setFactor] = useState(false);
  const [more, setMore] = useState(false);
  const [repeating, setRepeating] = useState<WorkItem | null>(null);
  const [pendingState, setPendingState] = useState<PendingState | null>(null);
  useEffect(() => { if (defaultOpen) setOpen(true); }, [defaultOpen]);
  if (!data) return null;
  const label = m ? L.moduleName(m) : 'Sin etapa';
  const typeName = (id: string) => data.itemTypes.find((t) => t.id === id)?.name;
  const g: StateGroup = m ? L.groupOf(m.state_id) : 'unstarted';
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
  const pending = leaves.filter(isPending).length;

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
    const dest = target.parent ? allItems.find((x) => x.id === target.parent)?.name : label;
    void ops.patch([{ id, ...patch }, ...kids.map((k) => ({ id: k, module_id: patch.module_id }))], 'No se pudo mover el ítem',
      `${project.identifier}-${w.sequence_id} movido a «${dest}»`);
  };
  const dropProps = (key: string, target: () => { parent: string | null; before?: WorkItem }) => ({
    onDragOver: (e: React.DragEvent) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== key) setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain') || dragId; setDragId(null); if (id) moveTo(id, target()); },
  });
  const setModuleState = (v: string, closeItems: boolean) => {
    if (!m) return;
    // Pausar, cancelar o reactivar la etapa pide motivo (queda en su historial de estados).
    if (stateChangeNeedsReason(L, 'module', m.state_id, v)) {
      setPendingState({ entity: 'module', id: m.id, name: label, from: m.state_id, to: v, expected: m.updated_at });
      return;
    }
    const openIds = closeItems ? leaves.filter((w) => !isDone(w)).map((w) => w.id) : [];
    const doneState = L.statesOf('work_item').find((s) => s.group === 'completed')?.id;
    void pmc.saveRow('modules', m.id, { state_id: v }, 'No se pudo cambiar el estado de la etapa').then((ok) => {
      if (ok && openIds.length && doneState) ops.setMany(openIds, { state_id: doneState, progress: 100 }, `${openIds.length} ítem${openIds.length === 1 ? '' : 's'} cerrado${openIds.length === 1 ? '' : 's'} con la etapa`);
    });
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
          <Select variant="inline" size="sm" ariaLabel={`Estado de ${label}`} value={m.state_id}
            onChange={(v) => { if (L.state.get(v)?.group === 'completed' && openCount > 0) setClosing(v); else setModuleState(v, false); }}
            options={L.statesOf('module').map((s) => ({ value: s.id, label: s.name }))} />
        )}
        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{leaves.length ? `${openCount} abierto${openCount === 1 ? '' : 's'} de ${leaves.length}` : 'sin ítems'}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-3)' }}>{span}</span>
        {pending > 0 && onPublish && canPublish(data, project) && (
          <button type="button" className="pm-btn" style={{ height: 26 }} onClick={() => onPublish(m?.id ?? null)} title="Publicar los fines de esta etapa que cambiaron o nunca se publicaron">
            <Icon d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" size={13} /> Publicar <span className="pm-count">{pending}</span>
          </button>
        )}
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
      {repeating && <RepeatChapterModal epic={repeating} pmc={pmc} L={L} onClose={() => setRepeating(null)} />}
      {pendingState && <StateReasonModal p={pendingState} pmc={pmc} L={L} onClose={() => setPendingState(null)} />}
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
                title={epic ? 'Arrastra ítems aquí para incluirlos en el capítulo' : undefined} aria-keyshortcuts="Space Alt+ArrowUp Alt+ArrowDown Tab Shift+Tab" aria-description="Espacio: seleccionar. Flechas: recorrer filas. Alt y flechas: reordenar. Tab o Mayús+Tab: cambiar de nivel."
                onClick={(e) => ops.click(e, w)} onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  const rows = () => [...document.querySelectorAll<HTMLElement>('.pm-row[data-id]')];
                  if (e.key === 'Enter') onSelect(w.id);
                  if (e.key === ' ') { e.preventDefault(); ops.toggle(w); }
                  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey) {
                    e.preventDefault(); const r = rows(); const i = r.indexOf(e.currentTarget as HTMLElement); r[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
                  }
                  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.altKey) {
                    e.preventDefault(); const id = w.id;
                    void ops.reorder(w, e.key === 'ArrowDown' ? 1 : -1).then(() => window.setTimeout(() => document.querySelector<HTMLElement>(`.pm-row[data-id="${id}"]`)?.focus(), 60));
                  }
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
                  {epic && revisionLabel(w) && <span className="pm-vchip" title={`Revisión ${revisionLabel(w)}${reworkSummary(L, w) ? ` · ${reworkSummary(L, w)}` : ''}`}>{revisionLabel(w)}</span>}
                  {epic && w.type_id && typeName(w.type_id) !== 'Capítulo' && <span className="pm-type-chip">{typeName(w.type_id)}</span>}
                  {epic && <span style={{ fontSize: 11.5, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>· {kids} ítem{kids === 1 ? '' : 's'}</span>}
                  {!epic && kids > 0 && <span style={{ fontSize: 11.5, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>· {kids} subtarea{kids === 1 ? '' : 's'}</span>}
                </span>
                <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {epic ? (
                    <>
                      <button type="button" className="pm-icon-btn" style={{ width: 24, height: 24 }} aria-label="Agregar ítem al capítulo" title="Agregar ítem al capítulo"
                        onClick={(e) => { e.stopPropagation(); startAdd(w.id, 'task'); }}><Icon d="M8 3.5v9M3.5 8h9" size={13} /></button>
                      {m && (
                        <button type="button" className="pm-icon-btn" style={{ width: 24, height: 24 }} aria-label="Nueva revisión del capítulo" title="Nueva revisión (R+1): copia el capítulo para un reproceso pedido por otra área"
                          onClick={(e) => { e.stopPropagation(); setRepeating(w); }}><Icon d="M3 8a5 5 0 0 1 8.5-3.5L13 6M13 2.5V6H9.5M13 8a5 5 0 0 1-8.5 3.5L3 10M3 13.5V10h3.5" size={13} /></button>
                      )}
                    </>
                  ) : (
                    <>
                      {w.published_version > 1 && <span className="pm-vchip" title={`Reprogramada ${w.published_version - 1} ${w.published_version === 2 ? 'vez' : 'veces'} (versiones publicadas)`}>V{w.published_version}</span>}
                      {isPending(w) && <span className={`pm-unpub-dot ${isChange(w) ? 'is-change' : ''}`} title={isChange(w) ? `Fin vigente sin publicar (V${w.published_version}: ${fmtDate(w.published_target)})` : 'Fin aún no publicado'} />}
                      {pmc.data?.critical.get(w.id)?.is_critical && <span className="pm-crit-chip" title={`Ruta crítica: holgura ${pmc.data.critical.get(w.id)?.float_wd} d háb. Un atraso aquí mueve la entrega final.`}>Crítica</span>}
                      <VarianceTag v={v} done={done} hasPlan={!!w.original_target} />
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
