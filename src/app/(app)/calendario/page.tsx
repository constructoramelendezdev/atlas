'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { DONE, useLookups, usePm } from '@/lib/pm/data';
import { Select } from '@/components/pm/Select';
import { CalendarView } from '@/components/pm/Work';
import GanttView from '@/components/pm/Gantt';

type Vista = 'calendar' | 'gantt';
const KEY = 'atlas.calendar:vista';

export default function CalendarPage() {
  return <Suspense><Calendar /></Suspense>;
}

function Calendar() {
  const { data } = usePm();
  const L = useLookups();
  const params = useSearchParams();
  const [vista, setVista] = useState<Vista>('calendar');
  const [proj, setProj] = useState('');
  const [who, setWho] = useState('');
  const [kind, setKind] = useState<'all' | 'deliverable' | 'milestone'>('all');
  const [hideDone, setHideDone] = useState(false);
  // ?vista=gantt abre directo el Gantt; si no, la última vista usada en este navegador.
  useEffect(() => {
    const q = params.get('vista');
    if (q === 'gantt' || q === 'calendar') { setVista(q); return; }
    try { if (localStorage.getItem(KEY) === 'gantt') setVista('gantt'); } catch { /* sin almacenamiento */ }
  }, [params]);
  const pick = (v: Vista) => { setVista(v); try { localStorage.setItem(KEY, v); } catch { /* sin almacenamiento */ } };
  const items = useMemo(() => (data ? data.items.filter((w) => w.class !== 'epic' && w.target_date
    && (!proj || w.project_id === proj)
    && (!who || (data.assignees.get(w.id) || []).includes(who) || (data.support.get(w.id) || []).includes(who))
    && (kind === 'all' || w.class === kind)
    && (!hideDone || !DONE.includes(L.groupOf(w.state_id)))) : []), [data, proj, who, kind, hideDone, L]);
  if (!data) return null;
  return (
    <>
      <header className="pm-header">
        <h1>Calendario</h1>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
          {vista === 'gantt' ? 'Gantt de todos los proyectos' : 'Fechas vigentes de todas las tareas, hitos y entregables'}
        </span>
        <div className="pm-chips" style={{ marginLeft: 'auto' }} role="group" aria-label="Tipo de vista">
          <button type="button" className="pm-chip" aria-pressed={vista === 'calendar'} onClick={() => pick('calendar')}>Calendario</button>
          <button type="button" className="pm-chip" aria-pressed={vista === 'gantt'} onClick={() => pick('gantt')}>Gantt</button>
        </div>
      </header>
      {vista === 'gantt' ? <GanttView embedded /> : (
        <>
          <div className="pm-vbar">
            <Select label="Proyecto" value={proj} onChange={setProj} searchable style={{ minWidth: 220 }}
              options={[{ value: '', label: 'Todos' }, ...data.projects.map((p) => ({ value: p.id, label: p.name, hint: p.identifier }))]} />
            <Select label="Persona" value={who} onChange={setWho} searchable style={{ minWidth: 200 }}
              options={[{ value: '', label: 'Todas' }, ...data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.full_name }))]} />
            <Select<'all' | 'deliverable' | 'milestone'> label="Tipo" value={kind} onChange={setKind}
              options={[{ value: 'all', label: 'Todo' }, { value: 'deliverable', label: 'Solo entregables' }, { value: 'milestone', label: 'Solo hitos' }]} />
            <label className="pm-check"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />Ocultar terminados</label>
          </div>
          <div className="pm-page"><CalendarView items={items} storageKey="atlas.calendar" sideList /></div>
        </>
      )}
    </>
  );
}
