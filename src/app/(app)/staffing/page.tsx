'use client';

import { useMemo, useState } from 'react';
import { useStore } from '@/state/store';
import { ACCENT, MN, colf } from '@/lib/design/tokens';
import { heat } from '@/lib/data/dates';
import type { WorkItem } from '@/lib/data/types';
import DatePicker from '@/components/DatePicker';

type Gran = 'week' | 'month' | 'quarter' | 'semester' | 'year';
const GRANS: { k: Gran; label: string }[] = [
  { k: 'week', label: 'Semana' },
  { k: 'month', label: 'Mes' },
  { k: 'quarter', label: 'Trimestre' },
  { k: 'semester', label: 'Semestre' },
  { k: 'year', label: 'Año' },
];

interface Bucket { s: string; e: string; label: string; sub: string; first: boolean }

function findItem(tree: WorkItem[], id: string): WorkItem | null {
  for (const n of tree) {
    if (n.id === id) return n;
    const f = findItem(n.children, id);
    if (f) return f;
  }
  return null;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

function makeBuckets(startISO: string, endISO: string, gran: Gran): Bucket[] {
  const out: Bucket[] = [];
  const end = new Date(endISO + 'T00:00:00');
  let d = new Date(startISO + 'T00:00:00');
  let lastYear = -1;
  const push = (s: Date, e: Date, label: string, sub: string) => {
    const first = s.getFullYear() !== lastYear;
    lastYear = s.getFullYear();
    out.push({ s: iso(s), e: iso(e), label, sub, first });
  };
  if (gran === 'week') {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    while (d <= end && out.length < 240) {
      const s = new Date(d);
      const e = new Date(d);
      e.setDate(e.getDate() + 6);
      push(s, e, `${s.getDate()}–${e.getDate()}`, `${MN[s.getMonth()]} ${s.getFullYear()}`);
      d.setDate(d.getDate() + 7);
    }
  } else {
    const step = gran === 'month' ? 1 : gran === 'quarter' ? 3 : gran === 'semester' ? 6 : 12;
    d = new Date(d.getFullYear(), gran === 'year' ? 0 : Math.floor(d.getMonth() / step) * step, 1);
    while (d <= end && out.length < 240) {
      const s = new Date(d);
      const e = new Date(d.getFullYear(), d.getMonth() + step, 0);
      let label: string;
      let sub: string;
      if (gran === 'month') { label = MN[s.getMonth()]; sub = String(s.getFullYear()); }
      else if (gran === 'quarter') { label = 'T' + (Math.floor(s.getMonth() / 3) + 1); sub = String(s.getFullYear()); }
      else if (gran === 'semester') { label = 'S' + (Math.floor(s.getMonth() / 6) + 1); sub = String(s.getFullYear()); }
      else { label = String(s.getFullYear()); sub = ''; }
      push(s, e, label, sub);
      d = new Date(d.getFullYear(), d.getMonth() + step, 1);
    }
  }
  return out;
}

interface OhDraft { start: string; end: string; pct: string; note: string }

export default function Staffing() {
  const { store, addOverhead, removeOverhead } = useStore();
  const [gran, setGran] = useState<Gran>('month');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [ohDraft, setOhDraft] = useState<Record<string, OhDraft>>({});
  const draftOf = (id: string): OhDraft => ohDraft[id] || { start: '', end: '', pct: '', note: '' };
  const setDraft = (id: string, patch: Partial<OhDraft>) => setOhDraft((m) => ({ ...m, [id]: { ...draftOf(id), ...patch } }));

  const projById = useMemo(() => new Map(store.projects.map((p) => [p.id, p])), [store.projects]);
  const roleOverhead = (roleName: string) => store.roles.find((r) => r.name === roleName)?.overheadPct || 0;
  const overheadOf = (staffId: string, roleName: string, b: Bucket) => {
    let pct = roleOverhead(roleName);
    store.overhead.forEach((o) => { if (o.staffId === staffId && o.start <= b.e && o.end >= b.s) pct += o.pct; });
    return pct;
  };

  // Actual working span of a project from its real task dates (ignores the
  // stale projects.start_date column, which can lag behind manual task edits).
  const projectSpan = (p: (typeof store.projects)[number]): [string, string] | null => {
    let s = '';
    let e = '';
    // leaf tasks only — container (phase) nodes keep stale import dates after edits
    const walk = (arr: WorkItem[]) => arr.forEach((n) => {
      if (n.children.length) { walk(n.children); return; }
      if (n.start && (!s || n.start < s)) s = n.start;
      if (n.end && (!e || n.end > e)) e = n.end;
    });
    walk(p.tree);
    if (!s || !e) { s = p.start || ''; e = p.end || ''; }
    return s && e ? [s, e] : null;
  };

  const spanOf = (a: { projectId: string; workItemId: string | null }): [string, string] | null => {
    const p = projById.get(a.projectId);
    if (!p) return null;
    const item = a.workItemId ? findItem(p.tree, a.workItemId) : null;
    if (item) return item.start && item.end ? [item.start, item.end] : null;
    return projectSpan(p); // whole-project assignment spans the real task range
  };

  const [startISO, endISO] = useMemo(() => {
    const spans = store.projects.map(projectSpan).filter((x): x is [string, string] => !!x);
    const starts = spans.map((x) => x[0]).sort();
    const ends = spans.map((x) => x[1]).sort();
    const today = new Date().toISOString().slice(0, 10);
    return [starts[0] || today, ends[ends.length - 1] || today];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.projects]);

  const fullBuckets = useMemo(() => makeBuckets(startISO, endISO, gran), [startISO, endISO, gran]);
  // Trim leading/trailing buckets that no assignment overlaps, so the grid only
  // covers periods with actual scheduled work.
  const buckets = useMemo(() => {
    if (!fullBuckets.length || !store.assignments.length) return fullBuckets;
    const spans = store.assignments.map(spanOf).filter((x): x is [string, string] => !!x);
    if (!spans.length) return fullBuckets;
    const worked = (b: Bucket) => spans.some((sp) => sp[0] <= b.e && sp[1] >= b.s);
    let lo = 0;
    let hi = fullBuckets.length - 1;
    while (lo < hi && !worked(fullBuckets[lo])) lo++;
    while (hi > lo && !worked(fullBuckets[hi])) hi--;
    return fullBuckets.slice(lo, hi + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullBuckets, store.assignments, store.projects]);
  const BW = gran === 'week' ? 78 : gran === 'year' ? 90 : 84;

  const utilOf = (staffId: string, capacity: number, b: Bucket): { pct: number; hours: number } => {
    let hours = 0;
    store.assignments.forEach((a) => {
      if (a.staffId !== staffId) return;
      const span = spanOf(a);
      if (!span) return;
      if (span[0] <= b.e && span[1] >= b.s) hours += a.hoursPerWeek;
    });
    return { pct: capacity ? Math.round((hours / capacity) * 100) : 0, hours };
  };

  const cell = (bg: string, fg: string, bold: boolean): React.CSSProperties => ({
    flex: `0 0 ${BW}px`, width: BW, borderLeft: '1px solid #F4F2ED', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontSize: 12, fontWeight: bold ? 700 : 600, background: bg, color: fg, fontFamily: "'JetBrains Mono',monospace",
  });
  const leftCell: React.CSSProperties = { position: 'sticky', left: 0, zIndex: 5, flex: '0 0 230px', width: 230, background: '#fff', borderRight: '1px solid #ECEAE5', display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px' };
  const leftSub: React.CSSProperties = { ...leftCell, background: '#FBFBF9', gap: 9, padding: '0 16px 0 40px' };
  const ohInp: React.CSSProperties = { height: 30, border: '1px solid #E2E0DB', borderRadius: 7, padding: '0 8px', fontSize: 12 };

  const avg = buckets.map((b) => {
    const vals = store.staff.map((s) => utilOf(s.id, s.capacity, b).pct + overheadOf(s.id, s.role, b));
    const a = vals.length ? Math.round(vals.reduce((x, y) => x + y, 0) / vals.length) : 0;
    return { v: a, h: heat(a) };
  });

  const legend: [string, string, string][] = [
    ['#FCF4D8', '80–100%', 'Casi a tope: cerca del 100% de su capacidad'],
    ['#FBDFC6', '100–115%', 'Sobreasignado: por encima de su capacidad'],
    ['#F6C9CC', '115%+', 'Muy sobreasignado: riesgo alto de retraso'],
  ];

  return (
    <div style={{ padding: '22px 24px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: '#8d8983' }}>
          Carga total = facturable + overhead (no facturable). <span style={{ color: ACCENT, fontWeight: 600 }}>Más de 100%</span> = sobreasignado. Expande una persona para ver y agregar overhead.
        </div>
        <div style={{ display: 'flex', background: '#fff', border: '1px solid #E7E5E0', borderRadius: 9, padding: 3, marginLeft: 4 }}>
          {GRANS.map((g) => {
            const on = gran === g.k;
            return (
              <button key={g.k} onClick={() => setGran(g.k)}
                style={{ border: 'none', background: on ? '#1A1A1A' : 'transparent', color: on ? '#fff' : '#8d8983', borderRadius: 7, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                {g.label}
              </button>
            );
          })}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#9a958e' }}>
          {legend.map(([c, label, tip]) => (
            <span key={label} title={tip} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'default' }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, background: c }} />{label}
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: 'fit-content' }}>
            <div style={{ display: 'flex', height: 54, borderBottom: '1px solid #ECEAE5', position: 'sticky', top: 0, background: '#fff', zIndex: 6 }}>
              <div style={{ ...leftCell, fontSize: 11, fontWeight: 700, color: '#9a958e', letterSpacing: 0.3 }}>EQUIPO ({store.staff.length})</div>
              {buckets.map((b, i) => (
                <div key={i} style={{ flex: `0 0 ${BW}px`, width: BW, borderLeft: '1px solid #F1F0EC', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '6px 0', background: b.first ? '#FBF1F1' : undefined }}>
                  <div style={{ fontSize: 9.5, color: '#b3aea7', fontWeight: 600 }}>{b.sub}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 3 }}>{b.label}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', height: 40, background: '#FAFAF8', borderBottom: '1px solid #ECEAE5' }}>
              <div style={leftCell}><span style={{ fontSize: 12, fontWeight: 700, color: '#6b6760' }}>Utilización del equipo</span></div>
              {avg.map((c, i) => (<div key={i} style={cell(c.h.bg, c.h.fg, true)} title={`Promedio del equipo: ${c.v}%`}>{c.v}%</div>))}
            </div>
            {store.staff.length === 0 && <div style={{ padding: 36, textAlign: 'center', color: '#a39e97', fontSize: 13 }}>Aún no hay personal. Agrégalo en Equipo o Ajustes.</div>}
            {store.staff.map((s) => {
              const isOpen = open[s.id];
              const mine = store.assignments.filter((a) => a.staffId === s.id);
              return (
                <div key={s.id}>
                  <div style={{ display: 'flex', height: 56, borderBottom: '1px solid #F0EEE9' }}>
                    <div onClick={() => setOpen((o) => ({ ...o, [s.id]: !isOpen }))} title="Ver asignaciones" style={{ ...leftCell, cursor: 'pointer' }}>
                      <span style={{ color: '#bdb8b1', fontSize: 10, transform: `rotate(${isOpen ? 90 : 0}deg)` }}>▸</span>
                      <div style={{ width: 30, height: 30, borderRadius: '50%', background: s.color, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 30px' }}>{s.initials}</div>
                      <div style={{ minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{s.name}</div><div style={{ fontSize: 10.5, color: '#a39e97' }}>{s.role} · {s.capacity}h</div></div>
                    </div>
                    {buckets.map((b, i) => {
                      const u = utilOf(s.id, s.capacity, b);
                      const oh = overheadOf(s.id, s.role, b);
                      const total = u.pct + oh;
                      const h = heat(total);
                      return <div key={i} style={cell(h.bg, h.fg, false)} title={`${s.name} · ${b.label} ${b.sub}\nFacturable: ${u.hours}h (${u.pct}%)\nOverhead: ${oh}%\nTotal: ${total}% · ${((u.hours / (s.capacity || 1)) + oh / 100).toFixed(2)} FTE`}>{total}%</div>;
                    })}
                  </div>
                  {isOpen && (
                    <div style={{ background: '#FBFBF9', borderBottom: '1px solid #F0EEE9' }}>
                      {mine.map((a) => {
                        const p = projById.get(a.projectId);
                        const cc = colf(p?.color || 'slate');
                        const span = spanOf(a);
                        const item = a.workItemId && p ? findItem(p.tree, a.workItemId) : null;
                        return (
                          <div key={a.id} style={{ display: 'flex', height: 42, borderBottom: '1px solid #F4F2ED' }}>
                            <div style={leftSub}>
                              <span className="mono" style={{ fontSize: 9, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 4, padding: '2px 5px', flex: '0 0 auto' }}>{p?.code}</span>
                              <div style={{ minWidth: 0 }}><div style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>{p?.name}</div><div style={{ fontSize: 10, color: '#a39e97', whiteSpace: 'nowrap' }}>{item ? item.title : 'Proyecto completo'}</div></div>
                            </div>
                            {buckets.map((b, i) => {
                              const active = span && span[0] <= b.e && span[1] >= b.s;
                              return <div key={i} style={{ flex: `0 0 ${BW}px`, width: BW, borderLeft: '1px solid #F4F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 500, color: '#8d8983', fontFamily: "'JetBrains Mono',monospace" }}>{active ? a.hoursPerWeek + 'h' : ''}</div>;
                            })}
                          </div>
                        );
                      })}
                      {!mine.length && <div style={{ ...leftSub, height: 38, color: '#a39e97', fontSize: 11.5 }}>Sin asignaciones.</div>}
                      {/* overhead row */}
                      <div style={{ display: 'flex', height: 40, borderBottom: '1px solid #F4F2ED', background: '#FBF7FB' }}>
                        <div style={leftSub}><span style={{ fontSize: 11.5, fontWeight: 600, color: '#6D3BD1' }}>Overhead (no facturable)</span></div>
                        {buckets.map((b, i) => {
                          const oh = overheadOf(s.id, s.role, b);
                          return <div key={i} style={{ flex: `0 0 ${BW}px`, width: BW, borderLeft: '1px solid #F4F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 600, color: oh > 0 ? '#4F2A99' : '#cfcac3', fontFamily: "'JetBrains Mono',monospace" }}>{oh}%</div>;
                        })}
                      </div>
                      {/* overhead management */}
                      <div style={{ padding: '10px 16px 12px 40px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 11, color: '#9a958e', fontWeight: 600 }}>Agregar overhead:</span>
                          <div style={{ width: 150 }}>
                            <DatePicker value={draftOf(s.id).start} onChange={(v) => setDraft(s.id, { start: v, ...(draftOf(s.id).end && v && draftOf(s.id).end < v ? { end: '' } : {}) })} placeholder="Inicio" />
                          </div>
                          <span style={{ fontSize: 11, color: '#a39e97' }}>→</span>
                          <div style={{ width: 150 }}>
                            <DatePicker value={draftOf(s.id).end} min={draftOf(s.id).start || undefined} onChange={(v) => setDraft(s.id, { end: v })} placeholder="Fin" />
                          </div>
                          <input type="number" placeholder="%" value={draftOf(s.id).pct} onChange={(e) => setDraft(s.id, { pct: e.target.value })} className="mono" style={{ ...ohInp, width: 56, textAlign: 'center' }} />
                          <input placeholder="Motivo (evento, planeación…)" value={draftOf(s.id).note} onChange={(e) => setDraft(s.id, { note: e.target.value })} style={{ ...ohInp, width: 220 }} />
                          <button onClick={() => { const d = draftOf(s.id); addOverhead(s.id, d.start, d.end, Number(d.pct) || 0, d.note); setOhDraft((m) => ({ ...m, [s.id]: { start: '', end: '', pct: '', note: '' } })); }}
                            style={{ height: 30, padding: '0 12px', border: 'none', borderRadius: 7, background: ACCENT, color: '#fff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>+ Agregar</button>
                        </div>
                        {store.overhead.filter((o) => o.staffId === s.id).map((o) => (
                          <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
                            <span style={{ fontWeight: 700, color: '#4F2A99', background: '#E8DEFA', borderRadius: 5, padding: '2px 6px' }}>{o.pct}%</span>
                            <span className="mono" style={{ color: '#6b6760' }}>{o.start} → {o.end}</span>
                            {o.note && <span style={{ color: '#8d8983' }}>{o.note}</span>}
                            <button onClick={() => removeOverhead(o.id)} title="Quitar" style={{ width: 22, height: 22, border: '1px solid #EFE3E3', borderRadius: 6, background: '#fff', color: '#C0392B', cursor: 'pointer', fontSize: 10 }}>✕</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
