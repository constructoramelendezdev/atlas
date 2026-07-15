'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import {
  ACCENT,
  MN,
  MW,
  STATUS_ES,
  STATUS_PILL,
  TODAY,
  colf,
  type Status,
} from '@/lib/design/tokens';
import { fmtShort, mfloat, monthCols as buildMonthCols } from '@/lib/data/dates';
import { newActionBtn } from '@/components/ui';

type Filter = 'all' | 'active' | 'paused' | 'completed';

export default function ProjectsOverview() {
  const router = useRouter();
  const { store, isAdmin, openNewProject } = useStore();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<Filter>('all');
  const scrollRef = useRef<HTMLDivElement>(null);

  const ovStart = Math.max(store.tlStart, 2026 * 12);
  const ovEnd = store.tlEnd;
  const timelineW = (ovEnd - ovStart) * MW;
  const todayAbs = mfloat(TODAY);
  const todayX = (todayAbs - ovStart) * MW;

  const monthCols = useMemo(
    () =>
      buildMonthCols(ovStart, ovEnd, MW).map((c) => ({
        ...c,
        headStyle: {
          position: 'absolute' as const,
          left: c.x,
          top: 0,
          width: MW,
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          paddingLeft: 10,
          fontSize: 11,
          fontWeight: 600,
          color: '#9a958e',
          borderLeft: `1px solid ${c.yr ? '#E2E0DB' : '#F1F0EC'}`,
        },
        gridStyle: {
          position: 'absolute' as const,
          left: c.x,
          top: 0,
          width: 1,
          height: '100%',
          background: c.yr ? '#E7E5E0' : '#F4F2ED',
        },
      })),
    [ovStart, ovEnd],
  );

  const counts = { all: store.projects.length, active: 0, paused: 0, completed: 0 };
  store.projects.forEach((p) => (counts[p.status.toLowerCase() as Filter]++));

  const filtered = store.projects.filter((p) => {
    const q = search.toLowerCase();
    const okQ = !q || p.name.toLowerCase().includes(q) || p.client.toLowerCase().includes(q) || p.code.includes(q);
    const okS = statusFilter === 'all' || p.status.toLowerCase() === statusFilter;
    return okQ && okS;
  });

  // auto-scroll to today on mount
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, (todayAbs - ovStart) * MW - 220);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusTabs: { k: Filter; l: string }[] = [
    { k: 'all', l: 'Todos' },
    { k: 'active', l: 'Activos' },
    { k: 'paused', l: 'Pausados' },
    { k: 'completed', l: 'Completados' },
  ];

  const open = (id: string) => {
    router.push(`/projects/${id}`);
  };

  return (
    <div style={{ padding: '22px 24px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '0 0 280px' }}>
          <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#b3aea7', fontSize: 13 }}>⌕</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar proyectos o clientes"
            style={{ width: '100%', height: 38, border: '1px solid #E2E0DB', borderRadius: 9, padding: '0 12px 0 30px', fontSize: 13, background: '#fff' }}
          />
        </div>
        <div style={{ display: 'flex', background: '#fff', border: '1px solid #E7E5E0', borderRadius: 9, padding: 3 }}>
          {statusTabs.map((t) => {
            const on = statusFilter === t.k;
            return (
              <button
                key={t.k}
                onClick={() => setStatusFilter(t.k)}
                style={{
                  border: 'none',
                  background: on ? '#1A1A1A' : 'transparent',
                  color: on ? '#fff' : '#8d8983',
                  borderRadius: 7,
                  padding: '7px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {t.l}
                <span style={{ opacity: 0.6, marginLeft: 5 }}>{counts[t.k]}</span>
              </button>
            );
          })}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 12, color: '#9a958e' }}>Ene 2026 – Dic 2027</span>
          <button
            onClick={openNewProject}
            title={isAdmin ? 'Crear un nuevo proyecto' : 'Solo Admin puede crear proyectos'}
            style={newActionBtn(isAdmin)}
          >
            + Nuevo proyecto
          </button>
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
        <div ref={scrollRef} style={{ overflowX: 'auto' }}>
          <div style={{ position: 'relative', minWidth: 'fit-content' }}>
            {/* header */}
            <div style={{ display: 'flex', height: 42, borderBottom: '1px solid #ECEAE5', position: 'sticky', top: 0, background: '#fff', zIndex: 6 }}>
              <div
                style={{
                  position: 'sticky',
                  left: 0,
                  zIndex: 7,
                  flex: '0 0 300px',
                  width: 300,
                  background: '#fff',
                  borderRight: '1px solid #ECEAE5',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 14px',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#9a958e',
                  letterSpacing: 0.3,
                }}
              >
                PROYECTO
              </div>
              <div style={{ position: 'relative', width: timelineW, flex: `0 0 ${timelineW}px` }}>
                {monthCols.map((m, i) => (
                  <div key={i} style={m.headStyle}>
                    {m.yr && <span style={{ fontWeight: 800, color: '#1A1A1A', marginRight: 6, fontSize: 11 }}>{m.year}</span>}
                    {m.label}
                  </div>
                ))}
                <div title="Hoy" style={{ position: 'absolute', left: todayX, top: 0, width: 2, height: '100%', background: ACCENT, zIndex: 4 }} />
              </div>
            </div>

            {/* rows */}
            {filtered.map((p) => {
              const cc = colf(p.color);
              const stc = STATUS_PILL[p.status as Status];
              // lane packing: phases share a row only when they DON'T overlap;
              // overlapping phases stack so each keeps a readable start/end.
              const laneEnds: number[] = [];
              const bars = p.phases
                .filter((ph) => ph.eAbs > ovStart)
                .slice()
                .sort((a, b) => a.sAbs - b.sAbs)
                .map((ph) => {
                  let left = (ph.sAbs - ovStart) * MW;
                  let w = Math.max(20, (ph.eAbs - ph.sAbs) * MW);
                  if (left < 0) {
                    w += left;
                    left = 0;
                  }
                  let lane = laneEnds.findIndex((e) => e <= ph.sAbs + 0.02);
                  if (lane < 0) {
                    lane = laneEnds.length;
                    laneEnds.push(ph.eAbs);
                  } else laneEnds[lane] = ph.eAbs;
                  const current = ph.sAbs <= todayAbs && todayAbs <= ph.eAbs;
                  return { ph, left, w, showLabel: w > 78, lane, current };
                });
              const laneCount = Math.max(1, laneEnds.length);
              const rowH = laneCount === 1 ? 52 : 11 + laneCount * 36 + 6;
              const milestones = store.milestones
                .filter((m) => m.pid === p.id && mfloat(m.due) >= ovStart)
                .map((m) => ({ m, x: (mfloat(m.due) - ovStart) * MW }));
              return (
                <div key={p.id} onClick={() => open(p.id)} title={`${p.name} — ${p.client}`} style={{ display: 'flex', borderBottom: '1px solid #F2F0EB', cursor: 'pointer' }}>
                  <div
                    style={{
                      position: 'sticky',
                      left: 0,
                      zIndex: 5,
                      flex: '0 0 300px',
                      width: 300,
                      background: '#fff',
                      borderRight: '1px solid #ECEAE5',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '0 14px',
                      height: rowH,
                    }}
                  >
                    <span style={{ width: 4, height: 34, borderRadius: 3, background: cc.base, flex: '0 0 4px' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 5, padding: '2px 6px' }}>
                          {p.code}
                        </span>
                        <span style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 3 }}>
                        <span style={{ fontSize: 9.5, fontWeight: 700, color: stc[0], background: stc[1], borderRadius: 5, padding: '2px 7px', letterSpacing: 0.2 }}>
                          {STATUS_ES[p.status as Status]}
                        </span>
                        <span style={{ fontSize: 10.5, color: '#a39e97' }}>{p.assigned} asignados</span>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flex: '0 0 auto' }}>
                      <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: cc.base }}>
                        {p.overall}%
                      </div>
                      <div style={{ fontSize: 9, color: '#b3aea7', fontWeight: 600, letterSpacing: 0.3 }}>AVANCE</div>
                    </div>
                  </div>
                  <div style={{ position: 'relative', width: timelineW, height: rowH, flex: `0 0 ${timelineW}px` }}>
                    {monthCols.map((g, i) => (
                      <div key={i} style={g.gridStyle} />
                    ))}
                    <div style={{ position: 'absolute', left: todayX, top: 0, width: 2, height: '100%', background: ACCENT, opacity: 0.5, zIndex: 1 }} />
                    {bars.map((b, i) => (
                      <div
                        key={i}
                        title={`${b.ph.name || b.ph.key} · ${fmtShort(b.ph.start)} → ${fmtShort(b.ph.end)} · ${b.ph.progress}%${b.current ? ' · en curso' : ''}`}
                        style={{
                          position: 'absolute',
                          left: b.left,
                          top: 11 + b.lane * 36,
                          width: b.w,
                          height: 30,
                          background: cc.base,
                          borderRadius: 16,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '0 9px',
                          overflow: 'hidden',
                          boxShadow: b.current ? `0 0 0 2px ${cc.deep}, 0 1px 2px rgba(0,0,0,.12)` : '0 1px 2px rgba(0,0,0,.12)',
                        }}
                      >
                        <span style={{ fontSize: 8.5, fontWeight: 800, background: 'rgba(255,255,255,.28)', color: '#fff', borderRadius: 5, padding: '2px 4px', letterSpacing: 0.2, flex: '0 0 auto' }}>
                          {b.ph.key}
                        </span>
                        {b.showLabel && (
                          <span style={{ fontSize: 10.5, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {b.ph.name || store.phases.find((x) => x.key === b.ph.key)?.name || b.ph.key}
                          </span>
                        )}
                        <span style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${b.ph.progress}%`, background: cc.deep, borderRadius: '0 3px 3px 0' }} />
                      </div>
                    ))}
                    {milestones.map((ms, i) => (
                      <div
                        key={i}
                        title={ms.m.title}
                        style={{ position: 'absolute', left: ms.x - 6, top: 15, width: 12, height: 12, background: '#fff', border: `2px solid ${cc.deep}`, transform: 'rotate(45deg)', borderRadius: 2, zIndex: 3 }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {filtered.length === 0 && (
        <div style={{ textAlign: 'center', padding: 50, color: '#a39e97', fontSize: 14 }}>Ningún proyecto coincide con los filtros.</div>
      )}
    </div>
  );
}
