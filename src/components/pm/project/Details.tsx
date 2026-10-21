'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { personName, type Priority, type Project } from '@/lib/pm/data';
import { Field, Modal, PRIORITY_LABEL } from '@/components/pm/ui';
import { type Lk, type Pm } from './shared';
import { Select } from '../Select';
import { DateField } from '../DateField';

// ---------------------------------------------------------------------------
export function Details({ project, pmc, L }: { project: Project; pmc: Pm; L: Lk }) {
  const { data, toast } = pmc;
  const router = useRouter();
  const [confirmDel, setConfirmDel] = useState(false);
  const [typed, setTyped] = useState('');
  if (!data) return null;
  const isAdmin = data.members.get(data.me?.id || '')?.role === 'admin';
  const cancelled = L.statesOf('project').find((s) => s.group === 'cancelled');
  const upd = (patch: Partial<Project>) => pmc.saveRow('projects', project.id, patch as Record<string, unknown>, 'No se pudo guardar el proyecto');
  const sel = (label: string, value: string | null, options: { id: string; name: string }[], key: keyof Project) => (
    <Field label={label}>
      <Select className="pm-sel-block" value={value || ''} onChange={(v) => void upd({ [key]: v || null } as Partial<Project>)}
        options={[{ value: '', label: '—' }, ...options.map((o) => ({ value: o.id, label: o.name }))]} />
    </Field>
  );
  const lk = (kind: string) => data.lookups.filter((l) => l.kind === kind).map((l) => ({ id: l.id, name: l.name }));
  const archive = () => {
    void upd({ deleted_at: new Date().toISOString() } as Partial<Project>).then((ok) => {
      if (!ok) return;
      toast(`Proyecto «${project.name}» eliminado`, () => {
        void pmc.sb?.schema('pm').from('projects').update({ deleted_at: null }).eq('id', project.id).then(() => pmc.reload());
      });
      void pmc.reload();
      router.push('/proyectos');
    });
  };
  return (
    <div className="pm-page">
      <div style={{ maxWidth: 760, padding: '20px', display: 'grid', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <Field label="Nombre"><input className="pm-input" defaultValue={project.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== project.name) void upd({ name: v }); }} /></Field>
          <Field label="Prefijo de códigos (TFE2 → TFE2-14)"><input id="p-ident" className="pm-input mono" defaultValue={project.identifier} maxLength={10}
            onBlur={(e) => {
              const v = e.target.value.trim().toUpperCase();
              if (!v || v === project.identifier) return;
              if (!/^[A-Z][A-Z0-9]{1,9}$/.test(v)) { toast('El prefijo debe empezar con letra y tener de 2 a 10 letras o números, sin espacios.'); e.target.value = project.identifier; return; }
              if (data.projects.some((p) => p.id !== project.id && p.identifier === v)) { toast(`El prefijo ${v} ya lo usa otro proyecto.`); e.target.value = project.identifier; return; }
              void upd({ identifier: v }).then((ok) => { if (ok) toast(`Los códigos de este proyecto ahora empiezan por ${v}-. El número de cada ítem no cambia.`); });
            }} /></Field>
          <Field label="Código"><input className="pm-input" defaultValue={project.code || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.code) void upd({ code: v }); }} /></Field>
          {sel('Estado', project.state_id, L.statesOf('project').map((s) => ({ id: s.id, name: s.name })), 'state_id')}
          <Field label="Prioridad">
            <Select<Priority> className="pm-sel-block" value={project.priority} onChange={(v) => void upd({ priority: v })}
              options={(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
          </Field>
          {sel('Líder', project.lead_id, data.people.map((p) => ({ id: p.id, name: personName(p) })), 'lead_id')}
          {sel('Macroproyecto', project.macroproject_id, data.macroprojects, 'macroproject_id')}
          {sel('Tipo de proyecto', project.project_type_id, lk('project_type'), 'project_type_id')}
          {sel('Segmento', project.segment_id, lk('segment'), 'segment_id')}
          <Field label="Complejidad">
            <Select className="pm-sel-block" value={project.complexity_level == null ? '' : String(project.complexity_level)} onChange={(v) => void upd({ complexity_level: v ? Number(v) : null })}
              options={[{ value: '', label: '—' }, ...data.complexity.map((c) => ({ value: String(c.level), label: `${c.level} · ${c.name}`, hint: c.description || undefined }))]} />
          </Field>
          <Field label="Inicio"><DateField className="pm-sel-block" value={project.start_date} onChange={(v) => { if (v !== project.start_date) void upd({ start_date: v }); }} /></Field>
          <Field label="Fecha objetivo"><DateField className="pm-sel-block" value={project.target_date} onChange={(v) => { if (v !== project.target_date) void upd({ target_date: v }); }} /></Field>
        </div>
        <Field label="Nota de complejidad"><input className="pm-input" defaultValue={project.complexity_note || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.complexity_note) void upd({ complexity_note: v }); }} /></Field>
        <Field label="Descripción"><textarea className="pm-input" rows={4} defaultValue={project.description || ''} onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== project.description) void upd({ description: v }); }} /></Field>
        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>La complejidad y el segmento ajustan la duración estándar de las tareas al aplicar plantillas de etapa.</div>
        <RenumberCard project={project} pmc={pmc} />
        <div className="pm-card" style={{ display: 'grid', gap: 8 }}>
          <b style={{ fontSize: 13 }}>Cerrar el proyecto</b>
          <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
            Si el proyecto no sigue, cámbialo a <b>{cancelled?.name || 'Cancelado'}</b>: deja de contar en carga y vencidos, pero conserva todo lo trabajado (ítems, versiones, actividad).
          </span>
          {cancelled && project.state_id !== cancelled.id && (
            <div><button type="button" className="pm-btn" onClick={() => void upd({ state_id: cancelled.id })}>Marcar como {cancelled.name}</button></div>
          )}
          {isAdmin && (
            <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
              ¿Era un proyecto de prueba? <button type="button" className="pm-textbtn" style={{ color: 'var(--red)' }} onClick={() => setConfirmDel(true)}>Eliminarlo</button> (solo administradores).
            </span>
          )}
        </div>
        {confirmDel && (
          <Modal title="Eliminar proyecto" onClose={() => setConfirmDel(false)}>
            <div style={{ display: 'grid', gap: 12, width: 420 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-2)' }}>
                Desaparece de todas las vistas junto con sus etapas, ítems y asignaciones, y en 90 días se borra definitivamente. Úsalo solo para proyectos de prueba; para un proyecto real que se detiene, márcalo como {cancelled?.name || 'Cancelado'}.
              </p>
              <Field label={`Escribe ${project.identifier} para confirmar`}>
                <input className="pm-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
              </Field>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="pm-btn" onClick={() => setConfirmDel(false)}>Cancelar</button>
                <button type="button" className="pm-btn primary" disabled={typed.trim().toUpperCase() !== project.identifier.toUpperCase()} onClick={() => { setConfirmDel(false); archive(); }}>Eliminar</button>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}

export function RenumberCard({ project, pmc }: { project: Project; pmc: Pm }) {
  const { data, sb, toast, reload } = pmc;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const live = data.items.filter((w) => w.project_id === project.id);
  const max = Math.max(0, ...live.map((w) => w.sequence_id));
  const run = async () => {
    if (!sb) return;
    setBusy(true);
    const { data: n, error } = await sb.schema('pm').rpc('renumber_project', { p_project: project.id });
    setBusy(false); setConfirm(false);
    if (error) { toast(`No se pudo renumerar: ${error.message}`); return; }
    toast(`Códigos renumerados: ${project.identifier}-1 a ${project.identifier}-${n}`);
    await reload();
  };
  return (
    <div className="pm-card" style={{ display: 'grid', gap: 8 }}>
      <b style={{ fontSize: 13 }}>Códigos de los ítems</b>
      <span className="pm-help">
        Hay {live.length} ítems y el código más alto es {project.identifier}-{max}. Los números no se reutilizan: los saltos vienen de ítems y etapas eliminados.
        Renumerar los deja de {project.identifier}-1 a {project.identifier}-{live.length} en el orden de la lista. Hazlo solo antes de que los códigos se usen en correos, planos o actas: después rompería esas referencias.
      </span>
      <div><button type="button" className="pm-btn" disabled={live.length === max} onClick={() => setConfirm(true)}>Renumerar códigos…</button></div>
      {confirm && (
        <Modal title="Renumerar códigos" onClose={() => setConfirm(false)}>
          <p style={{ margin: '0 0 14px', color: 'var(--ink-2)' }}>Todos los ítems de {project.name} cambiarán de código. Esta acción no se puede deshacer desde la app.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="pm-btn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button type="button" className="pm-btn primary" disabled={busy} onClick={() => void run()}>{busy ? 'Renumerando…' : 'Renumerar'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
