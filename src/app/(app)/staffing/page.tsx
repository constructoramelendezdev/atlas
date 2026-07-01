'use client';

import { useState } from 'react';
import { useStore } from '@/state/store';
import { ACCENT, MN, WW, colf } from '@/lib/design/tokens';
import { heat } from '@/lib/data/dates';

export default function Staffing() {
  const { store } = useStore();
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const pn = (k: string) => store.phases.find((x) => x.key === k)?.name || k;

  const weeks = store.weekDates.map((iso, i) => {
    const dt = new Date(iso + 'T00:00:00');
    const mo = dt.getMonth();
    const da = dt.getDate();
    const end = new Date(dt.getTime() + 6 * 864e5);
    return {
      month: da <= 7 || i === 0 ? `${MN[mo]} ${dt.getFullYear()}` : '',
      label: `${da}–${end.getDate()}`,
      first: i === 0,
    };
  });

  const leftHead: React.CSSProperties = {
    position: 'sticky',
    left: 0,
    zIndex: 5,
    flex: '0 0 230px',
    width: 230,
    background: '#fff',
    borderRight: '1px solid #ECEAE5',
    display: 'flex',
    alignItems: 'center',
    padding: '0 16px',
    fontSize: 11,
    fontWeight: 700,
    color: '#9a958e',
    letterSpacing: 0.3,
  };
  const leftCell: React.CSSProperties = {
    position: 'sticky',
    left: 0,
    zIndex: 5,
    flex: '0 0 230px',
    width: 230,
    background: '#fff',
    borderRight: '1px solid #ECEAE5',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '0 16px',
  };
  const leftSub: React.CSSProperties = {
    position: 'sticky',
    left: 0,
    zIndex: 5,
    flex: '0 0 230px',
    width: 230,
    background: '#FBFBF9',
    borderRight: '1px solid #ECEAE5',
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    padding: '0 16px 0 40px',
  };
  const cell = (bg: string, fg: string, bold: boolean): React.CSSProperties => ({
    flex: `0 0 ${WW}px`,
    width: WW,
    borderLeft: '1px solid #F4F2ED',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 12.5,
    fontWeight: bold ? 700 : 600,
    background: bg,
    color: fg,
    fontFamily: "'JetBrains Mono',monospace",
  });

  const avg = store.weekDates.map((_, wi) => {
    const vals = store.staff.map((s) => s.pct[wi] || 0);
    const a = Math.round(vals.reduce((x, y) => x + y, 0) / (vals.length || 1));
    return { v: a, h: heat(a) };
  });

  return (
    <div style={{ padding: '22px 24px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div style={{ fontSize: 13, color: '#8d8983' }}>
          El mapa de calor muestra la utilización semanal. <span style={{ color: ACCENT, fontWeight: 600 }}>Más de 100%</span> = sobreasignado.
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#9a958e' }}>
            <span style={{ width: 11, height: 11, borderRadius: 3, background: '#FCF4D8' }} />
            80–100
            <span style={{ width: 11, height: 11, borderRadius: 3, background: '#FBDFC6', marginLeft: 6 }} />
            100–115
            <span style={{ width: 11, height: 11, borderRadius: 3, background: '#F6C9CC', marginLeft: 6 }} />
            115+
          </div>
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: 'fit-content' }}>
            {/* header */}
            <div style={{ display: 'flex', height: 54, borderBottom: '1px solid #ECEAE5', position: 'sticky', top: 0, background: '#fff', zIndex: 6 }}>
              <div style={leftHead}>EQUIPO ({store.staff.length})</div>
              {weeks.map((w, i) => (
                <div key={i} style={{ flex: `0 0 ${WW}px`, width: WW, borderLeft: '1px solid #F1F0EC', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '6px 0', background: w.first ? '#FBF1F1' : undefined }}>
                  <div style={{ fontSize: 9.5, color: '#b3aea7', fontWeight: 600, letterSpacing: 0.3 }}>{w.month}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 3 }}>{w.label}</div>
                </div>
              ))}
            </div>
            {/* avg row */}
            <div style={{ display: 'flex', height: 40, background: '#FAFAF8', borderBottom: '1px solid #ECEAE5' }}>
              <div style={leftCell}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#6b6760' }}>Utilización del equipo</span>
              </div>
              {avg.map((c, i) => (
                <div key={i} style={cell(c.h.bg, c.h.fg, true)}>{c.v}%</div>
              ))}
            </div>
            {/* rows */}
            {store.staff.map((s) => {
              const isOpen = open[s.id];
              return (
                <div key={s.id}>
                  <div style={{ display: 'flex', height: 56, borderBottom: '1px solid #F0EEE9' }}>
                    <div onClick={() => setOpen((o) => ({ ...o, [s.id]: !isOpen }))} title="Ver asignaciones por proyecto" style={{ ...leftCell, cursor: 'pointer' }}>
                      <span style={{ color: '#bdb8b1', fontSize: 10, transition: 'transform .15s', transform: `rotate(${isOpen ? 90 : 0}deg)` }}>▸</span>
                      <div style={{ width: 30, height: 30, borderRadius: '50%', background: s.color, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 30px' }}>{s.initials}</div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{s.name}</div>
                        <div style={{ fontSize: 10.5, color: '#a39e97' }}>{s.role}</div>
                      </div>
                    </div>
                    {s.pct.map((p, i) => {
                      const h = heat(p);
                      return (
                        <div key={i} title={p > 100 ? 'Sobreasignado' : p >= 80 ? 'Casi a tope' : 'Disponible'} style={cell(h.bg, h.fg, false)}>
                          {p}%
                        </div>
                      );
                    })}
                  </div>
                  {isOpen && (
                    <div style={{ background: '#FBFBF9', borderBottom: '1px solid #F0EEE9' }}>
                      {s.assign.map((a, ai) => {
                        const cc = colf(a.color);
                        return (
                          <div key={ai} style={{ display: 'flex', height: 42, borderBottom: '1px solid #F4F2ED' }}>
                            <div style={leftSub}>
                              <span className="mono" style={{ fontSize: 9, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 4, padding: '2px 5px', flex: '0 0 auto' }}>{a.code}</span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>{a.name}</div>
                                <div style={{ fontSize: 10, color: '#a39e97' }}>{pn(a.phase)}</div>
                              </div>
                            </div>
                            {a.hours.map((h, hi) => (
                              <div key={hi} style={{ flex: `0 0 ${WW}px`, width: WW, borderLeft: '1px solid #F4F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 500, color: '#8d8983', fontFamily: "'JetBrains Mono',monospace" }}>
                                {h ? h + 'h' : ''}
                              </div>
                            ))}
                          </div>
                        );
                      })}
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
