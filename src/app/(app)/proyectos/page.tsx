'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  DONE, fmtDate, friendlyDbError, personLoad, personName, projectStats, todayIso, useLookups, usePm,
  type Project, type ProjectStats, type StateGroup,
} from '@/lib/pm/data';
import { Avatar, Empty, Field, FilterChips, GROUP_COLOR, Icon, Modal, Pill, StateIcon, Tag, Th } from '@/components/pm/ui';
import { Select } from '@/components/pm/Select';
import { FavStar } from '@/components/pm/Social';

type View = 'active' | 'paused' | 'done' | 'all';
type Col = 'name' | 'state' | 'stage' | 'progress' | 'lead' | 'segment' | 'complexity' | 'due' | 'items';
const WIDTHS: Record<Col, number> = { name: 300, state: 130, stage: 210, progress: 160, lead: 190, segment: 110, complexity: 120, due: 130, items: 130 };

function viewOf(g: StateGroup): View {
  if (g === 'paused') return 'paused';
  if (DONE.includes(g)) return 'done';
  return 'active';
}

export default function PortfolioPage() {
  return <Suspense><Portfolio /></Suspense>;
}

function Portfolio() {
  const { data } = usePm();
  const L = useLookups();
  const router = useRouter();
  const params = useSearchParams();
  const vista = params.get('vista') as View | null;
  const view: View = vista && ['paused', 'done', 'all'].includes(vista) ? vista : 'active';
  const setView = (v: View) => router.push(v === 'active' ? '/proyectos' : `/proyectos?vista=${v}`);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [widths, setWidths] = useState(WIDTHS);
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (params.get('nuevo') === '1') setCreating(true); }, [params]);

  const mtOrder = useMemo(() => new Map((data?.moduleTypes || []).map((m) => [m.id, m.sort_order])), [data]);
  const rows = useMemo(() => {
    if (!data) return [] as { p: Project; s: ProjectStats; g: StateGroup }[];
    return data.projects.map((p) => ({ p, s: projectStats(data, p, L.groupOf, mtOrder), g: L.groupOf(p.state_id) }));
  }, [data, L, mtOrder]);

  const counts = useMemo(() => {
    const c = { active: 0, paused: 0, done: 0, all: rows.length };
    rows.forEach((r) => { c[viewOf(r.g)]++; });
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const f = q.trim().toLowerCase();
    const list = rows
      .filter((r) => view === 'all' || viewOf(r.g) === view)
      .filter((r) => !f || r.p.name.toLowerCase().includes(f) || r.p.identifier.toLowerCase().includes(f)
        || (L.macro.get(r.p.macroproject_id || '')?.name || '').toLowerCase().includes(f));
    const val = (r: (typeof list)[number]): string | number => {
      switch (sort.key) {
        case 'progress': return r.s.progress;
        case 'due': return r.s.nextDue || '9999';
        case 'items': return r.s.late * 1000 + r.s.total;
        case 'lead': return personName(L.person.get(r.p.lead_id || ''));
        case 'complexity': return r.p.complexity_level ?? 0;
        default: return r.p.name;
      }
    };
    return list.sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [rows, view, q, sort, L]);

  if (!data) return null;
  const today = todayIso();
  const late = rows.reduce((a, r) => a + r.s.late, 0);
  const lateTop = rows.filter((r) => r.s.late).sort((a, b) => b.s.late - a.s.late).slice(0, 2);
  const soon = rows.reduce((a, r) => a + r.s.dueSoon, 0);
  const over = data.people.map((p) => ({ p, load: personLoad(data, p.id) })).filter((x) => x.load > 100).sort((a, b) => b.load - a.load);
  const noSegment = rows.filter((r) => viewOf(r.g) === 'active' && !r.p.segment_id).length;
  const onSort = (k: string) => setSort((s) => (s.key === k ? { key: k, dir: (s.dir * -1) as 1 | -1 } : { key: k, dir: k === 'items' || k === 'progress' ? -1 : 1 }));
  const th = (key: Col, label: string, sortable = true, sticky = false, icon?: React.ReactNode) => (
    <Th key={key} label={label} icon={icon} sortKey={sortable ? key : undefined} sort={sort} onSort={onSort} width={widths[key]}
      onResize={(w) => setWidths((x) => ({ ...x, [key]: w }))} sticky={sticky} />
  );
  const tableWidth = Object.values(widths).reduce((a, b) => a + b, 0);
  const avg = visible.length ? Math.round(visible.reduce((a, r) => a + r.s.progress, 0) / visible.length) : 0;

  return (
    <>
      <header className="pm-header">
        <h1>Proyectos</h1>
        <FilterChips<View> label="Filtrar por estado" value={view} onChange={setView} options={[
          { key: 'active', label: 'Activos', count: counts.active, dot: GROUP_COLOR.started },
          { key: 'paused', label: 'En pausa', count: counts.paused, dot: GROUP_COLOR.paused },
          { key: 'done', label: 'Terminados', count: counts.done, dot: GROUP_COLOR.completed },
          { key: 'all', label: 'Todos', count: counts.all },
        ]} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <label className="pm-side-search" style={{ margin: 0, width: 220 }}>
            <Icon size={13}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></Icon>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" aria-label="Buscar proyecto" />
          </label>
          <button type="button" className="pm-btn primary" onClick={() => setCreating(true)}>Nuevo proyecto</button>
        </div>
      </header>

      <div className="pm-page">
        <div style={{ display: 'flex', gap: 10, padding: '14px 20px', flexWrap: 'wrap' }}>
          <div className="pm-kpi">
            <div className="k">Ítems vencidos</div>
            <div className="v" style={{ color: late ? 'var(--red)' : undefined }}>{late}</div>
            <div className="s truncate">{lateTop.length ? lateTop.map((r) => `${r.p.name} ${r.s.late}`).join(' · ') : 'Nada vencido'}</div>
          </div>
          <div className="pm-kpi">
            <div className="k">Vencen en 7 días</div>
            <div className="v">{soon}</div>
            <div className="s">desde hoy, {fmtDate(today)}</div>
          </div>
          <div className="pm-kpi">
            <div className="k">Personas sobre 100 %</div>
            <div className="v" style={{ color: over.length ? 'var(--orange)' : undefined }}>{over.length} de {data.people.length}</div>
            <div className="s truncate">{over.slice(0, 2).map((x) => `${personName(x.p).split(' ')[0]} ${Math.round(x.load)} %`).join(' · ') || 'Nadie sobreasignado'}</div>
          </div>
          <div className="pm-kpi">
            <div className="k">Activos sin segmento</div>
            <div className="v">{noSegment}</div>
            <div className="s">VIS / NO VIS por diligenciar</div>
          </div>
        </div>

        {!visible.length ? (
          <Empty title="No hay proyectos con ese filtro" />
        ) : (
          <div className="pm-table-wrap" role="region" aria-label="Tabla de proyectos" tabIndex={0}>
            <table className="pm-table" style={{ width: tableWidth, minWidth: '100%' }}>
              <colgroup>{(Object.keys(widths) as Col[]).map((k) => <col key={k} style={{ width: widths[k] }} />)}</colgroup>
              <thead>
                <tr>
                  {th('name', 'Proyecto', true, true)}
                  {th('state', 'Estado', false)}
                  {th('stage', 'Etapa actual', false)}
                  {th('progress', 'Avance')}
                  {th('lead', 'Líder')}
                  {th('segment', 'Segmento', false)}
                  {th('complexity', 'Complejidad')}
                  {th('due', 'Próxima entrega')}
                  {th('items', 'Ítems')}
                </tr>
              </thead>
              <tbody>
                {visible.map(({ p, s, g }) => {
                  const st = L.state.get(p.state_id);
                  const lead = L.person.get(p.lead_id || '');
                  const seg = L.lookup.get(p.segment_id || '');
                  const open = () => router.push(`/proyectos/${p.id}`);
                  return (
                    <tr key={p.id} onClick={open} style={{ cursor: 'pointer' }}>
                      <td className="sticky">
                        <div className="cell">
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-3)', width: 44, flex: 'none' }}>{p.identifier}</span>
                          <Link href={`/proyectos/${p.id}`} className="truncate" style={{ fontWeight: 500 }} onClick={(e) => e.stopPropagation()}>{p.name}</Link>
                          <span style={{ marginLeft: 'auto', flex: 'none' }}><FavStar entity="project" id={p.id} label={p.name} size={13} /></span>
                        </div>
                      </td>
                      <td><div className="cell"><Pill base={GROUP_COLOR[g]}><StateIcon group={g} size={12} />{st?.name}</Pill></div></td>
                      <td>
                        <div className="cell">
                          {s.currentModule ? (<><StateIcon group={L.groupOf(s.currentModule.state_id)} size={13} /><span className="truncate">{L.moduleName(s.currentModule)}</span></>)
                            : <span style={{ color: 'var(--ink-3)' }}>Sin etapas</span>}
                        </div>
                      </td>
                      <td>
                        <div className="cell">
                          <span className="pm-bar"><span style={{ width: `${s.progress}%` }} /></span>
                          <span className="mono" style={{ fontSize: 11.5, width: 36, textAlign: 'right' }}>{s.total ? `${s.progress}%` : '—'}</span>
                        </div>
                      </td>
                      <td><div className="cell">{lead ? (<><Avatar name={personName(lead)} id={lead.id} color={lead.color} size={20} /><span className="truncate">{personName(lead)}</span></>) : <span style={{ color: 'var(--ink-3)' }}>—</span>}</div></td>
                      <td><div className="cell">{seg ? <Tag base={seg.name === 'VIS' ? '#2F6FDB' : '#C2410C'}>{seg.name}</Tag> : <span style={{ color: 'var(--ink-3)' }}>—</span>}</div></td>
                      <td>
                        <div className="cell" title={p.complexity_note || undefined}>
                          {p.complexity_level ? (
                            <span aria-label={`Complejidad ${p.complexity_level} de 5`} style={{ display: 'inline-flex', gap: 3 }}>
                              {[1, 2, 3, 4, 5].map((i) => <span key={i} style={{ width: 8, height: 8, borderRadius: 2, background: i <= p.complexity_level! ? 'var(--ink-2)' : '#DEDDD8' }} />)}
                            </span>
                          ) : <span style={{ color: 'var(--ink-3)' }}>—</span>}
                        </div>
                      </td>
                      <td><div className="cell" style={{ color: s.nextDue ? 'var(--ink-2)' : 'var(--ink-3)' }}>{fmtDate(s.nextDue)}</div></td>
                      <td>
                        <div className="cell mono" style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>
                          {s.done}/{s.total}
                          {s.late > 0 && <span style={{ color: 'var(--red)' }}>· {s.late} venc.</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="sticky"><div className="cell"><b style={{ color: 'var(--ink)' }}>{visible.length}</b> proyectos</div></td>
                  <td colSpan={2}><div className="cell" /></td>
                  <td><div className="cell">{avg}% promedio</div></td>
                  <td><div className="cell">{visible.filter((r) => !r.p.lead_id).length} sin líder</div></td>
                  <td><div className="cell">{visible.filter((r) => !r.p.segment_id).length} sin dato</div></td>
                  <td colSpan={2}><div className="cell" /></td>
                  <td><div className="cell">{visible.reduce((a, r) => a + r.s.late, 0)} vencidos</div></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      {creating && <NewProject onClose={() => { setCreating(false); if (params.get('nuevo')) router.replace('/proyectos'); }} onCreated={(id) => router.push(`/proyectos/${id}`)} />}
    </>
  );
}

function NewProject({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { data, sb, mutate } = usePm();
  const L = useLookups();
  const [f, setF] = useState({ name: '', identifier: '', macro: '', type: '', segment: '', lead: data?.me?.id || '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data || !sb) return null;
  const types = data.lookups.filter((l) => l.kind === 'project_type');
  const segments = data.lookups.filter((l) => l.kind === 'segment');
  const startState = L.statesOf('project').find((s) => s.is_default)?.id;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    const ident = f.identifier.trim().toUpperCase();
    if (ident && !/^[A-Z][A-Z0-9]{1,9}$/.test(ident)) { setErr('El identificador debe empezar con letra y tener de 2 a 10 letras o números, sin espacios.'); return; }
    const taken = ident ? data.projects.find((p) => p.identifier === ident) : null;
    if (taken) { setErr(`El identificador ${ident} ya lo usa el proyecto «${taken.name}». Elige otro o déjalo vacío para que se genere solo.`); return; }
    setBusy(true);
    setErr(null);
    const row = {
      id: crypto.randomUUID(), workspace_id: data.wsId, team_id: data.teamId, name: f.name.trim(),
      identifier: ident || null, macroproject_id: f.macro || null,
      project_type_id: f.type || null, segment_id: f.segment || null, lead_id: f.lead || null,
      ...(startState ? { state_id: startState } : {}),
    };
    const { data: ins, error } = await sb.schema('pm').from('projects').insert(row)
      .select('id,identifier,code,name,description,macroproject_id,project_type_id,segment_id,complexity_level,complexity_note,state_id,priority,lead_id,start_date,target_date,created_at')
      .single();
    setBusy(false);
    if (error) { setErr(friendlyDbError(error.message)); return; }
    await mutate((d) => { d.projects.push(ins as Project); }, async () => ({ error: null }), '');
    onClose();
    onCreated(row.id);
  };
  return (
    <Modal title="Nuevo proyecto" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Nombre"><input className="pm-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Identificador (opcional)"><input className="pm-input mono" value={f.identifier} maxLength={6} placeholder="Se genera solo" onChange={(e) => setF({ ...f, identifier: e.target.value })} /></Field>
          <Field label="Macroproyecto">
            <Select className="pm-sel-block" value={f.macro} onChange={(v) => setF({ ...f, macro: v })} placeholder="—"
              options={[{ value: '', label: '—' }, ...data.macroprojects.map((m) => ({ value: m.id, label: m.name }))]} />
          </Field>
          <Field label="Tipo">
            <Select className="pm-sel-block" value={f.type} onChange={(v) => setF({ ...f, type: v })} placeholder="—"
              options={[{ value: '', label: '—' }, ...types.map((t) => ({ value: t.id, label: t.name }))]} />
          </Field>
          <Field label="Segmento">
            <Select className="pm-sel-block" value={f.segment} onChange={(v) => setF({ ...f, segment: v })} placeholder="—"
              options={[{ value: '', label: '—' }, ...segments.map((t) => ({ value: t.id, label: t.name }))]} />
          </Field>
          <Field label="Líder">
            <Select className="pm-sel-block" value={f.lead} onChange={(v) => setF({ ...f, lead: v })} placeholder="—"
              options={[{ value: '', label: '—' }, ...data.people.map((p) => ({ value: p.id, label: personName(p) }))]} />
          </Field>
        </div>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !f.name.trim()}>{busy ? 'Creando…' : 'Crear proyecto'}</button>
        </div>
      </form>
    </Modal>
  );
}
