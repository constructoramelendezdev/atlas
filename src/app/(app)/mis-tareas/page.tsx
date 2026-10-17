'use client';

import { useMemo, useState } from 'react';
import { DONE, todayIso, useLookups, usePm, type WorkItem } from '@/lib/pm/data';
import { Icon } from '@/components/pm/ui';
import { Select } from '@/components/pm/Select';
import { CalendarView, TaskGroup } from '@/components/pm/Work';

type Role = 'owner' | 'support' | 'both';

export default function MyTasksPage() {
  const { data } = usePm();
  const L = useLookups();
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [role, setRole] = useState<Role>('owner');
  const [who, setWho] = useState('');
  const me = data?.me;
  const person = who || me?.id || '';
  const mine = useMemo(() => (data ? data.items.filter((w) => w.class !== 'epic' && (
    (role !== 'support' && (data.assignees.get(w.id) || []).includes(person)) ||
    (role !== 'owner' && (data.support.get(w.id) || []).includes(person)))) : []), [data, role, person]);
  if (!data) return null;
  const today = todayIso();
  const week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const done = (w: WorkItem) => DONE.includes(L.groupOf(w.state_id));
  const by = (a: WorkItem, b: WorkItem) => (a.target_date || '9999').localeCompare(b.target_date || '9999') || a.sequence_id - b.sequence_id;
  const open = mine.filter((w) => !done(w)).sort(by);
  const groups = {
    late: open.filter((w) => w.target_date && w.target_date < today),
    today: open.filter((w) => w.target_date === today),
    week: open.filter((w) => w.target_date && w.target_date > today && w.target_date <= week),
    later: open.filter((w) => w.target_date && w.target_date > week),
    none: open.filter((w) => !w.target_date),
    done: mine.filter(done).sort((a, b) => (b.actual_end || '').localeCompare(a.actual_end || '')).slice(0, 50),
  };
  const peopleOpts = data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.id === me?.id ? `${p.full_name} (yo)` : p.full_name }));

  return (
    <>
      <header className="pm-header"><h1>{!who || who === me?.id ? 'Mis tareas' : `Tareas de ${data.people.find((p) => p.id === who)?.full_name}`}</h1>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{groups.late.length} vencidas · {groups.today.length} para hoy · {groups.week.length} esta semana</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="pm-chips" role="group" aria-label="Vista">
            <button type="button" className="pm-chip" aria-pressed={view === 'list'} onClick={() => setView('list')}>Lista</button>
            <button type="button" className="pm-chip" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')}>Calendario</button>
          </div>
        </div>
      </header>
      <div className="pm-vbar">
        <Select<Role> label="Rol en la tarea" value={role} onChange={setRole} options={[{ value: 'owner', label: 'Responsable' }, { value: 'support', label: 'Apoyo' }, { value: 'both', label: 'Responsable o apoyo' }]} />
        <Select label="Persona" value={person} onChange={setWho} options={peopleOpts} searchable style={{ minWidth: 220 }} />
      </div>
      <div className="pm-page">
        {view === 'calendar' ? <CalendarView items={mine} storageKey="atlas.mytasks" /> : (
          <div style={{ maxWidth: 1100, padding: '8px 0 40px' }}>
            <TaskGroup title="Vencidas" icon={<span style={{ color: 'var(--red)', display: 'inline-flex' }}><Icon size={13} d="M8 4.5V8l2 1.5M8 14A6 6 0 108 2a6 6 0 000 12z" /></span>} items={groups.late} empty="Nada vencido." />
            <TaskGroup title="Hoy" items={groups.today} empty="Nada vence hoy." />
            <TaskGroup title="Próximos 7 días" items={groups.week} />
            <TaskGroup title="Más adelante" items={groups.later} />
            <TaskGroup title="Sin fecha" items={groups.none} defaultOpen={groups.none.length > 0 && groups.none.length < 15} />
            <TaskGroup title="Terminadas (últimas 50)" items={groups.done} defaultOpen={false} />
          </div>
        )}
      </div>
    </>
  );
}
