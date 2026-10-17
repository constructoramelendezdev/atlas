'use client';

import { useMemo, useState } from 'react';
import { DONE, useLookups, usePm } from '@/lib/pm/data';
import { Select } from '@/components/pm/Select';
import { CalendarView } from '@/components/pm/Work';

export default function CalendarPage() {
  const { data } = usePm();
  const L = useLookups();
  const [proj, setProj] = useState('');
  const [who, setWho] = useState('');
  const [kind, setKind] = useState<'all' | 'deliverable' | 'milestone'>('all');
  const [hideDone, setHideDone] = useState(false);
  const items = useMemo(() => (data ? data.items.filter((w) => w.class !== 'epic' && w.target_date
    && (!proj || w.project_id === proj)
    && (!who || (data.assignees.get(w.id) || []).includes(who) || (data.support.get(w.id) || []).includes(who))
    && (kind === 'all' || w.class === kind)
    && (!hideDone || !DONE.includes(L.groupOf(w.state_id)))) : []), [data, proj, who, kind, hideDone, L]);
  if (!data) return null;
  return (
    <>
      <header className="pm-header"><h1>Calendario</h1><span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Fechas vigentes de todas las tareas, hitos y entregables</span></header>
      <div className="pm-vbar">
        <Select label="Proyecto" value={proj} onChange={setProj} searchable style={{ minWidth: 220 }}
          options={[{ value: '', label: 'Todos' }, ...data.projects.map((p) => ({ value: p.id, label: p.name, hint: p.identifier }))]} />
        <Select label="Persona" value={who} onChange={setWho} searchable style={{ minWidth: 200 }}
          options={[{ value: '', label: 'Todas' }, ...data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.full_name }))]} />
        <Select<'all' | 'deliverable' | 'milestone'> label="Tipo" value={kind} onChange={setKind}
          options={[{ value: 'all', label: 'Todo' }, { value: 'deliverable', label: 'Solo entregables' }, { value: 'milestone', label: 'Solo hitos' }]} />
        <label className="pm-check"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />Ocultar terminados</label>
      </div>
      <div className="pm-page"><CalendarView items={items} storageKey="atlas.calendar" /></div>
    </>
  );
}
