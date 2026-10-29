'use client';

import { itemTitle, type Module, type Project, type WorkItem } from '@/lib/pm/data';
import { type Lk, type Pm } from './shared';
import { Select } from '../Select';
import { stateChangeNeedsReason } from './Rework';

// ---------------------------------------------------------------------------
// Selección múltiple y operaciones sobre varias filas
// ---------------------------------------------------------------------------
export type Ops = ReturnType<typeof makeOps>;
export function makeOps({ pmc, L, project, items, modules, picked, setPicked, anchor, onSelect }: {
  pmc: Pm; L: Lk; project: Project; items: WorkItem[]; modules: Module[];
  picked: Set<string>; setPicked: (s: Set<string>) => void; anchor: React.MutableRefObject<string | null>; onSelect: (id: string | null) => void;
}) {
  const { mutate, toast, refreshProject } = pmc;
  const byId = new Map(items.map((w) => [w.id, w]));
  const descendants = (id: string): string[] => items.filter((x) => x.parent_id === id).flatMap((x) => [x.id, ...descendants(x.id)]);
  const ancestors = (w: WorkItem) => { const out: string[] = []; let p = w.parent_id ? byId.get(w.parent_id) : undefined; while (p) { out.push(p.id); p = p.parent_id ? byId.get(p.parent_id) : undefined; } return out; };
  const siblings = (w: WorkItem) => items.filter((x) => x.module_id === w.module_id && x.parent_id === w.parent_id).sort((a, b) => a.sort_order - b.sort_order || a.sequence_id - b.sequence_id);
  const code = (w: WorkItem) => `${project.identifier}-${w.sequence_id}`;
  type Patch = { id: string; module_id?: string | null; parent_id?: string | null; sort_order?: number; state_id?: string; progress?: number; deleted?: boolean };
  // Todas las operaciones de varias filas van en una sola transacción (pm.patch_work_items)
  // y verifican updated_at: si otra persona cambió alguna fila, no se aplica nada.
  const send = (patches: Patch[], label: string, withCheck = true) => mutate(
    (d) => {
      patches.forEach(({ id, deleted, ...rest }) => {
        if (deleted) d.items = d.items.filter((x) => x.id !== id);
        else { const x = d.items.find((y) => y.id === id); if (x) Object.assign(x, rest); }
      });
    },
    async (pm) => {
      const payload = patches.map((p) => (withCheck && byId.get(p.id) ? { ...p, expected: byId.get(p.id)!.updated_at } : p));
      const r = await pm.rpc('patch_work_items', { p_patches: payload });
      return { error: r.error };
    }, label).then(async (ok) => { if (ok) await refreshProject(project.id); return ok; });
  const apply = async (patches: Patch[], label: string, msg: string) => {
    if (!patches.length) return;
    const before: Patch[] = patches.map((p) => { const w = byId.get(p.id)!; return { id: p.id, module_id: w.module_id, parent_id: w.parent_id, sort_order: w.sort_order }; });
    if (await send(patches, label)) toast(msg, () => void send(before, 'No se pudo deshacer', false).then(() => pmc.reload()));
  };
  return {
    patch(patches: Patch[], label: string, msg: string) { void apply(patches, label, msg); },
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
    // Espacio: marca o desmarca la fila (como Ctrl+clic); con varias marcadas aparece la barra para moverlas.
    toggle(w: WorkItem) {
      const n = new Set(picked);
      if (n.has(w.id)) n.delete(w.id); else n.add(w.id);
      anchor.current = w.id; setPicked(n);
    },
    // Alt+↑/↓: sube o baja la fila un lugar entre sus hermanas (equivale a arrastrarla).
    reorder(w: WorkItem, dir: -1 | 1) {
      const sibs = siblings(w);
      const i = sibs.findIndex((x) => x.id === w.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= sibs.length) { toast(dir < 0 ? 'Ya es la primera de su nivel.' : 'Ya es la última de su nivel.'); return Promise.resolve(); }
      const order = sibs.map((x) => x.id);
      [order[i], order[j]] = [order[j], order[i]];
      // se renumera el nivel completo: así tampoco falla cuando varias filas comparten el mismo sort_order
      const patches = order.map((id, k) => ({ id, sort_order: k + 1 })).filter((p) => byId.get(p.id)!.sort_order !== p.sort_order);
      return apply(patches, 'No se pudo reordenar', `${code(w)} ${dir < 0 ? 'subió' : 'bajó'} un lugar`);
    },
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
    setMany(ids: string[], patch: { state_id: string; progress?: number }, msg: string) {
      // Pausar, cancelar o reactivar un capítulo pide motivo: se hace uno por uno desde su panel.
      const guarded = ids.filter((id) => { const w = byId.get(id); return w && stateChangeNeedsReason(L, 'work_item', w.state_id, patch.state_id, w.class); });
      if (guarded.length) {
        toast(`${guarded.length === 1 ? 'Un capítulo' : `${guarded.length} capítulos`} no se cambió: pausar, cancelar o reactivar un capítulo pide motivo. Hazlo desde su panel.`);
        ids = ids.filter((id) => !guarded.includes(id));
        if (!ids.length) return;
      }
      const before: Patch[] = ids.map((id) => ({ id, state_id: byId.get(id)!.state_id, progress: byId.get(id)!.progress }));
      void send(ids.map((id) => ({ id, ...patch })), 'No se pudieron actualizar los ítems').then((ok) => {
        if (ok) toast(msg, () => void send(before, 'No se pudo deshacer', false).then(() => pmc.reload()));
      });
    },
    deleteMany(ids: string[]) {
      const all = [...new Set(ids.flatMap((id) => [id, ...descendants(id)]))];
      void send(all.map((id) => ({ id, deleted: true })), 'No se pudieron eliminar').then((ok) => {
        if (!ok) return;
        setPicked(new Set()); onSelect(null);
        toast(`${all.length} ítem${all.length === 1 ? '' : 's'} eliminado${all.length === 1 ? '' : 's'}`,
          () => void send(all.map((id) => ({ id, deleted: false })), 'No se pudo restaurar', false).then(() => pmc.reload()));
      });
    },
    deleteModule(m: Module, its: WorkItem[]) {
      void mutate((d) => { d.modules = d.modules.filter((x) => x.id !== m.id); d.items = d.items.filter((x) => x.module_id !== m.id); },
        async (pm) => ({ error: (await pm.rpc('delete_module', { p_module: m.id })).error }), 'No se pudo eliminar la etapa').then((ok) => {
        if (!ok) return;
        toast(`Etapa «${L.moduleName(m)}» eliminada${its.length ? ` con ${its.length} ítems` : ''}`, () => {
          void pmc.rpc('delete_module', { p_module: m.id, p_restore: true }, 'No se pudo restaurar la etapa').then(() => pmc.reload());
        });
      });
    },
  };
}

export function BulkBar({ ops, picked, modules, items, L, pmc }: { ops: Ops; picked: Set<string>; modules: Module[]; items: WorkItem[]; L: Lk; pmc: Pm }) {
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
      <Select size="sm" value="" ariaLabel="Mover a" placeholder="Mover a etapa o capítulo…" menuWidth={320} searchable
        onChange={(v) => { const [mid, pid] = v.split('|'); if (mid) ops.moveMany(ids, mid || null, pid || null); }}
        options={targets.map((t) => ({ value: t.v, label: t.l }))} />
      <Select size="sm" value="" ariaLabel="Cambiar estado" placeholder="Cambiar estado…"
        onChange={(v) => { const st = L.state.get(v); if (st) ops.setMany(ids, { state_id: st.id, ...(st.group === 'completed' ? { progress: 100 } : {}) }, `Estado cambiado a «${st.name}»`); }}
        options={L.statesOf('work_item').map((s) => ({ value: s.id, label: s.name }))} />
      <button type="button" className="pm-btn" onClick={() => ops.indent(ids, -1)} title="Shift+Tab">← Subir nivel</button>
      <button type="button" className="pm-btn" onClick={() => ops.indent(ids, 1)} title="Tab">Bajar nivel →</button>
      <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={() => ops.deleteMany(ids)}>Eliminar</button>
      <button type="button" className="pm-btn" onClick={() => ops.clear()} style={{ marginLeft: 'auto' }}>Cancelar (Esc)</button>
      <span className="pm-help" style={{ width: '100%' }}>Shift+clic selecciona un rango; Ctrl/Cmd+clic agrega o quita filas. Con una fila enfocada, Tab la mete dentro de la anterior y Shift+Tab la sube un nivel.</span>
      {void pmc}
    </div>
  );
}
