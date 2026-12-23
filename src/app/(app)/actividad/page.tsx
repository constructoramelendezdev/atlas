'use client';

// Actividad: lectura de pm.activity (lo registran triggers en cada cambio).
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { itemTitle, useLookups, usePm } from '@/lib/pm/data';
import { Empty, FilterChips } from '@/components/pm/ui';
import { Select } from '@/components/pm/Select';
import { dayBucket, describe, FeedGroupLine, groupActivity, type ActKind, type ActivityRow, type FeedEntry } from '@/components/pm/Social';

type F = 'all' | ActKind;
const PAGE = 500;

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
  // Nombres de ítems que ya no están cargados (eliminados): se piden aparte.
  const [modNames, setModNames] = useState<Map<string, string>>(new Map());
  const [names, setNames] = useState<Map<string, { name: string; sequence_id: number; project_id: string; module_id: string | null }>>(new Map());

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

  useEffect(() => {
    if (!sb || !data) return;
    const known = new Set(data.items.map((w) => w.id));
    const missing = [...new Set(rows.filter((a) => a.entity === 'work_item' && !known.has(a.entity_id) && !names.has(a.entity_id)).map((a) => a.entity_id))];
    if (missing.length) void (async () => {
      const m = new Map(names);
      for (let i = 0; i < missing.length; i += 150) {
        const { data: r } = await sb.schema('pm').from('work_items').select('id,name,sequence_id,project_id,module_id').in('id', missing.slice(i, i + 150));
        (r || []).forEach((x: any) => m.set(x.id, x));
      }
      setNames(m);
    })();
    const knownM = new Set(data.modules.map((x) => x.id));
    const missM = [...new Set(rows.filter((a) => a.entity === 'module' && !knownM.has(a.entity_id) && !modNames.has(a.entity_id)).map((a) => a.entity_id))];
    if (missM.length) void (async () => {
      const { data: r } = await sb.schema('pm').from('modules').select('id,module_type_id,iteration,name').in('id', missM.slice(0, 150));
      const mm = new Map(modNames);
      (r || []).forEach((x: any) => mm.set(x.id, x.name || `${data.moduleTypes.find((t) => t.id === x.module_type_id)?.name || 'Etapa'}${x.iteration > 1 && x.iteration < 100 ? ` ${x.iteration}` : ''}`));
      setModNames(mm);
    })();
  }, [rows, sb, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    if (!data) return [];
    const lines = rows.map((a) => ({ a, d: describe(a, data, L) })).filter((x): x is FeedEntry => !!x.d && (f === 'all' || x.d.kind === f));
    return groupActivity(lines, L, data, (id) => modNames.get(id));
  }, [rows, data, L, f, modNames]);
  if (!data) return null;
  const buckets: [string, typeof groups][] = [];
  groups.forEach((g) => { const b = dayBucket(g.head.a.created_at); const last = buckets[buckets.length - 1]; if (last && last[0] === b) last[1].push(g); else buckets.push([b, [g]]); });
  const itemOf = (id: string) => {
    const w = data.items.find((x) => x.id === id);
    if (w) return { name: itemTitle(w), sequence_id: w.sequence_id, project_id: w.project_id, module_id: w.module_id, live: true };
    const n = names.get(id);
    return n ? { ...n, live: false } : null;
  };
  const detail = (a: ActivityRow) => {
    const it = itemOf(a.entity_id);
    const p = data.projects.find((x) => x.id === (it?.project_id || a.project_id));
    if (!it) return <>ítem</>;
    return <><span className="mono">{p?.identifier}-{it.sequence_id}</span>{it.live ? <Link href={`/proyectos/${it.project_id}?item=${a.entity_id}`}>{it.name}</Link> : it.name}</>;
  };
  const ctx = (a: ActivityRow) => {
    const p = data.projects.find((x) => x.id === a.project_id);
    if (a.entity === 'work_item') {
      const it = itemOf(a.entity_id);
      return <>{p && <Link href={`/proyectos/${p.id}`}>{p.name}</Link>}{it && <> › {it.live ? <Link href={`/proyectos/${it.project_id}?item=${a.entity_id}`}>{p?.identifier}-{it.sequence_id} {it.name}</Link> : <>{p?.identifier}-{it.sequence_id} {it.name}</>}</>}</>;
    }
    if (a.entity === 'module') return p ? <Link href={`/proyectos/${p.id}`}>{p.name}</Link> : null;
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
          {!busy && !groups.length && <Empty title="Sin actividad">No hay cambios con estos filtros.</Empty>}
          {buckets.map(([b, ls]) => (
            <section key={b}>
              <div className="pm-day-h">{b}</div>
              <div className="pm-feed lined">{ls.map((g) => <FeedGroupLine key={g.key} g={g} detail={detail}
                context={g.summary && g.head.a.entity === 'work_item' ? (() => { const p = data.projects.find((x) => x.id === g.head.a.project_id); return p ? <Link href={`/proyectos/${p.id}`}>{p.name}</Link> : null; })() : ctx(g.head.a)} />)}</div>
            </section>
          ))}
          {!done && rows.length > 0 && <div style={{ padding: 16, textAlign: 'center' }}><button type="button" className="pm-btn" disabled={busy} onClick={() => void load(false)}>{busy ? 'Cargando…' : 'Cargar más'}</button></div>}
        </div>
      </div>
    </>
  );
}
