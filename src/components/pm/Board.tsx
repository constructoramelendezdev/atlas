'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { usePm, type Dashboard, type Widget, type WidgetType } from '@/lib/pm/data';
import { Empty, Field, Icon, Modal } from './ui';
import { CATALOG, TagForType, WidgetBody, catalogOf } from './widgets';

// Parámetros editables por métrica (días, meses, semanas).
const PARAMS: Record<string, { key: string; label: string; min: number; max: number }> = {
  items_due_7d: { key: 'days', label: 'Días hacia adelante', min: 1, max: 60 },
  on_time_rate: { key: 'days', label: 'Días hacia atrás', min: 7, max: 365 },
  delivered: { key: 'days', label: 'Días hacia atrás', min: 7, max: 365 },
  deliveries_by_month: { key: 'months', label: 'Meses', min: 2, max: 24 },
  upcoming: { key: 'days', label: 'Días hacia adelante', min: 1, max: 90 },
  recent: { key: 'days', label: 'Días hacia atrás', min: 1, max: 90 },
  trend: { key: 'weeks', label: 'Semanas', min: 2, max: 26 },
};
const paramOf = (w: Pick<Widget, 'type' | 'config'>) => PARAMS[(w.config?.metric as string) || w.type];

export default function Board({ dashboard }: { dashboard: Dashboard }) {
  const { data, mutate, sb, reload, toast } = usePm();
  const router = useRouter();
  const params = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [config, setConfig] = useState<Widget | null>(null);
  const [newBoard, setNewBoard] = useState(params.get('nuevo') === '1');
  const focus = params.get('w');

  useEffect(() => { setNewBoard(params.get('nuevo') === '1'); }, [params]);
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(`w-${focus}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focus]);

  const widgets = useMemo(() => (data?.widgets || []).filter((w) => w.dashboard_id === dashboard.id).sort((a, b) => a.position - b.position), [data, dashboard.id]);
  if (!data) return null;
  const myRole = data.me ? data.members.get(data.me.id)?.role : undefined;
  const canEdit = myRole === 'admin' || (!!data.me && dashboard.owner_id === data.me.id);

  const updW = (id: string, patch: Partial<Widget>) =>
    mutate((d) => { const x = d.widgets.find((y) => y.id === id); if (x) Object.assign(x, patch); },
      (pm) => pm.from('dashboard_widgets').update(patch).eq('id', id), 'No se pudo guardar el widget');
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= widgets.length) return;
    const a = widgets[i], b = widgets[j];
    void updW(a.id, { position: b.position });
    void updW(b.id, { position: a.position === b.position ? a.position + dir : a.position });
  };
  const remove = (w: Widget) => {
    void mutate((d) => { d.widgets = d.widgets.filter((x) => x.id !== w.id); },
      (pm) => pm.from('dashboard_widgets').delete().eq('id', w.id), 'No se pudo quitar el widget').then((ok) => {
      if (ok) toast(`Widget «${w.title || catalogOf(w).label}» quitado`, () => {
        void sb?.schema('pm').from('dashboard_widgets').insert({ id: w.id, dashboard_id: w.dashboard_id, type: w.type, title: w.title, config: w.config, position: w.position, width: w.width }).then(() => reload());
      });
    });
  };
  const add = (c: (typeof CATALOG)[number]) => {
    const row = {
      id: crypto.randomUUID(), dashboard_id: dashboard.id, type: c.type, title: c.label,
      config: { ...(c.metric ? { metric: c.metric } : {}), ...c.defaults },
      position: (widgets[widgets.length - 1]?.position ?? 0) + 1, width: c.width,
    };
    void mutate((d) => { d.widgets.push(row as Widget); }, (pm) => pm.from('dashboard_widgets').insert(row), 'No se pudo agregar el widget');
    setAdding(false);
  };
  const toggleShared = () =>
    mutate((d) => { const x = d.dashboards.find((y) => y.id === dashboard.id); if (x) x.is_shared = !x.is_shared; },
      (pm) => pm.from('dashboards').update({ is_shared: !dashboard.is_shared }).eq('id', dashboard.id), 'No se pudo cambiar');
  const rename = (name: string) =>
    mutate((d) => { const x = d.dashboards.find((y) => y.id === dashboard.id); if (x) x.name = name; },
      (pm) => pm.from('dashboards').update({ name }).eq('id', dashboard.id), 'No se pudo renombrar');
  const removeBoard = () =>
    mutate((d) => { d.dashboards = d.dashboards.filter((x) => x.id !== dashboard.id); },
      (pm) => pm.from('dashboards').delete().eq('id', dashboard.id), 'No se pudo eliminar el tablero').then((ok) => { if (ok) router.push('/tablero'); });

  return (
    <>
      <header className="pm-header">
        {editing && canEdit ? (
          <input className="pm-ghost-input" aria-label="Nombre del tablero" defaultValue={dashboard.name} style={{ fontSize: 14, fontWeight: 600, width: 260 }}
            onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== dashboard.name) void rename(v); }} />
        ) : <h1>{dashboard.name}</h1>}
        {!dashboard.is_default && (
          <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{dashboard.is_shared ? 'Compartido con el equipo' : 'Solo tú'}</span>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {editing && canEdit && !dashboard.is_default && (
            <>
              <button type="button" className="pm-btn" onClick={() => void toggleShared()}>{dashboard.is_shared ? 'Hacer privado' : 'Compartir con el equipo'}</button>
              <button type="button" className="pm-btn" style={{ color: 'var(--red)' }} onClick={() => void removeBoard()}>Eliminar tablero</button>
            </>
          )}
          {canEdit && editing && <button type="button" className="pm-btn" onClick={() => setAdding(true)}>Agregar widget</button>}
          {canEdit && (
            <button type="button" className={`pm-btn ${editing ? 'primary' : ''}`} onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
              {editing ? 'Listo' : 'Personalizar'}
            </button>
          )}
          <button type="button" className="pm-btn" onClick={() => setNewBoard(true)}>Nuevo tablero</button>
        </div>
      </header>
      <div className="pm-page" style={{ background: '#FAFAF8' }}>
        {!widgets.length ? (
          <Empty title="Este tablero no tiene widgets">{canEdit && <button type="button" className="pm-btn primary" style={{ marginTop: 10 }} onClick={() => { setEditing(true); setAdding(true); }}>Agregar widget</button>}</Empty>
        ) : (
          <div className="pm-board">
            {widgets.map((w, i) => (
              <section key={w.id} id={`w-${w.id}`} className={`pm-widget ${focus === w.id ? 'is-focus' : ''}`} style={{ ['--span' as string]: w.width }} aria-label={w.title || catalogOf(w).label}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, minHeight: 24, flexWrap: 'wrap' }}>
                  <h2 className="truncate" style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: 'var(--ink-2)', flex: editing && canEdit ? '1 1 100%' : 1 }}>{w.title || catalogOf(w).label}</h2>
                  {editing && canEdit && (
                    <span style={{ display: 'flex', gap: 2, background: 'var(--field)', borderRadius: 7, padding: 2 }}>
                      <button type="button" className="pm-icon-btn" aria-label="Mover antes" title="Mover antes" disabled={i === 0} onClick={() => move(i, -1)}><Icon d="M10 3.5 5.5 8l4.5 4.5" /></button>
                      <button type="button" className="pm-icon-btn" aria-label="Mover después" title="Mover después" disabled={i === widgets.length - 1} onClick={() => move(i, 1)}><Icon d="M6 3.5 10.5 8 6 12.5" /></button>
                      <button type="button" className="pm-icon-btn" aria-label="Más angosto" title="Más angosto" disabled={w.width <= 1} onClick={() => void updW(w.id, { width: w.width - 1 })}><Icon d="M3.5 8h9" /></button>
                      <button type="button" className="pm-icon-btn" aria-label="Más ancho" title="Más ancho" disabled={w.width >= 4} onClick={() => void updW(w.id, { width: w.width + 1 })}><Icon d="M8 3.5v9M3.5 8h9" /></button>
                      <button type="button" className="pm-icon-btn" aria-label="Configurar" title="Configurar" onClick={() => setConfig(w)}><Icon><circle cx="8" cy="8" r="2" /><path d="M8 2v2M8 12v2M2 8h2M12 8h2" /></Icon></button>
                      <button type="button" className="pm-icon-btn" aria-label="Quitar" title="Quitar" onClick={() => remove(w)}><Icon d="M4 4l8 8M12 4l-8 8" /></button>
                    </span>
                  )}
                </div>
                <WidgetBody w={w} />
              </section>
            ))}
          </div>
        )}
      </div>

      {adding && (
        <Modal title="Agregar widget" onClose={() => setAdding(false)}>
          <div style={{ display: 'grid', gap: 6, maxHeight: '60vh', overflowY: 'auto' }}>
            {CATALOG.map((c) => (
              <button key={`${c.type}-${c.metric || ''}`} type="button" onClick={() => add(c)}
                style={{ display: 'grid', gridTemplateColumns: '92px minmax(0,1fr)', gap: 10, alignItems: 'center', textAlign: 'left', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 10px', background: 'var(--surface)' }}>
                <TagForType type={c.type as WidgetType} />
                <span><span style={{ fontWeight: 600 }}>{c.label}</span><span style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)' }}>{c.help}</span></span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {config && <ConfigModal w={config} onClose={() => setConfig(null)} onSave={(patch) => { void updW(config.id, patch); setConfig(null); }} />}
      {newBoard && <NewBoard onClose={() => { setNewBoard(false); if (params.get('nuevo')) router.replace('/tablero'); }} />}
    </>
  );
}

function ConfigModal({ w, onClose, onSave }: { w: Widget; onClose: () => void; onSave: (patch: Partial<Widget>) => void }) {
  const p = paramOf(w);
  const [title, setTitle] = useState(w.title || '');
  const [val, setVal] = useState(p ? String(w.config?.[p.key] ?? '') : '');
  return (
    <Modal title="Configurar widget" onClose={onClose}>
      <form style={{ display: 'grid', gap: 12 }} onSubmit={(e) => {
        e.preventDefault();
        const cfg = { ...w.config };
        if (p && val !== '') cfg[p.key] = Math.max(p.min, Math.min(p.max, Number(val)));
        onSave({ title: title.trim() || null, config: cfg });
      }}>
        <Field label="Título"><input className="pm-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={catalogOf(w).label} /></Field>
        {p && <Field label={`${p.label} (${p.min}–${p.max})`}><input type="number" className="pm-input" min={p.min} max={p.max} value={val} onChange={(e) => setVal(e.target.value)} /></Field>}
        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{catalogOf(w).help}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary">Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function NewBoard({ onClose }: { onClose: () => void }) {
  const { data, sb, reload } = usePm();
  const router = useRouter();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [copy, setCopy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || !sb) return null;
  const general = data.dashboards.find((d) => d.is_default);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !data.me) { setErr(data.me ? null : 'Tu cuenta no está enlazada a una persona.'); return; }
    setBusy(true);
    const pm = sb.schema('pm');
    const id = crypto.randomUUID();
    const { error } = await pm.from('dashboards').insert({ id, workspace_id: data.wsId, owner_id: data.me.id, name: name.trim(), is_shared: shared });
    if (error) { setErr(error.message); setBusy(false); return; }
    if (copy && general) {
      const rows = data.widgets.filter((w) => w.dashboard_id === general.id)
        .map((w) => ({ dashboard_id: id, type: w.type, title: w.title, config: w.config, position: w.position, width: w.width }));
      if (rows.length) await pm.from('dashboard_widgets').insert(rows);
    }
    await reload();
    setBusy(false);
    onClose();
    router.push(`/tablero/${id}`);
  };
  return (
    <Modal title="Nuevo tablero" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Field label="Nombre"><input className="pm-input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="p. ej. Seguimiento licencias" /></Field>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />Empezar con los widgets del tablero general</label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Compartir con el equipo</label>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !name.trim()}>{busy ? 'Creando…' : 'Crear tablero'}</button>
        </div>
      </form>
    </Modal>
  );
}
