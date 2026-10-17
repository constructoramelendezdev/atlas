'use client';

import { useEffect, useRef, useState } from 'react';
import { useStore } from '@/state/store';
import { ACCENT, ACCESS_ES, ACCESS_PILL, tripleForHex, type Access } from '@/lib/design/tokens';
import { newActionBtn } from '@/components/ui';
import type { ParsedNode } from '@/lib/import/parseSchedule';

// filter a parsed tree by a set of excluded path-keys, applying title edits
function filterNodes(nodes: ParsedNode[], path: string, excluded: Set<string>, edits: Record<string, string>): ParsedNode[] {
  const out: ParsedNode[] = [];
  nodes.forEach((n, i) => {
    const key = path ? `${path}.${i}` : `${i}`;
    if (excluded.has(key)) return;
    out.push({ ...n, title: edits[key] ?? n.title, children: filterNodes(n.children, key, excluded, edits) });
  });
  return out;
}
function flatten(nodes: ParsedNode[], path = '', depth = 0): { key: string; node: ParsedNode; depth: number }[] {
  return nodes.flatMap((n, i) => {
    const key = path ? `${path}.${i}` : `${i}`;
    return [{ key, node: n, depth }, ...flatten(n.children, key, depth + 1)];
  });
}

export type SettingsSection = 'general' | 'phases' | 'roles' | 'personal';

export default function Settings({ section: controlled }: { section?: SettingsSection } = {}) {
  const {
    store,
    isAdmin,
    openNewStaff,
    openEditStaff,
    deleteStaff,
    renamePhase,
    setPhaseWeight,
    removePhase,
    addPhase,
    applyTemplate,
    saveTemplate,
    setBillableHours,
    templatePreview,
    importTemplate,
    clearTemplatePreview,
    saveScheduleTemplate,
    importing,
    addRole,
    renameRole,
    deleteRole,
    setRolePhaseHours,
    setPhaseDefaultRole,
    setRoleOverhead,
  } = useStore();

  const [npKey, setNpKey] = useState('');
  const [npName, setNpName] = useState('');
  const [tplName, setTplName] = useState('');
  const [hours, setHours] = useState(String(store.billableHoursPerWeek));
  const [schedName, setSchedName] = useState('');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newRole, setNewRole] = useState('');
  const [section, setSection] = useState<SettingsSection>(controlled || 'general');
  useEffect(() => { if (controlled) setSection(controlled); }, [controlled]);
  const SECTIONS: { k: typeof section; label: string }[] = [
    { k: 'general', label: 'General' },
    { k: 'phases', label: 'Fases y plantillas' },
    { k: 'roles', label: 'Roles' },
    { k: 'personal', label: 'Personal' },
  ];
  const fileRef = useRef<HTMLInputElement>(null);
  const rphOf = (role: string, key: string) => store.rolePhaseHours.find((r) => r.role === role && r.phaseKey === key)?.hours ?? '';

  const badge: React.CSSProperties = { fontSize: 10, fontWeight: 800, color: '#fff', background: ACCENT, borderRadius: 6, padding: '4px 7px', flex: '0 0 auto', minWidth: 46, textAlign: 'center' };
  const addBtn: React.CSSProperties = { height: 38, padding: '0 14px', border: 'none', borderRadius: 9, background: ACCENT, color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };
  const applyBtn: React.CSSProperties = { height: 32, padding: '0 13px', border: '1px solid #E2E0DB', borderRadius: 8, background: '#fff', fontSize: 12, fontWeight: 600, color: '#1A1A1A', cursor: 'pointer' };

  return (
    <div style={{ padding: '22px 24px 48px', maxWidth: 1100 }}>
      <div style={{ display: controlled ? 'none' : 'flex', gap: 4, background: '#fff', border: '1px solid #E7E5E0', borderRadius: 11, padding: 4, marginBottom: 18, width: 'fit-content' }}>
        {SECTIONS.map((t) => {
          const on = section === t.k;
          return (
            <button key={t.k} onClick={() => setSection(t.k)}
              style={{ border: 'none', background: on ? '#1A1A1A' : 'transparent', color: on ? '#fff' : '#6b6760', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
              {t.label}
            </button>
          );
        })}
      </div>

      {section === 'general' && (
      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Horas facturables por semana</div>
          <div style={{ fontSize: 12, color: '#9a958e', marginTop: 2 }}>Capacidad estándar del equipo. Se usa como base para la utilización y para el personal nuevo.</div>
        </div>
        <input value={hours} onChange={(e) => setHours(e.target.value)} type="number" className="mono"
          style={{ width: 80, height: 38, border: '1px solid #E2E0DB', borderRadius: 8, textAlign: 'center', fontSize: 14 }} />
        <span style={{ fontSize: 12, color: '#a39e97' }}>h/sem</span>
        <button onClick={() => setBillableHours(Number(hours))} style={addBtn}>Guardar</button>
      </div>
      )}

      {section === 'phases' && (<>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18, marginBottom: 18, alignItems: 'start' }}>
        {/* phases */}
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 3 }}>Fases del flujo de diseño</div>
          <div style={{ fontSize: 12, color: '#9a958e', marginBottom: 14 }}>Renombra, ajusta el peso o agrega fases. El peso define la proporción del cronograma.</div>
          {store.phases.map((ph, idx) => (
            <div key={ph.key + idx} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid #F4F2ED' }}>
              <span style={badge}>{idx + 1}</span>
              <input
                value={ph.name}
                onChange={(e) => renamePhase(idx, e.target.value)}
                disabled={false}
                style={{ flex: 1, height: 36, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 11px', fontSize: 13, background: isAdmin ? '#fff' : '#F6F5F2', color: '#1A1A1A' }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <input
                  value={Math.round(ph.w * 100)}
                  onChange={(e) => setPhaseWeight(idx, e.target.value)}
                  disabled={false}
                  className="mono"
                  style={{ width: 52, height: 36, border: '1px solid #E2E0DB', borderRadius: 8, textAlign: 'center', fontSize: 12, background: isAdmin ? '#fff' : '#F6F5F2' }}
                />
                <span style={{ fontSize: 12, color: '#a39e97' }}>%</span>
              </div>
              <select value={ph.defaultRole || ''} onChange={(e) => setPhaseDefaultRole(idx, e.target.value)}
                title="Rol responsable por defecto de esta fase"
                style={{ width: 128, height: 36, border: '1px solid #E2E0DB', borderRadius: 8, fontSize: 11.5, padding: '0 6px', background: '#fff' }}>
                <option value="">Rol por defecto…</option>
                {store.roles.map((r) => (<option key={r.id} value={r.name}>{r.name}</option>))}
              </select>
              <button
                onClick={() => removePhase(idx)}
                title="Eliminar fase"
                style={{ width: 30, height: 30, border: '1px solid #EFE3E3', borderRadius: 8, background: '#fff', color: isAdmin ? '#C0392B' : '#d8cfcf', cursor: isAdmin ? 'pointer' : 'not-allowed', fontSize: 11, flex: '0 0 30px' }}
              >
                ✕
              </button>
            </div>
          ))}
          {isAdmin && (
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <input value={npKey} onChange={(e) => setNpKey(e.target.value)} placeholder="Cód" style={{ width: 62, height: 38, border: '1px solid #E2E0DB', borderRadius: 8, textAlign: 'center', fontSize: 12, textTransform: 'uppercase' }} />
              <input value={npName} onChange={(e) => setNpName(e.target.value)} placeholder="Nombre de la nueva fase" style={{ flex: 1, height: 38, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 11px', fontSize: 13 }} />
              <button
                onClick={() => {
                  addPhase(npKey, npName);
                  setNpKey('');
                  setNpName('');
                }}
                style={addBtn}
              >
                + Agregar
              </button>
            </div>
          )}
        </div>

        {/* templates */}
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 3 }}>Plantillas de fases</div>
          <div style={{ fontSize: 12, color: '#9a958e', marginBottom: 14 }}>Aplica un conjunto de fases predefinido o guarda el actual como plantilla.</div>
          {store.templates.map((t) => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 0', borderBottom: '1px solid #F4F2ED' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{t.name}</div>
                <div style={{ fontSize: 11, color: '#a39e97', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.phases.map((p) => p.name).join(' · ')}</div>
              </div>
              <button onClick={() => applyTemplate(t.id)} title="Aplicar estas fases" style={applyBtn}>
                Aplicar
              </button>
            </div>
          ))}
          {isAdmin && (
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Nombre de la plantilla" style={{ flex: 1, height: 38, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 11px', fontSize: 13 }} />
              <button
                onClick={() => {
                  saveTemplate(tplName);
                  setTplName('');
                }}
                style={addBtn}
              >
                Guardar fases actuales
              </button>
            </div>
          )}
        </div>
      </div>

      {/* schedule templates from file */}
      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20, marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Plantillas de cronograma (desde archivo)</div>
            <div style={{ fontSize: 12, color: '#9a958e', marginTop: 2 }}>Sube un cronograma (PDF de MS Project). Revisa y elige qué fases, subfases y tareas incluir antes de guardar la plantilla.</div>
          </div>
          <input ref={fileRef} type="file" accept="application/pdf" style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { setExcluded(new Set()); setEdits({}); void importTemplate(f, 'GDIS'); } }} />
          <button onClick={() => fileRef.current?.click()} disabled={importing} style={{ ...addBtn, opacity: importing ? 0.6 : 1 }}>
            {importing ? 'Leyendo…' : '⬆ Importar archivo'}
          </button>
        </div>

        {/* existing schedule templates */}
        {store.templates.filter((t) => t.kind === 'schedule').map((t) => (
          <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid #F4F2ED' }}>
            <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: ACCENT, borderRadius: 6, padding: '3px 7px' }}>PLANTILLA</span>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{t.name}</div>
            <span style={{ fontSize: 11, color: '#a39e97' }}>{(t.nodes || []).length} fases</span>
          </div>
        ))}

        {/* review panel */}
        {templatePreview && (
          <div style={{ marginTop: 14, border: '1px dashed #D8D5CF', borderRadius: 12, padding: 14, background: '#FAFAF8' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Revisar: {templatePreview.taskCount} tareas GDIS</div>
            <div style={{ fontSize: 11.5, color: '#9a958e', marginBottom: 10 }}>Desmarca lo que no quieras incluir; edita los títulos si hace falta.</div>
            <div style={{ maxHeight: 280, overflow: 'auto', marginBottom: 12 }}>
              {flatten(templatePreview.nodes).map(({ key, node, depth }) => {
                const off = excluded.has(key);
                return (
                  <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: `4px 0 4px ${depth * 20}px`, opacity: off ? 0.45 : 1 }}>
                    <input type="checkbox" checked={!off} onChange={(e) => setExcluded((s) => { const n = new Set(s); if (e.target.checked) n.delete(key); else n.add(key); return n; })} />
                    <input value={edits[key] ?? node.title} onChange={(e) => setEdits((m) => ({ ...m, [key]: e.target.value }))}
                      style={{ flex: 1, height: 30, border: '1px solid #E7E5E0', borderRadius: 7, padding: '0 8px', fontSize: 12, fontWeight: depth === 0 ? 700 : 500, background: '#fff' }} />
                    {node.isMilestone && <span style={{ fontSize: 9.5, color: '#9A5A00', background: '#FBEFD8', borderRadius: 5, padding: '2px 6px' }}>hito</span>}
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={schedName} onChange={(e) => setSchedName(e.target.value)} placeholder="Nombre de la plantilla (p. ej. Cronograma estándar)" style={{ flex: 1, height: 38, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 11px', fontSize: 13 }} />
              <button onClick={() => { saveScheduleTemplate(schedName, filterNodes(templatePreview.nodes, '', excluded, edits)); setSchedName(''); }} style={addBtn}>Guardar plantilla</button>
              <button onClick={clearTemplatePreview} style={applyBtn}>Cancelar</button>
            </div>
          </div>
        )}
      </div>

      </>)}

      {section === 'roles' && (
      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20, marginBottom: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>Configuración por rol</div>
        <div style={{ fontSize: 12, color: '#9a958e', marginTop: 2, marginBottom: 14 }}>Renombra roles, define el <b>overhead</b> por defecto (tiempo no facturable: reuniones, admin) y las horas semanales por fase.</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {store.roles.map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, border: '1px solid #E7E5E0', borderRadius: 8, padding: '4px 4px 4px 8px' }}>
              <input value={r.name} onChange={(e) => renameRole(r.id, e.target.value)} style={{ border: 'none', outline: 'none', fontSize: 12.5, fontWeight: 600, width: Math.max(80, r.name.length * 7) }} />
              <span title="Overhead por defecto (no facturable)" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, borderLeft: '1px solid #ECEAE5', paddingLeft: 6 }}>
                <input defaultValue={r.overheadPct} onBlur={(e) => setRoleOverhead(r.id, Number(e.target.value) || 0)} type="number" className="mono" title="Overhead por defecto %"
                  style={{ width: 38, height: 24, border: '1px solid #E2E0DB', borderRadius: 6, textAlign: 'center', fontSize: 11 }} />
                <span style={{ fontSize: 10.5, color: '#a39e97' }}>% oh</span>
              </span>
              <button onClick={() => { if (confirm(`¿Eliminar el rol "${r.name}"?`)) deleteRole(r.id); }} title="Eliminar rol" style={{ width: 22, height: 22, border: 'none', borderRadius: 6, background: '#F4F2ED', color: '#C0392B', cursor: 'pointer', fontSize: 10 }}>✕</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={newRole} onChange={(e) => setNewRole(e.target.value)} placeholder="Nuevo rol" style={{ height: 32, border: '1px solid #E2E0DB', borderRadius: 8, padding: '0 10px', fontSize: 12.5 }} />
            <button onClick={() => { addRole(newRole); setNewRole(''); }} style={{ ...applyBtn, borderColor: ACCENT, color: ACCENT }}>+ Rol</button>
          </div>
        </div>
        {/* matrix */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '6px 10px', color: '#9a958e', fontWeight: 600, borderBottom: '1px solid #ECEAE5' }}>Rol \ Fase</th>
                {store.phases.map((ph) => (<th key={ph.key} style={{ padding: '6px 8px', color: '#9a958e', fontWeight: 600, borderBottom: '1px solid #ECEAE5', whiteSpace: 'nowrap' }}>{ph.name}</th>))}
              </tr>
            </thead>
            <tbody>
              {store.roles.map((r) => (
                <tr key={r.id}>
                  <td style={{ padding: '4px 10px', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.name}</td>
                  {store.phases.map((ph) => (
                    <td key={ph.key} style={{ padding: '4px 6px' }}>
                      <input defaultValue={rphOf(r.name, ph.key)} onBlur={(e) => setRolePhaseHours(r.name, ph.key, Number(e.target.value) || 0)}
                        type="number" className="mono" placeholder="0"
                        style={{ width: 48, height: 30, border: '1px solid #E2E0DB', borderRadius: 6, textAlign: 'center', fontSize: 12 }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      )}

      {section === 'personal' && (
      <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Personal del equipo</div>
            <div style={{ fontSize: 12, color: '#9a958e', marginTop: 2 }}>Crea usuarios de personal y edita su rol, capacidad y acceso.</div>
          </div>
          <button onClick={openNewStaff} title={isAdmin ? 'Crear un nuevo usuario de personal' : 'Solo Admin puede crear personal'} style={newActionBtn(isAdmin)}>
            + Agregar personal
          </button>
        </div>
        {store.staff.map((s) => {
          const rc = tripleForHex(s.color);
          const ap = ACCESS_PILL[s.access as Access];
          return (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderBottom: '1px solid #F4F2ED' }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: s.color, color: '#fff', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 36px' }}>{s.initials}</div>
              <div style={{ flex: '0 0 220px', minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div>
                <div style={{ fontSize: 11, color: '#a39e97' }}>{s.email}</div>
              </div>
              <span style={{ fontSize: 11, fontWeight: 600, color: rc.deep, background: rc.soft, borderRadius: 6, padding: '3px 9px', flex: '0 0 auto' }}>{s.role}</span>
              <span style={{ fontSize: 11.5, color: '#8d8983' }} className="mono">{s.capacity}h/sem</span>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: ap[0], background: ap[1], borderRadius: 6, padding: '3px 8px', flex: '0 0 auto' }}>{ACCESS_ES[s.access as Access]}</span>
              <button onClick={() => openEditStaff(s.id)} title="Editar información" style={{ ...applyBtn, marginLeft: 'auto' }}>
                Editar
              </button>
              <button onClick={() => deleteStaff(s.id)} title="Eliminar personal"
                style={{ ...applyBtn, color: '#C0392B', borderColor: '#EFE3E3' }}>
                Eliminar
              </button>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
