'use client';

// Tablero en lienzo de 48 × 48 (como el visor BIM): los widgets se arrastran
// por el encabezado, se redimensionan por la esquina y el lienzo ocupa
// exactamente la pantalla (sin scroll). Ctrl+Z deshace movimientos, cambios
// de configuración y widgets quitados. Cada widget es una consulta editable.

import Link from 'next/link';
import MultiPill from './BoardPills';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePm, type Dashboard, type PmData, type Widget } from '@/lib/pm/data';
import {
  AGGS, FIELDS, OPS, PERSON_RULE, PRESETS, PROJECT_RULE, SOURCES, VIZ, buildRows, fieldOf, packNames, ruleText,
  type QueryCfg, type Rule, type SourceKey,
} from '@/lib/pm/query';
import QueryViz from './QueryViz';
import { Field, Icon, Modal } from './ui';
import { Select } from './Select';
import { DateField } from './DateField';
import { FavStar } from './Social';
import { WidgetBoundary } from './WidgetBoundary';

/* eslint-disable @typescript-eslint/no-explicit-any */
const N = 48, GAP = 6, PAD = 8, MIN = 3;
type Box = { x: number; y: number; w: number; h: number };
type Layout = Map<string, Box>;
const collide = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// El widget movido toma su celda; los que quedan debajo se reubican en el
// espacio libre más cercano a su posición original (incluido el que dejó el
// widget movido). Si alguno no cabe en las 48 × 48 celdas, el movimiento no es
// válido: el lienzo es fijo y no hace scroll.
function resolve(base: Layout, id: string, box: Box, mode: 'move' | 'size' = 'move'): Layout | null {
  const orig = base.get(id);
  const out: Layout = new Map();
  out.set(id, box);
  const displaced: [string, Box][] = [];
  for (const [k, b] of base) {
    if (k === id) continue;
    if (collide(b, box)) displaced.push([k, b]); else out.set(k, b);
  }
  displaced.sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x);
  const free = (c: Box, skip?: string) => c.x >= 0 && c.y >= 0 && c.x + c.w <= N && c.y + c.h <= N && ![...out].some(([k2, t]) => k2 !== skip && collide(t, c));
  for (const [k, b] of displaced) {
    // Al redimensionar, el vecino se recorta por el lado que invade (como un divisor).
    if (mode === 'size') {
      const right = { ...b, x: box.x + box.w, w: b.x + b.w - (box.x + box.w) };
      const below = { ...b, y: box.y + box.h, h: b.y + b.h - (box.y + box.h) };
      const trimmed = [right, below].find((c) => c.w >= MIN && c.h >= MIN && free(c, k));
      if (trimmed) { out.set(k, trimmed); continue; }
    }
    let best: Box | null = null; let bestD = Infinity;
    const taken = [...out.values()];
    for (let y = 0; y + b.h <= N; y++) for (let x = 0; x + b.w <= N; x++) {
      const d = Math.abs(x - b.x) + Math.abs(y - b.y) * 1.2;
      if (d >= bestD) continue;
      const c = { x, y, w: b.w, h: b.h };
      if (!taken.some((t) => collide(t, c))) { best = c; bestD = d; }
    }
    // Al mover sobre un solo widget, este toma el lugar (y tamaño) que dejó el movido.
    if (!best && mode === 'move' && displaced.length === 1 && orig && free(orig, k)) best = { ...orig };
    if (!best) return null;
    out.set(k, best);
  }
  return out;
}
// Si empujar hacia abajo no cabe, intenta intercambiar con el widget que ocupa el destino.
function swapInto(base: Layout, id: string, box: Box): Layout | null {
  const o = base.get(id)!;
  const hit = [...base].filter(([k, b]) => k !== id && collide(b, box));
  if (hit.length !== 1) return null;
  const [hk, hb] = hit[0];
  const moved = { ...hb, x: Math.min(o.x, N - hb.w), y: Math.min(o.y, N - hb.h) };
  const out: Layout = new Map(base);
  out.set(id, box); out.set(hk, moved);
  const all = [...out];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (collide(all[i][1], all[j][1])) return null;
  return out;
}
function freeSpot(layout: Layout, w: number, h: number): Box | null {
  for (let y = 0; y + h <= N; y++) for (let x = 0; x + w <= N; x++) {
    const b = { x, y, w, h };
    if (![...layout.values()].some((o) => collide(o, b))) return b;
  }
  return null;
}
function compact(layout: Layout): Layout {
  const out: Layout = new Map();
  const placed: Box[] = [];
  [...layout].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).forEach(([k, b0]) => {
    const b = { ...b0 };
    while (b.y > 0 && !placed.some((p) => collide(p, { ...b, y: b.y - 1 }))) b.y--;
    placed.push(b); out.set(k, b);
  });
  return out;
}
const layoutOf = (ws: Widget[]): Layout => new Map(ws.map((w) => [w.id, { x: w.x, y: w.y, w: w.w, h: w.h }]));
const cfgOf = (w: Widget): QueryCfg => (w.type === 'query' ? (w.config as QueryCfg) : { src: 'items', viz: 'kpi', agg: 'count', filters: [] });

interface Undo { label: string; run: () => void }

export default function Board({ dashboard, projectId, embedded }: { dashboard: Dashboard; projectId?: string; embedded?: boolean }) {
  const { data, mutate, sb, reload, toast } = usePm();
  const router = useRouter();
  const params = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [newBoard, setNewBoard] = useState(params.get('nuevo') === '1');
  const [filters, setFilters] = useState<Rule[]>([]);
  const [fPeople, setFPeople] = useState<string[]>([]);
  const [fProjects, setFProjects] = useState<string[]>([]);
  const [drag, setDrag] = useState<{ id: string; layout: Layout; ghost: React.CSSProperties; bad: Box | null } | null>(null);
  const undo = useRef<Undo[]>([]);
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ W: 0, H: 0 });
  const focus = params.get('w');

  useEffect(() => { setNewBoard(params.get('nuevo') === '1'); }, [params]);
  useEffect(() => { setFilters([]); setFPeople([]); setFProjects([]); setSel(null); undo.current = []; }, [dashboard.id, projectId]);
  useLayoutEffect(() => {
    const el = canvas.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }));
    ro.observe(el); setSize({ W: el.clientWidth, H: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const widgets = useMemo(() => (data?.widgets || []).filter((w) => w.dashboard_id === dashboard.id), [data, dashboard.id]);
  const myRole = data?.me ? data.members.get(data.me.id)?.role : undefined;
  const project = projectId ? data?.projects.find((p) => p.id === projectId) : undefined;
  const isLead = !!data?.me && !!project && project.lead_id === data.me.id;
  const isTemplate = dashboard.scope === 'project' && !dashboard.project_id;
  const canEdit = myRole === 'admin' || (!isTemplate && !!data?.me && (dashboard.owner_id === data.me.id || (!!dashboard.project_id && isLead)));
  const canFork = !!projectId && isTemplate && (myRole === 'admin' || isLead || myRole === 'member');

  /* ---------------- persistencia ---------------- */
  const saveLayout = useCallback((next: Layout) => {
    const changed = widgets.filter((w) => { const b = next.get(w.id); return b && (b.x !== w.x || b.y !== w.y || b.w !== w.w || b.h !== w.h); });
    if (!changed.length) return Promise.resolve(true);
    return mutate((d) => { d.widgets.forEach((w) => { const b = next.get(w.id); if (b && w.dashboard_id === dashboard.id) Object.assign(w, b); }); },
      async (pm) => {
        const res = await Promise.all(changed.map((w) => pm.from('dashboard_widgets').update(next.get(w.id)!).eq('id', w.id)));
        return { error: res.find((r) => r.error)?.error ?? null };
      }, 'No se pudo guardar el acomodo');
  }, [widgets, mutate, dashboard.id]);
  const pushUndo = (label: string, run: () => void) => { undo.current.push({ label, run }); if (undo.current.length > 40) undo.current.shift(); };
  const doUndo = useCallback(() => {
    const u = undo.current.pop();
    if (!u) { toast('No hay cambios para deshacer'); return; }
    u.run(); toast(`Deshecho: ${u.label}`);
  }, [toast]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      if (!editing) return;
      e.preventDefault(); doUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, doUndo]);

  const updW = (id: string, patch: Partial<Widget>, label?: string) => {
    const prev = widgets.find((w) => w.id === id);
    if (prev && label) {
      const before: Partial<Widget> = {}; (Object.keys(patch) as (keyof Widget)[]).forEach((k) => { (before as any)[k] = prev[k]; });
      pushUndo(label, () => void updW(id, before));
    }
    return mutate((d) => { const x = d.widgets.find((y) => y.id === id); if (x) Object.assign(x, patch); },
      (pm) => pm.from('dashboard_widgets').update(patch).eq('id', id), 'No se pudo guardar el widget');
  };
  const setCfg = (w: Widget, patch: Partial<QueryCfg>, label = 'cambio de configuración') =>
    updW(w.id, { type: 'query', config: { ...cfgOf(w), ...patch } }, label);
  const rowOf = (w: Widget) => ({ id: w.id, dashboard_id: w.dashboard_id, type: w.type, title: w.title, config: w.config, position: w.position, width: w.width, x: w.x, y: w.y, w: w.w, h: w.h });
  const insert = (row: Widget, label: string) => {
    pushUndo(label, () => void mutate((d) => { d.widgets = d.widgets.filter((x) => x.id !== row.id); }, (pm) => pm.from('dashboard_widgets').delete().eq('id', row.id), 'No se pudo deshacer'));
    return mutate((d) => { d.widgets.push(row); }, (pm) => pm.from('dashboard_widgets').insert(rowOf(row)), 'No se pudo agregar el widget');
  };
  const remove = (w: Widget) => {
    pushUndo(`quitar «${w.title || 'widget'}»`, () => void mutate((d) => { d.widgets.push(w); }, (pm) => pm.from('dashboard_widgets').insert(rowOf(w)), 'No se pudo restaurar'));
    if (sel === w.id) setSel(null);
    void mutate((d) => { d.widgets = d.widgets.filter((x) => x.id !== w.id); }, (pm) => pm.from('dashboard_widgets').delete().eq('id', w.id), 'No se pudo quitar el widget')
      .then((ok) => { if (ok) toast(`Widget «${w.title || 'sin título'}» quitado · Ctrl+Z para deshacer`); });
  };
  const add = (p: (typeof PRESETS)[number]) => {
    const lay = layoutOf(widgets);
    let spot = freeSpot(lay, p.size[0], p.size[1]);
    if (!spot) spot = freeSpot(lay, Math.min(p.size[0], 8), Math.min(p.size[1], 6));
    if (!spot) { toast('No hay espacio libre en el lienzo: achica o quita un widget, o crea otro tablero.'); return; }
    const row: Widget = {
      id: crypto.randomUUID(), dashboard_id: dashboard.id, type: 'query', title: p.label, config: structuredClone(p.cfg),
      position: Math.max(0, ...widgets.map((w) => w.position)) + 1, width: 1, ...spot,
    };
    void insert(row, `agregar «${p.label}»`);
    setAdding(false); setSel(row.id);
  };
  const duplicate = (w: Widget) => {
    const spot = freeSpot(layoutOf(widgets), w.w, w.h) || freeSpot(layoutOf(widgets), MIN * 2, MIN * 2);
    if (!spot) { toast('No hay espacio libre para duplicar.'); return; }
    const row: Widget = { ...w, id: crypto.randomUUID(), title: `${w.title || 'Widget'} (copia)`, config: structuredClone(w.config), position: w.position + 0.5, ...spot };
    void insert(row, 'duplicar widget'); setSel(row.id);
  };
  const closeGaps = () => {
    const base = layoutOf(widgets); const next = compact(base);
    if ([...next].every(([k, b]) => base.get(k)!.y === b.y)) { toast('No hay huecos que cerrar'); return; }
    pushUndo('cerrar huecos', () => void saveLayout(base));
    void saveLayout(next);
  };

  /* ---------------- geometría ---------------- */
  const cw = Math.max(4, (size.W - PAD * 2 - GAP * (N - 1)) / N);
  const rh = Math.max(4, (size.H - PAD * 2 - GAP * (N - 1)) / N);
  const px = (b: Box): React.CSSProperties => ({ left: PAD + b.x * (cw + GAP), top: PAD + b.y * (rh + GAP), width: b.w * cw + (b.w - 1) * GAP, height: b.h * rh + (b.h - 1) * GAP });
  const mobile = size.W > 0 && size.W < 700;

  const startDrag = (e: React.PointerEvent, w: Widget, mode: 'move' | 'size') => {
    if (!editing || !canEdit || e.button !== 0 || mobile || (e.target as HTMLElement).closest('button,input,a')) return;
    e.preventDefault();
    const base = layoutOf(widgets); const o = base.get(w.id)!; const r0 = px(o) as any;
    const sx = e.clientX, sy = e.clientY;
    let last: Layout = base;
    setSel(w.id);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      let box: Box;
      let ghost: React.CSSProperties;
      if (mode === 'move') {
        box = { ...o, x: Math.max(0, Math.min(N - o.w, o.x + Math.round(dx / (cw + GAP)))), y: Math.max(0, Math.min(N - o.h, o.y + Math.round(dy / (rh + GAP)))) };
        ghost = { ...r0, left: r0.left + dx, top: r0.top + dy };
      } else {
        box = { ...o, w: Math.max(MIN, Math.min(N - o.x, o.w + Math.round(dx / (cw + GAP)))), h: Math.max(MIN, Math.min(N - o.y, o.h + Math.round(dy / (rh + GAP)))) };
        ghost = { ...r0, width: Math.max(MIN * cw, r0.width + dx), height: Math.max(MIN * rh, r0.height + dy) };
      }
      const next = resolve(base, w.id, box, mode) || swapInto(base, w.id, box);
      if (next) last = next;
      setDrag({ id: w.id, layout: last, ghost, bad: next ? null : box });
    };
    const end = (cancel: boolean) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key, true);
      setDrag(null);
      if (cancel) return;
      const changed = [...last].some(([k, b]) => { const a = base.get(k)!; return a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h; });
      if (changed) { pushUndo(mode === 'move' ? 'mover widget' : 'redimensionar widget', () => void saveLayout(base)); void saveLayout(last); }
    };
    const up = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); end(true); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', key, true);
  };

  // Mover y cambiar de tamaño con teclado (con el widget enfocado en modo edición):
  // flechas = mover 2 celdas; Mayús + flechas = cambiar el tamaño 2 celdas.
  const keyBox = (e: React.KeyboardEvent, w: Widget) => {
    if (e.target !== e.currentTarget || !editing || !canEdit || mobile) return;
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!dir) return;
    e.preventDefault(); setSel(w.id);
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const base = layoutOf(widgets); const o = base.get(w.id)!;
    const mode = e.shiftKey ? 'size' : 'move';
    // Si el paso corto cae sobre otro widget, se prueban pasos más largos hasta que quepa o se intercambie.
    let next: Layout | null = null; let touched = false;
    for (let S = 2; S <= 24 && !next; S += 2) {
      const box: Box = mode === 'size'
        ? { ...o, w: clamp(o.w + dir[0] * S, MIN, N - o.x), h: clamp(o.h + dir[1] * S, MIN, N - o.y) }
        : { ...o, x: clamp(o.x + dir[0] * S, 0, N - o.w), y: clamp(o.y + dir[1] * S, 0, N - o.h) };
      if (box.x === o.x && box.y === o.y && box.w === o.w && box.h === o.h) break;
      touched = true;
      next = resolve(base, w.id, box, mode) || swapInto(base, w.id, box);
    }
    if (!touched) { toast('Llegó al borde del lienzo.'); return; }
    if (!next) { toast('No hay espacio para moverlo hacia allá.'); return; }
    pushUndo(mode === 'move' ? 'mover widget' : 'redimensionar widget', () => void saveLayout(base));
    void saveLayout(next);
  };

  if (!data) return null;
  const selected = widgets.find((w) => w.id === sel) || null;
  const boards = data.dashboards.filter((b) => b.scope !== 'project' && !b.project_id);
  // Copia la plantilla común como tablero propio del proyecto y entra a editarlo.
  const fork = async () => {
    if (!sb || !data.me || !projectId) { toast('Tu cuenta no está enlazada a una persona.'); return; }
    const pm = sb.schema('pm');
    const id = crypto.randomUUID();
    const row = { id, workspace_id: data.wsId, owner_id: data.me.id, name: `Inicio · ${project?.name ?? 'proyecto'}`, is_shared: true, project_id: projectId };
    // scope='project' requiere el script 03 (índice nuevo); si aún no se corrió, se guarda como antes.
    let { error } = await pm.from('dashboards').insert({ ...row, scope: 'project' });
    if (error?.code === '23505') ({ error } = await pm.from('dashboards').insert(row));
    if (error) { toast(`No se pudo crear el tablero del proyecto: ${error.message}`); return; }
    const rows = widgets.map((w) => ({ dashboard_id: id, type: w.type, title: w.title, config: w.config, position: w.position, width: w.width, x: w.x, y: w.y, w: w.w, h: w.h }));
    if (rows.length) await pm.from('dashboard_widgets').insert(rows);
    await reload();
    toast('Este proyecto ahora tiene su propio tablero de inicio.');
  };
  const unfork = () =>
    mutate((d) => { d.dashboards = d.dashboards.filter((x) => x.id !== dashboard.id); },
      (pm) => pm.from('dashboards').delete().eq('id', dashboard.id), 'No se pudo restablecer').then((ok) => { if (ok) toast('El proyecto volvió a usar el tablero común.'); });
  const rename = (name: string) =>
    mutate((d) => { const x = d.dashboards.find((y) => y.id === dashboard.id); if (x) x.name = name; },
      (pm) => pm.from('dashboards').update({ name }).eq('id', dashboard.id), 'No se pudo renombrar');
  const toggleShared = () =>
    mutate((d) => { const x = d.dashboards.find((y) => y.id === dashboard.id); if (x) x.is_shared = !x.is_shared; },
      (pm) => pm.from('dashboards').update({ is_shared: !dashboard.is_shared }).eq('id', dashboard.id), 'No se pudo cambiar');
  const removeBoard = () => {
    if (!window.confirm(`¿Eliminar el tablero «${dashboard.name}» y todos sus widgets? No se puede deshacer.`)) return;
    return mutate((d) => { d.dashboards = d.dashboards.filter((x) => x.id !== dashboard.id); },
      (pm) => pm.from('dashboards').delete().eq('id', dashboard.id), 'No se pudo eliminar el tablero').then((ok) => { if (ok) router.push('/tablero'); });
  };
  const addFilter = (r: Rule) => setFilters((f) => [...f.filter((x) => x.k !== r.k), r]);
  const peopleOpts = data.people.filter((p) => p.active).map((p) => p.display_name || p.full_name).sort((a, b) => a.localeCompare(b, 'es'));
  const projectOpts = [...new Set(data.projects.map((p) => p.name))].sort((a, b) => a.localeCompare(b, 'es'));
  const boardRules: Rule[] = [...filters,
    ...(fPeople.length ? [{ k: PERSON_RULE, op: 'en', v: packNames(fPeople) }] : []),
    ...(fProjects.length && !projectId ? [{ k: PROJECT_RULE, op: 'en', v: packNames(fProjects) }] : [])];
  const anySrc = (k: string) => (Object.keys(FIELDS) as SourceKey[]).find((s) => fieldOf(s, k)) || 'items';

  const tools = (
    <div className="pm-board-tools">
      {editing && canEdit && (
        <>
          <button type="button" className="pm-btn" onClick={() => setAdding(true)}><Icon d="M8 3.5v9M3.5 8h9" />Agregar widget</button>
          <button type="button" className="pm-btn" onClick={closeGaps}>Cerrar huecos</button>
          <button type="button" className="pm-btn" onClick={doUndo} title="Ctrl+Z">Deshacer</button>
        </>
      )}
      {canFork && !editing && <button type="button" className="pm-btn primary" onClick={() => void fork()}>Personalizar para este proyecto</button>}
      {!!dashboard.project_id && canEdit && !editing && <button type="button" className="pm-btn" onClick={() => void unfork()}>Volver al tablero común</button>}
      {canEdit && !embedded && !dashboard.is_default && !isTemplate && (
        <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={() => void removeBoard()}><Icon d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.5 8h5l.5-8" />Eliminar</button>
      )}
      {canEdit && (
        <button type="button" className={`pm-btn ${editing ? 'primary' : ''}`} aria-pressed={editing} onClick={() => { setEditing((e) => !e); setSel(null); }}>
          {editing ? 'Listo' : isTemplate && projectId ? 'Editar el tablero común' : 'Personalizar'}
        </button>
      )}
    </div>
  );

  return (
    <div className="pm-boardwrap">
      {!embedded ? (
        <header className="pm-header pm-board-head">
          <nav className="pm-tabs" aria-label="Tableros">
            {boards.map((b) => (
              <Link key={b.id} href={b.is_default ? '/tablero' : `/tablero/${b.id}`} className="pm-tab" aria-current={b.id === dashboard.id ? 'page' : undefined}>
                {b.name}{!b.is_shared && <span className="pm-tab-note">privado</span>}
              </Link>
            ))}
            <button type="button" className="pm-tab add" aria-label="Nuevo tablero" title="Nuevo tablero" onClick={() => setNewBoard(true)}>+</button>
          </nav>
          <FavStar entity="dashboard" id={dashboard.id} label={dashboard.name} />
          {tools}
        </header>
      ) : (
        <div className="pm-board-sub">
          <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>
            {isTemplate ? 'Tablero común de inicio (igual en todos los proyectos, filtrado a este).' : `Tablero propio de este proyecto${dashboard.owner_id ? ` · armado por ${data.people.find((p) => p.id === dashboard.owner_id)?.full_name ?? '—'}` : ''}.`}
          </span>
          {tools}
        </div>
      )}
      <div className="pm-fbar">
        <MultiPill label="Personas" options={peopleOpts} value={fPeople} onChange={setFPeople} />
        {!projectId && <MultiPill label="Proyectos" options={projectOpts} value={fProjects} onChange={setFProjects} />}
        {filters.length > 0 && <span style={{ marginLeft: 6 }}>Filtros del tablero:</span>}
          {filters.map((f) => (
            <span key={f.k} className="pm-fchip">{ruleText(anySrc(f.k), f)}
              <button type="button" aria-label="Quitar filtro" onClick={() => setFilters((x) => x.filter((y) => y !== f))}>×</button>
            </span>
          ))}
          {(filters.length > 0 || fPeople.length > 0 || fProjects.length > 0) && (
            <button type="button" className="pm-linkbtn" style={{ marginLeft: 'auto' }} onClick={() => { setFilters([]); setFPeople([]); setFProjects([]); }}>Limpiar</button>
          )}
      </div>
      <div className="pm-board-body">
        <div ref={canvas} className={`pm-canvas ${editing ? 'is-editing' : ''} ${mobile ? 'is-mobile' : ''}`}
          style={{ ['--cw' as string]: `${cw + GAP}px`, ['--rh' as string]: `${rh + GAP}px`, ['--pad' as string]: `${PAD}px` }}
          onPointerDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
          {!widgets.length && (
            <div className="pm-wempty" style={{ position: 'absolute', inset: 0 }}>
              <div><b style={{ display: 'block', color: 'var(--ink)' }}>Este tablero no tiene widgets</b>
                {canEdit && <button type="button" className="pm-btn primary" style={{ marginTop: 10 }} onClick={() => { setEditing(true); setAdding(true); }}>Agregar widget</button>}</div>
            </div>
          )}
          {size.W > 0 && widgets.slice().sort((a, b) => (mobile ? a.y - b.y || a.x - b.x : 0)).map((w) => {
            const box = drag?.layout.get(w.id) || { x: w.x, y: w.y, w: w.w, h: w.h };
            const style = mobile ? { height: Math.max(180, w.h * 14) } : drag?.id === w.id ? drag.ghost : px(box);
            return (
              <section key={w.id} className={`pm-cw ${sel === w.id && editing ? 'is-sel' : ''} ${drag?.id === w.id ? 'is-drag' : ''} ${focus === w.id ? 'is-focus' : ''}`}
                style={style} aria-label={w.title || 'Widget'} onClick={() => editing && setSel(w.id)}
                {...(editing && canEdit && !mobile ? { tabIndex: 0, onKeyDown: (e: React.KeyboardEvent) => keyBox(e, w), 'aria-keyshortcuts': 'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown', title: 'Flechas: mover · Mayús + flechas: cambiar tamaño' } : {})}>
                <div className="pm-cw-head" onPointerDown={(e) => startDrag(e, w, 'move')}>
                  <h2 className="truncate">{w.title || 'Sin título'}</h2>
                  {editing && canEdit && (
                    <>
                      <button type="button" className="pm-icon-btn" aria-label="Propiedades" title="Propiedades" onClick={() => setSel(w.id)}><Icon><circle cx="8" cy="8" r="2" /><path d="M8 2v2M8 12v2M2 8h2M12 8h2" /></Icon></button>
                      <button type="button" className="pm-icon-btn" aria-label="Quitar" title="Quitar" onClick={(e) => { e.stopPropagation(); remove(w); }}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
                    </>
                  )}
                </div>
                <div className="pm-cw-body">
                  <WidgetBoundary resetKey={JSON.stringify(w.config)}>
                    <QueryViz d={data} cfg={cfgOf(w)} projectId={projectId} board={boardRules} onPick={editing ? undefined : addFilter} />
                  </WidgetBoundary>
                </div>
                {editing && canEdit && !mobile && <span className="pm-cw-rz" onPointerDown={(e) => startDrag(e, w, 'size')} aria-hidden="true" />}
              </section>
            );
          })}
          {drag && <div className="pm-cw-ph" style={px(drag.layout.get(drag.id)!)} />}
          {drag?.bad && <div className="pm-cw-ph is-bad" style={px(drag.bad)} title="No cabe: el lienzo es fijo de 48 × 48" />}
        </div>
        {editing && canEdit && (
          <aside className="pm-props-panel" aria-label="Propiedades">
            {selected ? (
              <WidgetBoundary resetKey={`${selected.id}-${JSON.stringify(selected.config)}`} message="No se pudieron mostrar las propiedades de este widget. Quítalo o revisa sus filtros.">
              <WidgetProps key={selected.id} d={data} w={selected} projectId={projectId}
                onTitle={(t) => void updW(selected.id, { title: t || null }, 'cambiar título')}
                onCfg={(p, label) => void setCfg(selected, p, label)}
                onBox={(b) => {
                  const base = layoutOf(widgets); const next = resolve(base, selected.id, b) || swapInto(base, selected.id, b);
                  if (!next) { toast('No cabe en el lienzo de 48 × 48.'); return; }
                  pushUndo('posición', () => void saveLayout(base)); void saveLayout(next);
                }}
                onDuplicate={() => duplicate(selected)} onRemove={() => remove(selected)} onClose={() => setSel(null)} />
              </WidgetBoundary>
            ) : (
              <div className="pm-pp">
                <h3>Tablero</h3>
                {isTemplate ? (
                  <p className="pm-help">Este diseño es el inicio de todos los proyectos. Cada proyecto ve sus propios datos.</p>
                ) : (
                  <>
                    <Field label="Nombre">
                      <input className="pm-input" defaultValue={dashboard.name} key={dashboard.id}
                        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== dashboard.name) void rename(v); }} />
                    </Field>
                    {!dashboard.is_default && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button type="button" className="pm-btn" onClick={() => void toggleShared()}>{dashboard.is_shared ? 'Hacer privado' : 'Compartir con el equipo'}</button>
                        <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={() => void removeBoard()}>Eliminar tablero</button>
                      </div>
                    )}
                  </>
                )}
                <p className="pm-help">Arrastra un widget por su encabezado o cambia su tamaño desde la esquina inferior derecha. Selecciónalo para editar sus datos, filtros y gráfico. <b>Ctrl+Z</b> deshace; <b>Esc</b> cancela un arrastre.</p>
                <p className="pm-help">El lienzo es una cuadrícula fija de 48 × 48 del tamaño de la pantalla. Si no cabe más, crea otro tablero (pestaña).</p>
              </div>
            )}
          </aside>
        )}
      </div>

      {adding && (
        <Modal title="Agregar widget" onClose={() => setAdding(false)}>
          <div style={{ display: 'grid', gap: 6, maxHeight: '60vh', overflowY: 'auto' }}>
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => add(p)} className="pm-preset">
                <span className="pm-tag" style={{ ['--base' as string]: '#2a78d6' }}>{VIZ.find((v) => v.key === p.cfg.viz)?.label}</span>
                <span><span style={{ fontWeight: 600 }}>{p.label}</span><span style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)' }}>{p.help}</span></span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {newBoard && <NewBoard onClose={() => { setNewBoard(false); if (params.get('nuevo')) router.replace('/tablero'); }} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Propiedades del widget                                                      */
/* -------------------------------------------------------------------------- */
function WidgetProps({ d, w, projectId, onTitle, onCfg, onBox, onDuplicate, onRemove, onClose }: {
  d: PmData; w: Widget; projectId?: string;
  onTitle: (t: string) => void; onCfg: (p: Partial<QueryCfg>, label?: string) => void; onBox: (b: Box) => void;
  onDuplicate: () => void; onRemove: () => void; onClose: () => void;
}) {
  const cfg = cfgOf(w);
  const fields = FIELDS[cfg.src];
  const textFields = fields.filter((f) => f.type === 'text');
  const numFields = fields.filter((f) => f.type === 'num');
  const rows = useMemo(() => buildRows(d, cfg.src, projectId), [d, cfg.src, projectId]);
  const distinct = (k: string) => [...new Set(rows.flatMap((r) => [].concat(r[k] ?? [])).filter((v) => v !== null && v !== '').map(String))].sort((a, b) => a.localeCompare(b, 'es')).slice(0, 300);
  const rules = cfg.filters || [];
  const setRules = (r: Rule[]) => onCfg({ filters: r }, 'cambiar filtros');
  const sel = (label: string, value: string | undefined, opts: { v: string; l: string }[], on: (v: string) => void, empty?: string) => (
    <label className="pm-pf"><span>{label}</span>
      <Select size="sm" className="pm-sel-block" ariaLabel={label} value={value ?? ''} onChange={on}
        options={[...(empty !== undefined ? [{ value: '', label: empty }] : []), ...opts.map((o) => ({ value: o.v, label: o.l }))]} />
    </label>
  );
  const grouped = cfg.viz !== 'list';
  return (
    <div className="pm-pp">
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <h3 style={{ flex: 1 }}>Widget</h3>
        <button type="button" className="pm-icon-btn" aria-label="Cerrar propiedades" onClick={onClose}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
      </div>
      <label className="pm-pf"><span>Título</span><input className="pm-input" defaultValue={w.title || ''} onBlur={(e) => { if (e.target.value !== (w.title || '')) onTitle(e.target.value.trim()); }} /></label>
      {sel('Datos', cfg.src, SOURCES.map((s) => ({ v: s.key, l: s.label })), (v) => onCfg({ src: v as SourceKey, group: undefined, g2: undefined, field: undefined, cols: undefined, sort: undefined, filters: [] }, 'cambiar datos'))}
      <p className="pm-help" style={{ marginTop: -4 }}>{SOURCES.find((s) => s.key === cfg.src)?.help}</p>
      {sel('Gráfico', cfg.viz, VIZ.map((v) => ({ v: v.key, l: v.label })), (v) => onCfg({ viz: v as QueryCfg['viz'], ...(v === 'list' && !cfg.cols ? { cols: ['title'] } : {}) }, 'cambiar gráfico'))}

      {grouped && (
        <>
          <h4>Medida</h4>
          {sel('Cálculo', cfg.agg || 'count', AGGS.map((a) => ({ v: a.key, l: a.label })), (v) => onCfg({ agg: v as QueryCfg['agg'], field: v === 'count' ? undefined : cfg.field || (v === 'distinct' ? textFields[0]?.key : numFields[0]?.key) }, 'cambiar cálculo'))}
          {cfg.agg && cfg.agg !== 'count' && sel('Campo', cfg.field, (cfg.agg === 'distinct' ? fields : numFields).map((f) => ({ v: f.key, l: f.label })), (v) => onCfg({ field: v }, 'cambiar campo'))}
          {sel(cfg.viz === 'kpi' ? 'Desglose' : 'Agrupar por', cfg.group, textFields.map((f) => ({ v: f.key, l: f.label })), (v) => onCfg({ group: v || undefined }, 'cambiar agrupación'), cfg.viz === 'kpi' ? 'Sin desglose' : '—')}
          {['barh', 'col', 'line', 'table'].includes(cfg.viz) && sel('Apilar / series por', cfg.g2, textFields.filter((f) => f.key !== cfg.group).map((f) => ({ v: f.key, l: f.label })), (v) => onCfg({ g2: v || undefined }, 'cambiar series'), 'Ninguno')}
          {cfg.viz !== 'kpi' && sel('Orden', cfg.sort || 'value', [{ v: 'value', l: 'Mayor valor primero' }, { v: 'label', l: 'Alfabético / cronológico' }, { v: 'natural', l: 'Orden del flujo' }], (v) => onCfg({ sort: v }, 'cambiar orden'))}
          <label className="pm-pf"><span>{cfg.viz === 'kpi' ? 'Ítems en el desglose' : 'Máx. categorías'}</span>
            <input type="number" min={0} max={200} className="pm-input" defaultValue={cfg.top ?? ''} placeholder="Todas" onBlur={(e) => onCfg({ top: Number(e.target.value) || undefined }, 'cambiar máximo')} />
          </label>
          <label className="pm-pf"><span>Unidad</span><input className="pm-input" defaultValue={cfg.unit || ''} placeholder="p. ej. %" onBlur={(e) => onCfg({ unit: e.target.value.trim() || undefined }, 'cambiar unidad')} /></label>
          {cfg.viz === 'barh' && (
            <label className="pm-pf"><span>Línea de referencia</span><input type="number" className="pm-input" defaultValue={cfg.ref ?? ''} placeholder="Ninguna" onBlur={(e) => onCfg({ ref: Number(e.target.value) || undefined }, 'cambiar referencia')} /></label>
          )}
          {cfg.viz === 'kpi' && (
            <>
              {sel('Color', cfg.tone || '', [{ v: 'warn', l: 'Advertencia (ámbar)' }, { v: 'bad', l: 'Crítico (naranja)' }], (v) => onCfg({ tone: (v || undefined) as QueryCfg['tone'] }, 'cambiar color'), 'Neutro')}
              <label className="pm-check"><input type="checkbox" checked={!!cfg.ofTotal} onChange={(e) => onCfg({ ofTotal: e.target.checked }, 'mostrar total')} />Mostrar «de N» (total sin los filtros del widget)</label>
            </>
          )}
        </>
      )}
      {!grouped && (
        <>
          <h4>Columnas</h4>
          <div className="pm-colpick">
            {fields.map((f) => (
              <label key={f.key} className="pm-check">
                <input type="checkbox" checked={(cfg.cols || []).includes(f.key)}
                  onChange={(e) => onCfg({ cols: e.target.checked ? [...(cfg.cols || []), f.key] : (cfg.cols || []).filter((c) => c !== f.key) }, 'cambiar columnas')} />
                {f.label}
              </label>
            ))}
          </div>
          {sel('Ordenar por', cfg.sort, fields.map((f) => ({ v: f.key, l: f.label })), (v) => onCfg({ sort: v || undefined }, 'cambiar orden'), 'Sin orden')}
          {sel('Dirección', String(cfg.dir || 1), [{ v: '1', l: 'Ascendente' }, { v: '-1', l: 'Descendente' }], (v) => onCfg({ dir: Number(v) as 1 | -1 }, 'cambiar dirección'))}
          <label className="pm-pf"><span>Máx. filas</span><input type="number" min={1} max={500} className="pm-input" defaultValue={cfg.top ?? 100} onBlur={(e) => onCfg({ top: Number(e.target.value) || 100 }, 'cambiar máximo')} /></label>
        </>
      )}

      <h4>Filtros</h4>
      {rules.length > 1 && sel('Deben cumplirse', cfg.logic || 'all', [{ v: 'all', l: 'Todos' }, { v: 'any', l: 'Al menos uno' }], (v) => onCfg({ logic: v as 'all' | 'any' }, 'cambiar lógica'))}
      {rules.map((r, i) => {
        const f = fieldOf(cfg.src, r.k);
        const ops = f ? OPS[f.type] : OPS.text;
        const op = ops.find((o) => o.key === r.op);
        const upd = (p: Partial<Rule>) => setRules(rules.map((x, j) => (j === i ? { ...x, ...p } : x)));
        const listId = `dl-${w.id}-${i}`;
        return (
          <div key={i} className="pm-rule">
            <Select size="sm" className="pm-sel-block" value={r.k} ariaLabel="Campo" onChange={(k) => { const nf = fieldOf(cfg.src, k)!; upd({ k, op: OPS[nf.type][0].key, v: '' }); }}
              options={fields.map((x) => ({ value: x.key, label: x.label }))} />
            <Select size="sm" className="pm-sel-block" value={r.op} ariaLabel="Operador"
              onChange={(o) => { const no = ops.find((x) => x.key === o); upd(no?.needs === op?.needs ? { op: o } : { op: o, v: '' }); }}
              options={ops.map((o) => ({ value: o.key, label: o.label }))} />
            {op?.needs === 'date' ? (
              <DateField size="sm" className="pm-sel-block" value={r.v} ariaLabel="Valor" onChange={(x) => upd({ v: x || '' })} />
            ) : op?.needs ? (
              <>
                <input className="pm-input" key={`${r.k}-${r.op}`} defaultValue={r.v} type={op.needs === 'days' || f?.type === 'num' ? 'number' : 'text'}
                  list={f?.type === 'text' ? listId : undefined} aria-label="Valor" onBlur={(e) => { if (e.target.value !== r.v) upd({ v: e.target.value }); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                {f?.type === 'text' && <datalist id={listId}>{distinct(r.k).map((v) => <option key={v} value={v} />)}</datalist>}
              </>
            ) : <span />}
            <button type="button" className="pm-icon-btn" aria-label="Quitar filtro" onClick={() => setRules(rules.filter((_, j) => j !== i))}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
          </div>
        );
      })}
      <button type="button" className="pm-btn" onClick={() => setRules([...rules, { k: textFields[0].key, op: '=', v: '' }])}>Agregar filtro</button>
      <label className="pm-check"><input type="checkbox" checked={cfg.useBoard !== false} onChange={(e) => onCfg({ useBoard: e.target.checked }, 'filtros del tablero')} />Responder a los filtros del tablero</label>

      <h4>Posición y tamaño (cuadrícula 48 × 48)</h4>
      <div className="pm-pos">
        {([['x', 'Columna'], ['y', 'Fila'], ['w', 'Ancho'], ['h', 'Alto']] as const).map(([k, l]) => (
          <label key={`${k}-${w[k]}`}><span>{l}</span>
            <input type="number" className="pm-input" defaultValue={w[k]} min={k === 'w' || k === 'h' ? MIN : 0} max={k === 'w' || k === 'h' ? N : N - MIN}
              onBlur={(e) => {
                const v = Math.round(Number(e.target.value)); if (Number.isNaN(v) || v === w[k]) return;
                const b = { x: w.x, y: w.y, w: w.w, h: w.h, [k]: v } as Box;
                b.w = Math.max(MIN, Math.min(N, b.w)); b.h = Math.max(MIN, Math.min(N, b.h));
                b.x = Math.max(0, Math.min(N - b.w, b.x)); b.y = Math.max(0, Math.min(N - b.h, b.y));
                onBox(b);
              }} />
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <button type="button" className="pm-btn" onClick={onDuplicate}>Duplicar</button>
        <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={onRemove}>Quitar</button>
      </div>
    </div>
  );
}

function NewBoard({ onClose }: { onClose: () => void }) {
  const { data, sb, reload } = usePm();
  const router = useRouter();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [copy, setCopy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || !sb) return null;
  const general = data.dashboards.find((d) => d.is_default);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !data.me) { setErr(data.me ? null : 'Tu cuenta no está enlazada a una persona.'); return; }
    setBusy(true);
    const pm = sb.schema('pm');
    const id = crypto.randomUUID();
    const { error } = await pm.from('dashboards').insert({ id, workspace_id: data.wsId, owner_id: data.me.id, name: name.trim(), is_shared: shared });
    if (error) { setErr(error.message); setBusy(false); return; }
    if (copy && general) {
      const rows = data.widgets.filter((w) => w.dashboard_id === general.id)
        .map((w) => ({ dashboard_id: id, type: w.type, title: w.title, config: w.config, position: w.position, width: w.width, x: w.x, y: w.y, w: w.w, h: w.h }));
      if (rows.length) await pm.from('dashboard_widgets').insert(rows);
    }
    await reload();
    setBusy(false);
    onClose();
    router.push(`/tablero/${id}`);
  };
  return (
    <Modal title="Nuevo tablero" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Nombre"><input className="pm-input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="p. ej. Seguimiento licencias" /></Field>
        <label className="pm-check"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />Empezar con una copia del tablero general</label>
        <label className="pm-check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Compartir con el equipo</label>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !name.trim()}>{busy ? 'Creando…' : 'Crear tablero'}</button>
        </div>
      </form>
    </Modal>
  );
}
