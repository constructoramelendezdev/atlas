'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { CATEGORY_OPTS, COLOR_NAMES, PC, ROLE_OPTS, type ColorKey } from '@/lib/design/tokens';
import { cancelBtn, inp, lbl, primaryBtn, xBtn } from './ui';

export default function ModalLayer() {
  const {
    store, modal, form, importPreview, importing, importError,
    setForm, closeModal, submitProject, submitStaff, importSchedule, clearImport, useTemplateForProject,
  } = useStore();
  const scheduleTemplates = store.templates.filter((t) => t.kind === 'schedule');
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  if (!modal) return null;
  const isEdit = !!form.id;

  const overlay: React.CSSProperties = {
    position: 'fixed', inset: 0, background: 'rgba(20,18,16,.42)', backdropFilter: 'blur(2px)',
    zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'overlayin .15s ease',
  };
  const cardStyle: React.CSSProperties = {
    background: '#fff', borderRadius: 18, padding: '26px 28px', width: 480, maxWidth: '94vw',
    maxHeight: '88vh', overflow: 'auto', boxShadow: '0 24px 70px rgba(0,0,0,.3)', animation: 'fadein .18s ease',
  };
  const header = (t: string) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
      <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: -0.3 }}>{t}</div>
      <button onClick={closeModal} title="Cerrar" style={xBtn}>✕</button>
    </div>
  );

  const doCreate = async () => {
    setBusy(true);
    const id = await submitProject();
    setBusy(false);
    if (id) router.push(`/projects/${id}`);
  };

  return (
    <div onClick={closeModal} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
        {modal === 'project' && (
          <>
            {header(isEdit ? 'Editar proyecto' : 'Nuevo proyecto')}
            <div style={{ display: 'grid', gap: 15 }}>
              <div>
                <label style={lbl}>Nombre del proyecto</label>
                <input value={form.name || ''} onChange={(e) => setForm({ name: e.target.value })} placeholder="p. ej. Torre Meléndez Sur" style={inp} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Número</label>
                  <input value={form.code || ''} onChange={(e) => setForm({ code: e.target.value })} className="mono" style={inp} />
                </div>
                <div>
                  <label style={lbl}>Color</label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 6 }}>
                    {(Object.keys(PC) as ColorKey[]).map((k) => (
                      <button key={k} onClick={() => setForm({ color: k })} title={COLOR_NAMES[k]}
                        style={{ width: 30, height: 30, borderRadius: 8, background: PC[k].base, border: `2.5px solid ${form.color === k ? '#1A1A1A' : 'transparent'}`, cursor: 'pointer' }} />
                    ))}
                  </div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Cliente</label>
                  <input value={form.client || ''} onChange={(e) => setForm({ client: e.target.value })} placeholder="Nombre del cliente" style={inp} />
                </div>
                <div>
                  <label style={lbl}>Categoría</label>
                  <select value={form.category || 'Residencial'} onChange={(e) => setForm({ category: e.target.value })} style={inp}>
                    {CATEGORY_OPTS.map((o) => (<option key={o} value={o}>{o}</option>))}
                  </select>
                </div>
              </div>

              {!isEdit && (
                <div style={{ border: '1px dashed #D8D5CF', borderRadius: 12, padding: 14, background: '#FAFAF8' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Importar cronograma (PDF)</div>
                  <div style={{ fontSize: 11.5, color: '#9a958e', marginBottom: 10 }}>
                    Sube el cronograma de MS Project. Se crearán automáticamente las fases, subfases y tareas del equipo de diseño <b>(GDIS)</b>.
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/pdf"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void importSchedule(f, 'GDIS');
                    }}
                  />
                  {!importPreview ? (
                    <button
                      onClick={() => fileRef.current?.click()}
                      disabled={importing}
                      style={{ ...cancelBtn, height: 38, opacity: importing ? 0.6 : 1 }}
                    >
                      {importing ? 'Leyendo PDF…' : '⬆ Subir cronograma PDF'}
                    </button>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#E8F5EF', border: '1px solid #BCE3D2', borderRadius: 9, padding: '10px 12px' }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0A6553' }}>
                        ✓ {importPreview.taskCount} tareas GDIS · {importPreview.nodes.length} fases
                      </span>
                      <button onClick={clearImport} style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: '#0A6553', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}>Quitar</button>
                    </div>
                  )}
                  {importPreview && (
                    <div style={{ marginTop: 10, maxHeight: 130, overflow: 'auto', fontSize: 11.5, color: '#6b6760' }}>
                      {importPreview.nodes.map((n, i) => (
                        <div key={i} style={{ padding: '3px 0' }}>
                          ■ {n.title} <span style={{ color: '#a39e97' }}>({n.children.length} subfases)</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {importError && (
                    <div style={{ marginTop: 10, fontSize: 11.5, color: '#A8121A', background: '#FCE7E8', borderRadius: 8, padding: '9px 12px' }}>{importError}</div>
                  )}
                  {scheduleTemplates.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      <label style={lbl}>…o usa una plantilla de cronograma</label>
                      <select defaultValue="" onChange={(e) => e.target.value && useTemplateForProject(e.target.value)} style={inp}>
                        <option value="">Elegir plantilla…</option>
                        {scheduleTemplates.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 22 }}>
              <button onClick={closeModal} style={cancelBtn}>Cancelar</button>
              <button onClick={doCreate} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
                {busy ? 'Creando…' : isEdit ? 'Guardar cambios' : importPreview ? 'Crear con cronograma' : 'Crear proyecto'}
              </button>
            </div>
          </>
        )}

        {modal === 'staff' && (
          <>
            {header(isEdit ? 'Editar personal' : 'Nuevo personal')}
            <div style={{ display: 'grid', gap: 15 }}>
              <div>
                <label style={lbl}>Nombre completo</label>
                <input value={form.name || ''} onChange={(e) => setForm({ name: e.target.value })} placeholder="p. ej. Camila Restrepo" style={inp} />
              </div>
              <div>
                <label style={lbl}>Correo</label>
                <input value={form.email || ''} onChange={(e) => setForm({ email: e.target.value })} placeholder="nombre@constructoramelendez.com" style={inp} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Rol en el equipo</label>
                  <select value={form.role || store.roles[0]?.name || 'Diseñador'} onChange={(e) => setForm({ role: e.target.value })} style={inp}>
                    {(store.roles.length ? store.roles.map((r) => r.name) : ROLE_OPTS).map((o) => (<option key={o} value={o}>{o}</option>))}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Capacidad semanal (h)</label>
                  <input value={form.capacity ?? 42} onChange={(e) => setForm({ capacity: e.target.value })} type="number" className="mono" style={inp} />
                </div>
              </div>
              <div>
                <label style={lbl}>Rol del sistema</label>
                <select value={form.access || 'staff'} onChange={(e) => setForm({ access: e.target.value })} style={inp}>
                  <option value="staff">Editor — edita sus tareas y horas</option>
                  <option value="admin">Admin — acceso total</option>
                  <option value="viewer">Lector — solo lectura</option>
                </select>
              </div>
              <div>
                <label style={lbl}>Color</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                  {(Object.keys(PC) as ColorKey[]).map((k) => (
                    <button key={k} onClick={() => setForm({ scolor: PC[k].base })}
                      style={{ width: 30, height: 30, borderRadius: 8, background: PC[k].base, border: `2.5px solid ${form.scolor === PC[k].base ? '#1A1A1A' : 'transparent'}`, cursor: 'pointer' }} />
                  ))}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 22 }}>
              <button onClick={closeModal} style={cancelBtn}>Cancelar</button>
              <button onClick={submitStaff} style={primaryBtn}>{isEdit ? 'Guardar cambios' : 'Agregar'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
