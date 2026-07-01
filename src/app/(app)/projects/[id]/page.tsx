'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useStore } from '@/state/store';
import { ACCENT, MW, TODAY, colf } from '@/lib/design/tokens';
import { fmtShort, mfloat, monthCols as buildMonthCols } from '@/lib/data/dates';
import type { WorkItem } from '@/lib/data/types';

function countLeaves(nodes: WorkItem[]): { total: number; done: number; ms: number } {
  let total = 0, done = 0, ms = 0;
  const walk = (arr: WorkItem[]) =>
    arr.forEach((n) => {
      if (n.children.length) walk(n.children);
      else if (n.isMilestone) ms++;
      else {
        total++;
        if (n.progress >= 100) done++;
      }
    });
  walk(nodes);
  return { total, done, ms };
}

export default function ProjectDetail() {
  const params = useParams();
  const id = String(params.id);
  const { store, openEditProject, toggleWorkItem, deleteWorkItem } = useStore();
  const proj = store.projects.find((p) => p.id === id);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (!proj) return <div style={{ padding: 40, color: '#a39e97' }}>Proyecto no encontrado.</div>;

  const cc = colf(proj.color);
  const todayAbs = mfloat(TODAY);
  const stats = countLeaves(proj.tree);
  const cardStyle: React.CSSProperties = { background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px' };

  const hasTree = proj.phases.length > 0;
  const dStart = hasTree ? Math.min(...proj.phases.map((p) => p.sAbs)) : proj.sAbs;
  const dEnd = hasTree ? Math.max(...proj.phases.map((p) => p.eAbs)) : proj.eAbs;
  const dBase = Math.floor(dStart);
  const dW = (Math.ceil(dEnd) + 1 - dBase) * MW;
  const dTodayX = (todayAbs - dBase) * MW;
  const dCols = buildMonthCols(dBase, Math.ceil(dEnd) + 1, MW);

  const isOpen = (nid: string, def = false) => open[nid] ?? def;
  const toggle = (nid: string) => setOpen((o) => ({ ...o, [nid]: !isOpen(nid) }));

  const renderNode = (n: WorkItem, depth: number): React.ReactNode => {
    const hasKids = n.children.length > 0;
    const opened = isOpen(n.id, depth === 0);
    if (hasKids) {
      return (
        <div key={n.id} style={{ borderBottom: depth === 0 ? '1px solid #F0EEE9' : 'none' }}>
          <div onClick={() => toggle(n.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: `11px 18px 11px ${18 + depth * 20}px`, cursor: 'pointer' }}>
            <span style={{ color: '#bdb8b1', fontSize: 11, transform: `rotate(${opened ? 90 : 0}deg)`, transition: 'transform .15s' }}>▸</span>
            <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: depth === 0 ? cc.base : '#a8a39c', borderRadius: 6, padding: '3px 7px', flex: '0 0 auto', textTransform: 'uppercase' }}>
              {n.level === 'phase' ? 'Fase' : 'Sub'}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: depth === 0 ? 700 : 600 }}>{n.title}</div>
              <div style={{ fontSize: 11, color: '#a39e97' }}>{n.start ? fmtShort(n.start) : '—'} – {n.end ? fmtShort(n.end) : '—'}</div>
            </div>
            <div style={{ width: 110 }}>
              <div style={{ height: 6, borderRadius: 4, background: '#EDEBE6', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${n.progress}%`, background: cc.base, borderRadius: 4 }} />
              </div>
            </div>
            <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: cc.base, width: 38, textAlign: 'right' }}>{n.progress}%</span>
            <button onClick={(e) => { e.stopPropagation(); deleteWorkItem(proj.id, n.id); }} title="Eliminar fase y su contenido"
              style={{ width: 26, height: 26, border: '1px solid #EFE3E3', borderRadius: 7, background: '#fff', color: '#C0392B', cursor: 'pointer', fontSize: 11, flex: '0 0 26px' }}>✕</button>
          </div>
          {opened && <div>{n.children.map((c) => renderNode(c, depth + 1))}</div>}
        </div>
      );
    }
    return (
      <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: `9px 18px 9px ${30 + depth * 20}px`, borderBottom: '1px solid #F4F2ED' }}>
        {n.isMilestone ? (
          <span title="Hito" style={{ width: 14, height: 14, background: cc.base, transform: 'rotate(45deg)', borderRadius: 2, flex: '0 0 14px' }} />
        ) : (
          <button onClick={() => toggleWorkItem(proj.id, n.id)} title={n.progress >= 100 ? 'Marcar pendiente' : 'Marcar completado'}
            style={{ width: 18, height: 18, borderRadius: 6, border: `1.5px solid ${n.progress >= 100 ? cc.base : '#D8D5CF'}`, background: n.progress >= 100 ? cc.base : '#fff', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 18px' }}>
            {n.progress >= 100 ? '✓' : ''}
          </button>
        )}
        <span style={{ fontSize: 12.5, fontWeight: 500, flex: 1, ...(n.progress >= 100 && !n.isMilestone ? { color: '#a8a39c', textDecoration: 'line-through' } : { color: '#1A1A1A' }) }}>
          {n.title}
        </span>
        <span style={{ fontSize: 11, color: '#a39e97' }} className="mono">{n.end ? fmtShort(n.end) : ''}</span>
        {n.responsible && <span style={{ fontSize: 9.5, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 5, padding: '2px 6px' }}>{n.responsible.split(/[,\s]+/)[0]}</span>}
        <button onClick={() => deleteWorkItem(proj.id, n.id)} title="Eliminar" style={{ width: 24, height: 24, border: '1px solid #EFE3E3', borderRadius: 7, background: '#fff', color: '#C0392B', cursor: 'pointer', fontSize: 10, flex: '0 0 24px' }}>✕</button>
      </div>
    );
  };

  return (
    <div style={{ padding: '22px 24px 48px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 700, letterSpacing: 0.4 }}>RESUMEN DEL PROYECTO</div>
        <button onClick={() => openEditProject(proj.id)} title="Editar código, nombre, cliente, color y estado"
          style={{ height: 36, padding: '0 14px', border: '1px solid #E2E0DB', borderRadius: 9, background: '#fff', fontSize: 12.5, fontWeight: 600, color: '#1A1A1A', cursor: 'pointer' }}>
          ⚙ Editar proyecto
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ position: 'relative', width: 52, height: 52, borderRadius: '50%', background: `conic-gradient(${cc.base} ${proj.overall * 3.6}deg,#EDEBE6 0)` }}>
              <div className="mono" style={{ position: 'absolute', inset: 7, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800 }}>{proj.overall}%</div>
            </div>
            <div><div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>AVANCE</div><div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>General</div></div>
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>CRONOGRAMA</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 7 }}>{fmtShort(proj.start)} → {fmtShort(proj.end)}</div>
          <div style={{ fontSize: 11, color: '#a39e97', marginTop: 3 }}>{Math.max(1, Math.round(proj.eAbs - proj.sAbs))} meses</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>TAREAS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">{stats.done}<span style={{ fontSize: 14, color: '#bdb8b1' }}>/{stats.total}</span></div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>completadas</div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: '#9a958e', fontWeight: 600, letterSpacing: 0.3 }}>HITOS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 5 }} className="mono">{stats.ms}</div>
          <div style={{ fontSize: 11, color: '#a39e97' }}>en el cronograma</div>
        </div>
      </div>

      {hasTree && (
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '16px 18px', marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Cronograma de fases</div>
          <div style={{ overflowX: 'auto' }}>
            <div style={{ position: 'relative', width: dW, minWidth: dW }}>
              <div style={{ display: 'flex', height: 24, marginBottom: 6, position: 'relative' }}>
                {dCols.map((m, i) => (
                  <div key={i} style={{ position: 'absolute', left: m.x, top: 0, width: MW, fontSize: 10.5, fontWeight: 600, color: '#9a958e', paddingLeft: 8 }}>
                    {m.yr && <span style={{ fontWeight: 800, color: '#1A1A1A', marginRight: 5 }}>{m.year}</span>}{m.label}
                  </div>
                ))}
                <div title="Hoy" style={{ position: 'absolute', left: dTodayX, top: 0, width: 2, height: '100%', background: ACCENT }} />
              </div>
              {proj.phases.map((ph) => {
                const left = (ph.sAbs - dBase) * MW;
                const w = Math.max(40, (ph.eAbs - ph.sAbs) * MW);
                return (
                  <div key={ph.key + ph.start} style={{ position: 'relative', height: 34, display: 'flex', alignItems: 'center' }}>
                    {dCols.map((g, i) => (<div key={i} style={{ position: 'absolute', left: g.x, top: 0, width: 1, height: '100%', background: g.yr ? '#E7E5E0' : '#F4F2ED' }} />))}
                    <div title={`${ph.name} · ${ph.progress}%`} style={{ position: 'absolute', left, width: w, height: 30, background: cc.base, borderRadius: 16, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', overflow: 'hidden' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap' }}>{ph.name}</span>
                      <span style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${ph.progress}%`, background: cc.deep }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ padding: '15px 18px', borderBottom: '1px solid #ECEAE5', fontSize: 13, fontWeight: 700 }}>Fases, subfases y tareas (GDIS)</div>
        {proj.tree.length ? (
          proj.tree.map((n) => renderNode(n, 0))
        ) : (
          <div style={{ padding: 36, textAlign: 'center', color: '#a39e97', fontSize: 13 }}>
            Este proyecto no tiene cronograma todavía. Créalo importando el PDF de MS Project al crear el proyecto.
          </div>
        )}
      </div>
    </div>
  );
}
