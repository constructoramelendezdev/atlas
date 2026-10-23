'use client';

// Listas de tareas y calendario compartidos por Mis tareas, Favoritos y Calendario.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DONE, itemTitle, personName, todayIso, useLookups, usePm, type WorkItem } from '@/lib/pm/data';
import { Avatar, Icon, PriorityIcon, StateIcon } from './ui';
import { fmtDate } from './DateField';
import { FavStar } from './Social';

const PALETTE = ['#2F6FDB', '#C2410C', '#2F7D4F', '#B7791F', '#7C3AED', '#0E7490', '#BE185D', '#4D7C0F'];
export function projectColor(id: string, ids: string[]) { return PALETTE[Math.max(0, ids.indexOf(id)) % PALETTE.length]; }

export function TaskRow({ w, showProject = true }: { w: WorkItem; showProject?: boolean }) {
  const { data } = usePm();
  const L = useLookups();
  if (!data) return null;
  const p = data.projects.find((x) => x.id === w.project_id);
  const done = DONE.includes(L.groupOf(w.state_id));
  const owner = (data.assignees.get(w.id) || [])[0];
  const op = owner ? L.person.get(owner) : undefined;
  const today = todayIso();
  const late = !done && w.target_date && w.target_date < today;
  return (
    <Link href={`/proyectos/${w.project_id}?item=${w.id}`} className="pm-trow">
      <StateIcon group={L.groupOf(w.state_id)} />
      <span className="mono pm-trow-code">{p?.identifier}-{w.sequence_id}</span>
      <span className="truncate" style={{ flex: 1, textDecoration: done ? 'line-through' : undefined, color: done ? 'var(--ink-3)' : undefined }}>{itemTitle(w)}</span>
      {showProject && p && <span className="pm-trow-proj truncate">{p.name}</span>}
      <PriorityIcon p={w.priority} />
      <span className="pm-trow-due" style={{ color: late ? 'var(--red)' : undefined }}>{w.target_date ? fmtDate(w.target_date, w.target_date.slice(0, 4) !== today.slice(0, 4)) : '—'}</span>
      {op ? <Avatar name={personName(op)} id={op.id} color={op.color} size={20} /> : <span style={{ width: 20 }} />}
      <FavStar entity="work_item" id={w.id} label={itemTitle(w)} size={13} />
    </Link>
  );
}

export function TaskGroup({ title, icon, items, defaultOpen = true, empty }: { title: string; icon?: React.ReactNode; items: WorkItem[]; defaultOpen?: boolean; empty?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="pm-tgroup">
      <button type="button" className="pm-tgroup-h" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon d={open ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'} size={13} />{icon}<b>{title}</b><span className="n">{items.length}</span>
      </button>
      {open && (items.length ? items.map((w) => <TaskRow key={w.id} w={w} />) : <div className="pm-tgroup-empty">{empty || 'Nada por aquí.'}</div>)}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Calendario (mes / semana) por fecha vigente; arrastrar una tarjeta cambia la fecha.
// ---------------------------------------------------------------------------
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const WD = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addD = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = (d: Date) => addD(d, -((d.getDay() + 6) % 7));

export function CalendarView({ items, storageKey }: { items: WorkItem[]; storageKey: string }) {
  const pmc = usePm();
  const { data, toast } = pmc;
  const L = useLookups();
  const [mode, setMode] = useState<'month' | 'week'>(() => { try { return (localStorage.getItem(`${storageKey}:mode`) as 'month' | 'week') || 'month'; } catch { return 'month'; } });
  const [cur, setCur] = useState(() => new Date());
  const [over, setOver] = useState<string | null>(null);
  const [more, setMore] = useState<string | null>(null);
  // Mover con teclado: Espacio levanta la tarjeta, las flechas eligen el día, Espacio la suelta y Esc cancela.
  const [lift, setLift] = useState<{ id: string; day: string } | null>(null);
  const [said, setSaid] = useState('');
  const pids = useMemo(() => [...new Set(items.map((w) => w.project_id))].sort(), [items]);
  const byDay = useMemo(() => {
    const m = new Map<string, WorkItem[]>();
    items.forEach((w) => { if (w.target_date) m.set(w.target_date, [...(m.get(w.target_date) || []), w]); });
    m.forEach((v) => v.sort((a, b) => Number(DONE.includes(L.groupOf(a.state_id))) - Number(DONE.includes(L.groupOf(b.state_id))) || a.sequence_id - b.sequence_id));
    return m;
  }, [items, L]);
  if (!data) return null;
  const setM = (m: 'month' | 'week') => { setMode(m); try { localStorage.setItem(`${storageKey}:mode`, m); } catch { /* sin almacenamiento */ } };
  const today = iso(new Date());
  const nav = (k: number) => setCur(k === 0 ? new Date() : mode === 'month' ? new Date(cur.getFullYear(), cur.getMonth() + k, 1) : addD(cur, 7 * k));

  const move = async (id: string, day: string) => {
    const w = data.items.find((x) => x.id === id);
    if (!w || w.target_date === day) return;
    if (w.class === 'epic') { toast('La fecha de un capítulo sale de sus tareas: mueve las tareas.'); return; }
    const prev = w.target_date;
    const patch: Record<string, unknown> = { target_date: day };
    if (w.start_date && w.start_date > day) patch.start_date = day;
    if (await pmc.saveRow('work_items', id, patch, 'No se pudo mover la fecha')) {
      toast(`${itemTitle(w)} → ${fmtDate(day)}`, () => void pmc.saveRow('work_items', id, { target_date: prev }, 'No se pudo deshacer'));
    }
  };
  const addDays = (ds: string, n: number) => iso(addD(new Date(`${ds}T12:00:00`), n));
  const chipKey = (e: React.KeyboardEvent, w: WorkItem) => {
    if (w.class === 'epic' || !w.target_date) return;
    const name = itemTitle(w);
    if (!lift || lift.id !== w.id) {
      if (e.key !== ' ') return;
      e.preventDefault(); setLift({ id: w.id, day: w.target_date }); setOver(w.target_date);
      setSaid(`${name} levantada en ${fmtDate(w.target_date)}. Flechas izquierda y derecha cambian un día, arriba y abajo una semana. Espacio la suelta, Escape cancela.`);
      return;
    }
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (step[e.key]) { e.preventDefault(); const day = addDays(lift.day, step[e.key]); setLift({ id: w.id, day }); setOver(day); setSaid(`Destino: ${fmtDate(day)}`); return; }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault(); const day = lift.day; setLift(null); setOver(null);
      setSaid(day === w.target_date ? `${name} se queda en ${fmtDate(day)}` : `${name} movida a ${fmtDate(day)}`);
      void move(w.id, day).then(() => window.setTimeout(() => document.querySelector<HTMLElement>(`[data-cev="${w.id}"]`)?.focus(), 80));
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setLift(null); setOver(null); setSaid('Movimiento cancelado'); }
  };
  const chip = (w: WorkItem, wide = false) => {
    const done = DONE.includes(L.groupOf(w.state_id));
    const p = data.projects.find((x) => x.id === w.project_id);
    return (
      <Link key={w.id} href={`/proyectos/${w.project_id}?item=${w.id}`} draggable={w.class !== 'epic'} data-cev={w.id}
        onKeyDown={(e) => chipKey(e, w)} onBlur={() => { if (lift?.id === w.id) { setLift(null); setOver(null); } }}
        aria-roledescription={w.class !== 'epic' && w.target_date ? 'tarjeta movible' : undefined} aria-keyshortcuts={w.class !== 'epic' ? 'Space' : undefined}
        onDragStart={(e) => { e.dataTransfer.setData('text/x-item', w.id); e.dataTransfer.effectAllowed = 'move'; }}
        className={`pm-cev ${done ? 'is-done' : ''} ${wide ? 'wide' : ''} ${lift?.id === w.id ? 'is-lifted' : ''}`} style={{ ['--c' as string]: projectColor(w.project_id, pids) }}
        title={`${p?.identifier}-${w.sequence_id} ${itemTitle(w)} · ${p?.name}${w.class !== 'epic' ? ' · Espacio: mover la fecha con el teclado' : ''}`}>
        <StateIcon group={L.groupOf(w.state_id)} size={11} />
        <span className="truncate">{itemTitle(w)}</span>
        {wide && <span className="pm-cev-p truncate">{p?.name}</span>}
      </Link>
    );
  };
  const drop = (day: string) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('text/x-item')) { e.preventDefault(); setOver(day); } },
    onDragLeave: () => setOver((o) => (o === day ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/x-item'); if (id) void move(id, day); },
  });

  let label = ''; let body: React.ReactNode;
  if (mode === 'month') {
    label = `${MONTHS[cur.getMonth()]} ${cur.getFullYear()}`;
    const start = monday(new Date(cur.getFullYear(), cur.getMonth(), 1));
    let cells = Array.from({ length: 42 }, (_, i) => addD(start, i));
    if (cells[35].getMonth() !== cur.getMonth()) cells = cells.slice(0, 35);
    body = (
      <>
        <div className="pm-cal-h">{WD.map((d) => <div key={d}>{d}</div>)}</div>
        <div className="pm-cal-g" style={{ gridTemplateRows: `repeat(${cells.length / 7}, minmax(108px, 1fr))` }}>
          {cells.map((d) => {
            const ds = iso(d); const list = byDay.get(ds) || [];
            const hol = data.holidays.has(ds);
            return (
              <div key={ds} className={`pm-cday ${d.getMonth() !== cur.getMonth() ? 'out' : ''} ${ds === today ? 'today' : ''} ${over === ds ? 'over' : ''} ${hol || d.getDay() === 0 || d.getDay() === 6 ? 'off' : ''}`} {...drop(ds)}>
                <span className="dn" aria-current={ds === today ? 'date' : undefined}>{d.getDate()}</span>
                {hol && <span className="pm-cday-hol" title="Festivo">festivo</span>}
                {(more === ds ? list : list.slice(0, 3)).map((w) => chip(w))}
                {list.length > 3 && more !== ds && <button type="button" className="pm-cmore" onClick={() => setMore(ds)}>+{list.length - 3} más</button>}
              </div>
            );
          })}
        </div>
      </>
    );
  } else {
    const ws = monday(cur);
    const days = Array.from({ length: 7 }, (_, i) => addD(ws, i));
    label = `${fmtDate(iso(days[0]), false)} – ${fmtDate(iso(days[6]))}`;
    body = (
      <div className="pm-week">
        {days.map((d) => {
          const ds = iso(d); const list = byDay.get(ds) || [];
          return (
            <div key={ds} className={`pm-wcol ${over === ds ? 'over' : ''}`} {...drop(ds)}>
              <div className={`pm-wcol-h ${ds === today ? 'today' : ''}`}><b>{d.getDate()}</b><span>{WD[(d.getDay() + 6) % 7]}</span>{data.holidays.has(ds) && <span className="pm-cday-hol">festivo</span>}</div>
              <div className="pm-wcol-b">{list.length ? list.map((w) => chip(w, true)) : <span className="pm-tgroup-empty" style={{ padding: 4 }}>Sin entregas</span>}</div>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div className="pm-cal">
      <div className="pm-cal-bar">
        <button type="button" className="pm-btn" onClick={() => nav(0)}>Hoy</button>
        <button type="button" className="pm-icon-btn" aria-label="Anterior" onClick={() => nav(-1)}><Icon d="M10 4L6 8l4 4" /></button>
        <button type="button" className="pm-icon-btn" aria-label="Siguiente" onClick={() => nav(1)}><Icon d="M6 4l4 4-4 4" /></button>
        <h2 aria-live="polite">{label}</h2>
        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>Arrastra una tarjeta a otro día para cambiar su fecha vigente (con teclado: Espacio, flechas y Espacio).</span>
        <div className="pm-chips" style={{ marginLeft: 'auto' }} role="group" aria-label="Vista">
          <button type="button" className="pm-chip" aria-pressed={mode === 'month'} onClick={() => setM('month')}>Mes</button>
          <button type="button" className="pm-chip" aria-pressed={mode === 'week'} onClick={() => setM('week')}>Semana</button>
        </div>
      </div>
      {body}
      <div className="pm-sr" role="status" aria-live="assertive">{said}</div>
      {pids.length > 1 && pids.length <= 12 && (
        <div className="pm-cal-legend">
          {pids.map((id) => <span key={id}><i style={{ background: projectColor(id, pids) }} />{data.projects.find((p) => p.id === id)?.name}</span>)}
        </div>
      )}
    </div>
  );
}
