'use client';

// Versiones del cronograma: guarda «fotos» (líneas base) y compara dos fuentes
// — una versión guardada, el cronograma vigente o las fechas reales — ítem por
// ítem, con la diferencia en días hábiles y un Gantt superpuesto.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { itemTitle, personName, type Module, type Project, type WorkItem } from '@/lib/pm/data';
import { Empty, Field, FilterChips, Icon, Modal } from '../ui';
import { Select } from '../Select';
import { fmtDate } from '../DateField';
import { CLASS_LABEL, type Lk, type Pm } from './shared';

interface Baseline { id: string; module_id: string | null; number: number; name: string; reason: string | null; created_by: string | null; created_at: string }
type Dates = { s: string | null; e: string | null; dur?: number | null };
type Src = string; // 'current' | 'actual' | baseline id

const DAY = 864e5;
const t = (d: string) => Date.parse(d + 'T00:00:00Z');

export function Versions({ project, modules, items, pmc, L }: { project: Project; modules: Module[]; items: WorkItem[]; pmc: Pm; L: Lk }) {
  const { sb, toast, data } = pmc;
  const [list, setList] = useState<Baseline[] | null>(null);
  const [a, setA] = useState<Src>('');
  const [b, setB] = useState<Src>('current');
  const [stage, setStage] = useState('');
  const [show, setShow] = useState<'changed' | 'all'>('changed');
  const [snap, setSnap] = useState<Record<string, Map<string, Dates>>>({});
  const [ghosts, setGhosts] = useState<Map<string, { name: string; sequence_id: number; module_id: string | null; class: string }>>(new Map());
  const [wd, setWd] = useState<Map<string, number | null>>(new Map());
  const [saving, setSaving] = useState(false);
  const pm = useMemo(() => sb?.schema('pm'), [sb]);

  const loadList = useCallback(async () => {
    if (!pm) return;
    const r = await pm.from('baselines').select('id,module_id,number,name,reason,created_by,created_at').eq('project_id', project.id).order('number', { ascending: false });
    const rows = (r.data || []) as Baseline[];
    setList(rows);
    setA((cur) => cur || rows[0]?.id || 'actual');
  }, [pm, project.id]);
  useEffect(() => { void loadList(); }, [loadList]);

  // Carga los ítems de las versiones elegidas (una vez por versión).
  useEffect(() => {
    if (!pm) return;
    [a, b].filter((s) => s && s !== 'current' && s !== 'actual' && !snap[s]).forEach(async (id) => {
      const out = new Map<string, Dates>();
      for (let from = 0; ; from += 1000) {
        const r = await pm.from('baseline_items').select('work_item_id,start_date,target_date,duration_workdays').eq('baseline_id', id).order('work_item_id').range(from, from + 999);
        (r.data || []).forEach((x) => { if (x.start_date || x.target_date) out.set(x.work_item_id, { s: x.start_date, e: x.target_date, dur: x.duration_workdays }); });
        if (!r.data || r.data.length < 1000) break;
      }
      setSnap((m) => ({ ...m, [id]: out }));
    });
  }, [a, b, pm, snap]);

  const dates = useCallback((src: Src): Map<string, Dates> | null => {
    if (src === 'current') return new Map(items.filter((w) => w.start_date || w.target_date).map((w) => [w.id, { s: w.start_date, e: w.target_date, dur: w.duration_workdays }]));
    if (src === 'actual') return new Map(items.filter((w) => w.actual_start || w.actual_end).map((w) => [w.id, { s: w.actual_start || w.start_date, e: w.actual_end }]));
    return snap[src] || null;
  }, [items, snap]);

  const A = useMemo(() => (a ? dates(a) : null), [a, dates]);
  const B = useMemo(() => dates(b), [b, dates]);

  // Ítems que estaban en una versión pero ya se eliminaron: se buscan aparte para mostrar su nombre.
  useEffect(() => {
    if (!pm || !A || !B) return;
    const known = new Set(items.map((w) => w.id));
    const missing = [...new Set([...A.keys(), ...B.keys()])].filter((id) => !known.has(id) && !ghosts.has(id));
    if (!missing.length) return;
    void (async () => {
      const g = new Map(ghosts);
      for (let i = 0; i < missing.length; i += 150) {
        const r = await pm.from('work_items').select('id,name,sequence_id,module_id,class').in('id', missing.slice(i, i + 150));
        (r.data || []).forEach((x) => g.set(x.id, x));
      }
      missing.forEach((id) => { if (!g.has(id)) g.set(id, { name: '(ítem borrado)', sequence_id: 0, module_id: null, class: 'task' }); });
      setGhosts(g);
    })();
  }, [A, B, items, pm]); // eslint-disable-line react-hooks/exhaustive-deps

  // Orden: etapa → árbol (capítulo › tarea › subtarea) → orden manual.
  const order = useMemo(() => {
    const idx = new Map<string, number>(); let n = 0;
    const kids = new Map<string | null, WorkItem[]>();
    items.forEach((w) => { const k = w.parent_id; kids.set(k, [...(kids.get(k) || []), w]); });
    const walk = (p: string | null, mod: string | null) => (kids.get(p) || []).filter((w) => p !== null || w.module_id === mod)
      .sort((x, y) => x.sort_order - y.sort_order || x.sequence_id - y.sequence_id).forEach((w) => { idx.set(w.id, n++); walk(w.id, mod); });
    [...modules.map((m) => m.id), null].forEach((m) => walk(null, m));
    return idx;
  }, [items, modules]);
  const byId = useMemo(() => new Map(items.map((w) => [w.id, w])), [items]);
  const depth = (w: WorkItem | undefined) => { let d = 0; let p = w?.parent_id ? byId.get(w.parent_id) : undefined; while (p) { d++; p = p.parent_id ? byId.get(p.parent_id) : undefined; } return d; };

  const rows = useMemo(() => {
    if (!A || !B) return [];
    const ids = [...new Set([...A.keys(), ...B.keys()])];
    return ids.map((id) => {
      const w = byId.get(id); const g = ghosts.get(id);
      return {
        id, w, name: w ? itemTitle(w) : g?.name || '…', code: `${project.identifier}-${w?.sequence_id ?? g?.sequence_id ?? '?'}`,
        cls: (w?.class || g?.class || 'task') as string, module_id: w ? w.module_id : g?.module_id ?? null,
        a: A.get(id) || null, b: B.get(id) || null, depth: depth(w), ord: order.get(id) ?? 1e9,
      };
    }).filter((r) => !stage || r.module_id === stage).sort((x, y) => x.ord - y.ord);
  }, [A, B, byId, ghosts, order, stage, project.identifier]); // eslint-disable-line react-hooks/exhaustive-deps

  // Días hábiles: los calcula la base con el calendario de la empresa.
  useEffect(() => {
    if (!sb || !rows.length) return;
    const pairs: { a: string | null; b: string | null }[] = [];
    const keys: string[] = [];
    const add = (k: string, x: string | null | undefined, y: string | null | undefined) => { if (x && y && !wd.has(`${x}|${y}`) && !keys.includes(`${x}|${y}`)) { keys.push(`${x}|${y}`); pairs.push({ a: x, b: y }); } void k; };
    rows.forEach((r) => { add('e', r.a?.e, r.b?.e); add('s', r.a?.s, r.b?.s); add('da', r.a?.s, r.a?.e); add('db', r.b?.s, r.b?.e); });
    const ends = (m: Map<string, Dates> | null) => [...(m?.values() || [])].map((x) => x.e).filter(Boolean).sort().pop();
    add('p', ends(A), ends(B));
    if (!pairs.length) return;
    void sb.schema('pm').rpc('workdays_many', { p_pairs: pairs }).then(({ data: res }) => {
      const m = new Map(wd); (res as (number | null)[] || []).forEach((v, i) => m.set(keys[i], v)); setWd(m);
    });
  }, [rows, sb]); // eslint-disable-line react-hooks/exhaustive-deps
  const W = (x?: string | null, y?: string | null) => (x && y ? (x === y ? 0 : wd.get(`${x}|${y}`) ?? null) : null);

  if (!data || !pm) return null;
  const srcLabel = (s: Src) => s === 'current' ? 'Vigente (hoy)' : s === 'actual' ? 'Real (entregas)' : (() => { const v = list?.find((x) => x.id === s); return v ? `V${v.number} · ${v.name}` : '…'; })();
  const options = [
    { value: 'current', label: 'Vigente (hoy)', hint: 'fechas actuales', group: 'Cronograma' },
    { value: 'actual', label: 'Real (entregas)', hint: 'inicio y fin reales', group: 'Cronograma' },
    ...(list || []).map((v) => ({ value: v.id, label: `V${v.number} · ${v.name}`, hint: fmtDate(v.created_at.slice(0, 10), false), group: 'Versiones guardadas' })),
  ];

  const leaf = rows.filter((r) => r.cls !== 'epic');
  const st = leaf.map((r) => {
    if (!r.a) return 'added'; if (!r.b) return 'removed';
    const de = W(r.a.e, r.b.e); const ds = W(r.a.s, r.b.s);
    if ((de ?? 0) > 0) return 'later'; if ((de ?? 0) < 0) return 'earlier';
    if ((ds ?? 0) !== 0) return 'moved'; return 'same';
  });
  const count = (k: string) => st.filter((x) => x === k).length;
  const endA = [...(A?.values() || [])].map((x) => x.e).filter(Boolean).sort().pop() || null;
  const endB = [...(B?.values() || [])].map((x) => x.e).filter(Boolean).sort().pop() || null;
  const dEnd = W(endA, endB);
  const worst = leaf.map((r) => ({ r, d: W(r.a?.e, r.b?.e) ?? 0 })).sort((x, y) => y.d - x.d)[0];
  const changed = (r: (typeof rows)[number]) => !r.a || !r.b || (W(r.a.e, r.b.e) ?? 0) !== 0 || (W(r.a.s, r.b.s) ?? 0) !== 0 || r.a.e !== r.b.e || r.a.s !== r.b.s;
  const visible = show === 'all' ? rows : rows.filter((r) => changed(r) || (r.cls === 'epic' && rows.some((x) => x.w?.parent_id === r.id && changed(x))));

  // Escala del Gantt superpuesto
  const all = rows.flatMap((r) => [r.a?.s, r.a?.e, r.b?.s, r.b?.e]).filter((x): x is string => !!x).sort();
  const t0 = all.length ? t(all[0]) : 0; const t1 = all.length ? t(all[all.length - 1]) + DAY : 1;
  const pct = (d: string) => ((t(d) - t0) / (t1 - t0)) * 100;
  const today = new Date().toISOString().slice(0, 10);

  const csv = () => {
    const head = ['Código', 'Ítem', 'Tipo', 'Etapa', `Inicio ${srcLabel(a)}`, `Fin ${srcLabel(a)}`, `Inicio ${srcLabel(b)}`, `Fin ${srcLabel(b)}`, 'Δ inicio (d háb.)', 'Δ fin (d háb.)'];
    const lines = visible.map((r) => [r.code, r.name, CLASS_LABEL[r.cls] || r.cls, (() => { const m = modules.find((x) => x.id === r.module_id); return m ? L.moduleName(m) : ''; })(), r.a?.s || '', r.a?.e || '', r.b?.s || '', r.b?.e || '', W(r.a?.s, r.b?.s) ?? '', W(r.a?.e, r.b?.e) ?? '']);
    const text = [head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    const el = document.createElement('a'); el.href = url; el.download = `${project.identifier}-comparacion.csv`; el.click(); URL.revokeObjectURL(url);
  };

  const Delta = ({ d }: { d: number | null }) => d == null ? <span style={{ color: 'var(--ink-3)' }}>—</span>
    : <b className="mono" style={{ color: d > 0 ? 'var(--red)' : d < 0 ? 'var(--green)' : 'var(--ink-3)', fontWeight: d ? 600 : 400 }}>{d > 0 ? '+' : ''}{d}</b>;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="pm-vbar">
        <Select label="Comparar" value={a} onChange={setA} options={options} menuWidth={340} style={{ minWidth: 220 }} />
        <span aria-hidden="true" style={{ color: 'var(--ink-3)' }}>→</span>
        <Select label="Contra" value={b} onChange={setB} options={options} menuWidth={340} style={{ minWidth: 220 }} />
        <button type="button" className="pm-icon-btn" title="Intercambiar" aria-label="Intercambiar versiones" onClick={() => { setA(b); setB(a); }}><Icon d="M4 6h8l-2.5-2.5M12 10H4l2.5 2.5" /></button>
        <Select label="Etapa" value={stage} onChange={setStage} options={[{ value: '', label: 'Todas' }, ...modules.map((m) => ({ value: m.id, label: L.moduleName(m) }))]} style={{ minWidth: 160 }} />
        <FilterChips<'changed' | 'all'> label="Mostrar" value={show} onChange={setShow} options={[{ key: 'changed', label: 'Solo cambios' }, { key: 'all', label: 'Todo' }]} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={csv} disabled={!rows.length}>Descargar CSV</button>
          <button type="button" className="pm-btn primary" onClick={() => setSaving(true)}>Guardar versión</button>
        </div>
      </div>

      {list && !list.length && a !== 'actual' && <Empty title="Todavía no hay versiones guardadas">Guarda una versión antes de cambiar el cronograma para poder comparar después. Mientras tanto puedes comparar Vigente contra Real.</Empty>}
      {(!A || !B) && a && <div style={{ padding: 20, color: 'var(--ink-3)' }}>Cargando versión…</div>}

      {A && B && (
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <div className="pm-kpis">
            <Kpi label="Fin del proyecto" value={endB ? fmtDate(endB) : '—'} sub={endA ? <>antes {fmtDate(endA)} · <Delta d={dEnd} /> d háb.</> : 'sin fecha en la versión base'} />
            <Kpi label="Se atrasaron" value={count('later')} tone={count('later') ? 'bad' : undefined} sub={worst && worst.d > 0 ? <>máx. +{worst.d} d · {worst.r.code}</> : 'ninguno'} />
            <Kpi label="Se adelantaron" value={count('earlier')} tone={count('earlier') ? 'good' : undefined} sub="terminan antes" />
            <Kpi label="Sin cambio de fin" value={count('same') + count('moved')} sub={count('moved') ? `${count('moved')} cambiaron solo el inicio` : 'mismas fechas'} />
            <Kpi label="Nuevos / quitados" value={`${count('added')} / ${count('removed')}`} sub="ítems que no están en ambas" />
          </div>
          <table className="pm-vtable">
            <thead>
              <tr>
                <th style={{ width: 300 }}>Ítem</th>
                <th style={{ width: 150 }}>{srcLabel(a)}</th>
                <th style={{ width: 150 }}>{srcLabel(b)}</th>
                <th style={{ width: 70, textAlign: 'right' }} title="Diferencia de la fecha de inicio en días hábiles">Δ inicio</th>
                <th style={{ width: 70, textAlign: 'right' }} title="Diferencia de la fecha de fin en días hábiles">Δ fin</th>
                <th style={{ width: 80, textAlign: 'right' }} title="Duración en días hábiles: base → comparada">Duración</th>
                <th style={{ minWidth: 320 }}>
                  <span className="pm-vlegend"><i className="a" />{a === 'current' ? 'Vigente' : a === 'actual' ? 'Real' : 'Base'}<i className="b" />Comparada</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const ds = W(r.a?.s, r.b?.s); const de = W(r.a?.e, r.b?.e);
                const da = r.a?.dur ?? (W(r.a?.s, r.a?.e) != null ? W(r.a?.s, r.a?.e)! + 1 : null);
                const db = r.b?.dur ?? (W(r.b?.s, r.b?.e) != null ? W(r.b?.s, r.b?.e)! + 1 : null);
                const tone = !r.a ? 'new' : !r.b ? 'gone' : (de ?? 0) > 0 ? 'late' : (de ?? 0) < 0 ? 'early' : 'same';
                const bar = (x: Dates | null, cls: string) => x?.s || x?.e ? (
                  <span className={`pm-vb ${cls}`} style={{ left: `${pct(x.s || x.e!)}%`, width: `max(3px, ${pct(x.e || x.s!) - pct(x.s || x.e!) + (DAY / (t1 - t0)) * 100}%)` }} />
                ) : null;
                return (
                  <tr key={r.id} className={r.cls === 'epic' ? 'is-epic' : ''}>
                    <td>
                      <span style={{ paddingLeft: r.depth * 14, display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--ink-3)', flex: 'none' }}>{r.code}</span>
                        {r.w ? <a href={`/proyectos/${project.id}?item=${r.id}`} className="truncate" style={{ textDecoration: r.b ? undefined : 'line-through' }}>{r.name}</a>
                          : <span className="truncate" style={{ color: 'var(--ink-3)', textDecoration: 'line-through' }}>{r.name}</span>}
                        {tone === 'new' && <span className="pm-vtag new">nuevo</span>}
                        {tone === 'gone' && <span className="pm-vtag gone">quitado</span>}
                      </span>
                    </td>
                    <td className="mono dim">{r.a ? <>{fmtDate(r.a.s, false) || '—'} → {fmtDate(r.a.e, false) || '—'}</> : '—'}</td>
                    <td className="mono">{r.b ? <>{fmtDate(r.b.s, false) || '—'} → {fmtDate(r.b.e, false) || '—'}</> : '—'}</td>
                    <td style={{ textAlign: 'right' }}><Delta d={ds} /></td>
                    <td style={{ textAlign: 'right' }}><Delta d={de} /></td>
                    <td className="mono" style={{ textAlign: 'right', color: da !== db ? 'var(--ink)' : 'var(--ink-3)' }}>{da ?? '—'}{da !== db ? ` → ${db ?? '—'}` : ''}</td>
                    <td>
                      <div className="pm-vtrack">
                        {today >= (all[0] || '') && today <= (all[all.length - 1] || '') && <span className="pm-vtoday" style={{ left: `${pct(today)}%` }} />}
                        {bar(r.a, 'a')}
                        {bar(r.b, `b ${tone}`)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visible.length && <Empty title="No hay diferencias">Las dos fuentes tienen las mismas fechas{stage ? ' en esta etapa' : ''}.</Empty>}
          <VersionList list={list || []} modules={modules} L={L} people={(id) => personName(L.person.get(id || ''))} />
        </div>
      )}
      {saving && <SaveVersion project={project} modules={modules} L={L} pmc={pmc} onClose={() => setSaving(false)} onSaved={(id) => { void loadList().then(() => { setA(id); setB('current'); }); toast('Versión guardada'); }} />}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="pm-kpi-card">
      <span className="l">{label}</span>
      <b style={{ color: tone === 'bad' ? 'var(--red)' : tone === 'good' ? 'var(--green)' : undefined }}>{value}</b>
      {sub && <span className="s">{sub}</span>}
    </div>
  );
}

function VersionList({ list, modules, L, people }: { list: Baseline[]; modules: Module[]; L: Lk; people: (id: string | null) => string }) {
  if (!list.length) return null;
  return (
    <section style={{ padding: '20px 20px 32px' }}>
      <h2 style={{ fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>Versiones guardadas</h2>
      <div className="pm-list" style={{ maxWidth: 900 }}>
        {list.map((v) => {
          const m = modules.find((x) => x.id === v.module_id);
          return (
            <div key={v.id} className="pm-list-row" style={{ alignItems: 'baseline' }}>
              <b className="mono" style={{ width: 34 }}>V{v.number}</b>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span>{v.name}</span>
                {v.reason && <span style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)' }}>{v.reason}</span>}
              </span>
              <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{m ? L.moduleName(m) : 'Todo el proyecto'}</span>
              <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{fmtDate(v.created_at.slice(0, 10))}{v.created_by ? ` · ${people(v.created_by)}` : ''}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SaveVersion({ project, modules, L, pmc, onClose, onSaved }: { project: Project; modules: Module[]; L: Lk; pmc: Pm; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!name.trim()) return;
    setBusy(true);
    const r = await pmc.rpc('create_baseline', { p_project: project.id, p_module: scope || null, p_name: name.trim(), p_reason: reason.trim() || null }, 'No se pudo guardar la versión');
    setBusy(false);
    if (r.ok) { onSaved(r.data as string); onClose(); }
  };
  return (
    <Modal title="Guardar versión del cronograma" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 440 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)' }}>Guarda una foto de las fechas de inicio y fin actuales. Después podrás compararla con el cronograma vigente o con otra versión. Las fotos no cambian aunque edites el cronograma.</p>
        <Field label="Nombre"><input className="pm-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Ajuste por cambio de alcance" required autoFocus /></Field>
        <Field label="Qué incluye">
          <Select className="pm-sel-block" value={scope} onChange={setScope} options={[{ value: '', label: 'Todo el proyecto' }, ...modules.map((m) => ({ value: m.id, label: `Solo ${L.moduleName(m)}` }))]} />
        </Field>
        <Field label="Motivo (opcional)"><textarea className="pm-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Qué cambió y por qué" /></Field>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : 'Guardar versión'}</button>
        </div>
      </form>
    </Modal>
  );
}
