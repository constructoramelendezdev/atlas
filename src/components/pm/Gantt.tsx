'use client';

// Cronograma general de todos los proyectos, con reglas de visualización al
// estilo Notion: nivel (proyectos / etapas / ítems), filtros, agrupar por,
// color por y escala. Las vistas se guardan en pm.views (privadas o del equipo).

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DONE, fmtDate, todayIso, usePm, type PmData } from '@/lib/pm/data';
import {
  CAT, FIELDS, OPS, OTHER, STACK_COLORS, applyFilters, buildRows, naturalOrder, ruleReady, ruleText,
  type FieldDef, type Row, type Rule, type SourceKey,
} from '@/lib/pm/query';
import { Field, Icon, Modal } from '@/components/pm/ui';
import { Select } from './Select';
import { DateField } from './DateField';
import { migrateViewDisplay, VIEW_DISPLAY_VERSION } from '@/lib/pm/migrations';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Level = 'projects' | 'stages' | 'items';
type Scale = 'week' | 'month' | 'quarter';
interface GView { level: Level; group: string; color: string; scale: Scale; rules: Rule[]; logic: 'all' | 'any'; hideDone: boolean }
interface SavedView { id: string; name: string; access: 'private' | 'workspace'; owner_id: string | null; filters: any; display: any }

const DEFAULT: GView = { level: 'stages', group: 'project', color: 'stage', scale: 'month', rules: [], logic: 'all', hideDone: true };
const PX: Record<Scale, number> = { week: 7, month: 2.4, quarter: 0.9 };
const LEVELS: { key: Level; label: string }[] = [{ key: 'projects', label: 'Proyectos' }, { key: 'stages', label: 'Etapas' }, { key: 'items', label: 'Ítems' }];

const STAGE_FIELDS: FieldDef[] = [
  { key: 'project', label: 'Proyecto', type: 'text' }, { key: 'stage', label: 'Etapa', type: 'text' },
  { key: 'state', label: 'Estado', type: 'text' }, { key: 'stategroup', label: 'Grupo de estado', type: 'text' },
  { key: 'lead', label: 'Líder de etapa', type: 'text' }, { key: 'macro', label: 'Macroproyecto', type: 'text' },
  { key: 'segment', label: 'Segmento', type: 'text' }, { key: 'vencido', label: 'Vencida', type: 'text' },
  { key: 'start', label: 'Inicio', type: 'date' }, { key: 'target', label: 'Fin', type: 'date' },
];
const fieldsOf = (l: Level): FieldDef[] => (l === 'stages' ? STAGE_FIELDS : FIELDS[l === 'items' ? 'items' : 'projects']);
const srcOf = (l: Level): SourceKey => (l === 'items' ? 'items' : 'projects');

function stageRows(d: PmData, projectId?: string): Row[] {
  const today = todayIso();
  const state = new Map(d.states.map((s) => [s.id, s]));
  const proj = new Map(d.projects.map((p) => [p.id, p]));
  const mt = new Map(d.moduleTypes.map((m) => [m.id, m.name]));
  const person = new Map(d.people.map((p) => [p.id, p.display_name || p.full_name]));
  const lk = new Map(d.lookups.map((l) => [l.id, l.name]));
  const macro = new Map(d.macroprojects.map((m) => [m.id, m.name]));
  const G: Record<string, string> = { backlog: 'Pendiente', triage: 'Pendiente', unstarted: 'Pendiente', started: 'En curso', paused: 'En pausa', completed: 'Terminado', cancelled: 'Cancelado' };
  return d.modules.filter((m) => proj.has(m.project_id) && (!projectId || m.project_id === projectId)).map((m) => {
    const p = proj.get(m.project_id)!;
    const its = d.items.filter((w) => w.module_id === m.id);
    const ds = its.flatMap((w) => [w.start_date, w.target_date]).filter((x): x is string => !!x).sort();
    const g = state.get(m.state_id)?.group || 'unstarted';
    const start = m.start_date || ds[0] || null; const target = m.target_date || ds[ds.length - 1] || null;
    const name = mt.get(m.module_type_id) || 'Etapa';
    return {
      _id: m.id, _project: p.id, _href: `/proyectos/${p.id}?etapa=${m.id}`,
      title: `${p.name} · ${m.name || (m.iteration > 1 ? `${name} (${m.iteration})` : name)}`,
      project: p.name, stage: name, state: state.get(m.state_id)?.name ?? null, stategroup: G[g],
      lead: m.lead_id ? person.get(m.lead_id) ?? null : null,
      macro: p.macroproject_id ? macro.get(p.macroproject_id) ?? null : null,
      segment: p.segment_id ? lk.get(p.segment_id) ?? null : null,
      vencido: !DONE.includes(g) && target && target < today ? 'Sí' : 'No',
      start, target, _done: DONE.includes(g),
    };
  });
}

const TREE = '__tree';
/** `embedded`: dentro de otra pantalla (Calendario), sin título propio. Comparte las vistas guardadas del cronograma general. */
export default function GanttView({ projectId, embedded = false }: { projectId?: string; embedded?: boolean }) {
  const { data, sb, toast } = usePm();
  const KIND = projectId ? 'gantt_project' : 'gantt';
  const DEF: GView = projectId ? { ...DEFAULT, level: 'items', group: TREE, color: 'stategroup', hideDone: false } : DEFAULT;
  const levels = projectId ? LEVELS.filter((l) => l.key !== 'projects') : LEVELS;
  const [v, setV] = useState<GView>(DEF);
  const [views, setViews] = useState<SavedView[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [closedRows, setClosedRows] = useState<Set<string>>(new Set());
  const [tip, setTip] = useState<{ x: number; y: number; r: Row } | null>(null);

  const loadViews = useCallback(async () => {
    if (!sb || !data) return;
    const { data: rows } = await sb.schema('pm').from('views').select('id,name,access,owner_id,filters,display').eq('workspace_id', data.wsId).is('project_id', null).order('sort_order');
    setViews(((rows || []) as SavedView[]).map((x) => ({ ...x, display: migrateViewDisplay(x.display) })).filter((x) => x.display?.kind === KIND));
  }, [sb, data?.wsId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadViews(); }, [loadViews]);
  const [scrolled, setScrolled] = useState('');

  const fields = fieldsOf(v.level);
  const textFields = fields.filter((f) => f.type === 'text' && !['title', 'key'].includes(f.key));

  const rows = useMemo(() => {
    if (!data) return [] as Row[];
    let rs: Row[] = v.level === 'stages' ? stageRows(data, projectId) : buildRows(data, srcOf(v.level), projectId);
    if (v.level === 'projects') {
      // fechas del proyecto o, si faltan, las de sus etapas
      rs = rs.map((r) => {
        if (r.start && r.target) return { ...r, title: r.project };
        const ms = data.modules.filter((m) => m.project_id === r._id).flatMap((m) => [m.start_date, m.target_date]).filter((x): x is string => !!x).sort();
        return { ...r, title: r.project, start: r.start || ms[0] || null, target: r.target || ms[ms.length - 1] || null };
      });
    }
    if (v.level === 'items') rs = rs.filter((r) => v.group === TREE || r.class !== 'Capítulo').map((r) => ({ ...r, title: projectId ? r.title : `${r.key} · ${r.title}`, _done: r.open === 'No' && r.class !== 'Capítulo' }));
    if (v.level === 'projects') rs = rs.map((r) => ({ ...r, _done: r.stategroup === 'Terminado' || r.stategroup === 'Cancelado' }));
    if (v.hideDone) rs = rs.filter((r) => !r._done);
    const src = v.level === 'stages' ? null : srcOf(v.level);
    if (v.rules.length) {
      rs = src ? applyFilters(src, rs, v.rules, v.logic) : rs.filter((r) => {
        const test = (q: Rule) => !ruleReady(STAGE_FIELDS.find((f) => f.key === q.k)?.type, q) || stageTest(r, q);
        return v.logic === 'any' ? v.rules.some(test) : v.rules.every(test);
      });
    }
    return rs;
  }, [data, v, projectId]);

  if (!data) return null;
  const dated = rows.filter((r) => r.start || r.target);
  const undated = rows.length - dated.length;

  // grupos
  const tree = v.group === TREE && v.level === 'items';
  const depthOf = new Map<string, number>();
  const hasKids = new Set<string>();
  const nat = v.group && !tree ? naturalOrder(data, v.group) : null;
  const groups = new Map<string, Row[]>();
  if (tree) {
    // etapa › capítulo › tarea › subtarea, en el orden de la lista de ítems
    const byParent = new Map<string | null, string[]>();
    const its = new Map(data.items.map((w) => [w.id, w]));
    const keep = new Set(rows.map((r) => r._id));
    data.items.filter((w) => keep.has(w.id)).sort((a, b) => a.sort_order - b.sort_order || a.sequence_id - b.sequence_id)
      .forEach((w) => { const p = w.parent_id && keep.has(w.parent_id) ? w.parent_id : null; byParent.set(p, [...(byParent.get(p) || []), w.id]); });
    const rowOf = new Map(rows.map((r) => [r._id, r]));
    const order = new Map(data.modules.map((m) => [m.id, m]));
    const mOrder = (id: string | null | undefined) => { const m = id ? order.get(id) : undefined; const mt = m ? data.moduleTypes.find((t) => t.id === m.module_type_id) : undefined; return (mt ? Number(mt.sort_order) * 100 : 9999) + (m?.iteration ?? 0); };
    const roots = (byParent.get(null) || []).slice().sort((a, b) => mOrder(its.get(a)?.module_id) - mOrder(its.get(b)?.module_id));
    const walk = (id: string, depth: number) => {
      const r = rowOf.get(id)!; depthOf.set(id, depth);
      const kids = byParent.get(id) || [];
      if (kids.length) hasKids.add(id);
      const g = String(r.module ?? 'Sin etapa');
      if (r.start || r.target || kids.length) groups.set(g, [...(groups.get(g) || []), r]);
      if (!closedRows.has(id)) kids.forEach((k) => walk(k, depth + 1));
    };
    roots.forEach((id) => walk(id, 0));
  } else dated.forEach((r) => {
    const keys = v.group ? ([] as any[]).concat(r[v.group] ?? 'Sin valor') : ['Todos'];
    (keys.length ? keys : ['Sin valor']).forEach((k: any) => { const key = String(k ?? 'Sin valor'); groups.set(key, [...(groups.get(key) || []), r]); });
  });
  const gList = tree ? [...groups] : [...groups].sort((a, b) => (a[0] === 'Sin valor' ? 1 : b[0] === 'Sin valor' ? -1 : nat ? nat(a[0]) - nat(b[0]) : a[0].localeCompare(b[0], 'es', { numeric: true })));
  if (!tree) gList.forEach(([, rs]) => rs.sort((a, b) => String(a.start || a.target).localeCompare(String(b.start || b.target))));

  // colores
  const colorVals = [...new Set(dated.flatMap((r) => ([] as any[]).concat(r[v.color] ?? 'Sin valor')).map(String))];
  const natC = naturalOrder(data, v.color);
  colorVals.sort((a, b) => (natC ? natC(a) - natC(b) : a.localeCompare(b, 'es')));
  const colorOf = (r: Row) => {
    const val = String(([] as any[]).concat(r[v.color] ?? 'Sin valor')[0]);
    const sem = STACK_COLORS[v.color]?.[val];
    if (sem) return sem;
    const i = colorVals.indexOf(val);
    return val === 'Sin valor' || i >= CAT.length ? OTHER : CAT[i];
  };

  // escala
  const today = todayIso();
  const all = dated.flatMap((r) => [r.start, r.target]).filter(Boolean).sort() as string[];
  const minD = new Date(((all[0] && all[0] < today ? all[0] : today)).slice(0, 7) + '-01T12:00:00Z');
  const maxS = all[all.length - 1] && all[all.length - 1] > today ? all[all.length - 1] : today;
  const maxD = new Date(maxS.slice(0, 7) + '-01T12:00:00Z'); maxD.setUTCMonth(maxD.getUTCMonth() + 1);
  const days = Math.round((maxD.getTime() - minD.getTime()) / 864e5);
  const px = PX[v.scale];
  const W = Math.max(600, days * px);
  const xOf = (iso: string) => ((new Date(iso + 'T12:00:00Z').getTime() - minD.getTime()) / 864e5) * px;
  const ticks: { x: number; label: string; major: boolean }[] = [];
  for (const d = new Date(minD); d < maxD; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const s = d.toISOString().slice(0, 10);
    const m = d.getUTCMonth();
    if (v.scale === 'quarter' && m % 3 !== 0) continue;
    ticks.push({ x: xOf(s), label: v.scale === 'quarter' ? `T${m / 3 + 1} ${d.getUTCFullYear()}` : fmtDate(s, m === 0 || ticks.length === 0).replace(/^1 /, ''), major: m === 0 });
  }
  const weekTicks: number[] = [];
  if (v.scale === 'week') for (const d = new Date(minD); d < maxD; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() === 1) weekTicks.push(xOf(d.toISOString().slice(0, 10)));

  const set = (p: Partial<GView>) => { setV((x) => ({ ...x, ...p })); };
  const scrollKey = `${v.level}-${v.scale}-${minD.toISOString()}`;
  if (typeof window !== 'undefined' && scrolled !== scrollKey && dated.length) {
    setTimeout(() => { const el = document.getElementById('g-scroll'); if (el) el.scrollLeft = Math.max(0, xOf(today) - 260); setScrolled(scrollKey); }, 0);
  }
  const applyView = (sv: SavedView | null) => {
    setActive(sv?.id ?? null);
    setV(sv ? { ...DEF, ...sv.display, rules: sv.filters?.rules || [], logic: sv.filters?.logic || 'all' } : DEF);
  };
  const updateView = async () => {
    if (!sb || !active) return;
    const { rules, logic, ...display } = v;
    const { error } = await sb.schema('pm').from('views').update({ filters: { rules, logic }, display: { kind: KIND, ...display, v: VIEW_DISPLAY_VERSION } }).eq('id', active);
    if (error) toast(`No se pudo guardar la vista: ${error.message}`); else { toast('Vista actualizada'); void loadViews(); }
  };
  const deleteView = async () => {
    if (!sb || !active) return;
    const sv = views.find((x) => x.id === active);
    const { error } = await sb.schema('pm').from('views').delete().eq('id', active);
    if (error) { toast(`No se pudo eliminar: ${error.message}`); return; }
    applyView(null); void loadViews();
    if (sv) toast(`Vista «${sv.name}» eliminada`, () => void sb.schema('pm').from('views').insert({ ...sv, workspace_id: data.wsId }).then(() => loadViews()));
  };
  const cur = views.find((x) => x.id === active);
  const dirty = !!cur && JSON.stringify({ ...DEF, ...cur.display, kind: undefined, rules: cur.filters?.rules || [], logic: cur.filters?.logic || 'all' }) !== JSON.stringify({ ...v, kind: undefined });
  const canEditView = !!cur && (cur.owner_id === data.me?.id || data.members.get(data.me?.id || '')?.role === 'admin');

  return (
    <>
      <header className={projectId || embedded ? 'pm-board-sub' : 'pm-header pm-board-head'}>
        {!projectId && !embedded && <h1 style={{ flex: 'none' }}>Cronograma general</h1>}
        {(projectId || embedded) && <span style={{ fontSize: 12, color: 'var(--ink-3)', flex: 'none' }}>Vistas:</span>}
        <nav className="pm-tabs" aria-label="Vistas guardadas">
          <button type="button" className="pm-tab" aria-current={!active ? 'page' : undefined} onClick={() => applyView(null)}>Predeterminada</button>
          {views.map((x) => (
            <button key={x.id} type="button" className="pm-tab" aria-current={active === x.id ? 'page' : undefined} onClick={() => applyView(x)}>
              {x.name}{x.access === 'private' && <span className="pm-tab-note">privada</span>}
            </button>
          ))}
        </nav>
        <div className="pm-board-tools">
          {cur && canEditView && dirty && <button type="button" className="pm-btn" onClick={() => void updateView()}>Guardar cambios en «{cur.name}»</button>}
          {cur && canEditView && <button type="button" className="pm-btn" onClick={() => void deleteView()}>Eliminar vista</button>}
          <button type="button" className="pm-btn primary" onClick={() => setSaving(true)}>Guardar como vista</button>
        </div>
      </header>

      <div className="pm-gtools">
        <Select<Level> label="Nivel" value={v.level} options={levels.map((l) => ({ value: l.key as Level, label: l.label }))} onChange={(level) => { const fs = fieldsOf(level); set({ level, rules: [], group: fs.some((f) => f.key === v.group) || (level === 'items' && v.group === TREE) ? v.group : projectId ? 'stage' : 'project', color: fs.some((f) => f.key === v.color) ? v.color : 'stategroup' }); }} />
        <Select label="Agrupar por" value={v.group} onChange={(g) => set({ group: g })} menuWidth={260}
          options={[{ value: '', label: 'Sin agrupar' }, ...(v.level === 'items' ? [{ value: TREE, label: 'Jerarquía (etapa › capítulo › tarea)' }] : []), ...textFields.map((f) => ({ value: f.key, label: f.label }))]} />
        <Select label="Color por" value={v.color} onChange={(c) => set({ color: c })} options={textFields.map((f) => ({ value: f.key, label: f.label }))} />
        <Select<Scale> label="Escala" value={v.scale} onChange={(sc) => set({ scale: sc })}
          options={[{ value: 'week', label: 'Semanas' }, { value: 'month', label: 'Meses' }, { value: 'quarter', label: 'Trimestres' }]} />
        <label className="pm-check" style={{ alignSelf: 'center' }}><input type="checkbox" checked={v.hideDone} onChange={(e) => set({ hideDone: e.target.checked })} />Ocultar terminados</label>
        {tree && (
          <>
            <button type="button" className="pm-btn" style={{ alignSelf: 'end' }} onClick={() => setClosedRows(new Set())}>Expandir todo</button>
            <button type="button" className="pm-btn" style={{ alignSelf: 'end' }} onClick={() => setClosedRows(new Set(data.items.filter((w) => data.items.some((k) => k.parent_id === w.id)).map((w) => w.id)))}>Contraer todo</button>
          </>
        )}
        <button type="button" className="pm-btn" style={{ alignSelf: 'end' }} onClick={() => { const el = document.getElementById('g-scroll'); if (el) el.scrollLeft = Math.max(0, xOf(today) - 200); }}>Hoy</button>
      </div>
      <RuleBar level={v.level} rules={v.rules} logic={v.logic} rows={v.level === 'stages' ? stageRows(data, projectId) : buildRows(data, srcOf(v.level), projectId)}
        onChange={(rules, logic) => set({ rules, logic })} />

      <div className="pm-page" id="g-scroll" style={{ background: 'var(--surface)' }}>
        {!dated.length ? (
          <div className="pm-wempty" style={{ padding: 40 }}>No hay {LEVELS.find((l) => l.key === v.level)?.label.toLowerCase()} con fechas que cumplan estas reglas.</div>
        ) : (
          <div style={{ width: 300 + W, position: 'relative' }}>
            <div className="pm-g-head" style={{ width: 300 + W }}>
              <div className="pm-g-label" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{dated.length} {LEVELS.find((l) => l.key === v.level)?.label.toLowerCase()}{undated ? ` · ${undated} sin fechas` : ''}</div>
              <div style={{ position: 'relative', width: W, height: 32 }}>
                {ticks.map((t) => <span key={t.x} className={`pm-g-tick ${t.major ? 'major' : ''}`} style={{ left: t.x }}>{t.label}</span>)}
              </div>
            </div>
            <div className="pm-g-grid" style={{ left: 300, width: W }} aria-hidden="true">
              {weekTicks.map((x) => <span key={x} className="wk" style={{ left: x }} />)}
              {ticks.map((t) => <span key={t.x} className={t.major ? 'major' : ''} style={{ left: t.x }} />)}
              <span className="today" style={{ left: xOf(today) }} />
            </div>
            {gList.map(([g, rs]) => {
              const isClosed = closed.has(g);
              return (
                <div key={g}>
                  {v.group && (
                    <div className="pm-g-group" style={{ width: 300 + W }}><span className="in">
                      <button type="button" className={`pm-twisty ${isClosed ? '' : 'is-open'}`} aria-expanded={!isClosed} aria-label={`${isClosed ? 'Desplegar' : 'Plegar'} ${g}`}
                        onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n; })}>
                        <Icon d="M6 4l4 4-4 4" size={12} sw={1.8} />
                      </button>
                      <b className="truncate">{g}</b><span style={{ color: 'var(--ink-3)', fontSize: 12 }}>{rs.length}</span>
                    </span></div>
                  )}
                  {!isClosed && rs.map((r) => {
                    const s = r.start || r.target; const e = r.target || r.start;
                    const x0 = s ? xOf(s) : 0; const x1 = e ? xOf(e) + px : 0;
                    const milestone = !!s && s === e && v.level === 'items' && r.class !== 'Capítulo';
                    return (
                      <div key={`${g}-${r._id}`} className="pm-g-row" style={{ width: 300 + W }}>
                        <div className="pm-g-label" style={{ paddingLeft: 16 + (depthOf.get(r._id) || 0) * 14 }}>
                          {tree && (hasKids.has(r._id) ? (
                            <button type="button" className={`pm-twisty ${closedRows.has(r._id) ? '' : 'is-open'}`} aria-expanded={!closedRows.has(r._id)} aria-label={`${closedRows.has(r._id) ? 'Desplegar' : 'Plegar'} ${r.title}`}
                              onClick={() => setClosedRows((x) => { const n = new Set(x); if (n.has(r._id)) n.delete(r._id); else n.add(r._id); return n; })} style={{ marginRight: 4 }}>
                              <Icon d="M6 4l4 4-4 4" size={11} sw={1.8} />
                            </button>
                          ) : <span style={{ width: 20, flex: 'none' }} />)}
                          <Link href={r._href || '#'} className="truncate" title={r.title} style={{ fontWeight: r.class === 'Capítulo' || hasKids.has(r._id) ? 600 : undefined }}>{r.title}</Link>
                        </div>
                        <div style={{ position: 'relative', width: W, height: 30 }}>
                          {!s ? null : milestone ? (
                            <Link href={r._href || '#'} className="pm-g-ms" style={{ left: x0 - 6, background: colorOf(r) }} aria-label={`${r.title}, ${fmtDate(s)}`}
                              onMouseMove={(ev) => setTip({ x: ev.clientX, y: ev.clientY, r })} onMouseLeave={() => setTip(null)} />
                          ) : (
                            <Link href={r._href || '#'} className="pm-g-bar" style={{ left: x0, width: Math.max(4, x1 - x0), background: r.class === 'Capítulo' ? 'var(--ink)' : colorOf(r), ...(r.class === 'Capítulo' ? { height: 8, top: 11 } : {}), ...(r.critical === 'Sí' ? { boxShadow: '0 0 0 2px var(--red)' } : {}) }} aria-label={`${r.title}, ${fmtDate(s)} a ${fmtDate(e)}`}
                              onMouseMove={(ev) => setTip({ x: ev.clientX, y: ev.clientY, r })} onMouseLeave={() => setTip(null)}>
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="pm-g-legend">
        <span style={{ color: 'var(--ink-3)' }}>{fieldsOf(v.level).find((f) => f.key === v.color)?.label}:</span>
        {colorVals.slice(0, 9).map((c) => {
          const sem = STACK_COLORS[v.color]?.[c]; const i = colorVals.indexOf(c);
          return <span key={c}><i style={{ background: sem || (c === 'Sin valor' || i >= CAT.length ? OTHER : CAT[i]) }} />{c}</span>;
        })}
        {colorVals.length > CAT.length && <span><i style={{ background: OTHER }} />Otros</span>}
        {rows.some((r) => r.critical === 'Sí') && <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 16, height: 10, borderRadius: 3, background: 'transparent', boxShadow: '0 0 0 2px var(--red)' }} />Ruta crítica</span>}
        <span style={{ marginLeft: rows.some((r) => r.critical === 'Sí') ? 0 : 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 2, height: 12, background: 'var(--accent)', borderRadius: 0 }} />Hoy</span>
      </div>
      {tip && (
        <div className="pm-tip" style={{ left: Math.min(tip.x + 12, window.innerWidth - 260), top: tip.y + 14 }}>
          <b>{tip.r.title}</b>
          <div>{fmtDate(tip.r.start, true)} → {fmtDate(tip.r.target, true)}</div>
          {tip.r.state && <div>{tip.r.state}</div>}
          {tip.r.owner && <div>Responsable: {tip.r.owner}</div>}
          {tip.r.lead && <div>Líder: {tip.r.lead}</div>}
        </div>
      )}
      {saving && <SaveView v={v} kind={KIND} onClose={() => setSaving(false)} onSaved={(id) => { void loadViews().then(() => setActive(id)); }} />}
    </>
  );
}

function stageTest(r: Row, q: Rule) {
  const f = STAGE_FIELDS.find((x) => x.key === q.k);
  if (!f) return true;
  const val = r[q.k];
  const has = val !== null && val !== undefined && val !== '';
  if (q.op === 'exists') return has; if (q.op === 'empty') return !has;
  if (q.op === '≠') return String(val ?? '').toLowerCase() !== q.v.toLowerCase();
  if (!has) return false;
  const s = String(val);
  const today = todayIso();
  const add = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  switch (q.op) {
    case '=': return s.toLowerCase() === q.v.toLowerCase();
    case 'contiene': return s.toLowerCase().includes(q.v.toLowerCase());
    case 'past': return s < today;
    case 'next': return s >= today && s <= add(Number(q.v) || 0);
    case 'last': return s <= today && s >= add(-(Number(q.v) || 0));
    case 'before': return s < q.v;
    case 'after': return s > q.v;
  }
  return true;
}

function RuleBar({ level, rules, logic, rows, onChange }: { level: Level; rules: Rule[]; logic: 'all' | 'any'; rows: Row[]; onChange: (r: Rule[], l: 'all' | 'any') => void }) {
  const fields = fieldsOf(level);
  const [edit, setEdit] = useState<number | null>(null);
  const src = srcOf(level);
  const text = (r: Rule) => (level === 'stages' ? `${fields.find((f) => f.key === r.k)?.label ?? r.k} ${(OPS[fields.find((f) => f.key === r.k)?.type || 'text'].find((o) => o.key === r.op)?.label) ?? r.op}${r.v ? ` ${r.v}` : ''}` : ruleText(src, r));
  return (
    <div className="pm-fbar" style={{ minHeight: 40 }}>
      <span>Filtros:</span>
      {rules.length > 1 && (
        <Select<'all' | 'any'> variant="inline" size="sm" value={logic} onChange={(l) => onChange(rules, l)} ariaLabel="Lógica de filtros"
          options={[{ value: 'all', label: 'cumplir todos' }, { value: 'any', label: 'cumplir alguno' }]} />
      )}
      {rules.map((r, i) => (
        <span key={i} className="pm-fchip">
          <button type="button" style={{ color: 'var(--ink)', fontSize: 12, padding: 0 }} onClick={() => setEdit(i)}>{text(r)}</button>
          <button type="button" aria-label="Quitar filtro" onClick={() => onChange(rules.filter((_, j) => j !== i), logic)}>×</button>
        </span>
      ))}
      <button type="button" className="pm-btn" style={{ height: 24 }} onClick={() => setEdit(-1)}>
        <Icon d="M8 3.5v9M3.5 8h9" size={12} /> Agregar filtro
      </button>
      {edit !== null && (edit === -1 || rules[edit]) && (
        <RuleModal fields={fields} rule={edit === -1 ? { k: fields[0].key, op: '=', v: '' } : rules[edit]} rows={rows} onClose={() => setEdit(null)}
          onSave={(r) => { onChange(edit === -1 ? [...rules, r] : rules.map((x, j) => (j === edit ? r : x)), logic); setEdit(null); }} />
      )}
    </div>
  );
}

function RuleModal({ fields, rule, rows, onSave, onClose }: { fields: FieldDef[]; rule: Rule; rows: Row[]; onSave: (r: Rule) => void; onClose: () => void }) {
  const [r, setR] = useState(rule);
  const f = fields.find((x) => x.key === r.k) || fields[0];
  const ops = OPS[f.type];
  const op = ops.find((o) => o.key === r.op) || ops[0];
  const values = [...new Set(rows.flatMap((x) => ([] as any[]).concat(x[r.k] ?? [])).filter((x) => x !== null && x !== '').map(String))].sort((a, b) => a.localeCompare(b, 'es')).slice(0, 300);
  return (
    <Modal title="Filtro" onClose={onClose}>
      <form style={{ display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); onSave({ ...r, op: op.key }); }}>
        <Field label="Campo">
          <Select className="pm-sel-block" value={r.k} onChange={(k) => { const nf = fields.find((x) => x.key === k)!; setR({ k: nf.key, op: OPS[nf.type][0].key, v: '' }); }}
            options={fields.map((x) => ({ value: x.key, label: x.label }))} />
        </Field>
        <Field label="Condición">
          <Select className="pm-sel-block" value={op.key} onChange={(o) => setR({ ...r, op: o })} options={ops.map((o) => ({ value: o.key, label: o.label }))} />
        </Field>
        {op.needs && (
          <Field label={op.needs === 'days' ? 'Días' : op.needs === 'date' ? 'Fecha' : 'Valor'}>
            {f.type === 'text' && (op.key === '=' || op.key === '≠') ? (
              <Select className="pm-sel-block" value={r.v} onChange={(x) => setR({ ...r, v: x })} options={values.map((x) => ({ value: x, label: x }))} />
            ) : op.needs === 'date' ? (
              <DateField className="pm-sel-block" value={r.v} onChange={(x) => setR({ ...r, v: x || '' })} />
            ) : (
              <input className="pm-input" type={op.needs === 'days' || f.type === 'num' ? 'number' : 'text'} value={r.v} onChange={(e) => setR({ ...r, v: e.target.value })} />
            )}
          </Field>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary">Aplicar</button>
        </div>
      </form>
    </Modal>
  );
}

function SaveView({ v, kind, onClose, onSaved }: { v: GView; kind: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { data, sb, toast } = usePm();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!data || !sb) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data.me) { toast('Tu cuenta no está enlazada a una persona.'); return; }
    setBusy(true);
    const { rules, logic, ...display } = v;
    const id = crypto.randomUUID();
    const { error } = await sb.schema('pm').from('views').insert({
      id, workspace_id: data.wsId, owner_id: data.me.id, name: name.trim(), access: shared ? 'workspace' : 'private',
      filters: { rules, logic }, display: { kind, ...display, v: VIEW_DISPLAY_VERSION },
    });
    setBusy(false);
    if (error) { toast(`No se pudo guardar la vista: ${error.message}`); return; }
    onSaved(id); onClose();
  };
  return (
    <Modal title="Guardar vista del cronograma" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Nombre"><input className="pm-input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="p. ej. Licencias por líder" /></Field>
        <label className="pm-check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Visible para todo el equipo</label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : 'Guardar vista'}</button>
        </div>
      </form>
    </Modal>
  );
}

