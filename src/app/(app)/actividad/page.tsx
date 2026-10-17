'use client';

// Actividad: lectura de pm.activity (lo registran triggers en cada cambio).
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { itemTitle, useLookups, usePm } from '@/lib/pm/data';
import { Empty, FilterChips } from '@/components/pm/ui';
import { Select } from '@/components/pm/Select';
import { dayBucket, describe, FeedLine, type ActKind, type ActivityRow } from '@/components/pm/Social';

type F = 'all' | ActKind;
const PAGE = 200;

export default function ActivityPage() {
  const { data, sb } = usePm();
  const L = useLookups();
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState<F>('all');
  const [who, setWho] = useState('');
  const [proj, setProj] = useState('');
  const [system, setSystem] = useState(false);

  const load = useCallback(async (reset: boolean) => {
    if (!sb) return;
    setBusy(true);
    let q = sb.schema('pm').from('activity').select('id,entity,entity_id,project_id,action,actor_id,source,changes,created_at').order('id', { ascending: false }).limit(PAGE);
    if (who) q = q.eq('actor_id', who);
    else if (!system) q = q.not('actor_id', 'is', null);
    if (proj) q = q.eq('project_id', proj);
    if (!reset && rows.length) q = q.lt('id', rows[rows.length - 1].id);
    const { data: r } = await q;
    const got = (r || []) as ActivityRow[];
    setRows((cur) => (reset ? got : [...cur, ...got]));
    setDone(got.length < PAGE);
    setBusy(false);
  }, [sb, who, proj, system, rows]);
  useEffect(() => { void load(true); }, [sb, who, proj, system]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = useMemo(() => (data ? rows.map((a) => ({ a, d: describe(a, data, L) })).filter((x) => x.d && (f === 'all' || x.d.kind === f)) : []), [rows, data, L, f]);
  if (!data) return null;
  const buckets: [string, typeof lines][] = [];
  lines.forEach((l) => { const b = dayBucket(l.a.created_at); const last = buckets[buckets.length - 1]; if (last && last[0] === b) last[1].push(l); else buckets.push([b, [l]]); });
  const ctx = (a: ActivityRow) => {
    const p = data.projects.find((x) => x.id === a.project_id);
    if (a.entity === 'work_item') {
      const w = data.items.find((x) => x.id === a.entity_id);
      return <>{p && <Link href={`/proyectos/${p.id}`}>{p.name}</Link>}{w && <> › <Link href={`/proyectos/${w.project_id}?item=${w.id}`}>{p?.identifier}-{w.sequence_id} {itemTitle(w)}</Link></>}{!w && ' › ítem eliminado'}</>;
    }
    if (a.entity === 'module') { const m = data.modules.find((x) => x.id === a.entity_id); return <>{p && <Link href={`/proyectos/${p.id}`}>{p.name}</Link>}{m ? <> › etapa {L.moduleName(m)}</> : ' › etapa'}</>; }
    return p ? <Link href={`/proyectos/${p.id}`}>{p.name}</Link> : null;
  };

  return (
    <>
      <header className="pm-header"><h1>Actividad</h1><span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Todo lo que ha cambiado en el espacio de trabajo</span></header>
      <div className="pm-vbar">
        <FilterChips<F> label="Tipo de cambio" value={f} onChange={setF} options={[
          { key: 'all', label: 'Todo' }, { key: 'status', label: 'Estados' }, { key: 'dates', label: 'Fechas' },
          { key: 'comment', label: 'Comentarios' }, { key: 'assign', label: 'Asignaciones' }, { key: 'structure', label: 'Creado / movido / eliminado' },
        ]} />
        <Select label="Persona" value={who} onChange={setWho} searchable style={{ minWidth: 190 }}
          options={[{ value: '', label: 'Todos' }, ...data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.full_name }))]} />
        <Select label="Proyecto" value={proj} onChange={setProj} searchable style={{ minWidth: 200 }}
          options={[{ value: '', label: 'Todos' }, ...data.projects.map((p) => ({ value: p.id, label: p.name, hint: p.identifier }))]} />
        <label className="pm-check" title="Ajustes que hace la base sola, como el roll-up de fechas de capítulos y etapas, y las importaciones">
          <input type="checkbox" checked={system} disabled={!!who} onChange={(e) => setSystem(e.target.checked)} />Incluir cambios automáticos
        </label>
      </div>
      <div className="pm-page">
        <div style={{ maxWidth: 860, padding: '8px 24px 40px' }}>
          {!busy && !lines.length && <Empty title="Sin actividad">No hay cambios con estos filtros.</Empty>}
          {buckets.map(([b, ls]) => (
            <section key={b}>
              <div className="pm-day-h">{b}</div>
              <div className="pm-feed lined">{ls.map(({ a, d }) => <FeedLine key={a.id} a={a} d={d!} context={ctx(a)} />)}</div>
            </section>
          ))}
          {!done && rows.length > 0 && <div style={{ padding: 16, textAlign: 'center' }}><button type="button" className="pm-btn" disabled={busy} onClick={() => void load(false)}>{busy ? 'Cargando…' : 'Cargar más'}</button></div>}
        </div>
      </div>
    </>
  );
}
