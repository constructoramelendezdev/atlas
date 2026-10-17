'use client';

// Bandeja: avisos personales (asignaciones, apoyo, comentarios, menciones,
// cambios de estado) que crea la base con triggers sobre pm.notifications.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { DONE, itemTitle, personName, useLookups, usePm, type Notification } from '@/lib/pm/data';
import { Avatar, Empty, Icon, PriorityIcon, StateIcon } from '@/components/pm/ui';
import { ago, Comments, FavStar, plainMentions } from '@/components/pm/Social';
import { fmtDate } from '@/components/pm/DateField';

type Cat = 'all' | 'mention' | 'assign' | 'comment' | 'status';
const CATS: [Cat, string][] = [['all', 'Todas'], ['mention', 'Menciones'], ['assign', 'Asignaciones'], ['comment', 'Comentarios'], ['status', 'Estados']];
const KIND_TEXT: Record<Notification['kind'], string> = {
  assign: 'te asignó', support: 'te agregó de apoyo en', comment: 'comentó en', mention: 'te mencionó en', status: 'cambió el estado de',
};
const inCat = (n: Notification, c: Cat) => c === 'all' || n.kind === c || (c === 'assign' && n.kind === 'support');

export default function InboxPage() {
  const { data, markRead, refreshNotifications } = usePm();
  const L = useLookups();
  const [cat, setCat] = useState<Cat>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { void refreshNotifications(); }, [refreshNotifications]);
  const all = useMemo(() => data?.notifications || [], [data]);
  if (!data) return null;
  const list = all.filter((n) => inCat(n, cat) && (!unreadOnly || !n.read_at));
  const count = (c: Cat) => all.filter((n) => inCat(n, c) && !n.read_at).length;
  const cur = all.find((n) => n.id === sel) || null;
  const open = (n: Notification) => { setSel(n.id); if (!n.read_at) void markRead([n.id], true); };
  const w = cur?.work_item_id ? data.items.find((x) => x.id === cur.work_item_id) : undefined;
  const p = cur ? data.projects.find((x) => x.id === (cur.project_id || w?.project_id)) : undefined;

  return (
    <>
      <header className="pm-header"><h1>Bandeja</h1>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{count('all')} sin leer</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <label className="pm-check"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />Solo sin leer</label>
          <button type="button" className="pm-btn" disabled={!count('all')} onClick={() => void markRead(all.filter((n) => !n.read_at).map((n) => n.id), true)}>Marcar todo como leído</button>
        </div>
      </header>
      <div className="pm-inbox">
        <div className="pm-inbox-list">
          <div role="tablist" aria-label="Tipo de aviso" className="pm-inbox-tabs">
            {CATS.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={cat === k} className={cat === k ? 'on' : ''} onClick={() => setCat(k)}>
                {l}{count(k) > 0 && <span className="cnt">{count(k)}</span>}
              </button>
            ))}
          </div>
          <div style={{ overflow: 'auto', flex: 1 }}>
            {!list.length && <Empty title="Estás al día">{unreadOnly ? 'No hay avisos sin leer en esta categoría.' : 'Aquí llegan las menciones, asignaciones, comentarios y cambios de estado de tus ítems.'}</Empty>}
            {list.map((n) => {
              const actor = L.person.get(n.actor_id || '');
              const item = n.work_item_id ? data.items.find((x) => x.id === n.work_item_id) : undefined;
              const proj = data.projects.find((x) => x.id === (n.project_id || item?.project_id));
              return (
                <div key={n.id} role="button" tabIndex={0} className={`pm-inbox-item ${sel === n.id ? 'on' : ''}`} onClick={() => open(n)} onKeyDown={(e) => { if (e.key === 'Enter') open(n); }}>
                  {!n.read_at && <span className="pm-unread" aria-label="Sin leer" />}
                  <Avatar name={personName(actor)} id={n.actor_id || undefined} color={actor?.color} size={28} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ lineHeight: 1.4 }}><b>{actor ? personName(actor) : 'Sistema'}</b> <span style={{ color: 'var(--ink-3)' }}>{KIND_TEXT[n.kind]}</span> <span style={{ fontWeight: 500 }}>{item ? itemTitle(item) : n.title || ''}</span></div>
                    {n.snippet && <div className="truncate" style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{plainMentions(n.snippet)}</div>}
                    <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 4 }}>{proj?.name}{proj ? ' · ' : ''}{ago(n.created_at)}</div>
                  </div>
                  <button type="button" className="pm-icon-btn" aria-label={n.read_at ? 'Marcar como no leído' : 'Marcar como leído'} title={n.read_at ? 'Marcar como no leído' : 'Marcar como leído'}
                    onClick={(e) => { e.stopPropagation(); void markRead([n.id], !n.read_at); }}>
                    <Icon size={13} d={n.read_at ? 'M2.5 4.5h11v7h-11zM2.5 4.5 8 9l5.5-4.5' : 'M3 8.5l3 3 7-7'} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="pm-inbox-prev">
          {!cur && <Empty title="Elige un aviso">Lee la conversación y responde sin salir de la bandeja.</Empty>}
          {cur && !w && <Empty title={cur.title || 'Aviso'}>{cur.snippet ? plainMentions(cur.snippet) : 'El ítem ya no existe o no tienes acceso.'}</Empty>}
          {cur && w && p && (
            <div style={{ maxWidth: 760, padding: '20px 28px', display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--ink-3)' }}>
                <Link href={`/proyectos/${p.id}`}>{p.name}</Link><span className="mono">{p.identifier}-{w.sequence_id}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <FavStar entity="work_item" id={w.id} label={itemTitle(w)} />
                  <Link className="pm-btn" href={`/proyectos/${p.id}?item=${w.id}`}>Abrir ítem</Link>
                </span>
              </div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{itemTitle(w)}</h2>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--ink-2)', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><StateIcon group={L.groupOf(w.state_id)} />{L.state.get(w.state_id)?.name}</span>
                <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><PriorityIcon p={w.priority} /></span>
                <span>Vigente: {w.target_date ? fmtDate(w.target_date) : '—'}</span>
                {(data.assignees.get(w.id) || []).map((id) => <span key={id} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><Avatar name={personName(L.person.get(id))} id={id} size={18} />{personName(L.person.get(id))}</span>)}
                {DONE.includes(L.groupOf(w.state_id)) && w.actual_end && <span>Entregado {fmtDate(w.actual_end)}</span>}
              </div>
              {w.description && <p style={{ margin: 0, color: 'var(--ink-2)', whiteSpace: 'pre-wrap' }}>{w.description}</p>}
              <div style={{ fontSize: 11.5, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.04em' }}>Conversación</div>
              <Comments key={w.id} itemId={w.id} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
