'use client';

// Escenarios, reprocesos y motivos de cambio de estado.
// Especificación: atlas-escenarios-y-reprocesos.md (proyecto INDICADORES DE ÁREA).
import { useCallback, useEffect, useState } from 'react';
import { fmtDate, personName, todayIso, type PmData, type StateGroup, type WorkItem } from '@/lib/pm/data';
import { Field, Modal } from '@/components/pm/ui';
import { type Lk, type Pm } from './shared';
import { Select } from '../Select';
import { DateField } from '../DateField';

export type ReasonKind = 'rework_reason' | 'state_reason' | 'change_area';
export type StateEntity = 'project' | 'module' | 'work_item';

/** Opciones activas de una lista de Ajustes › General. */
export const activeLookups = (d: PmData, kind: ReasonKind) =>
  d.lookups.filter((l) => l.kind === kind && l.active !== false).sort((a, b) => a.sort_order - b.sort_order);

const isOther = (d: PmData, id: string) => d.lookups.find((l) => l.id === id)?.name.trim().toLowerCase() === 'otro';

/** Igual que pm.state_needs_reason: pausar o cancelar, y reactivar desde pausa o cancelación. */
export function needsReason(from: StateGroup, to: StateGroup) {
  const stop = (g: StateGroup) => g === 'paused' || g === 'cancelled';
  return from !== to && (stop(to) || (stop(from) && !stop(to)));
}

/** ¿Este cambio de estado debe pasar por el diálogo de motivo? (en ítems, solo los capítulos) */
export function stateChangeNeedsReason(L: Lk, entity: StateEntity, fromState: string, toState: string, itemClass?: string) {
  if (entity === 'work_item' && itemClass !== 'epic') return false;
  return needsReason(L.groupOf(fromState), L.groupOf(toState));
}

/** Etiqueta de revisión: R2, R3… (la R1 no se marca). */
export const revisionLabel = (w: Pick<WorkItem, 'iteration'>) => ((w.iteration ?? 1) > 1 ? `R${w.iteration}` : null);

/** Texto del reproceso de una revisión o etapa repetida: «Financiero / viabilidad · Proyectos · nota». */
export function reworkSummary(L: Lk, r: { rework_reason_id: string | null; rework_area_id: string | null; rework_note: string | null }) {
  return [r.rework_reason_id && L.lookup.get(r.rework_reason_id)?.name, r.rework_area_id && L.lookup.get(r.rework_area_id)?.name, r.rework_note]
    .filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// Campos de motivo (reutilizados en repetir capítulo, repetir etapa y cambio de estado)
// ---------------------------------------------------------------------------
export interface ReasonValue { reason: string; area: string; note: string }

export function reasonValid(d: PmData, v: ReasonValue, withArea: boolean) {
  if (!v.reason || (withArea && !v.area)) return false;
  return !isOther(d, v.reason) || !!v.note.trim();
}

export function ReasonFields({ d, kind, withArea, value, onChange, notePlaceholder }: {
  d: PmData; kind: 'rework_reason' | 'state_reason'; withArea: boolean; value: ReasonValue;
  onChange: (v: ReasonValue) => void; notePlaceholder?: string;
}) {
  const reasons = activeLookups(d, kind);
  const areas = activeLookups(d, 'change_area');
  const other = !!value.reason && isOther(d, value.reason);
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: withArea ? '1fr 1fr' : '1fr', gap: 12 }}>
        <Field label="Motivo">
          <Select className="pm-sel-block" value={value.reason} placeholder="Elige el motivo…" ariaLabel="Motivo"
            onChange={(reason) => onChange({ ...value, reason })} options={reasons.map((l) => ({ value: l.id, label: l.name }))} />
        </Field>
        {withArea && (
          <Field label="Área que lo pidió">
            <Select className="pm-sel-block" value={value.area} placeholder="Elige el área…" ariaLabel="Área que lo pidió"
              onChange={(area) => onChange({ ...value, area })} options={areas.map((l) => ({ value: l.id, label: l.name }))} />
          </Field>
        )}
      </div>
      <Field label={other ? 'Nota (obligatoria con «Otro»)' : 'Nota'}>
        <textarea className="pm-input" rows={3} value={value.note} placeholder={notePlaceholder}
          onChange={(e) => onChange({ ...value, note: e.target.value })} />
      </Field>
      {!reasons.length && <p className="pm-help">No hay motivos activos: un administrador los define en Ajustes › General.</p>}
    </>
  );
}

// ---------------------------------------------------------------------------
// Repetir capítulo (nueva revisión R{n})
// ---------------------------------------------------------------------------
export function RepeatChapterModal({ epic, pmc, L, onClose }: { epic: WorkItem; pmc: Pm; L: Lk; onClose: () => void }) {
  const { data, sb, toast, reload } = pmc;
  const [v, setV] = useState<ReasonValue>({ reason: '', area: '', note: '' });
  const [start, setStart] = useState<string | null>(todayIso());
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const next = Math.max(1, ...data.items.filter((w) => w.id === epic.id || w.repeats_id === epic.id || (epic.repeats_id && (w.id === epic.repeats_id || w.repeats_id === epic.repeats_id)))
    .map((w) => w.iteration ?? 1)) + 1;
  const ok = reasonValid(data, v, true) && !!start;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok || !sb) return;
    setBusy(true);
    const { error } = await sb.schema('pm').rpc('repeat_epic', { p_item: epic.id, p_start: start, p_reason: v.reason, p_area: v.area, p_note: v.note.trim() || null });
    setBusy(false);
    if (error) { toast(`No se pudo crear la revisión: ${error.message}`); return; }
    toast(`Revisión R${next} de «${epic.name}» creada`);
    void reload();
    onClose();
  };
  return (
    <Modal title={`Nueva revisión de «${epic.name}»`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 520, maxWidth: '100%' }}>
        <p className="pm-help">
          Se crea una copia del capítulo con sus tareas como <b>R{next}</b>. La revisión anterior queda intacta, tal como se entregó.
          Es trabajo nuevo con su propia fecha: no cuenta como reprogramación.
        </p>
        <ReasonFields d={data} kind="rework_reason" withArea value={v} onChange={setV} notePlaceholder="Qué se pidió ajustar (p. ej. retroalimentación del 28 oct)" />
        <Field label="Inicio de la revisión"><DateField className="pm-sel-block" value={start} onChange={setStart} clearable={false} /></Field>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={!ok || busy}>{busy ? 'Creando…' : `Crear R${next}`}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cambio de estado con motivo
// ---------------------------------------------------------------------------
export interface PendingState { entity: StateEntity; id: string; name: string; from: string; to: string; expected?: string }

const ENTITY_WORD: Record<StateEntity, string> = { project: 'el proyecto', module: 'la etapa', work_item: 'el capítulo' };

export function StateReasonModal({ p, pmc, L, onClose, onDone }: { p: PendingState; pmc: Pm; L: Lk; onClose: () => void; onDone?: () => void }) {
  const { data } = pmc;
  const [v, setV] = useState<ReasonValue>({ reason: '', area: '', note: '' });
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const toName = L.state.get(p.to)?.name || 'el nuevo estado';
  const fromName = L.state.get(p.from)?.name || '';
  const reactivate = !needsReason('started', L.groupOf(p.to));
  const ok = reasonValid(data, v, false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    const r = await pmc.rpc('change_state', {
      p_entity: p.entity, p_id: p.id, p_state: p.to, p_reason: v.reason, p_note: v.note.trim() || null, p_expected: p.expected ?? null,
    }, 'No se pudo cambiar el estado');
    setBusy(false);
    if (!r.ok) return;
    pmc.toast(`${p.name}: ${fromName} → ${toName}`);
    await pmc.reload();
    onDone?.();
    onClose();
  };
  return (
    <Modal title={`${reactivate ? 'Reactivar' : `Pasar a ${toName}`}: ${p.name}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 480, maxWidth: '100%' }}>
        <p className="pm-help">
          {reactivate
            ? <>Cuenta por qué se reactiva {ENTITY_WORD[p.entity]} ({fromName} → {toName}). Queda en su historial de estados.</>
            : <>Cuenta qué pasó. Queda en el historial de estados de {ENTITY_WORD[p.entity]} y se puede consultar después (por ejemplo, al reactivarlo).</>}
        </p>
        <ReasonFields d={data} kind="state_reason" withArea={false} value={v} onChange={setV}
          notePlaceholder={reactivate ? 'Qué cambió para retomarlo' : 'Qué pasó y de qué depende que se retome'} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={!ok || busy}>{busy ? 'Guardando…' : 'Cambiar estado'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Historial de estados (línea de tiempo)
// ---------------------------------------------------------------------------
interface StateChangeRow { id: string; entity: StateEntity; entity_id: string; from_state_id: string | null; to_state_id: string; reason_id: string | null; note: string | null; actor_id: string | null; created_at: string }

export function StateTimeline({ pmc, L, projectId, entityId, title = 'Historial de estados', hideEmpty = false }: { pmc: Pm; L: Lk; projectId: string; entityId?: string; title?: string; hideEmpty?: boolean }) {
  const { data, sb } = pmc;
  const [rows, setRows] = useState<StateChangeRow[] | null>(null);
  const load = useCallback(async () => {
    if (!sb) return;
    let q = sb.schema('pm').from('state_changes').select('id,entity,entity_id,from_state_id,to_state_id,reason_id,note,actor_id,created_at')
      .eq('project_id', projectId).order('created_at', { ascending: false }).limit(100);
    if (entityId) q = q.eq('entity_id', entityId);
    const { data: r } = await q;
    setRows((r || []) as StateChangeRow[]);
  }, [sb, projectId, entityId]);
  // Se vuelve a leer cuando cambian los datos (p. ej. tras un cambio de estado).
  useEffect(() => { void load(); }, [load, data]);
  if (!data || !rows || (hideEmpty && !rows.length)) return null;
  const what = (r: StateChangeRow) => {
    if (r.entity === 'project') return null;
    if (r.entity === 'module') { const m = data.modules.find((x) => x.id === r.entity_id); return m ? `Etapa ${L.moduleName(m)}` : 'Etapa'; }
    const w = data.items.find((x) => x.id === r.entity_id);
    return w ? `${L.itemKey(w)} ${w.name}` : 'Capítulo';
  };
  return (
    <div className="pm-card" style={{ display: 'grid', gap: 8 }}>
      <b style={{ fontSize: 13 }}>{title}</b>
      {!rows.length && <span className="pm-help">Sin cambios de estado registrados con motivo.</span>}
      <ol className="pm-reprog-list" style={{ margin: 0, listStyle: 'none' }}>
        {rows.map((r) => {
          const who = r.actor_id ? personName(L.person.get(r.actor_id)) : null;
          const w = what(r);
          return (
            <li key={r.id} style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              <span className="mono" style={{ color: 'var(--ink-3)' }}>{fmtDate(r.created_at.slice(0, 10), true)}</span>
              {' · '}{w && <><b>{w}</b>{' · '}</>}
              {r.from_state_id ? `${L.state.get(r.from_state_id)?.name ?? '?'} → ` : ''}<b>{L.state.get(r.to_state_id)?.name ?? '?'}</b>
              {r.reason_id && <> · {L.lookup.get(r.reason_id)?.name}</>}
              {r.note && <> · <i>{r.note}</i></>}
              {who && <span style={{ color: 'var(--ink-3)' }}> · {who}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
