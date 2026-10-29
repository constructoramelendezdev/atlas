'use client';

// Fechas versionadas (como el historial de versiones de BIM 360).
// Las fechas de trabajo se editan libremente; cuando ya se socializaron, Diseño
// las «publica» y cada ítem que cambió recibe una versión nueva (V1, V2…) con el
// área que originó el cambio y el motivo.

import { useEffect, useMemo, useState } from 'react';
import { fmtDate, itemTitle, personName, type DateRelease, type Module, type PmData, type Project, type ReleaseItem, type WorkItem } from '@/lib/pm/data';
import { Field, Icon, Modal } from '../ui';
import { Select } from '../Select';
import type { Lk, Pm } from './shared';

/** El fin vigente difiere de lo publicado, o nunca se publicó. */
export const isPending = (w: WorkItem) => w.class !== 'epic' && !!w.target_date && (w.published_version === 0 || w.target_date !== w.published_target);
/** Ya publicado y luego movido: es un cambio (pide área y motivo). */
export const isChange = (w: WorkItem) => isPending(w) && w.published_version > 0;

export function canPublish(d: PmData, project: Project) {
  return d.members.get(d.me?.id || '')?.role === 'admin' || (!!d.me?.id && project.lead_id === d.me.id);
}
export function changeAreas(d: PmData) {
  return d.lookups.filter((l) => l.kind === 'change_area' && l.active !== false).sort((a, b) => a.sort_order - b.sort_order);
}
export function areaName(d: PmData, id: string | null) {
  return id ? d.lookups.find((l) => l.id === id)?.name ?? '(área retirada)' : null;
}
/** Versiones de un ítem, de la más reciente a la primera, con su publicación. */
export function itemVersions(d: PmData, id: string) {
  const rel = new Map(d.releases.map((r) => [r.id, r]));
  return d.releaseItems.filter((x) => x.work_item_id === id)
    .map((x) => ({ ...x, rel: rel.get(x.release_id) }))
    .filter((x): x is ReleaseItem & { rel: DateRelease } => !!x.rel)
    .sort((a, b) => b.version - a.version);
}

const Delta = ({ d, suffix = '' }: { d: number | null | undefined; suffix?: string }) => d == null ? null
  : <b className="mono" style={{ color: d > 0 ? 'var(--red)' : d < 0 ? 'var(--green)' : 'var(--ink-3)', fontWeight: d ? 600 : 400 }}>{d > 0 ? '+' : ''}{d} d{suffix}</b>;

// ---------------------------------------------------------------------------
// Panel del ítem: versión publicada, cambios sin publicar e historial
// ---------------------------------------------------------------------------
export function ItemVersions({ w, project, modules, pmc, L, items }: { w: WorkItem; project: Project; modules: Module[]; pmc: Pm; L: Lk; items: WorkItem[] }) {
  const { data } = pmc;
  const [open, setOpen] = useState(false);
  const [publish, setPublish] = useState(false);
  const [pend, setPend] = useState<number | null>(null);
  const pending = isPending(w);
  useEffect(() => {
    if (!pmc.sb || !pending || !w.published_target || !w.target_date) { setPend(null); return; }
    void pmc.sb.schema('pm').rpc('workdays_many', { p_pairs: [{ a: w.published_target, b: w.target_date }] })
      .then(({ data: r }) => setPend(((r as number[]) || [])[0] ?? null));
  }, [pmc.sb, pending, w.published_target, w.target_date]);
  if (!data || w.class === 'epic') return null;
  const vers = itemVersions(data, w.id);
  const can = canPublish(data, project);
  const reprog = Math.max(0, w.published_version - 1);

  return (
    <div className="pm-reprog">
      <div className="pm-reprog-h">
        {w.published_version === 0
          ? <span>Sin publicar todavía</span>
          : <span className={reprog ? 'is-moved' : ''} title={w.original_target ? `V1 (fin original): ${fmtDate(w.original_target, true)}` : undefined}>
              Publicado V{w.published_version}: <b className="mono">{fmtDate(w.published_target, true)}</b>
              {reprog ? ` · reprogramada ${reprog} ${reprog === 1 ? 'vez' : 'veces'}` : ' · sin reprogramar'}
            </span>}
        {reprog > 0 && <Delta d={w.published_drift_wd} suffix=" háb. vs V1" />}
        {vers.length > 0 && <button type="button" className="pm-textbtn" onClick={() => setOpen(!open)}>{open ? 'Ocultar versiones' : 'Ver versiones'}</button>}
      </div>
      {pending && (
        <div className="pm-unpub">
          <span>
            {w.published_version === 0
              ? <>Publica el fin cuando ya esté socializado. Será la <b>V1</b> (fin original).</>
              : <>El fin vigente ({fmtDate(w.target_date)}) no está publicado; la V{w.published_version} dice {fmtDate(w.published_target)}{pend != null && pend !== 0 ? <> (<Delta d={pend} suffix=" háb." />)</> : null}.</>}
          </span>
          {can && <button type="button" className="pm-btn" style={{ height: 26 }} onClick={() => setPublish(true)}>Publicar{w.published_version ? ` V${w.published_version + 1}` : ' V1'}</button>}
        </div>
      )}
      {open && (
        <ol className="pm-vers">
          {vers.map((x) => {
            const by = x.rel.published_by ? personName(L.person.get(x.rel.published_by)) : null;
            const area = areaName(data, x.rel.area_id);
            return (
              <li key={x.release_id}>
                <div className="pm-vers-h">
                  <b className="mono">V{x.version}</b>
                  <span className="mono">{fmtDate(x.target_date, true)}</span>
                  {x.version > 1 && <Delta d={x.delta_wd} suffix=" háb." />}
                  {x.version > 1 && area && <span className="pm-vtag">{area}</span>}
                  {x.version !== w.published_version && x.target_date !== w.target_date && (
                    <button type="button" className="pm-textbtn" style={{ marginLeft: 'auto' }} title="Vuelve el fin vigente a esta fecha; luego se publica como versión nueva"
                      onClick={() => void pmc.saveRow('work_items', w.id, { target_date: x.target_date }, 'No se pudo cambiar el fin')}>Usar esta fecha</button>
                  )}
                </div>
                {x.version > 1 && x.rel.reason && <div className="pm-vers-r">{x.rel.reason}</div>}
                <div className="pm-vers-m">P{x.rel.number} · {fmtDate(x.rel.created_at.slice(0, 10))}{by ? ` · ${by}` : ''}{x.rel.kind === 'initial' ? ' · registrada antes de las publicaciones' : ''}</div>
              </li>
            );
          })}
        </ol>
      )}
      {publish && <PublishDates project={project} modules={modules} items={items} pmc={pmc} L={L} only={[w.id]} onClose={() => setPublish(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Publicar: una etapa, todo el proyecto o ítems sueltos
// ---------------------------------------------------------------------------
export function PublishDates({ project, modules, items, pmc, L, module, only, onClose }: {
  project: Project; modules: Module[]; items: WorkItem[]; pmc: Pm; L: Lk;
  module?: string | null; only?: string[]; onClose: () => void;
}) {
  const { data, sb } = pmc;
  const [scope, setScope] = useState<string>(only ? 'sel' : module ?? 'all');
  const candidates = useMemo(() => items.filter(isPending).filter((w) =>
    scope === 'sel' ? only?.includes(w.id) : scope === 'all' ? true : scope === 'none' ? !w.module_id : w.module_id === scope), [items, scope, only]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [area, setArea] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [wd, setWd] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    const pairs = candidates.filter((w) => w.published_target && w.target_date);
    if (!sb || !pairs.length) return;
    void sb.schema('pm').rpc('workdays_many', { p_pairs: pairs.map((w) => ({ a: w.published_target, b: w.target_date })) })
      .then(({ data: r }) => setWd(new Map(pairs.map((w, i) => [w.id, ((r as number[]) || [])[i]]))));
  }, [sb, candidates]);
  if (!data) return null;

  const chosen = candidates.filter((w) => !off.has(w.id));
  const changes = chosen.filter(isChange).length;
  const firsts = chosen.length - changes;
  const needWhy = changes > 0;
  const ok = chosen.length > 0 && (!needWhy || (area && reason.trim()));
  const modName = (id: string | null) => { const m = modules.find((x) => x.id === id); return m ? L.moduleName(m) : 'Sin etapa'; };
  const count = (pred: (w: WorkItem) => boolean) => items.filter((w) => isPending(w) && pred(w)).length;
  const scopeOpts = [
    ...(only ? [{ value: 'sel', label: only.length === 1 ? 'Solo este ítem' : `Los ${only.length} ítems elegidos` }] : []),
    { value: 'all', label: 'Todo el proyecto', hint: `${count(() => true)} por publicar` },
    ...modules.map((m) => ({ value: m.id, label: L.moduleName(m), hint: `${count((w) => w.module_id === m.id)} por publicar` })),
    ...(items.some((w) => !w.module_id) ? [{ value: 'none', label: 'Sin etapa', hint: `${count((w) => !w.module_id)} por publicar` }] : []),
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    const mod = scope !== 'all' && scope !== 'sel' && scope !== 'none' ? scope : (new Set(chosen.map((w) => w.module_id)).size === 1 ? chosen[0].module_id : null);
    const r = await pmc.rpc('publish_dates', { p_project: project.id, p_items: chosen.map((w) => w.id), p_module: mod, p_area: needWhy ? area : null, p_reason: needWhy ? reason.trim() : null }, 'No se pudo publicar');
    setBusy(false);
    if (!r.ok) return;
    const res = r.data as { number: number; new: number; changed: number };
    pmc.toast(`Publicación P${res.number}: ${[res.new ? `${res.new} fecha${res.new === 1 ? '' : 's'} nueva${res.new === 1 ? '' : 's'} (V1)` : '', res.changed ? `${res.changed} reprogramada${res.changed === 1 ? '' : 's'}` : ''].filter(Boolean).join(' y ')}`);
    await pmc.reload();
    onClose();
  };

  return (
    <Modal title="Publicar fechas" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 620, maxWidth: '100%' }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)' }}>
          Publica los fines que ya pasaron la revisión y socialización. Cada ítem recibe una versión nueva que no se puede editar: la primera es la <b>V1 (fin original)</b> y cada una después cuenta como una reprogramación. Mover fechas sin publicar no cuenta.
        </p>
        <Field label="Qué publicar"><Select className="pm-sel-block" value={scope} onChange={(v) => { setScope(v); setOff(new Set()); }} options={scopeOpts} menuWidth={360} /></Field>

        <div className="pm-publist" role="group" aria-label="Ítems por publicar">
          {!candidates.length && <div style={{ padding: 12, color: 'var(--ink-3)', fontSize: 12.5 }}>No hay fechas por publicar aquí: todo coincide con su última versión.</div>}
          {candidates.map((w) => {
            const on = !off.has(w.id);
            return (
              <label key={w.id} className={on ? '' : 'is-off'}>
                <input type="checkbox" checked={on} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; })} />
                <span style={{ minWidth: 0 }}>
                  <span className="truncate" style={{ display: 'block' }} title={itemTitle(w)}>
                    <span className="mono dim" style={{ fontSize: 11 }}>{project.identifier}-{w.sequence_id}</span> {itemTitle(w)}{scope === 'all' ? <span className="dim"> · {modName(w.module_id)}</span> : null}
                  </span>
                  <span className="mono" style={{ fontSize: 11.5 }}>
                    {w.published_version
                      ? <><span className="dim">V{w.published_version} {fmtDate(w.published_target, true)} → </span>V{w.published_version + 1} {fmtDate(w.target_date, true)}</>
                      : <>V1 {fmtDate(w.target_date, true)}</>}
                  </span>
                </span>
                <span style={{ width: 64, textAlign: 'right' }}>{w.published_version ? <Delta d={wd.get(w.id)} /> : <span className="pm-vtag new">nueva</span>}</span>
              </label>
            );
          })}
        </div>

        {needWhy && (
          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: 10 }}>
            <Field label="Área que originó el cambio">
              <Select className="pm-sel-block" value={area} onChange={setArea} placeholder="Elegir área"
                options={changeAreas(data).map((a) => ({ value: a.id, label: a.name }))} />
            </Field>
            <Field label="Motivo">
              <textarea className="pm-input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Qué pasó y quién lo acordó" />
            </Field>
          </div>
        )}
        {needWhy && <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-3)' }}>Aplica a los {changes} ítem{changes === 1 ? '' : 's'} reprogramado{changes === 1 ? '' : 's'}. Si los cambios tienen causas distintas, publícalos por separado.</p>}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
            {chosen.length ? [firsts ? `${firsts} V1` : '', changes ? `${changes} reprogramación${changes === 1 ? '' : 'es'}` : ''].filter(Boolean).join(' · ') : 'Nada elegido'}
          </span>
          <span style={{ marginLeft: 'auto' }} />
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !ok}>
            <Icon d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" size={13} />{busy ? 'Publicando…' : `Publicar ${chosen.length || ''}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
