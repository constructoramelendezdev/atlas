'use client';

import { useState } from 'react';
import { useStore } from '@/state/store';
import {
  ACCENT,
  CATEGORY_OPTS,
  COLOR_NAMES,
  PC,
  ROLE_OPTS,
  type ColorKey,
} from '@/lib/design/tokens';
import { cancelBtn, inp, lbl, primaryBtn, xBtn } from './ui';

const SQL_PREVIEW = `-- Esquema del rastreador de proyectos Atlas (resumen)
-- El SQL completo con RLS está en supabase/migrations/0001_init.sql
create table staff (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique references auth.users(id),
  name text not null, role text, email text unique,
  access text default 'staff', capacity int default 40, color text);
create table projects (
  id uuid primary key default gen_random_uuid(),
  code text, name text not null, client text, category text,
  status text default 'Active', color text,
  start_date date, end_date date);
create table phases (id uuid primary key, project_id uuid references projects(id),
  key text, name text, start_date date, end_date date, progress int);
create table milestones (id uuid primary key, project_id uuid references projects(id),
  phase_key text, title text, due_date date, done boolean);
create table deliverables (id uuid primary key, project_id uuid references projects(id),
  phase_key text, title text, due_date date, done boolean, assignee uuid references staff(id));
create table allocations (id uuid primary key, staff_id uuid references staff(id),
  project_id uuid references projects(id), week date, hours numeric);
-- RLS: lectura para usuarios autenticados; escritura admin-only
-- (staff/proyectos/fases) y editor (hitos/entregables). Ver 0001_init.sql.`;

export default function ModalLayer() {
  const {
    modal,
    form,
    itemKind,
    store,
    source,
    isAdmin,
    setForm,
    closeModal,
    submitProject,
    submitStaff,
    submitItem,
    setSelectedProjectId,
  } = useStore();
  const [showSql, setShowSql] = useState(false);

  if (!modal) return null;

  const isEdit = !!form.id;

  const overlay: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    background: 'rgba(20,18,16,.42)',
    backdropFilter: 'blur(2px)',
    zIndex: 60,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    animation: 'overlayin .15s ease',
  };
  const cardStyle: React.CSSProperties = {
    background: '#fff',
    borderRadius: 18,
    padding: '26px 28px',
    width: modal === 'connect' ? 560 : 480,
    maxWidth: '94vw',
    maxHeight: '88vh',
    overflow: 'auto',
    boxShadow: '0 24px 70px rgba(0,0,0,.3)',
    animation: 'fadein .18s ease',
  };
  const header = (t: string) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
      <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: -0.3 }}>{t}</div>
      <button onClick={closeModal} title="Cerrar" style={xBtn}>
        ✕
      </button>
    </div>
  );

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
                      <button
                        key={k}
                        onClick={() => setForm({ color: k })}
                        title={COLOR_NAMES[k]}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          background: PC[k].base,
                          border: `2.5px solid ${form.color === k ? '#1A1A1A' : 'transparent'}`,
                          cursor: 'pointer',
                        }}
                      />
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
                    {CATEGORY_OPTS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Fecha de inicio</label>
                  <input value={form.start || ''} onChange={(e) => setForm({ start: e.target.value })} type="date" style={inp} />
                </div>
                <div>
                  <label style={lbl}>Fecha de fin</label>
                  <input value={form.end || ''} onChange={(e) => setForm({ end: e.target.value })} type="date" style={inp} />
                </div>
              </div>
              {isEdit ? (
                <div>
                  <label style={lbl}>Estado</label>
                  <select value={form.status || 'Active'} onChange={(e) => setForm({ status: e.target.value })} style={inp}>
                    <option value="Active">Activo</option>
                    <option value="Paused">Pausado</option>
                    <option value="Completed">Completado</option>
                  </select>
                </div>
              ) : (
                <div style={{ fontSize: 11.5, color: '#a39e97', background: '#FAFAF8', border: '1px solid #F0EEE9', borderRadius: 9, padding: '10px 12px' }}>
                  Se generarán las fases activas del flujo sobre este cronograma. Podrás renombrarlas o editarlas en Ajustes.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 22 }}>
              <button onClick={closeModal} style={cancelBtn}>
                Cancelar
              </button>
              <button
                onClick={() => {
                  const id = submitProject();
                  if (id) setSelectedProjectId(id);
                }}
                style={primaryBtn}
              >
                {isEdit ? 'Guardar cambios' : 'Crear proyecto'}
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
                <input value={form.email || ''} onChange={(e) => setForm({ email: e.target.value })} placeholder="nombre@constructora.com" style={inp} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Rol</label>
                  <select value={form.role || 'Diseñador'} onChange={(e) => setForm({ role: e.target.value })} style={inp}>
                    {ROLE_OPTS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Capacidad semanal (h)</label>
                  <input value={form.capacity ?? 40} onChange={(e) => setForm({ capacity: e.target.value })} type="number" className="mono" style={inp} />
                </div>
              </div>
              <div>
                <label style={lbl}>Acceso a la app</label>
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
                    <button
                      key={k}
                      onClick={() => setForm({ scolor: PC[k].base })}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        background: PC[k].base,
                        border: `2.5px solid ${form.scolor === PC[k].base ? '#1A1A1A' : 'transparent'}`,
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 22 }}>
              <button onClick={closeModal} style={cancelBtn}>
                Cancelar
              </button>
              <button onClick={submitStaff} style={primaryBtn}>
                {isEdit ? 'Guardar cambios' : 'Agregar'}
              </button>
            </div>
          </>
        )}

        {modal === 'newItem' && (
          <>
            {header(itemKind === 'deliverable' ? 'Nuevo entregable' : 'Nuevo hito')}
            <div style={{ display: 'grid', gap: 15 }}>
              <div>
                <label style={lbl}>Título</label>
                <input
                  value={form.name || ''}
                  onChange={(e) => setForm({ name: e.target.value })}
                  placeholder={itemKind === 'deliverable' ? 'p. ej. Set de licencia' : 'p. ej. Revisión 50%'}
                  style={inp}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={lbl}>Fase</label>
                  <select value={form.phase || store.phases[0]?.key} onChange={(e) => setForm({ phase: e.target.value })} style={inp}>
                    {store.phases.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Fecha límite</label>
                  <input value={form.start || ''} onChange={(e) => setForm({ start: e.target.value })} type="date" style={inp} />
                </div>
              </div>
              {itemKind === 'deliverable' && (
                <div>
                  <label style={lbl}>Responsable</label>
                  <select value={form.assignee || store.staff[0]?.id} onChange={(e) => setForm({ assignee: e.target.value })} style={inp}>
                    {store.staff.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} · {o.role}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 22 }}>
              <button onClick={closeModal} style={cancelBtn}>
                Cancelar
              </button>
              <button onClick={submitItem} style={primaryBtn}>
                Agregar
              </button>
            </div>
          </>
        )}

        {modal === 'connect' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: -0.3 }}>Conexión con Supabase</div>
              <button onClick={closeModal} title="Cerrar" style={xBtn}>
                ✕
              </button>
            </div>
            <div style={{ fontSize: 12.5, color: '#8d8983', marginBottom: 18, lineHeight: 1.5 }}>
              La conexión se configura con variables de entorno (<span className="mono">NEXT_PUBLIC_SUPABASE_URL</span> y{' '}
              <span className="mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</span>). El acceso a los datos lo protege Row Level Security según tu rol.
            </div>
            {source === 'supabase' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#E8F5EF', border: '1px solid #BCE3D2', borderRadius: 10, padding: '12px 14px', marginBottom: 16 }}>
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#1E9E6A' }} />
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#0A6553' }}>Conectado a Supabase · leyendo y escribiendo en la base de datos</div>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#FBEFD8', border: '1px solid #F1DDB0', borderRadius: 10, padding: '12px 14px', marginBottom: 16 }}>
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#b3aea7' }} />
                <div style={{ fontSize: 12.5, fontWeight: 600, color: '#9A5A00' }}>
                  Modo local — mostrando datos de ejemplo. Configura las variables de entorno y corre la migración para conectar.
                </div>
              </div>
            )}
            <div style={{ fontSize: 12, color: '#8d8983', lineHeight: 1.6 }}>
              1. Corre <span className="mono">supabase/migrations/0001_init.sql</span> y <span className="mono">0002_seed.sql</span> en tu proyecto.
              <br />
              2. Los roles Admin / Editor / Lector se definen en la tabla <span className="mono">staff.access</span> por usuario.
              {isAdmin ? '' : ' Solo Admin puede editar la configuración.'}
            </div>
            <div style={{ display: 'flex', marginTop: 16 }}>
              <button
                onClick={() => setShowSql((s) => !s)}
                style={{ marginLeft: 'auto', border: 'none', background: 'transparent', fontSize: 12, fontWeight: 600, color: ACCENT, cursor: 'pointer' }}
              >
                {showSql ? 'Ocultar esquema SQL' : 'Ver esquema SQL'}
              </button>
            </div>
            {showSql && (
              <pre
                className="mono"
                style={{ marginTop: 14, background: '#1B1917', color: '#E8E6E1', borderRadius: 10, padding: 14, fontSize: 10.5, lineHeight: 1.55, overflow: 'auto', maxHeight: 240, whiteSpace: 'pre-wrap' }}
              >
                {SQL_PREVIEW}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
}
