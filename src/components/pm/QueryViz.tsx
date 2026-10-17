'use client';

// Dibuja una consulta (QueryCfg) con el gráfico elegido. Clic en una barra,
// segmento o fila de resumen → filtro del tablero (filtro cruzado).

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { fmtDate, type PmData } from '@/lib/pm/data';
import {
  aggregate, applyFilters, buildRows, colorOf, fieldOf, fmtNum, groupRows,
  type QueryCfg, type Row, type Rule,
} from '@/lib/pm/query';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Props {
  d: PmData;
  cfg: QueryCfg;
  projectId?: string | null;
  board?: Rule[];
  onPick?: (rule: Rule) => void;
}

export function useQueryRows(d: PmData, cfg: QueryCfg, projectId?: string | null, board?: Rule[]) {
  return useMemo(() => {
    const base = buildRows(d, cfg.src, projectId);
    const scoped = cfg.useBoard === false ? base : applyFilters(cfg.src, base, board || []);
    return { scoped, rows: applyFilters(cfg.src, scoped, cfg.filters || [], cfg.logic) };
  }, [d, cfg, projectId, board]);
}

export default function QueryViz({ d, cfg, projectId, board, onPick }: Props) {
  const { rows, scoped } = useQueryRows(d, cfg, projectId, board);
  const [tip, setTip] = useState<{ x: number; y: number; html: React.ReactNode } | null>(null);
  const pick = (label: string) => { if (cfg.group && label !== 'Sin valor' && label !== 'Otros') onPick?.({ k: cfg.group, op: '=', v: label }); };
  const tipProps = (content: React.ReactNode) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, html: content }),
    onMouseLeave: () => setTip(null),
  });
  const tipEl = tip && (
    <div className="pm-tip" style={{ left: Math.min(tip.x + 12, window.innerWidth - 240), top: tip.y + 14 }}>{tip.html}</div>
  );

  if (cfg.viz === 'list') return <ListViz d={d} cfg={cfg} rows={rows} />;
  if (cfg.viz === 'kpi') {
    const v = aggregate(rows, cfg.agg, cfg.field);
    const total = cfg.ofTotal ? scoped.length : null;
    const g = cfg.group ? groupRows(d, rows, { ...cfg, top: cfg.top || 3, sort: 'value' }) : null;
    const tone = v && cfg.tone === 'bad' ? 'var(--orange)' : v && cfg.tone === 'warn' ? 'var(--amber)' : 'var(--ink)';
    return (
      <div className="pm-kpiv">
        <div className="v" style={{ color: tone }}>
          {fmtNum(v, cfg.unit)}{total !== null && <small> de {total}</small>}
        </div>
        {g && g.groups.length > 0 && (
          <div className="s truncate">
            {g.groups.map((x, i) => (
              <span key={x.label}>{i > 0 && ' · '}<button type="button" className="pm-linkbtn" onClick={() => pick(x.label)}>{x.label} {fmtNum(x.value)}</button></span>
            ))}
            {g.more > 0 && <span> · +{g.more}</span>}
          </div>
        )}
      </div>
    );
  }
  if (!cfg.group) return <div className="pm-wempty">Elige «Agrupar por» en las propiedades del widget.</div>;
  const { groups, stacks, more } = groupRows(d, rows, cfg);
  if (!groups.length) return <div className="pm-wempty">Sin datos con estos filtros.</div>;
  const unit = cfg.unit;
  const legend = cfg.g2 && stacks.length > 1 && (
    <div className="pm-legend">
      {stacks.map((s) => <span key={s}><i style={{ background: colorOf(cfg.g2, s, stacks) }} />{s}</span>)}
    </div>
  );
  const segTip = (g: { label: string; value: number }, part?: { label: string; value: number }) => (
    <><b>{g.label}</b>{part ? <div>{part.label}: {fmtNum(part.value, unit)}</div> : null}<div>Total: {fmtNum(g.value, unit)}</div></>
  );

  if (cfg.viz === 'barh') {
    const max = Math.max(...groups.map((g) => g.value), cfg.ref || 0, 1);
    return (
      <div className="pm-viz">
        {legend}
        <div className="pm-hbars">
          {groups.map((g) => (
            <button type="button" key={g.label} className="row" onClick={() => pick(g.label)} {...tipProps(segTip(g))}>
              <span className="n truncate">{g.label}</span>
              <span className="tr">
                {cfg.g2 && g.parts.length
                  ? <span className="stk" style={{ width: `${(g.value / max) * 100}%` }}>{stacks.map((s) => { const p = g.parts.find((x) => x.label === s); return p && p.value > 0 ? <span key={s} style={{ flex: p.value, background: colorOf(cfg.g2, s, stacks) }} {...tipProps(segTip(g, p))} /> : null; })}</span>
                  : <span className="stk" style={{ width: `${(g.value / max) * 100}%` }}><span style={{ flex: 1, background: cfg.ref && g.value > cfg.ref ? 'var(--orange)' : CATS0 }} /></span>}
                {cfg.ref ? <i className="ref" style={{ left: `${(cfg.ref / max) * 100}%` }} /> : null}
              </span>
              <span className="v">{fmtNum(g.value, unit)}</span>
            </button>
          ))}
          {more > 0 && <div className="pm-more">+{more} más</div>}
        </div>
        {tipEl}
      </div>
    );
  }
  if (cfg.viz === 'col') {
    const max = Math.max(...groups.map((g) => g.value), 1);
    return (
      <div className="pm-viz">
        {legend}
        <div className="pm-cols">
          {groups.map((g) => (
            <button type="button" key={g.label} className="c" onClick={() => pick(g.label)} {...tipProps(segTip(g))}>
              <span className="v">{fmtNum(g.value)}</span>
              <span className="tr">
                <span className="stk" style={{ height: `${(g.value / max) * 100}%` }}>
                  {cfg.g2 && g.parts.length
                    ? stacks.slice().reverse().map((s) => { const p = g.parts.find((x) => x.label === s); return p && p.value > 0 ? <span key={s} style={{ flex: p.value, background: colorOf(cfg.g2, s, stacks) }} {...tipProps(segTip(g, p))} /> : null; })
                    : <span style={{ flex: 1, background: CATS0 }} />}
                </span>
              </span>
              <span className="n truncate">{g.label}</span>
            </button>
          ))}
        </div>
        {tipEl}
      </div>
    );
  }
  if (cfg.viz === 'donut') {
    const total = groups.reduce((s, g) => s + g.value, 0) || 1;
    const labels = groups.map((g) => g.label);
    let acc = 0;
    const R = 40, r = 26;
    const arcs = groups.map((g) => {
      const a0 = (acc / total) * Math.PI * 2; acc += g.value; const a1 = (acc / total) * Math.PI * 2;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${50 + rad * Math.sin(a)} ${50 - rad * Math.cos(a)}`;
      const path = groups.length === 1
        ? `M50 ${50 - R}A${R} ${R} 0 1 1 49.99 ${50 - R}L49.99 ${50 - r}A${r} ${r} 0 1 0 50 ${50 - r}Z`
        : `M${p(R, a0)}A${R} ${R} 0 ${big} 1 ${p(R, a1)}L${p(r, a1)}A${r} ${r} 0 ${big} 0 ${p(r, a0)}Z`;
      return { g, path };
    });
    return (
      <div className="pm-donut">
        <svg viewBox="0 0 100 100" role="img" aria-label="Dona">
          {arcs.map(({ g, path }) => (
            <path key={g.label} d={path} fill={colorOf(cfg.group === 'stategroup' || cfg.group === 'ontime' ? cfg.group : undefined, g.label, labels)}
              stroke="var(--surface)" strokeWidth="1.2" onClick={() => pick(g.label)} {...tipProps(segTip(g))} style={{ cursor: 'pointer' }} />
          ))}
          <text x="50" y="50" textAnchor="middle" dominantBaseline="central" style={{ fontSize: 13, fontWeight: 600, fill: 'var(--ink)' }}>{fmtNum(total)}</text>
        </svg>
        <div className="lg">
          {groups.map((g) => (
            <button type="button" key={g.label} onClick={() => pick(g.label)}>
              <i style={{ background: colorOf(cfg.group === 'stategroup' || cfg.group === 'ontime' ? cfg.group : undefined, g.label, labels) }} />
              <span className="truncate">{g.label}</span><span className="v">{fmtNum(g.value, unit)}</span>
            </button>
          ))}
          {more > 0 && <div className="pm-more">+{more} más</div>}
        </div>
        {tipEl}
      </div>
    );
  }
  if (cfg.viz === 'line') {
    const series = cfg.g2 ? stacks : ['Total'];
    const vals = (g: (typeof groups)[number], s: string) => (cfg.g2 ? g.parts.find((p) => p.label === s)?.value ?? 0 : g.value);
    const max = Math.max(...groups.flatMap((g) => series.map((s) => vals(g, s))), 1);
    const W = 300, H = 120, L = 30, B = 18, T = 8;
    const x = (i: number) => L + (groups.length === 1 ? (W - L - 6) / 2 : (i / (groups.length - 1)) * (W - L - 6));
    const y = (v: number) => T + (1 - v / max) * (H - T - B);
    if (groups.length < 2) return <div className="pm-wempty">Hace falta al menos dos puntos ({groups.length} hasta ahora).</div>;
    const step = Math.ceil(groups.length / 6);
    return (
      <div className="pm-viz">
        {cfg.g2 && legend}
        <svg viewBox={`0 0 ${W} ${H}`} className="pm-line" preserveAspectRatio="none" role="img" aria-label="Línea">
          {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - 4} y1={y(max * f)} y2={y(max * f)} className="gl" /><text x={L - 4} y={y(max * f)} textAnchor="end" dominantBaseline="central">{fmtNum(max * f)}</text></g>)}
          {series.map((s, si) => (
            <polyline key={s} fill="none" stroke={cfg.g2 ? colorOf(cfg.g2, s, stacks) : '#2a78d6'} strokeWidth="2" vectorEffect="non-scaling-stroke"
              points={groups.map((g, i) => `${x(i)},${y(vals(g, s))}`).join(' ')} data-i={si} />
          ))}
          {groups.map((g, i) => (
            <g key={g.label}>
              {i % step === 0 && <text x={x(i)} y={H - 4} textAnchor="middle">{g.label}</text>}
              <rect x={x(i) - (W / groups.length) / 2} y={0} width={W / groups.length} height={H - B} fill="transparent"
                {...tipProps(<><b>{g.label}</b>{series.map((s) => <div key={s}>{cfg.g2 ? `${s}: ` : ''}{fmtNum(vals(g, s), unit)}</div>)}</>)} />
            </g>
          ))}
        </svg>
        {tipEl}
      </div>
    );
  }
  // tabla resumen
  return (
    <div className="pm-viz">
      <div className="pm-sumtable">
        <table>
          <thead><tr><th>{fieldOf(cfg.src, cfg.group)?.label}</th>{cfg.g2 ? stacks.map((s) => <th key={s} className="num">{s}</th>) : null}<th className="num">{cfg.g2 ? 'Total' : 'Valor'}</th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.label} onClick={() => pick(g.label)}>
                <td className="truncate">{g.label}</td>
                {cfg.g2 ? stacks.map((s) => <td key={s} className="num">{fmtNum(g.parts.find((p) => p.label === s)?.value ?? 0)}</td>) : null}
                <td className="num">{fmtNum(g.value, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {more > 0 && <div className="pm-more">+{more} más</div>}
      </div>
    </div>
  );
}
const CATS0 = '#2a78d6';

function cell(d: PmData, src: QueryCfg['src'], key: string, r: Row) {
  const f = fieldOf(src, key);
  const v = r[key];
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return <span style={{ color: 'var(--ink-3)' }}>—</span>;
  if (Array.isArray(v)) return v.join(', ');
  if (f?.type === 'date') return fmtDate(v);
  if (f?.type === 'num') return fmtNum(v, key === 'progress' || key === 'load' || key === 'capacity' || key === 'alloc' ? '%' : undefined);
  if (key === 'key') return <span className="mono" style={{ color: 'var(--ink-3)' }}>{v}</span>;
  void d;
  return String(v);
}

function ListViz({ d, cfg, rows }: { d: PmData; cfg: QueryCfg; rows: Row[] }) {
  const cols = (cfg.cols && cfg.cols.length ? cfg.cols : ['title']).filter((c) => fieldOf(cfg.src, c));
  const sorted = useMemo(() => {
    const k = cfg.sort && fieldOf(cfg.src, cfg.sort) ? cfg.sort : null;
    const dir = cfg.dir || 1;
    const out = k ? rows.slice().sort((a, b) => {
      const x = a[k], y = b[k];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })) * dir;
    }) : rows;
    return out.slice(0, cfg.top || 100);
  }, [rows, cfg]);
  if (!sorted.length) return <div className="pm-wempty">Sin registros con estos filtros.</div>;
  return (
    <div className="pm-viz">
      <div className="pm-sumtable">
        <table>
          <thead><tr>{cols.map((c) => <th key={c} className={fieldOf(cfg.src, c)?.type === 'num' ? 'num' : undefined}>{fieldOf(cfg.src, c)!.label}</th>)}</tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r._id}>
                {cols.map((c, i) => (
                  <td key={c} className={`truncate ${fieldOf(cfg.src, c)?.type === 'num' ? 'num' : ''}`} style={{ maxWidth: c === 'title' || c === 'project' ? 260 : 140 }}>
                    {i === 0 || c === 'title' ? (r._href ? <Link href={r._href}>{cell(d, cfg.src, c, r)}</Link> : cell(d, cfg.src, c, r)) : cell(d, cfg.src, c, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > sorted.length && <div className="pm-more">{rows.length - sorted.length} más</div>}
      </div>
    </div>
  );
}
