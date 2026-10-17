'use client';

import { DONE, fmtDate, personName, todayIso, type Module, type Priority, type Project, type WorkItem } from '@/lib/pm/data';
import { Avatar, Field, Icon, PRIORITY_LABEL, PriorityIcon, StateIcon } from '@/components/pm/ui';
import { CLASS_LABEL, variance, type Lk, type Pm } from './shared';
import { Select } from '../Select';
import { DateField } from '../DateField';
import { Comments, FavStar, History } from '../Social';
import { useState } from 'react';

// ---------------------------------------------------------------------------
export function ItemPanel({ w, project, modules, pmc, L, onClose }: { w: WorkItem; project: Project; modules: Module[]; pmc: Pm; L: Lk; onClose: () => void }) {
  const { data, mutate, toast } = pmc;
  const [tab, setTab] = useState<'comments' | 'history'>('comments');
  if (!data) return null;
  const mod = modules.find((m) => m.id === w.module_id);
  const deliv = data.deliverables.get(w.id);
  const done = DONE.includes(L.groupOf(w.state_id));
  const v = variance(data, w, done);
  const assignee = (data.assignees.get(w.id) || [])[0] || '';
  const support = data.support.get(w.id) || [];
  const addSupport = (pid: string) => {
    if (!pid || support.includes(pid) || pid === assignee) return;
    void mutate((d) => { d.support.set(w.id, [...(d.support.get(w.id) || []), pid]); },
      (pm) => pm.from('work_item_assignees').insert({ work_item_id: w.id, person_id: pid, kind: 'support' }), 'No se pudo agregar el apoyo');
  };
  const removeSupport = (pid: string) =>
    void mutate((d) => { d.support.set(w.id, (d.support.get(w.id) || []).filter((x) => x !== pid)); },
      (pm) => pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('person_id', pid).eq('kind', 'support'), 'No se pudo quitar el apoyo');
  const upd = (patch: Partial<WorkItem>, label = 'No se pudo guardar') => pmc.saveRow('work_items', w.id, patch as Record<string, unknown>, label);
  const updDeliv = (patch: Record<string, unknown>) =>
    mutate((d) => { const cur = d.deliverables.get(w.id); if (cur) d.deliverables.set(w.id, { ...cur, ...patch }); },
      (pm) => pm.from('deliverable_details').update(patch).eq('work_item_id', w.id), 'No se pudo guardar el entregable');
  const holidaysIn = (() => {
    if (!v) return [];
    const [a, b] = [v.planned, v.kind === 'real' ? w.actual_end! : todayIso()].sort();
    return [...data.holidays].filter((h) => h > a && h <= b).sort();
  })();
  const remove = () => {
    void upd({ deleted_at: new Date().toISOString() } as Partial<WorkItem>, 'No se pudo eliminar').then((ok) => {
      if (!ok) return;
      void pmc.reload();
      onClose();
      toast(`Ítem ${project.identifier}-${w.sequence_id} eliminado`, () => {
        void pmc.sb?.schema('pm').from('work_items').update({ deleted_at: null }).eq('id', w.id).then(() => pmc.reload());
      });
    });
  };

  return (
    <aside className="pm-panel" aria-label="Detalle del ítem" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{project.identifier}-{w.sequence_id} · {CLASS_LABEL[w.class] || w.class}</span>
        <span style={{ marginLeft: 'auto' }}><FavStar entity="work_item" id={w.id} label={`${project.identifier}-${w.sequence_id}`} /></span>
        <button type="button" className="pm-icon-btn" aria-label="Eliminar ítem" title="Eliminar ítem" onClick={remove}>
          <Icon d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
        </button>
        <button type="button" className="pm-icon-btn" aria-label="Cerrar detalle" onClick={onClose}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
      </div>
      <div>
        <input className="pm-ghost-input" aria-label="Nombre" defaultValue={w.name} style={{ fontSize: 16, fontWeight: 600 }}
          onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== w.name) void upd({ name }); }} />
        <textarea className="pm-ghost-input" aria-label="Descripción" defaultValue={w.description || ''} rows={4} placeholder="Agregar descripción…"
          style={{ marginTop: 4, resize: 'vertical', lineHeight: 1.5, color: 'var(--ink-2)' }}
          onBlur={(e) => { const description = e.target.value.trim() || null; if (description !== w.description) void upd({ description }); }} />
      </div>

      <dl className="pm-props">
        <dt>Tipo</dt>
        <dd>
          <Select variant="inline" size="sm" ariaLabel="Tipo" value={data.itemTypes.find((t) => t.class === w.class)?.id || ''}
            options={data.itemTypes.filter((t) => t.class !== 'epic' || w.class === 'epic').map((t) => ({ value: t.id, label: t.name }))}
            onChange={(val) => {
            const t = data.itemTypes.find((x) => x.id === val); if (!t || !pmc.sb) return;
            if (w.class === 'deliverable' && t.class !== 'deliverable' && (deliv?.committed_due || deliv?.sheets_planned)) {
              if (!window.confirm('Al dejar de ser Entregable se pierden la fecha planillada y el conteo de planos. ¿Continuar?')) return;
            }
            void pmc.sb.schema('pm').rpc('set_item_type', { p_item: w.id, p_type: t.id }).then(({ error }) => {
              if (error) toast(`No se pudo cambiar el tipo: ${error.message}`); else { toast(`Ahora es ${t.name}`); void pmc.reload(); }
            });
          }} />
        </dd>
        <dt>Estado</dt>
        <dd style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <StateIcon group={L.groupOf(w.state_id)} />
          <Select variant="inline" size="sm" ariaLabel="Estado" value={w.state_id} options={L.statesOf('work_item').map((s) => ({ value: s.id, label: s.name }))}
            onChange={(val) => { const st = L.state.get(val); void upd({ state_id: val, ...(st?.group === 'completed' ? { progress: 100 } : {}) }); }} />
        </dd>
        <dt>Prioridad</dt>
        <dd style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <PriorityIcon p={w.priority} />
          <Select<Priority> variant="inline" size="sm" ariaLabel="Prioridad" value={w.priority} onChange={(val) => void upd({ priority: val })}
            options={(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
        </dd>
        <dt>Responsable</dt>
        <dd>
          <Select variant="inline" size="sm" ariaLabel="Responsable" value={assignee} searchable
            options={[{ value: '', label: 'Sin asignar' }, ...data.people.map((p) => ({ value: p.id, label: personName(p) }))]}
            onChange={(pid) => {
            void mutate((d) => { d.assignees.set(w.id, pid ? [pid] : []); if (pid) d.support.set(w.id, (d.support.get(w.id) || []).filter((x) => x !== pid)); },
              async (pm) => {
                const del = await pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('kind', 'owner');
                if (del.error || !pid) return del;
                if (support.includes(pid)) {
                  const ds = await pm.from('work_item_assignees').delete().eq('work_item_id', w.id).eq('person_id', pid);
                  if (ds.error) return ds;
                }
                return pm.from('work_item_assignees').insert({ work_item_id: w.id, person_id: pid, kind: 'owner' });
              }, 'No se pudo cambiar el responsable');
          }} />
        </dd>
        <dt>Apoyo</dt>
        <dd style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', padding: '3px 0' }}>
          {support.map((pid) => { const p = L.person.get(pid); return (
            <span key={pid} className="pm-person-chip">
              <Avatar name={personName(p)} id={pid} color={p?.color} size={16} />{personName(p)}
              <button type="button" aria-label={`Quitar a ${personName(p)} del apoyo`} onClick={() => removeSupport(pid)}>×</button>
            </span>
          ); })}
          <Select variant="inline" size="sm" ariaLabel="Agregar apoyo" value="" onChange={addSupport} searchable placeholder={support.length ? '+ Agregar' : 'Agregar persona de apoyo'}
            options={data.people.filter((p) => p.id !== assignee && !support.includes(p.id)).map((p) => ({ value: p.id, label: personName(p) }))} />
        </dd>
        <dt>Etapa</dt>
        <dd>
          <Select variant="inline" size="sm" ariaLabel="Etapa" value={w.module_id || ''} onChange={(val) => void upd({ module_id: val || null })}
            options={[{ value: '', label: 'Sin etapa' }, ...modules.map((m) => ({ value: m.id, label: L.moduleName(m) }))]} />
        </dd>
      </dl>

      <div className="pm-card">
        <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginBottom: 8 }}>Fechas</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px', rowGap: 6, alignItems: 'center' }}>
          {deliv && (<>
            <span>Planillada (línea base)</span>
            <DateField size="sm" className="pm-sel-block" value={deliv.committed_due} ariaLabel="Planillada (línea base)"
              onChange={(v2) => { if (v2 !== deliv.committed_due) void updDeliv({ committed_due: v2 }); }} />
          </>)}
          <span>Inicio</span>
          <DateField size="sm" className="pm-sel-block" value={w.start_date} ariaLabel="Inicio"
            onChange={(v2) => { if (v2 !== w.start_date) void upd({ start_date: v2 }); }} />
          <span>Vigente</span>
          <DateField size="sm" className="pm-sel-block" value={w.target_date} ariaLabel="Vigente"
            onChange={(v2) => { if (v2 !== w.target_date) void upd({ target_date: v2 }); }} />
          <span>Entrega real</span>
          <DateField size="sm" className="pm-sel-block" value={w.actual_end} ariaLabel="Entrega real"
            onChange={(v2) => { if (v2 !== w.actual_end) void upd({ actual_end: v2 }); }} />
        </div>
        {v && (
          <>
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--grid-line)', display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--ink-3)' }}>{v.kind === 'late' ? 'Atraso a hoy' : 'Variación'}</span>
              <b style={{ color: v.days > 0 ? (v.kind === 'late' ? 'var(--red)' : 'var(--orange)') : 'var(--green)' }}>
                {v.days > 0 ? '+' : ''}{v.days} días hábiles
              </b>
            </div>
            {holidaysIn.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>No cuenta{holidaysIn.length > 1 ? 'n' : ''} {holidaysIn.map((h) => fmtDate(h)).join(', ')} (festivo).</div>}
          </>
        )}
        {done && !w.actual_end && <div style={{ fontSize: 11.5, color: 'var(--orange)', marginTop: 8 }}>Terminado sin fecha real de entrega.</div>}
      </div>

      {deliv && (
        <div className="pm-card">
          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginBottom: 8 }}>Planos</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {([['sheets_planned', 'Planeados'], ['sheets_delivered', 'Entregados'], ['sheets_changed', 'Con cambios']] as const).map(([k, label]) => (
              <Field key={k} label={label}>
                <input type="number" min={0} className="pm-input" defaultValue={deliv[k] ?? ''}
                  onBlur={(e) => { const n = e.target.value === '' ? null : Number(e.target.value); if (n !== deliv[k]) void updDeliv({ [k]: n }); }} />
              </Field>
            ))}
          </div>
        </div>
      )}
      {mod && <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Etapa {L.moduleName(mod)} · {L.state.get(mod.state_id)?.name}</div>}
      <div>
        <div role="tablist" aria-label="Conversación e historial" className="pm-chips" style={{ marginBottom: 10 }}>
          <button type="button" role="tab" className="pm-chip" aria-selected={tab === 'comments'} aria-pressed={tab === 'comments'} onClick={() => setTab('comments')}>Comentarios</button>
          <button type="button" role="tab" className="pm-chip" aria-selected={tab === 'history'} aria-pressed={tab === 'history'} onClick={() => setTab('history')}>Historial</button>
        </div>
        {tab === 'comments' ? <Comments itemId={w.id} /> : <History itemId={w.id} />}
      </div>
    </aside>
  );
}
