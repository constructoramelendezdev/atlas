'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { fmtDate, personLoad, closedProjects, personName, todayIso, useLookups, usePm, type Assignment } from '@/lib/pm/data';
import { Avatar, Empty, FilterChips, Icon } from '@/components/pm/ui';
import { Select } from '@/components/pm/Select';
import { DateField } from '@/components/pm/DateField';
import { Forecast } from '@/components/pm/Forecast';

type View = 'all' | 'over' | 'free' | 'pronostico' | 'historial';
const SCALE = 150; // la barra va de 0 a 150 %; la línea marca el 100 %
const SHADES = ['#1A1A19', '#4B4A46', '#77766F', '#A2A19B', '#C9C8C2'];

export default function CapacityPage() {
  return <Suspense><Capacity /></Suspense>;
}

function Capacity() {
  const pmc = usePm();
  const { data, mutate } = pmc;
  const L = useLookups();
  const router = useRouter();
  const vista = useSearchParams().get('vista');
  const view: View = (['over', 'free', 'pronostico', 'historial'] as View[]).includes(vista as View) ? (vista as View) : 'all';
  const setView = (v: View) => router.push(v === 'all' ? '/capacidad' : `/capacidad?vista=${v}`);
  const [open, setOpen] = useState<string | null>(null);
  const today = todayIso();

  const rows = useMemo(() => {
    if (!data) return [];
    const closed = closedProjects(data);
    return data.people.map((p) => {
      const mine = data.assignments
        .filter((a) => a.person_id === p.id && a.status === 'active' && !closed.has(a.project_id) && (!a.end_date || a.end_date >= today))
        .sort((a, b) => b.allocation_pct - a.allocation_pct);
      return { p, mine, load: personLoad(data, p.id, today), cap: p.capacity_pct ?? 100 };
    }).sort((a, b) => b.load - a.load || personName(a.p).localeCompare(personName(b.p)));
  }, [data, today]);

  if (!data) return null;
  const counts = { all: rows.length, over: rows.filter((r) => r.load > r.cap).length, free: rows.filter((r) => r.load === 0).length, historial: new Set(data.snapshots.map((x) => x.week_start)).size };
  const visible = rows.filter((r) => view === 'all' || view === 'historial' || view === 'pronostico' || (view === 'over' ? r.load > r.cap : r.load === 0));
  const projName = (id: string) => data.projects.find((p) => p.id === id)?.name || 'Proyecto eliminado';
  const avg = rows.length ? Math.round(rows.reduce((a, r) => a + r.load, 0) / rows.length) : 0;

  const updA = (id: string, patch: Partial<Assignment>) =>
    mutate((d) => { const x = d.assignments.find((y) => y.id === id); if (x) Object.assign(x, patch); },
      (pm) => pm.from('assignments').update(patch).eq('id', id), 'No se pudo guardar la asignación');
  const addA = (personId: string, projectId: string, pct: number) => {
    const row = { id: crypto.randomUUID(), project_id: projectId, person_id: personId, allocation_pct: pct, status: 'active', start_date: today };
    void mutate((d) => { d.assignments.push({ ...row, module_id: null, end_date: null, notes: null }); },
      (pm) => pm.from('assignments').insert(row), 'No se pudo asignar');
  };

  return (
    <>
      <header className="pm-header">
        <h1>Capacidad</h1>
        <FilterChips<View> label="Filtrar personas" value={view} onChange={setView} options={[
          { key: 'all', label: 'Todo el equipo', count: counts.all },
          { key: 'over', label: 'Sobre su capacidad', count: counts.over, dot: 'var(--red)' },
          { key: 'free', label: 'Sin asignación', count: counts.free, dot: 'var(--ink-3)' },
          { key: 'pronostico', label: 'Pronóstico' },
          { key: 'historial', label: 'Historial semanal', count: counts.historial },
        ]} />
        <span style={{ marginLeft: 'auto', color: 'var(--ink-3)', fontSize: 12.5 }}>Promedio del equipo {avg} % · escala 0–{SCALE} %</span>
      </header>
      <div className="pm-page">
        {view !== 'pronostico' && <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--line)', background: '#FAFAF8', color: 'var(--ink-2)', fontSize: 12.5 }}>
          La dedicación es la que declara cada persona por proyecto. Más adelante se comparará con la carga estándar: la duración ideal de cada tarea por los factores de complejidad y segmento del proyecto.
        </div>}
        {view === 'pronostico' ? <Forecast /> : view === 'historial' ? <History /> : !visible.length ? <Empty title="Nadie en este filtro" /> : (
          <div role="table" aria-label="Capacidad por persona" style={{ minWidth: 820 }}>
            <div role="row" style={{ display: 'grid', gridTemplateColumns: '260px minmax(300px,1fr) 70px 280px', gap: 16, alignItems: 'center', height: 32, padding: '0 20px', fontSize: 11.5, color: 'var(--ink-3)', borderBottom: '1px solid var(--grid-line)' }}>
              <span role="columnheader">Persona</span><span role="columnheader">Dedicación por proyecto</span><span role="columnheader" style={{ textAlign: 'right' }}>Total</span><span role="columnheader">Mayor dedicación</span>
            </div>
            {visible.map(({ p, mine, load, cap }) => {
              const isOpen = open === p.id;
              const capPct = Math.min(cap, SCALE) / SCALE * 100;
              return (
                <Fragment key={p.id}>
                  <div role="row" style={{ display: 'grid', gridTemplateColumns: '260px minmax(300px,1fr) 70px 280px', gap: 16, alignItems: 'center', minHeight: 46, padding: '0 20px', borderBottom: '1px solid var(--grid-line)', background: isOpen ? 'var(--hover)' : undefined }}>
                    <button type="button" role="cell" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}
                      style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, border: 0, background: 'transparent', textAlign: 'left', padding: 0 }}>
                      <span className={`pm-twisty ${isOpen ? 'is-open' : ''}`} aria-hidden="true"><Icon d="M6 4l4 4-4 4" size={12} sw={1.8} /></span>
                      <Avatar name={personName(p)} id={p.id} color={p.color} size={24} />
                      <span style={{ minWidth: 0 }}>
                        <span className="truncate" style={{ display: 'block', fontWeight: 500 }}>{personName(p)}</span>
                        <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)' }}>{L.role.get(p.role_id || '')?.name || '—'}{cap !== 100 ? ` · capacidad ${cap} %` : ''}</span>
                      </span>
                    </button>
                    <span role="cell" style={{ position: 'relative', height: 18, background: '#F1F1EE', borderRadius: 4, display: 'flex', overflow: 'hidden' }}>
                      {mine.map((a, i) => (
                        <span key={a.id} title={`${projName(a.project_id)} · ${a.allocation_pct} %`}
                          style={{ width: `${Math.min(a.allocation_pct, SCALE) / SCALE * 100}%`, background: SHADES[Math.min(i, SHADES.length - 1)], borderRight: '2px solid #fff' }} />
                      ))}
                      <span aria-hidden="true" style={{ position: 'absolute', left: `${capPct}%`, top: -2, bottom: -2, width: 2, background: 'var(--accent)' }} />
                    </span>
                    <span role="cell" className="mono" style={{ textAlign: 'right', fontWeight: 600, color: load > cap ? 'var(--red)' : load === 0 ? 'var(--ink-3)' : 'var(--ink)' }}>{Math.round(load)} %</span>
                    <span role="cell" className="truncate" style={{ fontSize: 12, color: 'var(--ink-2)' }}>
                      {mine.slice(0, 2).map((a) => `${projName(a.project_id)} ${a.allocation_pct} %`).join(' · ') || 'Sin asignaciones activas'}
                    </span>
                  </div>
                  {isOpen && <PersonDetail personId={p.id} mine={mine} projName={projName} updA={updA} addA={addA} />}
                </Fragment>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

function PersonDetail({ personId, mine, projName, updA, addA }: {
  personId: string; mine: Assignment[]; projName: (id: string) => string;
  updA: (id: string, patch: Partial<Assignment>) => Promise<boolean>; addA: (personId: string, projectId: string, pct: number) => void;
}) {
  const { data } = usePm();
  const [proj, setProj] = useState('');
  const [pct, setPct] = useState('20');
  if (!data) return null;
  return (
    <div style={{ padding: '8px 20px 14px 56px', borderBottom: '1px solid var(--grid-line)', background: '#FAFAF8' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 12.5, width: '100%', maxWidth: 820 }}>
        <thead>
          <tr style={{ color: 'var(--ink-3)', textAlign: 'left' }}>
            <th style={{ fontWeight: 500, padding: '6px 8px' }}>Proyecto</th>
            <th style={{ fontWeight: 500, padding: '6px 8px', width: 110 }}>Dedicación</th>
            <th style={{ fontWeight: 500, padding: '6px 8px', width: 150 }}>Hasta</th>
            <th style={{ width: 40 }} />
          </tr>
        </thead>
        <tbody>
          {mine.map((a) => (
            <tr key={a.id} style={{ borderTop: '1px solid var(--grid-line)' }}>
              <td style={{ padding: '4px 8px' }}><Link href={`/proyectos/${a.project_id}`} style={{ fontWeight: 500 }}>{projName(a.project_id)}</Link>{a.notes ? <span style={{ color: 'var(--ink-3)' }}> · {a.notes}</span> : null}</td>
              <td style={{ padding: '4px 8px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <input type="number" min={0} max={200} step={5} className="pm-input" style={{ width: 70 }} defaultValue={a.allocation_pct} aria-label={`Dedicación en ${projName(a.project_id)}`}
                    onBlur={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n) && n !== a.allocation_pct) void updA(a.id, { allocation_pct: n }); }} /> %
                </span>
              </td>
              <td style={{ padding: '4px 8px' }}>
                <DateField variant="inline" size="sm" value={a.end_date} placeholder="Sin fin" ariaLabel={`Fin de la asignación en ${projName(a.project_id)}`}
                  onChange={(v) => { if (v !== a.end_date) void updA(a.id, { end_date: v }); }} />
              </td>
              <td style={{ padding: '4px 8px' }}>
                <button type="button" className="pm-icon-btn" aria-label={`Terminar asignación en ${projName(a.project_id)}`} title="Terminar asignación"
                  onClick={() => void updA(a.id, { status: 'ended', end_date: a.end_date || todayIso() })}>
                  <Icon d="M4 4l8 8M12 4l-8 8" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}
        onSubmit={(e) => { e.preventDefault(); if (proj) { addA(personId, proj, Number(pct) || 0); setProj(''); } }}>
        <Select style={{ width: 280 }} value={proj} onChange={setProj} ariaLabel="Proyecto para asignar" placeholder="Asignar a un proyecto…"
          options={data.projects.filter((p) => !mine.some((a) => a.project_id === p.id)).map((p) => ({ value: p.id, label: p.name }))} />
        <input type="number" min={0} max={200} step={5} className="pm-input" style={{ width: 80 }} value={pct} onChange={(e) => setPct(e.target.value)} aria-label="Dedicación en %" />
        <span>%</span>
        <button type="submit" className="pm-btn" disabled={!proj}>Asignar</button>
        <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Desde hoy, {fmtDate(todayIso())}</span>
      </form>
    </div>
  );
}

// Historial: foto semanal (cada lunes) de la dedicación por persona.
function History() {
  const { data } = usePm();
  if (!data) return null;
  const weeks = [...new Set(data.snapshots.map((x) => x.week_start))].sort().slice(-12);
  if (!weeks.length) return <Empty title="Aún no hay fotos semanales">La primera se toma el próximo lunes.</Empty>;
  const sum = (pid: string, wk: string) => data.snapshots.filter((x) => x.person_id === pid && x.week_start === wk).reduce((a, x) => a + x.allocation_pct, 0);
  return (
    <div style={{ overflowX: 'auto', padding: '14px 20px' }}>
      <table className="pm-table" style={{ minWidth: 300 + weeks.length * 90 }}>
        <thead>
          <tr>
            <th className="sticky" style={{ width: 260 }}><div className="pm-th">Persona</div></th>
            {weeks.map((w) => <th key={w} style={{ width: 90 }}><div className="pm-th" style={{ justifyContent: 'flex-end' }}>sem. {fmtDate(w)}</div></th>)}
          </tr>
        </thead>
        <tbody>
          {data.people.map((p) => (
            <tr key={p.id}>
              <td className="sticky"><div className="cell"><Avatar name={personName(p)} id={p.id} color={p.color} size={20} /><span className="truncate">{personName(p)}</span></div></td>
              {weeks.map((w) => {
                const v = Math.round(sum(p.id, w));
                const over = v > (p.capacity_pct ?? 100);
                return <td key={w}><div className="cell mono" style={{ justifyContent: 'flex-end', color: over ? 'var(--red)' : v ? 'var(--ink)' : 'var(--ink-3)', fontWeight: over ? 600 : 400 }}>{v} %</div></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 10 }}>La foto se toma automáticamente cada lunes con la dedicación vigente esa semana.</div>
    </div>
  );
}
