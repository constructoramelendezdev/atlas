'use client';

// Ajustes › Etapas y plantillas.
// - Etapas del flujo (catálogo pm.module_types): nombre, orden, si se repite.
// - Plantillas por etapa: editor manual (capítulos, tareas, subtareas, hitos,
//   duraciones, dependencias tipo MS Project) e importación desde PDF o XML de
//   Project (solo las filas del responsable de diseño). Guardar crea una
//   versión nueva; las etapas ya creadas conservan la versión con que nacieron.

import { useEffect, useMemo, useState } from 'react';
import { usePm, type PmData } from '@/lib/pm/data';
import type { ParsedNode } from '@/lib/import/parseSchedule';
import { Field, Icon, Modal } from './ui';
import { Select } from './Select';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cls = 'epic' | 'task' | 'milestone' | 'deliverable';
interface ERow { key: string; depth: number; title: string; cls: Cls; dur: number; manualStart: number; preds: string; role: string }
interface Draft { templateId: string | null; name: string; moduleType: string; description: string; rows: ERow[]; source: string; version: number | null }

const CLS_LABEL: Record<Cls, string> = { epic: 'Capítulo', task: 'Tarea', milestone: 'Hito', deliverable: 'Entregable' };
const uid = () => crypto.randomUUID();
const blankRow = (depth = 0, cls: Cls = 'task'): ERow => ({ key: uid(), depth, title: '', cls, dur: cls === 'milestone' ? 0 : 1, manualStart: 0, preds: '', role: '' });

// "3, 5SS+2, 7FF-1" → relaciones con la fila n (numeración visible, base 1)
const PRED_RE = /^(\d+)\s*(FS|SS|FF|SF|CC|FC|CF|FF)?\s*([+-]\s*\d+)?\s*d?$/i;
const ES: Record<string, string> = { FC: 'FS', CC: 'SS', FF: 'FF', CF: 'SF' };
function parsePreds(s: string): { n: number; type: 'fs' | 'ss' | 'ff' | 'sf'; lag: number }[] {
  return s.split(/[;,]/).map((x) => x.trim()).filter(Boolean).flatMap((x) => {
    const m = PRED_RE.exec(x);
    if (!m) return [];
    const t = (m[2] ? ES[m[2].toUpperCase()] || m[2].toUpperCase() : 'FS').toLowerCase() as 'fs';
    return [{ n: Number(m[1]), type: t, lag: m[3] ? Number(m[3].replace(/\s/g, '')) : 0 }];
  });
}
const predText = (n: number, type: string, lag: number) => `${n}${type === 'fs' ? '' : type.toUpperCase()}${lag ? (lag > 0 ? `+${lag}` : lag) : ''}`;

// Programación hacia adelante en días hábiles desde el inicio de la etapa.
function schedule(rows: ERow[]) {
  const n = rows.length;
  const start = new Array<number>(n).fill(0);
  const finish = new Array<number>(n).fill(0);
  const parent = rows.map((r, i) => { for (let j = i - 1; j >= 0; j--) if (rows[j].depth < r.depth) return j; return -1; });
  const isParent = rows.map((r, i) => !!rows[i + 1] && rows[i + 1].depth > r.depth);
  const preds = rows.map((r) => parsePreds(r.preds).filter((p) => p.n >= 1 && p.n <= n));
  const errors = new Set<number>();
  for (let pass = 0; pass < n + 2; pass++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (isParent[i]) continue;
      const d = rows[i].cls === 'milestone' ? 0 : Math.max(0, rows[i].dur);
      let s = preds[i].length ? 0 : rows[i].manualStart;
      preds[i].forEach((p) => {
        const j = p.n - 1;
        if (j === i) { errors.add(i); return; }
        const c = p.type === 'fs' ? finish[j] + p.lag : p.type === 'ss' ? start[j] + p.lag : p.type === 'ff' ? finish[j] + p.lag - d : start[j] + p.lag - d;
        s = Math.max(s, c);
      });
      s = Math.max(0, s);
      if (s !== start[i] || s + d !== finish[i]) { start[i] = s; finish[i] = s + d; changed = true; }
    }
    // capítulos: abarcan a sus hijos
    for (let i = n - 1; i >= 0; i--) {
      if (!isParent[i]) continue;
      const kids = rows.map((_, k) => k).filter((k) => { let p = parent[k]; while (p !== -1 && p !== i) p = parent[p]; return p === i; });
      const s = Math.min(...kids.map((k) => start[k])); const f = Math.max(...kids.map((k) => finish[k]));
      if (s !== start[i] || f !== finish[i]) { start[i] = s; finish[i] = f; changed = true; }
    }
    if (!changed) break;
    if (pass === n + 1) rows.forEach((_, i) => preds[i].length && errors.add(i));
  }
  return { start, finish, parent, isParent, errors };
}

/* -------------------------------------------------------------------------- */
export default function TemplatesSettings() {
  const { data, sb, toast, reload } = usePm();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  const [counts, setCounts] = useState<Map<string, { items: number; days: number; version: number }>>(new Map());

  useEffect(() => {
    if (!sb || !data) return;
    const ids = data.templates.map((t) => t.version_id).filter(Boolean) as string[];
    if (!ids.length) return;
    void (async () => {
      const pm = sb.schema('pm');
      const [{ data: its }, { data: vers }] = await Promise.all([
        pm.from('template_items').select('version_id,offset_workdays,standard_workdays').in('version_id', ids).range(0, 9999),
        pm.from('template_versions').select('id,version').in('id', ids),
      ]);
      const m = new Map<string, { items: number; days: number; version: number }>();
      ids.forEach((v) => {
        const rows = (its || []).filter((x: any) => x.version_id === v);
        m.set(v, { items: rows.length, days: Math.max(0, ...rows.map((x: any) => Number(x.offset_workdays) + Number(x.standard_workdays))), version: (vers || []).find((x: any) => x.id === v)?.version ?? 1 });
      });
      setCounts(m);
    })();
  }, [sb, data]);

  if (!data || !sb) return null;
  const isAdmin = data.members.get(data.me?.id || '')?.role === 'admin';

  const open = async (templateId: string) => {
    const t = data.templates.find((x) => x.id === templateId);
    if (!t?.version_id) return;
    const pm = sb.schema('pm');
    const [{ data: its, error }, { data: ver }, { data: tpl }] = await Promise.all([
      pm.from('template_items').select('id,parent_id,class,title,description,offset_workdays,standard_workdays,role_id,sort_order').eq('version_id', t.version_id).order('sort_order').range(0, 9999),
      pm.from('template_versions').select('version').eq('id', t.version_id).single(),
      pm.from('templates').select('description').eq('id', t.id).single(),
    ]);
    if (error) { toast(`No se pudo abrir la plantilla: ${error.message}`); return; }
    const items = (its || []) as any[];
    const ids = items.map((x) => x.id);
    const { data: rels } = ids.length ? await pm.from('template_relations').select('from_id,to_id,type,lag_workdays').in('to_id', ids) : { data: [] };
    // orden de árbol (padres antes que hijos) respetando sort_order
    const kids = new Map<string | null, any[]>();
    items.forEach((x) => kids.set(x.parent_id, [...(kids.get(x.parent_id) || []), x]));
    const ordered: { x: any; depth: number }[] = [];
    const walk = (p: string | null, depth: number) => (kids.get(p) || []).sort((a, b) => Number(a.sort_order) - Number(b.sort_order)).forEach((x) => { ordered.push({ x, depth }); walk(x.id, depth + 1); });
    walk(null, 0);
    const pos = new Map(ordered.map((o, i) => [o.x.id, i + 1]));
    const rows: ERow[] = ordered.map(({ x, depth }) => ({
      key: x.id, depth, title: x.title, cls: (['epic', 'task', 'milestone', 'deliverable'].includes(x.class) ? x.class : 'task') as Cls,
      dur: Number(x.standard_workdays), manualStart: Number(x.offset_workdays), role: x.role_id || '',
      preds: ((rels || []) as any[]).filter((r) => r.to_id === x.id && pos.has(r.from_id) && ['fs', 'ss', 'ff', 'sf'].includes(r.type))
        .map((r) => predText(pos.get(r.from_id)!, r.type, r.lag_workdays)).join(', '),
    }));
    setDraft({ templateId: t.id, name: t.name, moduleType: t.module_type_id, description: tpl?.description || '', rows, source: 'manual', version: ver?.version ?? null });
  };

  if (draft) return <Editor d={data} draft={draft} setDraft={setDraft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void reload(); }} />;

  return (
    <div className="pm-page">
      <div style={{ maxWidth: 1100, padding: 20, display: 'grid', gap: 20, gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr)', alignItems: 'start' }} className="pm-tplgrid">
        <Stages d={data} isAdmin={isAdmin} />
        <section className="pm-card" style={{ padding: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
            <div style={{ flex: 1 }}>
              <h2 style={{ margin: 0, fontSize: 14 }}>Plantillas de etapa</h2>
              <p className="pm-help">Tareas con duración estándar ideal (sin reprocesos, un proyecto activo por líder, complejidad base). Al crear una etapa desde plantilla se ajustan por los factores del proyecto.</p>
            </div>
          </div>
          {isAdmin && (
            <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
              <button type="button" className="pm-btn primary" onClick={() => setDraft({ templateId: null, name: '', moduleType: data.moduleTypes[0]?.id || '', description: '', rows: [blankRow(0, 'epic'), blankRow(1)], source: 'manual', version: null })}>
                <Icon d="M8 3.5v9M3.5 8h9" size={13} />Nueva plantilla
              </button>
              <button type="button" className="pm-btn" onClick={() => setImporting(true)}>Importar PDF o XML de Project</button>
            </div>
          )}
          {data.moduleTypes.map((mt) => {
            const tpls = data.templates.filter((t) => t.module_type_id === mt.id);
            if (!tpls.length) return null;
            return (
              <div key={mt.id}>
                <div className="pm-group" style={{ position: 'static', height: 32, padding: '0 14px' }}><b style={{ fontSize: 12.5 }}>{mt.name}</b></div>
                {tpls.map((t) => {
                  const c = t.version_id ? counts.get(t.version_id) : undefined;
                  return (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--grid-line)' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="truncate" style={{ fontWeight: 500 }}>{t.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{c ? `v${c.version} · ${c.items} filas · ${c.days} días hábiles ideales` : '…'}</div>
                      </div>
                      <button type="button" className="pm-btn" onClick={() => void open(t.id)}>{isAdmin ? 'Editar' : 'Ver'}</button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {!data.templates.length && <div className="pm-wempty" style={{ padding: 24 }}>Aún no hay plantillas.</div>}
        </section>
      </div>
      {importing && <ImportModal d={data} onClose={() => setImporting(false)} onLoaded={(dr) => { setImporting(false); setDraft(dr); }} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
function Stages({ d, isAdmin }: { d: PmData; isAdmin: boolean }) {
  const { mutate } = usePm();
  const [name, setName] = useState('');
  const upd = (id: string, patch: Record<string, unknown>) =>
    mutate((x) => { const m = x.moduleTypes.find((y) => y.id === id); if (m) Object.assign(m, patch); }, (pm) => pm.from('module_types').update(patch).eq('id', id), 'No se pudo guardar la etapa');
  const list = d.moduleTypes.slice().sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
  const swap = (i: number, j: number) => {
    const a = list[i], b = list[j]; if (!a || !b) return;
    void upd(a.id, { sort_order: Number(b.sort_order) }); void upd(b.id, { sort_order: Number(a.sort_order) === Number(b.sort_order) ? Number(b.sort_order) + 1 : Number(a.sort_order) });
  };
  return (
    <section className="pm-card" style={{ padding: 0 }}>
      <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}>
        <h2 style={{ margin: 0, fontSize: 14 }}>Etapas del flujo</h2>
        <p className="pm-help">El catálogo de etapas que puede tener un proyecto. «Se repite» permite varias iteraciones (p. ej. reprocesos de diseño).</p>
      </div>
      {list.map((m, i) => (
        <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px 6px 14px', borderBottom: '1px solid var(--grid-line)' }}>
          <span className="mono" style={{ width: 18, color: 'var(--ink-3)', fontSize: 11.5 }}>{i + 1}</span>
          <input className="pm-ghost-input" defaultValue={m.name} disabled={!isAdmin} aria-label="Nombre de la etapa" key={m.name}
            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== m.name) void upd(m.id, { name: v }); }} />
          <label className="pm-check" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
            <input type="checkbox" checked={m.is_repeatable} disabled={!isAdmin} onChange={(e) => void upd(m.id, { is_repeatable: e.target.checked })} />Se repite
          </label>
          {isAdmin && (
            <>
              <button type="button" className="pm-icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => swap(i, i - 1)}><Icon d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" size={13} /></button>
              <button type="button" className="pm-icon-btn" aria-label="Bajar" disabled={i === list.length - 1} onClick={() => swap(i, i + 1)}><Icon d="M8 3.5v9M4.5 9 8 12.5 11.5 9" size={13} /></button>
            </>
          )}
        </div>
      ))}
      {isAdmin && (
        <form style={{ display: 'flex', gap: 8, padding: '10px 14px' }} onSubmit={(e) => {
          e.preventDefault(); const v = name.trim(); if (!v) return; setName('');
          const row = { id: uid(), workspace_id: d.wsId, name: v, sort_order: Math.max(0, ...list.map((x) => Number(x.sort_order))) + 1, is_repeatable: false };
          void mutate((x) => { x.moduleTypes.push(row); }, (pm) => pm.from('module_types').insert(row), 'No se pudo crear la etapa');
        }}>
          <input className="pm-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nueva etapa" />
          <button type="submit" className="pm-btn" disabled={!name.trim()}>Agregar</button>
        </form>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
function Editor({ d, draft, setDraft, onClose, onSaved }: { d: PmData; draft: Draft; setDraft: (x: Draft) => void; onClose: () => void; onSaved: () => void }) {
  const { sb, toast } = usePm();
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const [history, setHistory] = useState<ERow[][]>([]);
  const isAdmin = d.members.get(d.me?.id || '')?.role === 'admin';
  const rows = draft.rows;
  const sch = useMemo(() => schedule(rows), [rows]);
  const total = rows.length ? Math.max(0, ...sch.finish) : 0;

  const setRows = (next: ERow[]) => { setHistory((h) => [...h.slice(-30), rows]); setDraft({ ...draft, rows: next }); };
  const undo = () => { const prev = history[history.length - 1]; if (!prev) return; setHistory((h) => h.slice(0, -1)); setDraft({ ...draft, rows: prev }); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('input,textarea,select')) { e.preventDefault(); undo(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  // al mover/borrar filas, las predecesoras se renumeran para seguir apuntando a la misma fila
  const remap = (next: ERow[], before: ERow[]) => {
    const newPos = new Map(next.map((r, i) => [r.key, i + 1]));
    return next.map((r) => ({
      ...r, preds: parsePreds(r.preds).map((p) => { const k = before[p.n - 1]?.key; const n = k ? newPos.get(k) : undefined; return n ? predText(n, p.type, p.lag) : null; }).filter(Boolean).join(', '),
    }));
  };
  const upd = (i: number, patch: Partial<ERow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const subtreeEnd = (i: number) => { let j = i + 1; while (j < rows.length && rows[j].depth > rows[i].depth) j++; return j; };
  const insertAt = (i: number, r: ERow) => { const next = [...rows.slice(0, i), r, ...rows.slice(i)]; setRows(remap(next, rows)); setSel(i); };
  const remove = (i: number) => { const end = subtreeEnd(i); const next = [...rows.slice(0, i), ...rows.slice(end)]; setRows(remap(next, rows)); setSel(Math.max(0, i - 1)); };
  const indent = (i: number, dir: 1 | -1) => {
    if (i === 0 && dir === 1) return;
    const end = subtreeEnd(i);
    if (dir === 1 && rows[i].depth > rows[i - 1].depth) return;
    if (dir === -1 && rows[i].depth === 0) return;
    const next = rows.map((r, j) => (j >= i && j < end ? { ...r, depth: r.depth + dir } : r));
    // un padre nuevo pasa a ser capítulo si era tarea suelta sin duración propia útil
    if (dir === 1 && next[i - 1].cls === 'milestone') next[i - 1] = { ...next[i - 1], cls: 'task' };
    setRows(next);
  };
  const move = (i: number, dir: 1 | -1) => {
    const end = subtreeEnd(i);
    const block = rows.slice(i, end);
    if (dir === -1) {
      let p = i - 1; while (p > 0 && rows[p].depth > rows[i].depth) p--;
      if (p < 0 || rows[p].depth !== rows[i].depth) return;
      const next = [...rows.slice(0, p), ...block, ...rows.slice(p, i), ...rows.slice(end)];
      setRows(remap(next, rows)); setSel(p);
    } else {
      if (end >= rows.length || rows[end].depth !== rows[i].depth) return;
      const end2 = subtreeEnd(end);
      const next = [...rows.slice(0, i), ...rows.slice(end, end2), ...block, ...rows.slice(end2)];
      setRows(remap(next, rows)); setSel(i + (end2 - end));
    }
  };

  const save = async () => {
    if (!sb) return;
    if (!draft.name.trim()) { toast('Ponle nombre a la plantilla.'); return; }
    if (!draft.moduleType) { toast('Elige la etapa a la que pertenece.'); return; }
    const clean = rows.filter((r) => r.title.trim());
    if (!clean.length) { toast('La plantilla no tiene filas con nombre.'); return; }
    if (clean.length !== rows.length) { toast('Hay filas sin nombre: complétalas o bórralas.'); return; }
    if (sch.errors.size) { toast('Hay dependencias circulares o a sí mismas; revisa las filas marcadas.'); return; }
    const ids = rows.map(() => uid());
    const items = rows.map((r, i) => ({
      id: ids[i], parent_id: sch.parent[i] >= 0 ? ids[sch.parent[i]] : null,
      wbs: wbsOf(rows, i), class: r.depth === 0 && (sch.isParent[i] || r.cls === 'epic') ? 'epic' : r.cls === 'epic' ? 'task' : r.cls,
      title: r.title.trim(), offset_workdays: sch.start[i],
      standard_workdays: r.cls === 'milestone' ? 0 : sch.isParent[i] ? sch.finish[i] - sch.start[i] : r.dur,
      role_id: r.role || null, sort_order: i + 1,
    }));
    const relations = rows.flatMap((r, i) => parsePreds(r.preds).filter((p) => p.n >= 1 && p.n <= rows.length && p.n - 1 !== i)
      .map((p) => ({ from_id: ids[p.n - 1], to_id: ids[i], type: p.type, lag_workdays: p.lag })));
    setBusy(true);
    const { error } = await sb.schema('pm').rpc('save_template_version', {
      p_template: draft.templateId, p_module_type: draft.moduleType, p_name: draft.name.trim(), p_description: draft.description.trim() || null,
      p_items: items, p_relations: relations, p_source: draft.source, p_notes: null,
    });
    setBusy(false);
    if (error) { toast(`No se pudo guardar: ${error.message}`); return; }
    toast(draft.templateId ? `Plantilla guardada como versión ${(draft.version ?? 0) + 1}` : 'Plantilla creada');
    onSaved();
  };

  const scale = Math.min(14, 150 / Math.max(total, 1));
  return (
    <div className="pm-page" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="pm-tpl-head">
        <button type="button" className="pm-btn" onClick={onClose}>← Plantillas</button>
        <input className="pm-input" style={{ maxWidth: 320, fontWeight: 600 }} placeholder="Nombre de la plantilla" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} disabled={!isAdmin} />
        <Select style={{ maxWidth: 220 }} value={draft.moduleType} onChange={(v) => setDraft({ ...draft, moduleType: v })} disabled={!isAdmin} ariaLabel="Etapa"
          options={d.moduleTypes.map((m) => ({ value: m.id, label: m.name }))} />
        <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{rows.length} filas · {total} días hábiles{draft.version ? ` · editando v${draft.version}` : ''}</span>
        {isAdmin && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button type="button" className="pm-btn" onClick={undo} disabled={!history.length} title="Ctrl+Z">Deshacer</button>
            <button type="button" className="pm-btn primary" onClick={() => void save()} disabled={busy}>{busy ? 'Guardando…' : draft.templateId ? `Guardar como v${(draft.version ?? 0) + 1}` : 'Crear plantilla'}</button>
          </div>
        )}
      </div>
      <div className="pm-help" style={{ padding: '6px 16px', borderBottom: '1px solid var(--line)' }}>
        <b>Duración</b> en días hábiles ideales. <b>Predecesoras</b> como en Project: número de fila con tipo y desfase, p. ej. <span className="mono">3</span>, <span className="mono">5SS+2</span>, <span className="mono">7FF-1</span> (FS por defecto). Sin predecesoras, la tarea empieza en el día indicado en «Inicio». Los capítulos abarcan a sus tareas. Tab/Shift+Tab sangra la fila seleccionada.
      </div>
      <div className="pm-tpl-table" onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        if (e.key === 'Tab' && t.dataset.title !== undefined) { e.preventDefault(); indent(sel, e.shiftKey ? -1 : 1); }
        if (e.altKey && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); indent(sel, e.key === 'ArrowRight' ? 1 : -1); }
      }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}>#</th><th style={{ width: 54 }}>EDT</th><th style={{ minWidth: 300 }}>Nombre</th><th style={{ width: 110 }}>Tipo</th>
              <th style={{ width: 80 }} className="num">Duración</th><th style={{ width: 70 }} className="num">Inicio</th><th style={{ width: 70 }} className="num">Fin</th>
              <th style={{ width: 130 }}>Predecesoras</th><th style={{ width: 150 }}>Rol</th><th style={{ width: 160 }}>Diagrama</th><th style={{ width: 150 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const parentRow = sch.isParent[i];
              return (
                <tr key={r.key} className={`${sel === i ? 'is-sel' : ''} ${sch.errors.has(i) ? 'is-err' : ''}`} onFocus={() => setSel(i)} onClick={() => setSel(i)}>
                  <td className="mono num" style={{ color: 'var(--ink-3)' }}>{i + 1}</td>
                  <td className="mono" style={{ color: 'var(--ink-3)', fontSize: 11 }}>{wbsOf(rows, i)}</td>
                  <td style={{ paddingLeft: 6 + r.depth * 18 }}>
                    <input className="pm-ghost-input" data-title="" value={r.title} placeholder={parentRow ? 'Nombre del capítulo' : 'Nombre de la tarea'} disabled={!isAdmin}
                      style={{ fontWeight: parentRow ? 600 : 400 }} onChange={(e) => upd(i, { title: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insertAt(subtreeEnd(i), blankRow(r.depth)); } }} />
                  </td>
                  <td>
                    {parentRow ? <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{r.depth === 0 ? 'Capítulo' : 'Tarea con subtareas'}</span> : (
                      <Select<Cls> variant="inline" size="sm" ariaLabel="Tipo" value={r.cls === 'epic' ? 'task' : r.cls} disabled={!isAdmin} onChange={(c) => upd(i, { cls: c, ...(c === 'milestone' ? { dur: 0 } : {}) })}
                        options={(['task', 'milestone', 'deliverable'] as Cls[]).map((c) => ({ value: c, label: r.depth >= 2 && c === 'task' ? 'Subtarea' : CLS_LABEL[c] }))} />
                    )}
                  </td>
                  <td className="num">
                    {parentRow ? <span style={{ color: 'var(--ink-3)' }}>{sch.finish[i] - sch.start[i]}</span> : (
                      <input type="number" min={0} step={0.5} className="pm-ghost-input num" value={r.dur} disabled={!isAdmin || r.cls === 'milestone'} onChange={(e) => upd(i, { dur: Math.max(0, Number(e.target.value)) })} />
                    )}
                  </td>
                  <td className="num">
                    {parentRow || parsePreds(r.preds).length ? <span style={{ color: 'var(--ink-3)' }}>{sch.start[i]}</span> : (
                      <input type="number" min={0} className="pm-ghost-input num" value={r.manualStart} disabled={!isAdmin} onChange={(e) => upd(i, { manualStart: Math.max(0, Math.round(Number(e.target.value))) })} title="Día hábil de inicio desde el comienzo de la etapa" />
                    )}
                  </td>
                  <td className="num" style={{ color: 'var(--ink-3)' }}>{sch.finish[i]}</td>
                  <td>{parentRow ? null : <input className="pm-ghost-input mono" value={r.preds} placeholder="—" disabled={!isAdmin} onChange={(e) => upd(i, { preds: e.target.value })} aria-label={`Predecesoras de la fila ${i + 1}`} />}</td>
                  <td>
                    <Select variant="inline" size="sm" ariaLabel="Rol" value={r.role} disabled={!isAdmin} onChange={(v) => upd(i, { role: v })} style={{ maxWidth: 140 }}
                      options={[{ value: '', label: '—' }, ...d.roles.map((x) => ({ value: x.id, label: x.name }))]} />
                  </td>
                  <td>
                    <div className="pm-tpl-bar" style={{ width: Math.max(1, total) * scale }}>
                      {r.cls === 'milestone' ? <i className="ms" style={{ left: Math.max(1, sch.start[i] * scale - 5) }} /> :
                        <i style={{ left: sch.start[i] * scale, width: Math.max(2, (sch.finish[i] - sch.start[i]) * scale), background: parentRow ? 'var(--ink)' : '#2a78d6', height: parentRow ? 6 : 10 }} />}
                    </div>
                  </td>
                  <td>
                    {isAdmin && (
                      <span className="pm-tpl-acts">
                        <button type="button" className="pm-icon-btn" title="Quitar sangría (Shift+Tab)" aria-label="Quitar sangría" onClick={() => indent(i, -1)}><Icon d="M10 4 6 8l4 4" size={13} /></button>
                        <button type="button" className="pm-icon-btn" title="Sangrar: volver subtarea de la fila anterior (Tab)" aria-label="Sangrar" onClick={() => indent(i, 1)}><Icon d="M6 4l4 4-4 4" size={13} /></button>
                        <button type="button" className="pm-icon-btn" title="Subir" aria-label="Subir" onClick={() => move(i, -1)}><Icon d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" size={13} /></button>
                        <button type="button" className="pm-icon-btn" title="Bajar" aria-label="Bajar" onClick={() => move(i, 1)}><Icon d="M8 3.5v9M4.5 9 8 12.5 11.5 9" size={13} /></button>
                        <button type="button" className="pm-icon-btn" title="Agregar fila debajo" aria-label="Agregar fila debajo" onClick={() => insertAt(subtreeEnd(i), blankRow(r.depth))}><Icon d="M8 3.5v9M3.5 8h9" size={13} /></button>
                        <button type="button" className="pm-icon-btn" title="Borrar fila (y sus hijas)" aria-label="Borrar fila" onClick={() => remove(i)}><Icon d="M4 4l8 8M12 4l-8 8" size={13} /></button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {isAdmin && (
          <div style={{ display: 'flex', gap: 8, padding: '10px 16px' }}>
            <button type="button" className="pm-btn" onClick={() => insertAt(rows.length, blankRow(0, 'epic'))}>+ Capítulo</button>
            <button type="button" className="pm-btn" onClick={() => insertAt(rows.length, blankRow(rows.length ? Math.max(1, rows[rows.length - 1].depth) : 0))}>+ Tarea</button>
            <button type="button" className="pm-btn" onClick={() => insertAt(rows.length, { ...blankRow(rows.length ? Math.max(1, rows[rows.length - 1].depth) : 0, 'milestone') })}>+ Hito</button>
          </div>
        )}
      </div>
    </div>
  );
}

function wbsOf(rows: ERow[], i: number) {
  const path: number[] = [];
  const counters: number[] = [];
  for (let j = 0; j <= i; j++) {
    const dpt = rows[j].depth;
    counters.length = dpt + 1;
    counters[dpt] = (counters[dpt] || 0) + 1;
    if (j === i) path.push(...counters.map((x) => x || 1));
  }
  return path.join('.');
}

/* -------------------------------------------------------------------------- */
function ImportModal({ d, onClose, onLoaded }: { d: PmData; onClose: () => void; onLoaded: (dr: Draft) => void }) {
  const { toast, sb } = usePm();
  const [code, setCode] = useState('GDIS');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mt, setMt] = useState(d.moduleTypes[0]?.id || '');
  const read = async (file: File) => {
    setBusy(true); setErr(null);
    try {
      let nodes: ParsedNode[]; let title: string; let count: number;
      if (/\.xml$/i.test(file.name)) {
        const { parseMsProjectXml } = await import('@/lib/import/parseMsProjectXml');
        const r = parseMsProjectXml(await file.text(), code);
        nodes = r.nodes; title = r.projectName; count = r.taskCount;
        if (code && r.matched === 0) toast(`Ninguna tarea tiene «${code}» como responsable; se cargaron todas para que borres las que no son de diseño.`);
      } else if (/\.pdf$/i.test(file.name)) {
        const { parseScheduleFile } = await import('@/lib/import/parseScheduleClient');
        const r = await parseScheduleFile(file, code || 'GDIS');
        nodes = r.nodes; title = r.projectName; count = r.taskCount;
      } else if (/\.mpp$/i.test(file.name)) {
        throw new Error('El .mpp no se puede leer en el navegador. En Project: Archivo → Guardar como → XML, y sube ese archivo.');
      } else throw new Error('Formato no soportado. Sube un PDF exportado de Project o un XML de Project.');
      if (!nodes.length) throw new Error(`No se encontraron tareas${code ? ` con responsable «${code}»` : ''}.`);
      // aplanar con fechas → desfases en días hábiles desde la primera fecha
      const flat: { n: ParsedNode; depth: number }[] = [];
      const walk = (ns: ParsedNode[], depth: number) => ns.forEach((n) => { flat.push({ n, depth }); walk(n.children, depth + 1); });
      walk(nodes, 0);
      const first = flat.map((x) => x.n.start).filter((x): x is string => !!x).sort()[0];
      const pos = new Map(flat.map((x, i) => [x.n.srcId, i + 1]));
      // Días hábiles calculados por la base (única fuente): duración y desfase de cada fila
      const pairs = flat.flatMap(({ n }) => [
        { a: n.start || first || null, b: n.end || n.start || first || null },
        { a: first || null, b: n.start || first || null },
      ]);
      const { data: wd, error: e2 } = sb ? await sb.schema('pm').rpc('workdays_many', { p_pairs: pairs }) : { data: null, error: null };
      if (e2) throw new Error(e2.message);
      const W = (wd || []) as (number | null)[];
      const rows: ERow[] = flat.map(({ n, depth }, i) => {
        const dur = n.isMilestone ? 0 : n.durationDays ?? (n.start && n.end ? (W[i * 2] ?? 0) + 1 : 1);
        return {
          key: uid(), depth, title: n.title, cls: n.children.length ? 'epic' : n.isMilestone ? 'milestone' : 'task', dur: Math.max(0, dur),
          manualStart: first && n.start ? Math.max(0, W[i * 2 + 1] ?? 0) : 0, role: '',
          preds: n.deps.filter((x) => pos.has(x.srcId)).map((x) => predText(pos.get(x.srcId)!, x.type.toLowerCase(), x.lag)).join(', '),
        };
      });
      onLoaded({ templateId: null, name: title.replace(/\.(pdf|xml)$/i, ''), moduleType: mt, description: '', rows, source: /\.xml$/i.test(file.name) ? 'msproject_xml' : 'msproject_pdf', version: null });
      toast(`${count} tareas importadas. Revisa y guarda la plantilla.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };
  return (
    <Modal title="Importar cronograma como plantilla" onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="pm-help">Acepta el <b>PDF</b> exportado de Project (como hasta ahora) o el <b>XML</b> de Project (Archivo → Guardar como → XML). Solo se toman las filas cuyo responsable contiene el código de diseño, con sus fases. Después de importar puedes revisar, borrar o ajustar filas antes de guardar.</p>
        <Field label="Código del responsable de diseño"><input className="pm-input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="GDIS" /></Field>
        <Field label="Etapa de la plantilla">
          <Select className="pm-sel-block" value={mt} onChange={setMt} options={d.moduleTypes.map((m) => ({ value: m.id, label: m.name }))} />
        </Field>
        <label className="pm-drop">
          <input type="file" accept=".pdf,.xml,.mpp" style={{ display: 'none' }} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
          {busy ? 'Leyendo…' : 'Elegir archivo PDF o XML'}
        </label>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
      </div>
    </Modal>
  );
}
