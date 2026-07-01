'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { ACCENT, MW, TODAY, colf } from '@/lib/design/tokens';
import { fmtShort, heat, mfloat, monthCols as buildMonthCols } from '@/lib/data/dates';

export default function ProjectDetail() {
  const params = useParams();
  const router = useRouter();
  const id = String(params.id);
  const { store, isAdmin, canEdit, openEditProject, openNewItem, toggleDeliverable } = useStore();
  const proj = store.projects.find((p) => p.id === id);
  const [openPhase, setOpenPhase] = useState<Record<string, boolean>>({});

  if (!proj) {
    return <div style={{ padding: 40, color: '#a39e97' }}>Proyecto no encontrado.</div>;
  }

  const cc = colf(proj.color);
  const pn = (k: string) => store.phases.find((x) => x.key === k)?.name || k;
  const todayAbs = mfloat(TODAY);

  const mils = store.milestones.filter((m) => m.pid === proj.id);
  const dels = store.deliverables.filter((x) => x.pid === proj.id);
  const team = store.staff.filter((s) => s.assign.some((a) => a.pid === proj.id));

  const dStart = proj.phases[0].sAbs;
  const dEnd = proj.phases[proj.phases.length - 1].eAbs;
  const dBase = Math.floor(dStart);
  const dW = (Math.ceil(dEnd) + 1 - dBase) * MW;
  const dTodayX = (todayAbs - dBase) * MW;
  const dCols = buildMonthCols(dBase, Math.ceil(dEnd) + 1, MW);

  const cardStyle: React.CSSProperties = { background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px', position: 'relative' };
  const ghostBtn: React.CSSProperties = {
    height: 32,
    padding: '0 12px',
    border: `1px solid ${canEdit ? '#E2E0DB' : '#EDEBE6'}`,
    borderRadius: 8,
    background: '#fff',
    fontSize: 11.5,
    fontWeight: 600,
    color: canEdit ? '#6b6760' : '#cfcac3',
    cursor: canEdit ? 'pointer' : 'not-allowed',
  };

  return (
    <div style={{ padding: '22px 24px 48px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 700, letterSpacing: 0.4 }}>RESUMEN DEL PROYECTO</div>
        <button
          onClick={() => openEditProject(proj.id)}
          title="Editar código, nombre, fechas, color y estado"
          style={
            isAdmin
              ? { height: 36, padding: '0 14px', border: '1px solid #E2E0DB', borderRadius: 9, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#1A1A1A', cursor: 'pointer' }
              : { height: 36, padding: '0 14px', border: '1px solid #EDEBE6', borderRadius: 9, background: '#F4F2ED', color: '#bdb8b1', fontSize: 12.5, fontWeight: 600, cursor: 'not-allowed' }
          }
        >
          ⚙ Editar proyecto
        </button>
      </div>

      {/* summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 14, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ position: 'relative', width: 52, height: 52, borderRadius: '50%', background: `conic-gradient(${cc.base} ${proj.overall * 3.6}deg,#EDEBE6 0)` }}>
              <div className="mono" style={{ position: 'absolute', inset: 7, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800 }}>
                {proj.overall}%
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>AVANCE</div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>General</div>
            </div>
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>CRONOGRAMA</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 7, letterSpacing: -0.2 }}>
            {fmtShort(proj.start)} → {fmtShort(proj.end)}
          </div>
          <div style={{ fontSize: 11, color: '#a39e97', marginTop: 3 }}>{Math.round(proj.eAbs - proj.sAbs)} meses</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>HITOS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">
            {mils.filter((m) => m.done).length}
            <span style={{ fontSize: 14, color: '#bdb8b1' }}>/{mils.length}</span>
          </div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>en curso</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>ENTREGABLES</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">
            {dels.filter((x) => x.done).length}
            <span style={{ fontSize: 14, color: '#bdb8b1' }}>/{dels.length}</span>
          </div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>completados</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>EQUIPO</div>
          <div style={{ display: 'flex', marginTop: 9 }}>
            {team.slice(0, 5).map((t, i) => (
              <div
                key={t.id}
                title={`${t.name} · ${t.role}`}
                style={{ width: 30, height: 30, borderRadius: '50%', background: t.color, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #fff', marginLeft: i ? -8 : 0 }}
              >
                {t.initials}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* phase timeline strip */}
      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px', marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Cronograma de fases</div>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ position: 'relative', width: dW, minWidth: dW }}>
            <div style={{ display: 'flex', height: 24, marginBottom: 6, position: 'relative' }}>
              {dCols.map((m, i) => (
                <div key={i} style={{ position: 'absolute', left: m.x, top: 0, width: MW, fontSize: 10.5, fontWeight: 600, color: '#9a958e', paddingLeft: 8 }}>
                  {m.yr && <span style={{ fontWeight: 800, color: '#1A1A1A', marginRight: 5 }}>{m.year}</span>}
                  {m.label}
                </div>
              ))}
              <div title="Hoy" style={{ position: 'absolute', left: dTodayX, top: 0, width: 2, height: '100%', background: ACCENT }} />
            </div>
            {proj.phases.map((ph) => {
              const left = (ph.sAbs - dBase) * MW;
              const w = Math.max(40, (ph.eAbs - ph.sAbs) * MW);
              const marks = mils.filter((m) => m.phase === ph.key);
              return (
                <div key={ph.key} style={{ position: 'relative', height: 34, display: 'flex', alignItems: 'center' }}>
                  {dCols.map((g, i) => (
                    <div key={i} style={{ position: 'absolute', left: g.x, top: 0, width: 1, height: '100%', background: g.yr ? '#E7E5E0' : '#F4F2ED' }} />
                  ))}
                  <div style={{ position: 'absolute', left: dTodayX, top: 0, width: 2, height: '100%', background: ACCENT, opacity: 0.5, zIndex: 2 }} />
                  <div
                    title={`${pn(ph.key)} · ${fmtShort(ph.start)} – ${fmtShort(ph.end)} · ${ph.progress}%`}
                    style={{ position: 'absolute', left, width: w, height: 30, background: cc.base, borderRadius: 16, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', overflow: 'hidden' }}
                  >
                    <span style={{ fontSize: 8.5, fontWeight: 800, background: 'rgba(255,255,255,.28)', color: '#fff', borderRadius: 5, padding: '2px 5px', flex: '0 0 auto' }}>{ph.key}</span>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap' }}>{pn(ph.key)}</span>
                    <span style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${ph.progress}%`, background: cc.deep }} />
                  </div>
                  {marks.map((m, i) => (
                    <div key={i} title={m.title} style={{ position: 'absolute', left: (mfloat(m.due) - dBase) * MW - 6, top: 11, width: 12, height: 12, background: '#fff', border: `2px solid ${cc.deep}`, transform: 'rotate(45deg)', borderRadius: 2, zIndex: 3 }} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* accordion + team */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 20, alignItems: 'start' }}>
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '15px 18px', borderBottom: '1px solid #ECEAE5' }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Fases, hitos y entregables</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => openNewItem('milestone')} title="Agregar un hito clave" style={ghostBtn}>+ Hito</button>
              <button onClick={() => openNewItem('deliverable')} title="Agregar un entregable" style={ghostBtn}>+ Entregable</button>
            </div>
          </div>
          {proj.phases.map((ph) => {
            const isOpen = openPhase[ph.key] ?? ph.key === 'DC';
            const pm = mils.filter((m) => m.phase === ph.key);
            const pd = dels.filter((x) => x.phase === ph.key);
            return (
              <div key={ph.key} style={{ borderBottom: '1px solid #F0EEE9' }}>
                <div onClick={() => setOpenPhase((o) => ({ ...o, [ph.key]: !isOpen }))} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', cursor: 'pointer' }}>
                  <span style={{ color: '#bdb8b1', fontSize: 11, transition: 'transform .15s', transform: `rotate(${isOpen ? 90 : 0}deg)` }}>▸</span>
                  <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: cc.base, borderRadius: 6, padding: '3px 7px', flex: '0 0 auto' }}>{ph.key}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{pn(ph.key)}</div>
                    <div style={{ fontSize: 11, color: '#a39e97' }}>{fmtShort(ph.start)} – {fmtShort(ph.end)}</div>
                  </div>
                  <div style={{ width: 120 }}>
                    <div style={{ height: 6, borderRadius: 4, background: '#EDEBE6', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${ph.progress}%`, background: cc.base, borderRadius: 4 }} />
                    </div>
                  </div>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: cc.base, width: 38, textAlign: 'right' }}>{ph.progress}%</span>
                </div>
                {isOpen && (
                  <div style={{ padding: '2px 18px 16px 50px' }}>
                    {pm.map((m) => (
                      <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #F4F2ED' }}>
                        <span style={{ width: 13, height: 13, background: cc.base, transform: 'rotate(45deg)', borderRadius: 2, flex: '0 0 13px' }} />
                        <span style={{ fontSize: 12.5, fontWeight: 600, flex: 1 }}>{m.title}</span>
                        <span style={{ fontSize: 11, color: '#a39e97' }} className="mono">{fmtShort(m.due)}</span>
                        <span style={{ fontSize: 9.5, fontWeight: 700, borderRadius: 5, padding: '2px 7px', ...(m.done ? { background: '#E8F5EF', color: '#0A6553' } : { background: '#FBEFD8', color: '#9A5A00' }) }}>
                          {m.done ? 'Listo' : 'Pendiente'}
                        </span>
                      </div>
                    ))}
                    {pd.map((x) => {
                      const as = store.staff.find((s) => s.id === x.assignee) || store.staff[0];
                      return (
                        <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderBottom: '1px solid #F4F2ED' }}>
                          <button
                            onClick={() => toggleDeliverable(x.id)}
                            title={x.done ? 'Marcar como pendiente' : 'Marcar como completado'}
                            style={{
                              width: 18,
                              height: 18,
                              borderRadius: 6,
                              border: `1.5px solid ${x.done ? cc.base : '#D8D5CF'}`,
                              background: x.done ? cc.base : '#fff',
                              color: '#fff',
                              fontSize: 11,
                              fontWeight: 800,
                              cursor: canEdit ? 'pointer' : 'not-allowed',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flex: '0 0 18px',
                            }}
                          >
                            {x.done ? '✓' : ''}
                          </button>
                          <span style={{ fontSize: 12.5, fontWeight: 500, flex: 1, ...(x.done ? { color: '#a8a39c', textDecoration: 'line-through' } : { color: '#1A1A1A' }) }}>{x.title}</span>
                          <span style={{ fontSize: 11, color: '#a39e97' }} className="mono">{fmtShort(x.due)}</span>
                          <div title={as?.name} style={{ width: 22, height: 22, borderRadius: '50%', background: as?.color, color: '#fff', fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {as?.initials}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Equipo del proyecto</div>
            <span style={{ fontSize: 11, color: '#a39e97' }} className="mono">{team.length}</span>
          </div>
          {team.map((t) => {
            const load = t.pct[0] || 0;
            const h = heat(load);
            return (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderBottom: '1px solid #F4F2ED' }}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: t.color, color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{t.initials}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t.name}</div>
                  <div style={{ fontSize: 11, color: '#a39e97' }}>{t.role}</div>
                </div>
                <span title="Carga semanal" style={{ fontSize: 11, fontWeight: 700, borderRadius: 6, padding: '3px 7px', background: h.bg, color: h.fg }}>{load}%</span>
              </div>
            );
          })}
          <button
            onClick={() => router.push('/staffing')}
            style={{ width: '100%', marginTop: 14, height: 36, border: '1px dashed #D8D5CF', background: '#FAFAF8', borderRadius: 9, fontSize: 12, fontWeight: 600, color: '#8d8983', cursor: 'pointer' }}
          >
            Ver en capacidad →
          </button>
        </div>
      </div>
    </div>
  );
}
