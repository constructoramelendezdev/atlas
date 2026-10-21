'use client';

// Pronóstico de carga: personas × próximas semanas.
//  - Dedicación declarada: suma de las asignaciones activas que se cruzan con la
//    semana. Si la asignación no tiene fecha de fin, se infiere de la etapa o del
//    proyecto; si tampoco existe, cuenta indefinidamente (y se avisa).
//  - Entregas: ítems abiertos del responsable con fecha vigente en esa semana
//    (entregables e hitos aparte).
// Arriba, un aviso con los datos que faltan para que el pronóstico sea confiable.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { closedProjects, DONE, itemTitle, personName, todayIso, useLookups, usePm, type Assignment, type WorkItem } from '@/lib/pm/data';
import { Avatar, Empty, FilterChips, Icon } from './ui';
import { fmtDate } from './DateField';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const mondayOf = (s: string) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };

type Level = 'ok' | 'warn' | 'over' | 'none';
interface Cell { load: number; asg: { a: Assignment; end: string | null; inferred: 'module' | 'project' | null }[]; due: WorkItem[]; key: number; level: Level }

export function Forecast() {
  const { data } = usePm();
  const L = useLookups();
  const [weeks, setWeeks] = useState<'8' | '12' | '16'>('12');
  const [sel, setSel] = useState<{ person: string; week: number } | null>(null);
  const today = todayIso();

  const model = useMemo(() => {
    if (!data) return null;
    const n = Number(weeks);
    const start = mondayOf(today);
    const ws = Array.from({ length: n }, (_, i) => addDays(start, i * 7));
    const closed = closedProjects(data);
    const isDone = (w: WorkItem) => DONE.includes(L.groupOf(w.state_id));
    const projById = new Map(data.projects.map((p) => [p.id, p]));
    const modById = new Map(data.modules.map((m) => [m.id, m]));

    // Asignaciones vigentes con su fin efectivo
    const asg = data.assignments
      .filter((a) => a.status === 'active' && !closed.has(a.project_id) && (!a.end_date || a.end_date >= start))
      .map((a) => {
        if (a.end_date) return { a, end: a.end_date, inferred: null as 'module' | 'project' | null };
        const m = a.module_id ? modById.get(a.module_id) : undefined;
        if (m?.target_date) return { a, end: m.target_date, inferred: 'module' as const };
        const p = projById.get(a.project_id);
        if (p?.target_date) return { a, end: p.target_date, inferred: 'project' as const };
        return { a, end: null, inferred: null };
      });

    const open = data.items.filter((w) => w.class !== 'epic' && !isDone(w) && !closed.has(w.project_id));
    const owner = (w: WorkItem) => (data.assignees.get(w.id) || [])[0];

    const people = data.people.map((p) => {
      const cap = p.capacity_pct ?? 100;
      const mine = asg.filter((x) => x.a.person_id === p.id);
      const items = open.filter((w) => owner(w) === p.id && w.target_date);
      const cells: Cell[] = ws.map((w0) => {
        const w1 = addDays(w0, 6);
        const act = mine.filter((x) => (!x.a.start_date || x.a.start_date <= w1) && (!x.end || x.end >= w0));
        const load = act.reduce((s, x) => s + x.a.allocation_pct, 0);
        const due = items.filter((w) => w.target_date! >= w0 && w.target_date! <= w1)
          .sort((a, b) => a.target_date!.localeCompare(b.target_date!));
        const key = due.filter((w) => w.class === 'deliverable' || w.class === 'milestone').length;
        const level: Level = load === 0 && !due.length ? 'none'
          : load > cap || key >= 3 ? 'over'
          : load >= cap * 0.9 || key === 2 ? 'warn' : 'ok';
        return { load, asg: act, due, key, level };
      });
      return { p, cap, cells, overWeeks: cells.filter((c) => c.level === 'over').length };
    }).sort((a, b) => b.overWeeks - a.overWeeks || Math.max(...b.cells.map((c) => c.load)) - Math.max(...a.cells.map((c) => c.load)));

    // Calidad de datos
    const noEnd = asg.filter((x) => !x.a.end_date);
    const forever = asg.filter((x) => !x.end);
    const unowned = open.filter((w) => !owner(w));
    const undated = open.filter((w) => owner(w) && !w.target_date);
    const byProject = new Map<string, number>();
    unowned.forEach((w) => byProject.set(w.project_id, (byProject.get(w.project_id) || 0) + 1));
    const worst = [...byProject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, k]) => ({ p: projById.get(id)!, k })).filter((x) => x.p);
    const placeable = open.length - unowned.length - undated.length;
    return { ws, people, asg, noEnd, forever, unowned, undated, worst, open, placeable };
  }, [data, L, weeks, today]);

  if (!data || !model) return null;
  const { ws, people } = model;
  const pctOk = model.open.length ? Math.round((model.placeable / model.open.length) * 100) : 100;
  const selRow = sel ? people.find((r) => r.p.id === sel.person) : null;
  const selCell = selRow && sel ? selRow.cells[sel.week] : null;
  const projName = (id: string) => data.projects.find((p) => p.id === id)?.name || '—';
  const code = (w: WorkItem) => `${data.projects.find((p) => p.id === w.project_id)?.identifier}-${w.sequence_id}`;
  const monthLabel = (s: string, i: number) => (i === 0 || s.slice(8) <= '07' ? new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { month: 'short' }).replace('.', '') : '');

  return (
    <div className="pm-fc">
      {/* Aviso de calidad de datos */}
      <section className={`pm-fc-warn ${pctOk < 60 || model.forever.length ? 'is-bad' : ''}`} aria-label="Datos que faltan para el pronóstico">
        <div className="pm-fc-warn-h">
          <Icon size={15} d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2" />
          <b>El pronóstico usa {pctOk} % de los ítems abiertos</b>
          <span>Solo se pueden ubicar en el tiempo los ítems con responsable y fecha vigente ({model.placeable} de {model.open.length}).</span>
        </div>
        <ul>
          {model.unowned.length > 0 && (
            <li>
              <b>{model.unowned.length} ítems abiertos sin responsable.</b> No cuentan en la carga de nadie.
              {model.worst.length > 0 && <> Más pendientes en: {model.worst.map((x, i) => <span key={x.p.id}>{i ? ' · ' : ' '}<Link href={`/proyectos/${x.p.id}?tab=items`}>{x.p.name} ({x.k})</Link></span>)}</>}
            </li>
          )}
          {model.undated.length > 0 && <li><b>{model.undated.length} ítems con responsable pero sin fecha vigente.</b> No se sabe en qué semana caen.</li>}
          {model.noEnd.length > 0 && (
            <li>
              <b>{model.noEnd.length} de {model.asg.length} asignaciones sin fecha de fin.</b>{' '}
              {model.noEnd.length - model.forever.length > 0 && <>{model.noEnd.length - model.forever.length} toman el fin de su etapa o proyecto (marcadas con ◌). </>}
              {model.forever.length > 0 && <span style={{ color: 'var(--red)' }}>{model.forever.length} cuentan indefinidamente porque tampoco su proyecto tiene fecha objetivo.</span>}
              {' '}Complétalas en <Link href="/capacidad">Capacidad › Equipo</Link>.
            </li>
          )}
          {!model.unowned.length && !model.undated.length && !model.noEnd.length && <li>Todos los ítems abiertos tienen responsable y fecha, y todas las asignaciones tienen fin. El pronóstico está completo.</li>}
        </ul>
      </section>

      <div className="pm-fc-bar">
        <FilterChips<'8' | '12' | '16'> label="Horizonte" value={weeks} onChange={(v) => { setWeeks(v); setSel(null); }}
          options={[{ key: '8', label: '8 semanas' }, { key: '12', label: '12 semanas' }, { key: '16', label: '16 semanas' }]} />
        <div className="pm-fc-legend" aria-label="Leyenda">
          <span><i className="lv-ok" />Normal</span>
          <span><i className="lv-warn" />Al límite: dedicación ≥ 90 % de su capacidad o 2 entregas</span>
          <span><i className="lv-over" />Sobrecarga: dedicación &gt; capacidad o 3+ entregas</span>
          <span className="mono">▲n = entregables e hitos que vencen</span>
        </div>
      </div>

      {!people.length ? <Empty title="No hay personas activas" /> : (
        <div className="pm-fc-scroll">
          <table className="pm-fc-grid">
            <thead>
              <tr>
                <th className="pm-fc-person">Persona</th>
                {ws.map((w, i) => (
                  <th key={w} className={w === mondayOf(today) ? 'is-now' : ''}>
                    <span className="m">{monthLabel(w, i)}</span>
                    <span>{Number(w.slice(8))}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((r) => (
                <tr key={r.p.id}>
                  <th className="pm-fc-person" scope="row">
                    <div className="pm-fc-who">
                      <Avatar name={personName(r.p)} id={r.p.id} color={r.p.color} size={20} />
                      <span className="truncate">{personName(r.p)}</span>
                      {r.cap !== 100 && <span className="cap">cap. {r.cap} %</span>}
                    </div>
                  </th>
                  {r.cells.map((c, i) => {
                    const inferred = c.load > 0 && c.asg.some((x) => x.inferred && x.a.allocation_pct > 0);
                    const on = sel?.person === r.p.id && sel.week === i;
                    return (
                      <td key={i}>
                        <button type="button" className={`pm-fc-cell lv-${c.level} ${on ? 'is-sel' : ''}`} onClick={() => { setSel(on ? null : { person: r.p.id, week: i }); if (!on) setTimeout(() => document.getElementById('fc-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50); }}
                          aria-label={`${personName(r.p)}, semana del ${fmtDate(ws[i])}: ${c.load} % de dedicación, ${c.due.length} ítems vencen${c.key ? `, ${c.key} entregables o hitos` : ''}`}>
                          <span className="v">{c.load || ''}{c.load ? <small>%</small> : '·'}{inferred && <sup title="Incluye asignaciones con fin inferido">◌</sup>}</span>
                          {c.key > 0 && <span className="k">▲{c.key}</span>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selRow && selCell && sel && (
        <section id="fc-detail" className="pm-fc-detail" aria-label="Detalle de la semana">
          <div className="pm-fc-detail-h">
            <Avatar name={personName(selRow.p)} id={selRow.p.id} color={selRow.p.color} size={24} />
            <b>{personName(selRow.p)}</b>
            <span>semana del {fmtDate(ws[sel.week])} al {fmtDate(addDays(ws[sel.week], 6))}</span>
            <span className={`pm-fc-tag lv-${selCell.level}`}>{selCell.level === 'over' ? 'Sobrecarga' : selCell.level === 'warn' ? 'Al límite' : selCell.level === 'none' ? 'Sin carga' : 'Normal'}</span>
            <button type="button" className="pm-icon-btn" style={{ marginLeft: 'auto' }} aria-label="Cerrar detalle" onClick={() => setSel(null)}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
          </div>
          <div className="pm-fc-detail-b">
            <div>
              <h3>Dedicación: {selCell.load} % de {selRow.cap} %</h3>
              {!selCell.asg.length && <p className="dim">Sin asignaciones activas esa semana.</p>}
              {selCell.asg.map(({ a, end, inferred }) => (
                <div key={a.id} className="pm-fc-line">
                  <span className="truncate" style={{ flex: 1 }}><Link href={`/proyectos/${a.project_id}`}>{projName(a.project_id)}</Link></span>
                  <b className="mono">{a.allocation_pct} %</b>
                  <span className="dim" style={{ width: 170, textAlign: 'right' }}>
                    {end ? <>hasta {fmtDate(end)}{inferred && <> ◌ <span title="La asignación no tiene fin; se toma la fecha vigente de la etapa o del proyecto">({inferred === 'module' ? 'de la etapa' : 'del proyecto'})</span></>}</> : <span style={{ color: 'var(--red)' }}>sin fin</span>}
                  </span>
                </div>
              ))}
            </div>
            <div>
              <h3>Vencen esa semana: {selCell.due.length}{selCell.key ? ` (${selCell.key} entregables o hitos)` : ''}</h3>
              {!selCell.due.length && <p className="dim">Nada vence esa semana como responsable.</p>}
              {selCell.due.map((w) => (
                <div key={w.id} className="pm-fc-line">
                  <span className="mono dim" style={{ width: 70 }}>{code(w)}</span>
                  <Link href={`/proyectos/${w.project_id}?item=${w.id}`} className="truncate" style={{ flex: 1, fontWeight: w.class === 'deliverable' || w.class === 'milestone' ? 600 : 400 }}>
                    {(w.class === 'deliverable' || w.class === 'milestone') && '▲ '}{itemTitle(w)}
                  </Link>
                  <span className="dim truncate" style={{ width: 160 }}>{projName(w.project_id)}</span>
                  <span className="mono" style={{ width: 60, textAlign: 'right' }}>{fmtDate(w.target_date, false)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

