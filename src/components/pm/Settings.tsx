'use client';

// Ajustes (versión 2): General, Roles, Personal y Factores de duración.
// Todo se lee y escribe en el esquema pm; solo los administradores del
// espacio pueden modificar (las políticas RLS lo garantizan igual).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { personName, usePm, type PmData } from '@/lib/pm/data';
import { Avatar, Empty, Field, Icon, Modal } from './ui';
import { Select } from './Select';
import { DateField, fmtDate } from './DateField';

type Pm = ReturnType<typeof usePm>;
const DOW = [{ n: 1, l: 'Lun' }, { n: 2, l: 'Mar' }, { n: 3, l: 'Mié' }, { n: 4, l: 'Jue' }, { n: 5, l: 'Vie' }, { n: 6, l: 'Sáb' }, { n: 0, l: 'Dom' }];
const ACCESS = [
  { value: 'admin', label: 'Administrador', hint: 'todo, incluidos ajustes' },
  { value: 'member', label: 'Miembro', hint: 'edita proyectos' },
  { value: 'guest', label: 'Invitado', hint: 'solo lectura' },
];

function isAdminOf(d: PmData) { return d.members.get(d.me?.id || '')?.role === 'admin'; }
function ReadOnly() {
  return <div className="pm-note" style={{ fontSize: 12.5, color: 'var(--ink-3)', background: 'var(--field)', borderRadius: 8, padding: '8px 12px' }}>Solo los administradores pueden cambiar estos ajustes.</div>;
}
function Card({ title, help, children, right }: { title: string; help?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="pm-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <div><h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</h2>{help && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 3 }}>{help}</div>}</div>
        {right && <div style={{ marginLeft: 'auto' }}>{right}</div>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------
export function GeneralSettings() {
  const pmc = usePm();
  const { data, sb, toast } = pmc;
  const [domains, setDomains] = useState<string[] | null>(null);
  const [cal, setCal] = useState<{ id: string; workdays: number[] } | null>(null);
  const [hol, setHol] = useState<{ day: string; name: string | null }[]>([]);
  const [newDom, setNewDom] = useState('');
  const [nd, setNd] = useState<{ day: string | null; name: string }>({ day: null, name: '' });
  const pm = useMemo(() => sb?.schema('pm'), [sb]);
  const load = useCallback(async () => {
    if (!pm || !data) return;
    const [s, c] = await Promise.all([
      pm.from('settings').select('value').eq('workspace_id', data.wsId).eq('key', 'allowed_email_domains').maybeSingle(),
      pm.from('calendars').select('id,workdays,is_default').eq('workspace_id', data.wsId),
    ]);
    setDomains((s.data?.value as string[]) || []);
    const cc = (c.data || []).find((x: any) => x.is_default) || c.data?.[0];
    if (cc) {
      setCal({ id: cc.id, workdays: cc.workdays || [1, 2, 3, 4, 5] });
      const h = await pm.from('calendar_exceptions').select('day,name').eq('calendar_id', cc.id).eq('is_workday', false).order('day');
      setHol(h.data || []);
    }
  }, [pm, data]);
  useEffect(() => { void load(); }, [load]);
  if (!data || !pm) return null;
  const admin = isAdminOf(data);

  const saveDomains = async (next: string[]) => {
    const { error } = await pm.from('settings').upsert({ workspace_id: data.wsId, key: 'allowed_email_domains', value: next, description: 'Dominios de correo que pueden crear cuenta' }, { onConflict: 'workspace_id,key' });
    if (error) toast(`No se pudo guardar: ${error.message}`); else { setDomains(next); toast('Dominios actualizados'); }
  };
  const toggleDay = async (n: number) => {
    if (!cal) return;
    const wd = cal.workdays.includes(n) ? cal.workdays.filter((x) => x !== n) : [...cal.workdays, n].sort();
    const { error } = await pm.from('calendars').update({ workdays: wd }).eq('id', cal.id);
    if (error) toast(`No se pudo guardar: ${error.message}`); else { setCal({ ...cal, workdays: wd }); toast('Días hábiles actualizados. Las fechas nuevas ya los usan; para reprogramar una etapa existente usa «Reprogramar» en su menú.'); }
  };
  const addHol = async () => {
    if (!cal || !nd.day) return;
    const { error } = await pm.from('calendar_exceptions').upsert({ calendar_id: cal.id, day: nd.day, is_workday: false, name: nd.name.trim() || null });
    if (error) toast(`No se pudo agregar: ${error.message}`); else { setNd({ day: null, name: '' }); await load(); void pmc.reload(); }
  };
  const delHol = async (day: string) => {
    if (!cal) return;
    const { error } = await pm.from('calendar_exceptions').delete().eq('calendar_id', cal.id).eq('day', day);
    if (error) toast(`No se pudo quitar: ${error.message}`); else { setHol(hol.filter((h) => h.day !== day)); void pmc.reload(); }
  };
  const year = new Date().getFullYear();
  const shown = hol.filter((h) => +h.day.slice(0, 4) >= year - 1);

  return (
    <div className="pm-settings">
      {!admin && <ReadOnly />}
      <Card title="Acceso" help="Solo se pueden crear cuentas con correos de estos dominios.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(domains || []).map((d) => (
            <span key={d} className="pm-person-chip">@{d}{admin && (domains || []).length > 1 && <button type="button" aria-label={`Quitar ${d}`} onClick={() => void saveDomains((domains || []).filter((x) => x !== d))}>×</button>}</span>
          ))}
        </div>
        {admin && (
          <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); const v = newDom.trim().toLowerCase().replace(/^@/, ''); if (v && !(domains || []).includes(v)) void saveDomains([...(domains || []), v]); setNewDom(''); }}>
            <input className="pm-input" style={{ maxWidth: 280 }} placeholder="otrodominio.com" value={newDom} onChange={(e) => setNewDom(e.target.value)} aria-label="Nuevo dominio" />
            <button type="submit" className="pm-btn" disabled={!newDom.trim()}>Agregar</button>
          </form>
        )}
      </Card>
      <Card title="Días hábiles" help="Los días marcados cuentan para las duraciones, la variación y la reprogramación.">
        <div style={{ display: 'flex', gap: 6 }}>
          {DOW.map((d) => (
            <button key={d.n} type="button" className="pm-chip" aria-pressed={cal?.workdays.includes(d.n) || false} disabled={!admin || !cal} onClick={() => void toggleDay(d.n)}>{d.l}</button>
          ))}
        </div>
      </Card>
      <LookupCard admin={admin} kind="change_area" />
      <LookupCard admin={admin} kind="rework_reason" />
      <LookupCard admin={admin} kind="state_reason" />
      <Card title="Festivos" help={`Días no hábiles del calendario. Se muestran desde ${year - 1}.`}>
        {admin && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <DateField value={nd.day} onChange={(v) => setNd({ ...nd, day: v })} placeholder="Elegir día" label="Día" />
            <input className="pm-input" style={{ maxWidth: 260, height: 44 }} placeholder="Nombre (opcional)" value={nd.name} onChange={(e) => setNd({ ...nd, name: e.target.value })} aria-label="Nombre del festivo" />
            <button type="button" className="pm-btn" disabled={!nd.day} onClick={() => void addHol()}>Agregar festivo</button>
          </div>
        )}
        <div className="pm-hol-grid">
          {shown.map((h) => (
            <div key={h.day} className="pm-hol">
              <span className="mono" style={{ fontSize: 12 }}>{fmtDate(h.day)}</span>
              <span style={{ color: 'var(--ink-3)', fontSize: 12, flex: 1, minWidth: 0 }} className="truncate">{h.name || ''}</span>
              {admin && <button type="button" className="pm-icon-btn" aria-label={`Quitar festivo ${fmtDate(h.day)}`} onClick={() => void delHol(h.day)}><Icon d="M4 4l8 8M12 4l-8 8" size={12} /></button>}
            </div>
          ))}
          {!shown.length && <span style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Sin festivos cargados.</span>}
        </div>
      </Card>
    </div>
  );
}

// Listas editables de Ajustes › General (pm.lookups). Un valor ya usado no se borra: se desactiva.
const LOOKUP_CARDS = {
  change_area: { title: 'Áreas que originan cambios', noun: 'valor', help: 'Se elige una al publicar una reprogramación y al crear una revisión o repetir una etapa (quién lo pidió).' },
  rework_reason: { title: 'Motivos de reproceso', noun: 'motivo', help: 'Por qué se crea una revisión de un capítulo (R2, R3…) o se repite una etapa. «Otro» exige nota.' },
  state_reason: { title: 'Motivos de cambio de estado', noun: 'motivo', help: 'Se piden al pausar, cancelar o desistir un proyecto, una etapa o un capítulo, y al reactivarlo. «Otro» exige nota.' },
} as const;
type LookupCardKind = keyof typeof LOOKUP_CARDS;

function LookupCard({ admin, kind }: { admin: boolean; kind: LookupCardKind }) {
  const pmc = usePm();
  const { data, sb, toast } = pmc;
  const [name, setName] = useState('');
  if (!data || !sb) return null;
  const cfg = LOOKUP_CARDS[kind];
  const pm = sb.schema('pm');
  const rows = data.lookups.filter((l) => l.kind === kind).sort((a, b) => a.sort_order - b.sort_order);
  // Los motivos de cambio de estado viven en un historial que no se carga completo: nunca se borran, solo se desactivan.
  const used = new Set<string>(
    kind === 'change_area' ? [...data.releases.map((r) => r.area_id), ...data.items.map((w) => w.rework_area_id), ...data.modules.map((m) => m.rework_area_id)].filter((x): x is string => !!x)
      : kind === 'rework_reason' ? [...data.items.map((w) => w.rework_reason_id), ...data.modules.map((m) => m.rework_reason_id)].filter((x): x is string => !!x)
        : rows.map((l) => l.id),
  );
  const run = async (p: PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    const { error } = await p;
    if (error) toast(`No se pudo guardar: ${error.message}`); else { toast(ok); void pmc.reload(); }
  };
  return (
    <Card title={cfg.title} help={`${cfg.help} Un valor ya usado no se borra: se desactiva y deja de aparecer en la lista.`}>
      <div style={{ display: 'grid', gap: 4, maxWidth: 520 }}>
        {rows.map((l) => (
          <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: l.active === false ? 0.5 : 1 }}>
            <input className="pm-input" defaultValue={l.name} disabled={!admin} aria-label={`Nombre: ${l.name}`} style={{ flex: 1 }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) void run(pm.from('lookups').update({ name: v }).eq('id', l.id), 'Nombre actualizado'); }} />
            {admin && (used.has(l.id) || l.active === false
              ? <button type="button" className="pm-btn" onClick={() => void run(pm.from('lookups').update({ active: l.active === false }).eq('id', l.id), l.active === false ? `«${l.name}» vuelve a la lista` : `«${l.name}» ya no aparece en la lista`)}>{l.active === false ? 'Activar' : 'Desactivar'}</button>
              : <button type="button" className="pm-icon-btn" aria-label={`Quitar ${l.name}`} onClick={() => void run(pm.from('lookups').delete().eq('id', l.id), `«${l.name}» quitado de la lista`)}><Icon d="M4 4l8 8M12 4l-8 8" size={12} /></button>)}
          </div>
        ))}
        {!rows.length && <span style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Sin valores.</span>}
      </div>
      {admin && (
        <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => {
          e.preventDefault(); const v = name.trim(); if (!v) return; setName('');
          void run(pm.from('lookups').insert({ workspace_id: data.wsId, kind, name: v, sort_order: Math.max(0, ...rows.filter((r) => r.name.toLowerCase() !== 'otro').map((r) => Number(r.sort_order))) + 1 }), `«${v}» agregado a la lista`);
        }}>
          <input className="pm-input" style={{ maxWidth: 280 }} placeholder={cfg.noun === 'motivo' ? 'Nuevo motivo' : 'Nueva área'} value={name} onChange={(e) => setName(e.target.value)} aria-label={cfg.noun === 'motivo' ? 'Nuevo motivo' : 'Nueva área'} />
          <button type="submit" className="pm-btn" disabled={!name.trim()}>Agregar</button>
        </form>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------
export function RolesSettings() {
  const pmc = usePm();
  const { data, sb, toast } = pmc;
  const [rows, setRows] = useState<{ id: string; name: string; sort_order: number; active: boolean }[]>([]);
  const [nn, setNn] = useState('');
  const pm = useMemo(() => sb?.schema('pm'), [sb]);
  const load = useCallback(async () => {
    if (!pm || !data) return;
    const r = await pm.from('roles').select('id,name,sort_order,active').eq('workspace_id', data.wsId).order('sort_order');
    setRows(r.data || []);
  }, [pm, data]);
  useEffect(() => { void load(); }, [load]);
  if (!data || !pm) return null;
  const admin = isAdminOf(data);
  const count = (id: string) => data.people.filter((p) => p.role_id === id && p.active).length;
  const upd = async (id: string, patch: Record<string, unknown>) => {
    const { error } = await pm.from('roles').update(patch).eq('id', id);
    if (error) toast(`No se pudo guardar: ${error.message}`); else { await load(); void pmc.reload(); }
  };
  const add = async () => {
    const name = nn.trim(); if (!name) return;
    const { error } = await pm.from('roles').insert({ workspace_id: data.wsId, name, sort_order: Math.max(0, ...rows.map((r) => r.sort_order)) + 1, active: true });
    if (error) toast(`No se pudo crear: ${error.message}`); else { setNn(''); await load(); void pmc.reload(); }
  };
  const move = async (i: number, k: -1 | 1) => {
    const a = rows[i], b = rows[i + k]; if (!a || !b) return;
    await Promise.all([pm.from('roles').update({ sort_order: b.sort_order }).eq('id', a.id), pm.from('roles').update({ sort_order: a.sort_order }).eq('id', b.id)]);
    await load(); void pmc.reload();
  };
  return (
    <div className="pm-settings">
      {!admin && <ReadOnly />}
      <Card title="Roles del equipo" help="El rol es el cargo de cada persona. Las plantillas de etapa usan el rol para sugerir quién hace cada tarea y la vista de Capacidad agrupa por rol. No afecta permisos: eso se define en Personal › Acceso.">
        <div className="pm-list">
          {rows.map((r, i) => (
            <div key={r.id} className="pm-list-row" style={{ opacity: r.active ? 1 : 0.55 }}>
              <input className="pm-ghost-input" defaultValue={r.name} key={r.name} disabled={!admin} aria-label="Nombre del rol"
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== r.name) void upd(r.id, { name: v }); }} />
              <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{count(r.id)} persona{count(r.id) === 1 ? '' : 's'}</span>
              {admin && (
                <span style={{ display: 'flex', gap: 2 }}>
                  <button type="button" className="pm-icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => void move(i, -1)}><Icon d="M4 10l4-4 4 4" /></button>
                  <button type="button" className="pm-icon-btn" aria-label="Bajar" disabled={i === rows.length - 1} onClick={() => void move(i, 1)}><Icon d="M4 6l4 4 4-4" /></button>
                  <button type="button" className="pm-btn" onClick={() => void upd(r.id, { active: !r.active })}>{r.active ? 'Archivar' : 'Reactivar'}</button>
                </span>
              )}
            </div>
          ))}
        </div>
        {admin && (
          <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <input className="pm-input" style={{ maxWidth: 280 }} placeholder="Nuevo rol" value={nn} onChange={(e) => setNn(e.target.value)} aria-label="Nombre del nuevo rol" />
            <button type="submit" className="pm-btn" disabled={!nn.trim()}>Agregar rol</button>
          </form>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Personal
// ---------------------------------------------------------------------------
export function PeopleSettings() {
  const pmc = usePm();
  const { data, sb, toast } = pmc;
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'active' | 'all'>('active');
  const [adding, setAdding] = useState(false);
  if (!data || !sb) return null;
  const pm = sb.schema('pm');
  const admin = isAdminOf(data);
  const roleOpts = [{ value: '', label: 'Sin rol' }, ...data.roles.map((r) => ({ value: r.id, label: r.name }))];
  const people = data.people
    .filter((p) => (show === 'all' || p.active) && (!q.trim() || `${p.full_name} ${p.email || ''}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => Number(b.active) - Number(a.active) || personName(a).localeCompare(personName(b), 'es'));
  const updP = async (id: string, patch: Record<string, unknown>) => {
    const ok = await pmc.mutate((d) => { const p = d.people.find((x) => x.id === id); if (p) Object.assign(p, patch); },
      (x) => x.from('people').update(patch).eq('id', id), 'No se pudo guardar la persona');
    if (ok) toast('Guardado');
  };
  const setAccess = async (id: string, role: string) => {
    const r = await pm.from('workspace_members').update({ role }).eq('workspace_id', data.wsId).eq('person_id', id);
    if (r.error) toast(`No se pudo cambiar el acceso: ${r.error.message}`); else { toast('Acceso actualizado'); void pmc.reload(); }
  };
  const admins = data.people.filter((p) => data.members.get(p.id)?.role === 'admin' && data.members.get(p.id)?.is_active).length;

  return (
    <div className="pm-settings" style={{ maxWidth: 1320 }}>
      {!admin && <ReadOnly />}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input className="pm-input" style={{ maxWidth: 280 }} placeholder="Buscar persona o correo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        <Select<'active' | 'all'> size="sm" value={show} onChange={setShow} ariaLabel="Mostrar" options={[{ value: 'active', label: 'Solo activos' }, { value: 'all', label: 'Activos e inactivos' }]} />
        {admin && <button type="button" className="pm-btn primary" style={{ marginLeft: 'auto' }} onClick={() => setAdding(true)}>Agregar persona</button>}
      </div>
      <div className="pm-table-wrap" style={{ border: '1px solid var(--grid-line)', borderRadius: 8 }}>
        <table className="pm-table" style={{ width: '100%' }}>
          <colgroup><col style={{ width: '24%' }} /><col style={{ width: '25%' }} /><col style={{ width: '16%' }} /><col style={{ width: '14%' }} /><col style={{ width: 100 }} /><col style={{ width: 120 }} /><col style={{ width: 70 }} /></colgroup>
          <thead><tr><th><div className="cell">Persona</div></th><th><div className="cell">Correo</div></th><th><div className="cell">Rol</div></th><th><div className="cell">Acceso</div></th><th><div className="cell">Capacidad</div></th><th><div className="cell">Cuenta</div></th><th><div className="cell">Activo</div></th></tr></thead>
          <tbody>
            {people.map((p) => {
              const m = data.members.get(p.id);
              const lastAdmin = m?.role === 'admin' && admins <= 1;
              return (
                <tr key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
                  <td><div className="cell">
                    <Avatar name={personName(p)} id={p.id} color={p.color} />
                    <input className="pm-ghost-input" style={{ flex: 1, minWidth: 0 }} defaultValue={p.full_name} key={p.full_name} disabled={!admin} aria-label="Nombre"
                      onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== p.full_name) void updP(p.id, { full_name: v }); }} />
                  </div></td>
                  <td><div className="cell">
                    <input className={`pm-ghost-input ${p.email ? '' : 'pm-missing'}`} type="email" style={{ flex: 1, minWidth: 0, fontSize: 12.5 }} defaultValue={p.email || ''} key={`${p.id}-${p.email || ''}`}
                      placeholder="Agregar correo…" disabled={!admin} aria-label={`Correo de ${personName(p)}`}
                      onBlur={(e) => { const v = e.target.value.trim().toLowerCase() || null; if (v !== (p.email || null)) void updP(p.id, { email: v }); }} />
                  </div></td>
                  <td><div className="cell"><Select variant="inline" size="sm" disabled={!admin} value={p.role_id || ''} ariaLabel={`Rol de ${personName(p)}`} options={roleOpts} onChange={(v) => void updP(p.id, { role_id: v || null })} /></div></td>
                  <td><div className="cell">
                    {m ? <Select variant="inline" size="sm" disabled={!admin || lastAdmin} value={m.role} ariaLabel={`Acceso de ${personName(p)}`} options={ACCESS} onChange={(v) => void setAccess(p.id, v)} />
                      : <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>no es miembro</span>}
                  </div></td>
                  <td><div className="cell">
                    <input className="pm-ghost-input mono" type="number" min={0} max={200} step={5} style={{ width: 56, textAlign: 'right' }} defaultValue={p.capacity_pct ?? 100} key={p.capacity_pct ?? 100} disabled={!admin} aria-label="Capacidad %"
                      onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== (p.capacity_pct ?? 100)) void updP(p.id, { capacity_pct: v }); }} />%
                  </div></td>
                  <td><div className="cell" style={{ fontSize: 12, color: p.auth_id ? 'var(--green)' : 'var(--ink-3)' }}>{p.auth_id ? 'Vinculada' : 'Sin registrarse'}</div></td>
                  <td><div className="cell"><input type="checkbox" checked={p.active} disabled={!admin || p.id === data.me?.id} aria-label={`${personName(p)} activo`} onChange={(e) => void updP(p.id, { active: e.target.checked })} /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!people.length && <Empty title="Sin resultados" />}
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
        Para dar acceso a alguien, agrégalo aquí con su correo corporativo y pídele que se registre en la pantalla de inicio: la cuenta se vincula sola por el correo. La capacidad es el % de una jornada que dedica a proyectos (100 % = tiempo completo).
      </div>
      {adding && <AddPerson pmc={pmc} roleOpts={roleOpts} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddPerson({ pmc, roleOpts, onClose }: { pmc: Pm; roleOpts: { value: string; label: string }[]; onClose: () => void }) {
  const { data, sb, toast } = pmc;
  const [f, setF] = useState({ name: '', email: '', role: '', access: 'member', cap: '100' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || !sb) return null;
  const [dup, setDup] = useState<{ id: string; full_name: string; email: string | null; active: boolean; member: boolean } | null>(null);
  // Mismo criterio que el índice único de la base: sin tildes, minúsculas, espacios simples.
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const completeExisting = async () => {
    if (!dup) return;
    setBusy(true); setErr(null);
    const pm = sb.schema('pm');
    const email = f.email.trim().toLowerCase() || null;
    const a = await pm.from('people').update({ full_name: f.name.trim(), ...(email ? { email } : {}), ...(f.role ? { role_id: f.role } : {}), capacity_pct: Number(f.cap) || 100, active: true }).eq('id', dup.id);
    const b = a.error ? a : dup.member
      ? await pm.from('workspace_members').update({ role: f.access, is_active: true }).eq('workspace_id', data.wsId).eq('person_id', dup.id)
      : await pm.from('workspace_members').insert({ workspace_id: data.wsId, person_id: dup.id, role: f.access, is_active: true });
    setBusy(false);
    if (b.error) { setErr(b.error.message); return; }
    toast(`Datos de ${f.name.trim()} actualizados`); onClose(); void pmc.reload();
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setDup(null);
    const email = f.email.trim().toLowerCase();
    if (!f.name.trim()) { setErr('Escribe el nombre.'); return; }
    const pm = sb.schema('pm');
    // ¿Ya existe (también inactiva o importada sin correo)?
    const { data: all } = await pm.from('people').select('id,full_name,email,active');
    const same = (all || []).find((p: any) => norm(p.full_name) === norm(f.name) || (email && (p.email || '').toLowerCase() === email));
    if (same) { setDup({ ...same, member: data.members.has(same.id) }); return; }
    setBusy(true);
    const id = crypto.randomUUID();
    const a = await pm.from('people').insert({ id, full_name: f.name.trim(), email: email || null, role_id: f.role || null, capacity_pct: Number(f.cap) || 100, active: true });
    const b = a.error ? a : await pm.from('workspace_members').insert({ workspace_id: data.wsId, person_id: id, role: f.access, is_active: true });
    setBusy(false);
    if (b.error) { setErr(b.error.message); return; }
    toast(`${f.name.trim()} agregado`); onClose(); void pmc.reload();
  };
  return (
    <Modal title="Agregar persona" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 420 }}>
        <Field label="Nombre completo"><input className="pm-input" value={f.name} onChange={(e) => { setF({ ...f, name: e.target.value }); setDup(null); }} required /></Field>
        <Field label="Correo corporativo"><input className="pm-input" type="email" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setDup(null); }} placeholder="nombre@constructoramelendez.com" /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px', gap: 10 }}>
          <Field label="Rol"><Select className="pm-sel-block" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={roleOpts} /></Field>
          <Field label="Acceso"><Select className="pm-sel-block" value={f.access} onChange={(v) => setF({ ...f, access: v })} options={ACCESS} menuWidth={240} /></Field>
          <Field label="Capacidad %"><input className="pm-input" type="number" min={0} max={200} step={5} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
        </div>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        {dup && (
          <div style={{ fontSize: 12.5, background: '#FFF8EA', border: '1px solid #F1DDB0', borderRadius: 8, padding: '10px 12px', color: '#5C4400' }}>
            <b>{dup.full_name}</b> ya está en ATLAS{dup.email ? ` (${dup.email})` : ' sin correo'}{dup.active ? '' : ', inactiva'}. Seguramente vino de la importación.
            ¿Completamos sus datos con lo que escribiste en vez de crear una persona nueva? Conserva su historial y asignaciones.
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          {dup
            ? <button type="button" className="pm-btn primary" disabled={busy} onClick={() => void completeExisting()}>{busy ? 'Guardando…' : 'Completar datos'}</button>
            : <button type="submit" className="pm-btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Agregar'}</button>}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Factores de duración (calibración)
// ---------------------------------------------------------------------------
interface Cal { factor_id: string; dimension: string; complexity_level: number | null; segment_id: string | null; factor: string; is_calibrated: boolean; samples: number; median_ratio: string | null; suggested: string | null }
export function FactorSettings() {
  const pmc = usePm();
  const { data, sb, toast } = pmc;
  const [rows, setRows] = useState<Cal[] | null>(null);
  const pm = useMemo(() => sb?.schema('pm'), [sb]);
  const load = useCallback(async () => {
    if (!pm) return;
    const r = await pm.from('v_factor_calibration').select('factor_id,dimension,complexity_level,segment_id,factor,is_calibrated,samples,median_ratio,suggested');
    setRows(((r.data || []) as Cal[]).map((x) => ({ ...x, samples: Number(x.samples) || 0 })));
  }, [pm]);
  useEffect(() => { void load(); }, [load]);
  const seg = useMemo(() => new Map((data?.lookups || []).map((l) => [l.id, l.name])), [data]);
  if (!data || !pm) return null;
  const admin = isAdminOf(data);
  const upd = async (id: string, patch: Record<string, unknown>) => {
    const { error } = await pm.from('duration_factors').update({ ...patch, updated_at: new Date().toISOString(), updated_by: data.me?.id }).eq('id', id);
    if (error) toast(`No se pudo guardar: ${error.message}`); else { toast('Factor guardado. Se aplica a las etapas que se creen o reprogramen desde ahora.'); await load(); }
  };
  const label = (r: Cal) => r.dimension === 'complexity'
    ? `Complejidad ${r.complexity_level}${data.complexity.find((c) => c.level === r.complexity_level)?.name ? ` · ${data.complexity.find((c) => c.level === r.complexity_level)!.name}` : ''}`
    : `Segmento ${seg.get(r.segment_id || '') || '—'}`;
  const sorted = (rows || []).slice().sort((a, b) => a.dimension.localeCompare(b.dimension) || (a.complexity_level ?? 0) - (b.complexity_level ?? 0) || label(a).localeCompare(label(b)));
  const totalSamples = sorted.filter((r) => r.dimension === 'complexity').reduce((s, r) => s + r.samples, 0);
  const noCx = data.projects.filter((p) => p.complexity_level == null).length;

  return (
    <div className="pm-settings" style={{ maxWidth: 1000 }}>
      {!admin && <ReadOnly />}
      <Card title="Cómo funciona" help="Duración de una tarea = duración estándar de la plantilla × factor de complejidad × factor de segmento (× factor propio de la etapa si lo tiene). La columna «Real ÷ estándar» compara lo que de verdad duraron las etapas terminadas con lo que decía la plantilla.">
        <div style={{ fontSize: 12.5, color: 'var(--ink-2)', display: 'grid', gap: 4 }}>
          <span>Hoy hay <b>{totalSamples}</b> etapas terminadas con datos comparables. El sistema solo sugiere un factor cuando un nivel tiene <b>8 o más</b> muestras: con menos, una sola etapa atípica mueve el resultado.</span>
          {noCx > 0 && <span style={{ color: 'var(--orange)' }}>{noCx} proyecto{noCx === 1 ? '' : 's'} no tiene{noCx === 1 ? '' : 'n'} complejidad asignada y no cuenta{noCx === 1 ? '' : 'n'} para la calibración. Asígnala en Proyecto › Detalles.</span>}
        </div>
      </Card>
      <div className="pm-table-wrap" style={{ border: '1px solid var(--grid-line)', borderRadius: 8 }}>
        <table className="pm-table" style={{ width: '100%' }}>
          <colgroup><col /><col style={{ width: 110 }} /><col style={{ width: 90 }} /><col style={{ width: 130 }} /><col style={{ width: 150 }} /><col style={{ width: 120 }} /></colgroup>
          <thead><tr><th><div className="cell">Nivel</div></th><th><div className="cell">Factor</div></th><th><div className="cell">Muestras</div></th><th><div className="cell">Real ÷ estándar</div></th><th><div className="cell">Sugerido</div></th><th><div className="cell">Estado</div></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={6}><div className="cell" style={{ color: 'var(--ink-3)' }}>Cargando…</div></td></tr>}
            {sorted.map((r) => (
              <tr key={r.factor_id}>
                <td><div className="cell">{label(r)}</div></td>
                <td><div className="cell">×<input className="pm-ghost-input mono" type="number" step="0.05" min="0.1" max="5" style={{ width: 64 }} defaultValue={Number(r.factor)} key={r.factor} disabled={!admin} aria-label={`Factor ${label(r)}`}
                  onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== Number(r.factor)) void upd(r.factor_id, { factor: v }); }} /></div></td>
                <td><div className="cell mono" style={{ color: r.samples >= 8 ? 'var(--ink)' : 'var(--ink-3)' }}>{r.samples}</div></td>
                <td><div className="cell mono">{r.median_ratio ? `×${Number(r.median_ratio).toFixed(2)}` : '—'}</div></td>
                <td><div className="cell">
                  {r.suggested
                    ? <button type="button" className="pm-btn" disabled={!admin} onClick={() => void upd(r.factor_id, { factor: Number(r.suggested), is_calibrated: true })}>Usar ×{Number(r.suggested).toFixed(2)}</button>
                    : <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>faltan {Math.max(0, 8 - r.samples)}</span>}
                </div></td>
                <td><div className="cell">
                  <button type="button" className="pm-chip" aria-pressed={r.is_calibrated} disabled={!admin} onClick={() => void upd(r.factor_id, { is_calibrated: !r.is_calibrated })}>{r.is_calibrated ? 'Calibrado' : 'Piloto'}</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
