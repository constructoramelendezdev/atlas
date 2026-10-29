'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { todayIso, type Module, type Project } from '@/lib/pm/data';
import { Field, Modal } from '@/components/pm/ui';
import { type Lk, type Pm } from './shared';
import { Select } from '../Select';
import { DateField } from '../DateField';
import { ReasonFields, reasonValid, type ReasonValue } from './Rework';

// ---------------------------------------------------------------------------
export function NewModule({ project, modules, pmc, L, onClose }: { project: Project; modules: Module[]; pmc: Pm; L: Lk; onClose: () => void }) {
  const { data, sb, reload } = pmc;
  const router = useRouter();
  const [type, setType] = useState(data?.moduleTypes[0]?.id || '');
  const [template, setTemplate] = useState('');
  const [start, setStart] = useState(todayIso());
  const [factor, setFactor] = useState('');
  const [projFactor, setProjFactor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<ReasonValue>({ reason: '', area: '', note: '' });
  useEffect(() => {
    if (!sb || !type) return;
    void sb.schema('pm').rpc('duration_factor', { p_project: project.id, p_module_type: type }).then(({ data: f }) => setProjFactor(f == null ? 1 : Number(f)));
  }, [sb, type, project.id]);
  const [err, setErr] = useState<string | null>(null);
  if (!data || !sb) return null;
  const templates = data.templates.filter((t) => t.module_type_id === type && t.version_id);
  const mt = L.mtype.get(type);
  const existing = modules.filter((m) => m.module_type_id === type);
  const blocked = existing.length > 0 && !mt?.is_repeatable;
  // Repetir una etapa (p. ej. una reestructuración) es un reproceso: pide motivo y área.
  const repeating = existing.length > 0 && !blocked;
  const whyOk = !repeating || reasonValid(data, why, true);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const pm = sb.schema('pm');
    let moduleId: string | null = null;
    if (repeating) {
      // Primero la etapa con su motivo; si hay plantilla, se carga dentro de esa etapa.
      const { data: mid, error } = await pm.rpc('create_module', { p_project: project.id, p_module_type: type, p_start: start, p_reason: why.reason, p_area: why.area, p_note: why.note.trim() || null });
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = mid as string;
    }
    if (template) {
      const t = templates.find((x) => x.id === template)!;
      const { data: mid, error } = await pm.rpc('instantiate_template', { p_project: project.id, p_version: t.version_id, p_start: start, ...(moduleId ? { p_module: moduleId } : {}) });
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = mid as string;
      const f = factor.trim() ? Number(factor.replace(',', '.')) : null;
      if (f && f !== projFactor) {
        const { error: e2 } = await pm.rpc('apply_module_factor', { p_module: moduleId, p_factor: f });
        if (e2) setErr(`La etapa se creó, pero no se pudo aplicar el factor: ${e2.message}`);
      }
    } else if (!moduleId) {
      // La base calcula la iteración (incluye etapas eliminadas, que siguen ocupando su número).
      const { data: mid, error } = await pm.rpc('create_module', { p_project: project.id, p_module_type: type, p_start: start });
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = mid as string;
    }
    await reload();
    setBusy(false);
    onClose();
    if (moduleId) router.push(`/proyectos/${project.id}?etapa=${moduleId}`);
  };
  return (
    <Modal title="Nueva etapa" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Tipo de etapa">
          <Select className="pm-sel-block" value={type} onChange={(v) => { setType(v); setTemplate(''); }}
            options={data.moduleTypes.map((m) => ({ value: m.id, label: m.name }))} />
        </Field>
        {existing.length > 0 && (
          <div style={{ fontSize: 12.5, color: blocked ? 'var(--red)' : 'var(--ink-3)' }}>
            {blocked ? 'Este proyecto ya tiene esta etapa y el tipo no se repite.' : `Se creará la iteración ${Math.max(...existing.map((m) => m.iteration)) + 1} (repetición).`}
          </div>
        )}
        {repeating && <ReasonFields d={data} kind="rework_reason" withArea value={why} onChange={setWhy} notePlaceholder="Por qué se repite la etapa (p. ej. reestructuración por viabilidad financiera)" />}
        <Field label="Plantilla">
          <Select className="pm-sel-block" value={template} onChange={setTemplate}
            options={[{ value: '', label: 'Etapa vacía' }, ...templates.map((t) => ({ value: t.id, label: t.name }))]} />
        </Field>
        <Field label="Fecha de inicio"><DateField className="pm-sel-block" value={start} clearable={false} onChange={(v) => setStart(v || start)} /></Field>
        {template && (
          <>
            <Field label={`Factor de duración (el del proyecto es ×${projFactor ?? '…'})`}>
              <input className="pm-input" type="number" step="0.05" min="0.1" max="5" value={factor} onChange={(e) => setFactor(e.target.value)} placeholder={`Usar ×${projFactor ?? 1} del proyecto`} />
            </Field>
            <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cada tarea dura su duración estándar × el factor (redondeado hacia arriba, en días hábiles) y se programa con sus predecesoras desde la fecha de inicio. Puedes cambiar el factor después desde el menú ⋯ de la etapa.</div>
          </>
        )}
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || blocked || !whyOk}>{busy ? 'Creando…' : 'Crear etapa'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function FactorModal({ m, project, pmc, L, onClose }: { m: Module; project: Project; pmc: Pm; L: Lk; onClose: () => void }) {
  const { sb, toast, reload, data } = pmc;
  const [projFactor, setProjFactor] = useState<number | null>(null);
  const [custom, setCustom] = useState(m.duration_factor != null);
  const [val, setVal] = useState(m.duration_factor != null ? String(Number(m.duration_factor)) : '1');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void sb?.schema('pm').rpc('duration_factor', { p_project: project.id, p_module_type: m.module_type_id }).then(({ data: f }) => setProjFactor(f == null ? 1 : Number(f)));
  }, [sb, project.id, m.module_type_id]);
  const cx = data?.complexity.find((c) => c.level === project.complexity_level);
  const seg = data?.lookups.find((l) => l.id === project.segment_id);
  const save = async () => {
    if (!sb) return;
    const f = custom ? Number(val.replace(',', '.')) : null;
    if (custom && (!f || f < 0.1 || f > 5)) { toast('El factor debe estar entre 0,1 y 5.'); return; }
    setBusy(true);
    const { data: n, error } = await sb.schema('pm').rpc('apply_module_factor', { p_module: m.id, p_factor: f });
    setBusy(false);
    if (error) { toast(`No se pudo aplicar el factor: ${error.message}`); return; }
    toast(`Factor ×${f ?? projFactor} aplicado a ${n} tarea${n === 1 ? '' : 's'}; la etapa se reprogramó.`);
    await reload(); onClose();
  };
  return (
    <Modal title={`Factor de duración · ${L.moduleName(m)}`} onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        <p className="pm-help">Cada tarea creada desde plantilla guarda su duración estándar ideal. Su duración real = estándar × factor, redondeada hacia arriba en días hábiles; luego la etapa se reprograma con las predecesoras. Las tareas ya entregadas y las creadas a mano (sin duración estándar) no cambian.</p>
        <label className="pm-check"><input type="radio" checked={!custom} onChange={() => setCustom(false)} />
          Usar el del proyecto: <b>×{projFactor ?? '…'}</b>
          <span style={{ color: 'var(--ink-3)' }}>({cx ? `complejidad ${cx.level} · ${cx.name}` : 'sin complejidad'}, {seg ? seg.name : 'sin segmento'})</span>
        </label>
        <label className="pm-check"><input type="radio" checked={custom} onChange={() => setCustom(true)} />Personalizado para esta etapa
          <input className="pm-input" style={{ width: 90 }} type="number" step="0.05" min="0.1" max="5" value={val} disabled={!custom} onChange={(e) => setVal(e.target.value)} aria-label="Factor personalizado" />
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pm-btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Aplicando…' : 'Aplicar y reprogramar'}</button>
        </div>
      </div>
    </Modal>
  );
}
