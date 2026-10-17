'use client';

// Widgets del tablero. Cada widget = tipo + métrica + parámetros (config jsonb
// en pm.dashboard_widgets). Las métricas se calculan aquí sobre los datos del
// espacio de trabajo; agregar una métrica = una entrada en METRICS.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  DONE, fmtDate, itemTitle, personLoad, personName, todayIso, useLookups, usePm,
  type PmData, type Widget, type WidgetType, type WorkItem,
} from '@/lib/pm/data';
import { Avatar, StateIcon, Tag } from './ui';

type Lk = ReturnType<typeof useLookups>;

// Colores de serie (validados con el validador de paleta: ΔE CVD 28.8)
const C_ON = '#2F6FDB';
const C_LATE = '#C2410C';
const C_NONE = '#A2A19B';

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------
export const CATALOG: { type: WidgetType; metric?: string; label: string; help: string; defaults: Record<string, unknown>; width: number }[] = [
  { type: 'kpi', metric: 'items_late', label: 'Ítems vencidos', help: 'Ítems abiertos con fecha vigente pasada.', defaults: {}, width: 1 },
  { type: 'kpi', metric: 'items_due_7d', label: 'Vencen pronto', help: 'Ítems abiertos que vencen en los próximos días.', defaults: { days: 7 }, width: 1 },
  { type: 'kpi', metric: 'people_over', label: 'Personas sobre su capacidad', help: 'Dedicación declarada por encima de su capacidad.', defaults: {}, width: 1 },
  { type: 'kpi', metric: 'on_time_rate', label: 'Entregas a tiempo', help: '% de entregas con fecha planillada cumplida en el periodo.', defaults: { days: 90 }, width: 1 },
  { type: 'kpi', metric: 'delivered', label: 'Entregas en el periodo', help: 'Ítems con fecha real de entrega en los últimos días.', defaults: { days: 30 }, width: 1 },
  { type: 'kpi', metric: 'projects_active', label: 'Proyectos activos', help: 'Proyectos que no están en pausa ni terminados.', defaults: {}, width: 1 },
  { type: 'kpi', metric: 'projects_no_segment', label: 'Proyectos sin segmento', help: 'Activos sin VIS / NO VIS.', defaults: {}, width: 1 },
  { type: 'bar', metric: 'deliveries_by_month', label: 'Entregas por mes', help: 'A tiempo, tarde o sin fecha planillada.', defaults: { months: 6 }, width: 2 },
  { type: 'bar', metric: 'open_by_module_type', label: 'Ítems abiertos por etapa', help: 'Dónde está el trabajo pendiente.', defaults: {}, width: 2 },
  { type: 'bar', metric: 'open_by_person', label: 'Ítems abiertos por responsable', help: 'Carga de ítems por persona.', defaults: {}, width: 2 },
  { type: 'bar', metric: 'projects_by_stage', label: 'Proyectos por etapa actual', help: 'En qué etapa va cada proyecto activo.', defaults: {}, width: 2 },
  { type: 'list', metric: 'upcoming', label: 'Próximas entregas', help: 'Ítems abiertos que vencen pronto.', defaults: { days: 14 }, width: 2 },
  { type: 'list', metric: 'late', label: 'Ítems vencidos (lista)', help: 'Del más atrasado al menos.', defaults: {}, width: 2 },
  { type: 'list', metric: 'recent', label: 'Entregas recientes', help: 'Lo último que se entregó.', defaults: { days: 14 }, width: 2 },
  { type: 'capacity', label: 'Carga del equipo', help: 'Dedicación actual por persona.', defaults: {}, width: 2 },
  { type: 'trend', label: 'Carga semanal del equipo', help: 'Promedio semanal (foto de cada lunes).', defaults: { weeks: 12 }, width: 2 },
];
export const catalogOf = (w: Pick<Widget, 'type' | 'config'>) =>
  CATALOG.find((c) => c.type === w.type && (c.metric ?? null) === ((w.config?.metric as string) ?? null)) || CATALOG.find((c) => c.type === w.type)!;

// ---------------------------------------------------------------------------
// Cálculos
// ---------------------------------------------------------------------------
const addDays = (iso: string, n: number) => new Date(new Date(iso + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
function leaves(d: PmData) { return d.items.filter((w) => w.class !== 'epic'); }
function onTime(d: PmData, w: WorkItem): 'on' | 'late' | 'none' {
  const plan = d.deliverables.get(w.id)?.committed_due || w.target_date;
  if (!plan || !w.actual_end) return 'none';
  return w.actual_end <= plan ? 'on' : 'late';
}

// ---------------------------------------------------------------------------
// Renderizado
// ---------------------------------------------------------------------------
export function WidgetBody({ w }: { w: Widget }) {
  const { data } = usePm();
  const L = useLookups();
  if (!data) return null;
  switch (w.type) {
    case 'kpi': return <Kpi d={data} L={L} cfg={w.config} />;
    case 'bar': return <BarWidget d={data} L={L} cfg={w.config} />;
    case 'list': return <ListWidget d={data} L={L} cfg={w.config} />;
    case 'capacity': return <CapacityWidget d={data} />;
    case 'trend': return <TrendWidget d={data} cfg={w.config} />;
    default: return null;
  }
}

function Kpi({ d, L, cfg }: { d: PmData; L: Lk; cfg: Record<string, any> }) {
  const today = todayIso();
  const open = leaves(d).filter((w) => !DONE.includes(L.groupOf(w.state_id)));
  let value: string | number = '—';
  let sub = '';
  let tone: string | undefined;
  switch (cfg.metric) {
    case 'items_late': {
      const late = open.filter((w) => w.target_date && w.target_date < today);
      value = late.length; tone = late.length ? 'var(--red)' : undefined;
      const byP = new Map<string, number>();
      late.forEach((w) => byP.set(w.project_id, (byP.get(w.project_id) || 0) + 1));
      sub = [...byP].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([p, n]) => `${d.projects.find((x) => x.id === p)?.name ?? '—'} ${n}`).join(' · ') || 'Nada vencido';
      break;
    }
    case 'items_due_7d': {
      const days = Number(cfg.days) || 7;
      value = open.filter((w) => w.target_date && w.target_date >= today && w.target_date <= addDays(today, days)).length;
      sub = `próximos ${days} días`;
      break;
    }
    case 'people_over': {
      const over = d.people.map((p) => ({ p, l: personLoad(d, p.id) })).filter((x) => x.l > (x.p.capacity_pct ?? 100));
      value = `${over.length} de ${d.people.length}`; tone = over.length ? 'var(--orange)' : undefined;
      sub = over.sort((a, b) => b.l - a.l).slice(0, 2).map((x) => `${personName(x.p).split(' ')[0]} ${Math.round(x.l)} %`).join(' · ') || 'Nadie sobreasignado';
      break;
    }
    case 'on_time_rate': {
      const days = Number(cfg.days) || 90;
      const since = addDays(today, -days);
      const del = leaves(d).filter((w) => w.actual_end && w.actual_end >= since && w.actual_end <= today);
      const judged = del.map((w) => onTime(d, w)).filter((x) => x !== 'none');
      value = judged.length ? `${Math.round((judged.filter((x) => x === 'on').length / judged.length) * 100)} %` : '—';
      sub = `${judged.length} de ${del.length} entregas con fecha planillada · ${days} días`;
      break;
    }
    case 'delivered': {
      const days = Number(cfg.days) || 30;
      value = leaves(d).filter((w) => w.actual_end && w.actual_end >= addDays(today, -days) && w.actual_end <= today).length;
      sub = `últimos ${days} días`;
      break;
    }
    case 'projects_active':
      value = d.projects.filter((p) => !['paused', 'completed', 'cancelled'].includes(L.groupOf(p.state_id))).length;
      sub = `de ${d.projects.length} proyectos`;
      break;
    case 'projects_no_segment':
      value = d.projects.filter((p) => !['paused', 'completed', 'cancelled'].includes(L.groupOf(p.state_id)) && !p.segment_id).length;
      sub = 'activos, VIS / NO VIS por diligenciar';
      break;
  }
  return (
    <div>
      <div style={{ fontSize: 28, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone, lineHeight: 1.15 }}>{value}</div>
      <div className="truncate" style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 4 }}>{sub}</div>
    </div>
  );
}

// ---- barras ---------------------------------------------------------------
interface Series { key: string; label: string; color: string }
interface Row { label: string; values: Record<string, number>; href?: string }

function BarWidget({ d, L, cfg }: { d: PmData; L: Lk; cfg: Record<string, any> }) {
  const today = todayIso();
  const open = leaves(d).filter((w) => !DONE.includes(L.groupOf(w.state_id)));
  if (cfg.metric === 'deliveries_by_month') {
    const months = Math.max(2, Math.min(24, Number(cfg.months) || 6));
    const keys: string[] = [];
    const t = new Date(today.slice(0, 7) + '-01T12:00:00Z');
    for (let i = months - 1; i >= 0; i--) {
      const m = new Date(t); m.setUTCMonth(m.getUTCMonth() - i); keys.push(m.toISOString().slice(0, 7));
    }
    const rows: Row[] = keys.map((k) => {
      const del = leaves(d).filter((w) => w.actual_end?.startsWith(k));
      const v = { on: 0, late: 0, none: 0 };
      del.forEach((w) => { v[onTime(d, w)]++; });
      return { label: fmtDate(k + '-01').replace(/^1 /, ''), values: v };
    });
    return <Columns rows={rows} series={[{ key: 'on', label: 'A tiempo', color: C_ON }, { key: 'late', label: 'Tarde', color: C_LATE }, { key: 'none', label: 'Sin fecha planillada', color: C_NONE }]} />;
  }
  let rows: Row[] = [];
  if (cfg.metric === 'open_by_module_type') {
    const byType = new Map<string, number>();
    open.forEach((w) => {
      const m = d.modules.find((x) => x.id === w.module_id);
      const k = m ? L.mtype.get(m.module_type_id)?.name || 'Etapa' : 'Sin etapa';
      byType.set(k, (byType.get(k) || 0) + 1);
    });
    rows = d.moduleTypes.map((t) => ({ label: t.name, values: { n: byType.get(t.name) || 0 } }));
    if (byType.get('Sin etapa')) rows.push({ label: 'Sin etapa', values: { n: byType.get('Sin etapa')! } });
  } else if (cfg.metric === 'open_by_person') {
    const by = new Map<string, number>();
    open.forEach((w) => (d.assignees.get(w.id) || ['—']).forEach((p) => by.set(p, (by.get(p) || 0) + 1)));
    rows = [...by].sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([p, n]) => ({ label: p === '—' ? 'Sin responsable' : personName(L.person.get(p)), values: { n } }));
  } else if (cfg.metric === 'projects_by_stage') {
    const by = new Map<string, number>();
    d.projects.filter((p) => !['paused', 'completed', 'cancelled'].includes(L.groupOf(p.state_id))).forEach((p) => {
      const mods = d.modules.filter((m) => m.project_id === p.id)
        .sort((a, b) => (L.mtype.get(a.module_type_id)?.sort_order ?? 0) - (L.mtype.get(b.module_type_id)?.sort_order ?? 0));
      const cur = mods.find((m) => L.groupOf(m.state_id) === 'started') || mods.find((m) => !DONE.includes(L.groupOf(m.state_id)));
      const k = cur ? L.mtype.get(cur.module_type_id)?.name || 'Etapa' : 'Sin etapa activa';
      by.set(k, (by.get(k) || 0) + 1);
    });
    rows = [...d.moduleTypes.map((t) => t.name), 'Sin etapa activa'].filter((k) => by.get(k)).map((k) => ({ label: k, values: { n: by.get(k)! } }));
  }
  return <HBars rows={rows} />;
}

function Legend({ series }: { series: Series[] }) {
  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-2)', marginBottom: 8 }}>
      {series.map((s) => (
        <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />{s.label}
        </span>
      ))}
    </div>
  );
}

function TableView({ rows, series }: { rows: Row[]; series: Series[] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
      <thead><tr><th style={{ textAlign: 'left', fontWeight: 500, color: 'var(--ink-3)', padding: '4px 0' }} />{series.map((s) => <th key={s.key} style={{ textAlign: 'right', fontWeight: 500, color: 'var(--ink-3)', padding: '4px 6px' }}>{s.label}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.label} style={{ borderTop: '1px solid var(--grid-line)' }}><td style={{ padding: '4px 0' }}>{r.label}</td>{series.map((s) => <td key={s.key} className="mono" style={{ textAlign: 'right', padding: '4px 6px' }}>{r.values[s.key] || 0}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Columns({ rows, series }: { rows: Row[]; series: Series[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const totals = rows.map((r) => series.reduce((a, s) => a + (r.values[s.key] || 0), 0));
  const max = Math.max(1, ...totals);
  const H = 150;
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start' }}>
        <Legend series={series} />
        <button type="button" className="pm-chip" style={{ marginLeft: 'auto', height: 22 }} aria-pressed={table} onClick={() => setTable((t) => !t)}>Tabla</button>
      </div>
      {table ? <TableView rows={rows} series={series} /> : (
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))`, alignItems: 'end', height: H, borderBottom: '1px solid var(--line-strong)' }}
            role="img" aria-label={rows.map((r, i) => `${r.label}: ${totals[i]}`).join(', ')}>
            {rows.map((r, i) => (
              <div key={r.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', position: 'relative', cursor: 'default' }}>
                {hover === i && <span aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--hover)', borderRadius: 4 }} />}
                <div style={{ width: 'min(24px, 60%)', display: 'flex', flexDirection: 'column-reverse', gap: 2, position: 'relative' }}>
                  {series.map((s, si) => {
                    const v = r.values[s.key] || 0;
                    if (!v) return null;
                    const top = series.slice(si + 1).every((x) => !(r.values[x.key] || 0));
                    return <span key={s.key} style={{ height: (v / max) * (H - 24), background: s.color, borderRadius: top ? '4px 4px 0 0' : 0 }} />;
                  })}
                </div>
                {i === rows.length - 1 && totals[i] > 0 && <span className="mono" style={{ position: 'relative', fontSize: 11, color: 'var(--ink-2)', order: -1, marginBottom: 2 }}>{totals[i]}</span>}
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))`, fontSize: 11, color: 'var(--ink-3)', textAlign: 'center', marginTop: 4 }}>
            {rows.map((r) => <span key={r.label} className="truncate">{r.label}</span>)}
          </div>
          {hover !== null && (
            <div role="tooltip" style={{ position: 'absolute', top: 0, left: `min(calc(${((hover + 0.5) / rows.length) * 100}% + 12px), calc(100% - 170px))`, background: '#1B1A18', color: '#fff', borderRadius: 7, padding: '7px 9px', fontSize: 12, pointerEvents: 'none', minWidth: 150, boxShadow: '0 8px 22px rgba(0,0,0,.25)' }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{rows[hover].label} · {totals[hover]}</div>
              {series.map((s) => <div key={s.key} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />{s.label}<span style={{ marginLeft: 'auto' }}>{rows[hover].values[s.key] || 0}</span></div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function HBars({ rows }: { rows: Row[] }) {
  const max = Math.max(1, ...rows.map((r) => r.values.n || 0));
  if (!rows.length) return <div style={{ color: 'var(--ink-3)' }}>Sin datos.</div>;
  return (
    <div role="list" style={{ display: 'grid', gap: 6 }}>
      {rows.map((r) => (
        <div role="listitem" key={r.label} title={`${r.label}: ${r.values.n}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 40%) minmax(0, 1fr) 34px', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
          <span className="truncate" style={{ color: 'var(--ink-2)' }}>{r.label}</span>
          <span style={{ height: 14, display: 'flex' }}>
            <span style={{ width: `${((r.values.n || 0) / max) * 100}%`, minWidth: r.values.n ? 3 : 0, background: C_ON, borderRadius: '0 4px 4px 0' }} />
          </span>
          <span className="mono" style={{ textAlign: 'right', color: 'var(--ink-2)' }}>{r.values.n || 0}</span>
        </div>
      ))}
    </div>
  );
}

// ---- listas ---------------------------------------------------------------
function ListWidget({ d, L, cfg }: { d: PmData; L: Lk; cfg: Record<string, any> }) {
  const today = todayIso();
  const open = leaves(d).filter((w) => !DONE.includes(L.groupOf(w.state_id)));
  let items: WorkItem[] = [];
  if (cfg.metric === 'upcoming') {
    const days = Number(cfg.days) || 14;
    items = open.filter((w) => w.target_date && w.target_date >= today && w.target_date <= addDays(today, days)).sort((a, b) => a.target_date!.localeCompare(b.target_date!));
  } else if (cfg.metric === 'late') {
    items = open.filter((w) => w.target_date && w.target_date < today).sort((a, b) => a.target_date!.localeCompare(b.target_date!));
  } else if (cfg.metric === 'recent') {
    const days = Number(cfg.days) || 14;
    items = leaves(d).filter((w) => w.actual_end && w.actual_end >= addDays(today, -days) && w.actual_end <= today).sort((a, b) => b.actual_end!.localeCompare(a.actual_end!));
  }
  if (!items.length) return <div style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Nada por ahora.</div>;
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 260, overflowY: 'auto' }}>
      {items.slice(0, 30).map((w) => {
        const p = d.projects.find((x) => x.id === w.project_id);
        const m = d.modules.find((x) => x.id === w.module_id);
        const who = L.person.get((d.assignees.get(w.id) || [])[0] || '');
        const date = cfg.metric === 'recent' ? w.actual_end : w.target_date;
        return (
          <li key={w.id} style={{ borderTop: '1px solid var(--grid-line)' }}>
            <Link href={`/proyectos/${w.project_id}${m ? `?etapa=${m.id}` : ''}`} style={{ display: 'grid', gridTemplateColumns: '14px minmax(0,1fr) auto 20px', gap: 8, alignItems: 'center', padding: '7px 0', fontSize: 12.5 }}>
              <StateIcon group={L.groupOf(w.state_id)} size={13} />
              <span className="truncate"><span className="mono" style={{ color: 'var(--ink-3)', fontSize: 11 }}>{p?.identifier}-{w.sequence_id}</span> {itemTitle(w, m ? L.moduleName(m) : undefined)}</span>
              <span style={{ color: cfg.metric === 'late' ? 'var(--red)' : 'var(--ink-2)', whiteSpace: 'nowrap' }}>{fmtDate(date)}</span>
              <span>{who ? <Avatar name={personName(who)} id={who.id} color={who.color} size={18} /> : null}</span>
            </Link>
          </li>
        );
      })}
      {items.length > 30 && <li style={{ fontSize: 12, color: 'var(--ink-3)', paddingTop: 6 }}>y {items.length - 30} más</li>}
    </ul>
  );
}

// ---- capacidad --------------------------------------------------------------
function CapacityWidget({ d }: { d: PmData }) {
  const rows = d.people.map((p) => ({ p, l: personLoad(d, p.id), cap: p.capacity_pct ?? 100 })).filter((x) => x.l > 0).sort((a, b) => b.l - a.l);
  const SCALE = 150;
  if (!rows.length) return <div style={{ color: 'var(--ink-3)' }}>Sin asignaciones activas.</div>;
  return (
    <div style={{ display: 'grid', gap: 7 }}>
      {rows.map(({ p, l, cap }) => (
        <Link key={p.id} href="/capacidad" title={`${personName(p)}: ${Math.round(l)} %`} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 34%) minmax(0,1fr) 44px', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
          <span className="truncate" style={{ color: 'var(--ink-2)' }}>{personName(p)}</span>
          <span style={{ position: 'relative', height: 12, background: '#F1F1EE', borderRadius: 3 }}>
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${(Math.min(l, SCALE) / SCALE) * 100}%`, background: l > cap ? C_LATE : C_ON, borderRadius: '0 4px 4px 0' }} />
            <span aria-hidden="true" style={{ position: 'absolute', left: `${(cap / SCALE) * 100}%`, top: -2, bottom: -2, width: 1, background: 'var(--ink)' }} />
          </span>
          <span className="mono" style={{ textAlign: 'right', color: l > cap ? 'var(--red)' : 'var(--ink-2)' }}>{Math.round(l)} %</span>
        </Link>
      ))}
      <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>La línea marca la capacidad de cada persona; naranja = por encima.</div>
    </div>
  );
}

// ---- tendencia ----------------------------------------------------------------
function TrendWidget({ d, cfg }: { d: PmData; cfg: Record<string, any> }) {
  const weeks = Math.max(2, Math.min(26, Number(cfg.weeks) || 12));
  const [hover, setHover] = useState<number | null>(null);
  const points = useMemo(() => {
    const byWeek = new Map<string, Map<string, number>>();
    d.snapshots.forEach((s) => {
      const m = byWeek.get(s.week_start) || new Map<string, number>();
      m.set(s.person_id, (m.get(s.person_id) || 0) + s.allocation_pct);
      byWeek.set(s.week_start, m);
    });
    return [...byWeek.keys()].sort().slice(-weeks).map((wk) => {
      const m = byWeek.get(wk)!;
      const vals = d.people.map((p) => m.get(p.id) || 0);
      return { wk, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, over: d.people.filter((p) => (m.get(p.id) || 0) > (p.capacity_pct ?? 100)).length };
    });
  }, [d, weeks]);
  if (points.length < 2) {
    return (
      <div style={{ color: 'var(--ink-3)', fontSize: 12.5, lineHeight: 1.5 }}>
        {points.length === 1 ? <>Primera foto: semana del {fmtDate(points[0].wk)}, promedio <b style={{ color: 'var(--ink)' }}>{Math.round(points[0].avg)} %</b>, {points[0].over} sobre su capacidad.</> : 'Aún no hay fotos.'}
        <br />La línea aparece desde la segunda semana: la foto se toma cada lunes.
      </div>
    );
  }
  const W = 520, H = 150, pad = { l: 34, r: 12, t: 10, b: 22 };
  const max = Math.max(100, ...points.map((p) => p.avg)) * 1.1;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, 50, 100].filter((t) => t <= max);
  const last = points[points.length - 1];
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Carga promedio semanal: ${points.map((p) => `${fmtDate(p.wk)} ${Math.round(p.avg)} %`).join(', ')}`}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (points.length - 1)))));
        }}
        onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EEEEEA" strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#6E6D68">{t}%</text>
          </g>
        ))}
        <path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.avg)}`).join(' ')} fill="none" stroke={C_ON} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="#DADAD5" strokeWidth="1" />}
        <circle cx={x(hover ?? points.length - 1)} cy={y(points[hover ?? points.length - 1].avg)} r="4.5" fill={C_ON} stroke="#fff" strokeWidth="2" />
        <text x={x(0)} y={H - 6} fontSize="10" fill="#6E6D68">{fmtDate(points[0].wk)}</text>
        <text x={x(points.length - 1)} y={H - 6} fontSize="10" fill="#6E6D68" textAnchor="end">{fmtDate(last.wk)}</text>
      </svg>
      <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
        {hover !== null
          ? <>Semana del {fmtDate(points[hover].wk)}: <b style={{ color: 'var(--ink)' }}>{Math.round(points[hover].avg)} %</b> promedio · {points[hover].over} sobre su capacidad</>
          : <>Última semana: <b style={{ color: 'var(--ink)' }}>{Math.round(last.avg)} %</b> promedio · {last.over} sobre su capacidad</>}
      </div>
    </div>
  );
}

export function TagForType({ type }: { type: WidgetType }) {
  const label = { kpi: 'Indicador', bar: 'Gráfico', list: 'Lista', capacity: 'Capacidad', trend: 'Tendencia' }[type];
  return <Tag>{label}</Tag>;
}
