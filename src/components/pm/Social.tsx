'use client';

// Piezas de colaboración: favoritos (estrella), comentarios con @menciones,
// y la lectura en español de pm.activity (historial y página de Actividad).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { itemTitle, personName, useLookups, usePm, type PmData } from '@/lib/pm/data';
import { Avatar, Icon, PRIORITY_LABEL } from './ui';
import { fmtDate } from './DateField';

// ---------------------------------------------------------------------------
// Tiempo
// ---------------------------------------------------------------------------
export function ago(ts: string) {
  const s = (Date.now() - Date.parse(ts)) / 1000;
  if (s < 60) return 'ahora';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `hace ${Math.floor(s / 86400)} d`;
  return fmtDate(new Date(ts).toISOString().slice(0, 10));
}
const localDay = (ts: string) => { const d = new Date(ts); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export function dayBucket(ts: string) {
  const d = localDay(ts);
  const today = localDay(new Date().toISOString());
  const y = new Date(Date.now() - 864e5); const yest = localDay(y.toISOString());
  if (d === today) return 'Hoy';
  if (d === yest) return 'Ayer';
  const w = new Date(d + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'long' });
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} ${fmtDate(d)}`;
}

// ---------------------------------------------------------------------------
// Favoritos
// ---------------------------------------------------------------------------
export function FavStar({ entity, id, label, size = 15 }: { entity: 'project' | 'work_item' | 'dashboard'; id: string; label: string; size?: number }) {
  const { data, toggleFavorite } = usePm();
  const on = !!data?.favorites.has(`${entity}:${id}`);
  return (
    <button type="button" className={`pm-star ${on ? 'on' : ''}`} aria-pressed={on} aria-label={on ? `Quitar ${label} de favoritos` : `Agregar ${label} a favoritos`}
      title={on ? 'Quitar de favoritos' : 'Agregar a favoritos'} onClick={(e) => { e.stopPropagation(); e.preventDefault(); void toggleFavorite(entity, id); }}>
      <svg width={size} height={size} viewBox="0 0 16 16" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
        <path d="M8 1.8l1.9 3.9 4.2.6-3.05 3 .72 4.2L8 11.5l-3.77 2 .72-4.2-3.05-3 4.2-.6z" />
      </svg>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Menciones: el texto guarda @[Nombre](person:uuid); la base las detecta y notifica.
// ---------------------------------------------------------------------------
const MENTION = /@\[([^\]]+)\]\(person:([0-9a-f-]{36})\)/g;
export function plainMentions(body: string) { return body.replace(MENTION, '@$1'); }
export function MentionText({ body }: { body: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null;
  const re = new RegExp(MENTION);
  while ((m = re.exec(body))) {
    if (m.index > last) parts.push(body.slice(last, m.index));
    parts.push(<span key={m.index} className="pm-mention">@{m[1]}</span>);
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return <>{parts}</>;
}

interface Comment { id: string; author_id: string | null; body: string; created_at: string; edited_at: string | null }

export function Comments({ itemId, compact }: { itemId: string; compact?: boolean }) {
  const { sb, data, toast } = usePm();
  const L = useLookups();
  const [list, setList] = useState<Comment[] | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    if (!sb) return;
    const r = await sb.schema('pm').from('work_item_comments').select('id,author_id,body,created_at,edited_at').eq('work_item_id', itemId).is('deleted_at', null).order('created_at');
    setList((r.data || []) as Comment[]);
  }, [sb, itemId]);
  useEffect(() => { void load(); }, [load]);
  if (!data || !sb) return null;
  const me = data.me?.id;
  const remove = async (c: Comment) => {
    const { error } = await sb.schema('pm').from('work_item_comments').update({ deleted_at: new Date().toISOString() }).eq('id', c.id);
    if (error) toast(`No se pudo borrar: ${error.message}`); else setList((l) => (l || []).filter((x) => x.id !== c.id));
  };
  return (
    <div className="pm-comments">
      {list === null && <div style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Cargando…</div>}
      {list?.length === 0 && !compact && <div style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Sin comentarios todavía. Usa @ para mencionar a alguien: le llega a su Bandeja.</div>}
      {list && list.length > 5 && !all && (
        <button type="button" className="pm-textbtn" style={{ justifySelf: 'start' }} onClick={() => setAll(true)}>Ver {list.length - 5} comentario{list.length - 5 === 1 ? '' : 's'} anterior{list.length - 5 === 1 ? '' : 'es'}</button>
      )}
      {(all ? list : list?.slice(-5))?.map((c) => {
        const p = L.person.get(c.author_id || '');
        return (
          <div key={c.id} className="pm-comment">
            <Avatar name={personName(p)} id={c.author_id || undefined} color={p?.color} size={22} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="pm-comment-h"><b>{personName(p)}</b><span title={new Date(c.created_at).toLocaleString('es-CO')}>{ago(c.created_at)}</span>
                {c.author_id === me && <button type="button" className="pm-textbtn" onClick={() => void remove(c)}>Borrar</button>}
              </div>
              <div className="pm-comment-b"><MentionText body={c.body} /></div>
            </div>
          </div>
        );
      })}
      <Composer itemId={itemId} onPosted={(c) => setList((l) => [...(l || []), c])} />
    </div>
  );
}

export function Composer({ itemId, onPosted, placeholder = 'Escribe un comentario… usa @ para mencionar' }: { itemId: string; onPosted?: (c: Comment) => void; placeholder?: string }) {
  const { sb, data, toast, refreshNotifications } = usePm();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState<{ start: number; term: string } | null>(null);
  const [hi, setHi] = useState(0);
  // Las menciones se ven como «@Nombre» al escribir; al enviar se guardan con su id.
  const [picked, setPicked] = useState<{ name: string; id: string }[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  // Tras insertar una mención, el cursor queda justo después de ella.
  useLayoutEffect(() => { if (caret.current != null && ta.current) { ta.current.focus(); ta.current.setSelectionRange(caret.current, caret.current); caret.current = null; } }, [text]);
  const people = useMemo(() => (data?.people || []).filter((p) => p.active), [data]);
  const matches = q ? people.filter((p) => personName(p).toLowerCase().includes(q.term.toLowerCase())).slice(0, 6) : [];
  if (!data || !sb) return null;

  const detect = (v: string, pos: number) => {
    const before = v.slice(0, pos);
    const m = /(^|\s)@([\p{L}\s]{0,24})$/u.exec(before);
    if (m && !m[2].includes('  ')) { setQ({ start: pos - m[2].length - 1, term: m[2].trimStart() }); setHi(0); } else setQ(null);
  };
  const pick = (id: string) => {
    const p = people.find((x) => x.id === id); if (!p || !q) return;
    const pos = ta.current?.selectionStart ?? text.length;
    const token = `@${personName(p)} `;
    setPicked((x) => (x.some((y) => y.id === p.id) ? x : [...x, { name: personName(p), id: p.id }]));
    const next = text.slice(0, q.start) + token + text.slice(pos);
    caret.current = q.start + token.length;
    setText(next); setQ(null);
  };
  const send = async () => {
    let body = text.trim(); if (!body || !data.me) return;
    // nombres más largos primero para no cortar «@Ana María» con «@Ana»
    [...picked].sort((a, b) => b.name.length - a.name.length).forEach((m) => {
      body = body.split(`@${m.name}`).join(`@[${m.name}](person:${m.id})`);
    });
    setBusy(true);
    const { data: row, error } = await sb.schema('pm').from('work_item_comments').insert({ work_item_id: itemId, author_id: data.me.id, body }).select('id,author_id,body,created_at,edited_at').single();
    setBusy(false);
    if (error) { toast(`No se pudo comentar: ${error.message}`); return; }
    setText(''); setPicked([]); onPosted?.(row as Comment); void refreshNotifications();
  };
  // Mientras se escribe, las menciones se ven como @Nombre; el texto real conserva el id.
  return (
    <div className="pm-composer">
      <textarea ref={ta} value={text} rows={2} placeholder={placeholder} aria-label="Comentario"
        onChange={(e) => { setText(e.target.value); detect(e.target.value, e.target.selectionStart); }}
        onKeyDown={(e) => {
          if (q && matches.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(matches.length - 1, h + 1)); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[hi].id); return; }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setQ(null); return; }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); }
        }} />
      {q && matches.length > 0 && (
        <div className="pm-sel-panel pm-mention-menu" role="listbox" aria-label="Mencionar a">
          {matches.map((p, i) => (
            <div key={p.id} role="option" aria-selected={i === hi} className={`pm-sel-opt ${i === hi ? 'is-active' : ''}`} onMouseDown={(e) => { e.preventDefault(); pick(p.id); }}>
              <Avatar name={personName(p)} id={p.id} color={p.color} size={18} />{personName(p)}
            </div>
          ))}
        </div>
      )}
      <div className="pm-composer-f">
        <span>{(() => { const on = picked.filter((m) => text.includes(`@${m.name}`)); return on.length ? `Mencionas a ${on.map((m) => m.name).join(', ')} · le llega a su Bandeja` : 'Ctrl+Enter para enviar'; })()}</span>
        <button type="button" className="pm-btn primary" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? 'Enviando…' : 'Comentar'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Actividad → frases
// ---------------------------------------------------------------------------
export interface ActivityRow { id: number; entity: string; entity_id: string; project_id: string | null; action: string; actor_id: string | null; source: string; changes: Record<string, any> | null; created_at: string }
export type ActKind = 'status' | 'dates' | 'comment' | 'assign' | 'structure' | 'other';

const NOISE = new Set(['sort_order', 'updated_at', 'updated_by', 'sequence_id', 'standard_workdays', 'created_at', 'created_by', 'search', 'fts',
  'type_id', 'last_sequence', 'template_version_id', 'template_item_id', 'workspace_id', 'project_id', 'id', 'deleted_by', 'iteration', 'repeats_id', 'target_changes', 'recommits', 'published_version', 'published_drift_wd', 'rework_kind', 'rework_area_kind', 'previous_module_id']);
const FIELD: Record<string, string> = {
  name: 'nombre', description: 'descripción', priority: 'prioridad', progress: 'avance', start_date: 'inicio', target_date: 'fecha vigente',
  actual_start: 'inicio real', actual_end: 'entrega real', duration_workdays: 'duración', module_id: 'etapa', parent_id: 'capítulo', class: 'tipo',
  lead_id: 'líder', complexity_level: 'complejidad', segment_id: 'segmento', project_type_id: 'tipo de proyecto', identifier: 'prefijo', macroproject_id: 'macroproyecto',
  allocation_pct: 'dedicación', end_date: 'fin', status: 'estado', notes: 'nota', capacity_pct: 'capacidad', color: 'color',
  duration_factor: 'factor de duración', committed_due: 'fecha planillada', original_target: 'fin original (V1)', published_target: 'fin publicado', sheets_planned: 'planos planeados', sheets_delivered: 'planos entregados', sheets_changed: 'planos con cambios',
  rework_reason_id: 'motivo del reproceso', rework_area_id: 'área del reproceso', rework_note: 'nota del reproceso', predecessor_id: 'proviene de',
};
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function describe(a: ActivityRow, d: PmData, L: ReturnType<typeof useLookups>): { kind: ActKind; text: React.ReactNode; system: boolean } | null {
  const system = !a.actor_id;
  const ch = a.changes || {};
  const val = (k: string, v: any): string => {
    if (v == null || v === '') return '—';
    if (k === 'state_id') return L.state.get(v)?.name || '?';
    if (k === 'priority') return PRIORITY_LABEL[v as keyof typeof PRIORITY_LABEL] || v;
    if (k === 'module_id') { const m = d.modules.find((x) => x.id === v); return m ? L.moduleName(m) : 'otra etapa'; }
    if (k === 'parent_id') { const w = d.items.find((x) => x.id === v); return w ? itemTitle(w) : 'otro capítulo'; }
    if (k === 'lead_id' || k === 'person_id') return personName(L.person.get(v));
    if (k === 'class') return ({ epic: 'Capítulo', task: 'Tarea', milestone: 'Hito', deliverable: 'Entregable', issue: 'Incidencia' } as Record<string, string>)[v] || String(v);
    if (k === 'segment_id' || k === 'project_type_id') return d.lookups.find((x) => x.id === v)?.name || '(otro)';
    if (k === 'macroproject_id') return d.macroprojects.find((x) => x.id === v)?.name || '(otro)';
    if (k === 'complexity_level') { const c = d.complexity.find((x) => x.level === Number(v)); return c ? `${c.level} · ${c.name}` : String(v); }
    if (k === 'progress' || k === 'allocation_pct' || k === 'capacity_pct') return `${v} %`;
    if (k === 'status') return ({ active: 'activa', ended: 'terminada', planned: 'planeada' } as Record<string, string>)[v] || String(v);
    if (k === 'duration_workdays') return `${v} d`;
    if (isDate(v)) return fmtDate(v);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDate(v.slice(0, 10));
    if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)) return '(otro)';
    return String(v).length > 60 ? String(v).slice(0, 60) + '…' : String(v);
  };
  if (a.action === 'insert:work_item_comments') return { kind: 'comment', system, text: <>comentó: <span className="pm-quote">{plainMentions(String(ch.body || '')).slice(0, 160)}</span></> };
  if (a.action === 'update:work_item_comments' || a.action === 'delete:work_item_comments') return null;
  if (a.action.endsWith(':work_item_assignees')) {
    const who = personName(L.person.get(ch.person_id));
    const sup = ch.kind === 'support';
    return { kind: 'assign', system, text: a.action.startsWith('insert') ? <>{sup ? 'agregó de apoyo a' : 'asignó a'} <b>{who}</b></> : <>quitó a <b>{who}</b>{sup ? ' del apoyo' : ''}</> };
  }
  if (a.entity === 'assignment') {
    const asg = d.assignments.find((x) => x.id === a.entity_id);
    const who = personName(L.person.get(ch.person_id || asg?.person_id));
    if (a.action.startsWith('insert')) return { kind: 'assign', system, text: <>asignó a <b>{who}</b> al proyecto{ch.allocation_pct != null ? <> con {ch.allocation_pct} %</> : ''}</> };
    if (a.action.startsWith('delete')) return { kind: 'assign', system, text: <>quitó a <b>{who}</b> del proyecto</> };
    const ks = Object.keys(ch).filter((k) => FIELD[k] && !NOISE.has(k));
    if (!ks.length) return null;
    return { kind: 'assign', system, text: <>cambió la asignación de <b>{who}</b>: {ks.map((k, i) => <span key={k}>{i ? ' · ' : ''}{FIELD[k]} {val(k, ch[k][0])} → <b>{val(k, ch[k][1])}</b></span>)}</> };
  }
  if (a.action.startsWith('insert:') || a.action.startsWith('delete:')) {
    if (a.action.endsWith('deliverable_details') && a.action.startsWith('insert')) return { kind: 'structure', system, text: <>lo marcó como entregable</> };
    return null; // etiquetas, detalle de incidencias: ruido
  }
  const what = a.entity === 'project' ? 'el proyecto' : a.entity === 'module' ? 'la etapa' : '';
  if (a.action === 'insert') return { kind: 'structure', system, text: <>creó {what || 'el ítem'}</> };
  if (a.action === 'delete') return { kind: 'structure', system, text: <>borró {what || 'el ítem'} definitivamente</> };
  // Solo campos con nombre conocido; columnas técnicas no se muestran.
  const keys = Object.keys(ch).filter((k) => !NOISE.has(k) && (FIELD[k] || k === 'state_id' || k === 'deleted_at'));
  if (!keys.length) return null;
  if ('deleted_at' in ch) return { kind: 'structure', system, text: ch.deleted_at[1] ? <>eliminó {what || 'el ítem'}</> : <>restauró {what || 'el ítem'}</> };
  if ('state_id' in ch) return { kind: 'status', system, text: <>cambió el estado de <b>{val('state_id', ch.state_id[0])}</b> a <b>{val('state_id', ch.state_id[1])}</b></> };
  const dateKeys = keys.filter((k) => ['start_date', 'target_date', 'actual_start', 'actual_end', 'duration_workdays', 'committed_due', 'original_target', 'published_target'].includes(k));
  if (dateKeys.length === keys.length) {
    return { kind: 'dates', system, text: <>{dateKeys.map((k, i) => <span key={k}>{i ? ' · ' : ''}{FIELD[k]} {val(k, ch[k][0])} → <b>{val(k, ch[k][1])}</b></span>)}</> };
  }
  if (keys.includes('module_id') || keys.includes('parent_id')) return { kind: 'structure', system, text: <>lo movió a <b>{keys.includes('parent_id') && ch.parent_id[1] ? val('parent_id', ch.parent_id[1]) : val('module_id', (ch.module_id || [])[1])}</b></> };
  return {
    kind: 'other', system,
    text: <>{keys.slice(0, 3).map((k, i) => <span key={k}>{i ? ' · ' : ''}{k === 'description' ? 'editó la descripción' : <>cambió {FIELD[k]}: {val(k, ch[k][0])} → <b>{val(k, ch[k][1])}</b></>}</span>)}</>,
  };
}

/** Historial de un ítem (pestaña del panel). */
export function History({ itemId }: { itemId: string }) {
  const { sb, data } = usePm();
  const L = useLookups();
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [showSystem, setShowSystem] = useState(false);
  const [limit, setLimit] = useState(12);
  useEffect(() => {
    if (!sb) return;
    void sb.schema('pm').from('activity').select('id,entity,entity_id,project_id,action,actor_id,source,changes,created_at')
      .eq('entity', 'work_item').eq('entity_id', itemId).order('id', { ascending: false }).limit(200)
      .then(({ data: r }) => setRows((r || []) as ActivityRow[]));
  }, [sb, itemId]);
  if (!data) return null;
  const lines = (rows || []).map((a) => ({ a, d: describe(a, data, L) })).filter((x) => x.d && (showSystem || !x.d.system || x.a.source === 'import'));
  const hidden = (rows || []).filter((a) => !a.actor_id && a.source !== 'import').length;
  return (
    <div className="pm-feed">
      {rows === null && <div style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Cargando…</div>}
      {lines.slice(0, limit).map(({ a, d }) => <FeedLine key={a.id} a={a} d={d!} />)}
      {lines.length > limit && <button type="button" className="pm-textbtn" onClick={() => setLimit(limit + 30)}>Ver {Math.min(30, lines.length - limit)} cambios más</button>}
      {rows && !lines.length && <div style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Sin cambios registrados.</div>}
      {hidden > 0 && <button type="button" className="pm-textbtn" onClick={() => setShowSystem(!showSystem)}>{showSystem ? 'Ocultar' : 'Mostrar'} {hidden} ajustes automáticos (roll-up de fechas)</button>}
    </div>
  );
}

export function FeedLine({ a, d, context }: { a: ActivityRow; d: NonNullable<ReturnType<typeof describe>>; context?: React.ReactNode }) {
  const L = useLookups();
  const p = L.person.get(a.actor_id || '');
  const who = a.source === 'import' ? 'Importación' : d.system ? 'Sistema' : personName(p);
  const icon: Record<ActKind, string> = {
    status: 'M8 3a5 5 0 100 10A5 5 0 008 3z', dates: 'M3 5h10M3 5v8h10V5M5.5 3v3M10.5 3v3', comment: 'M3 4h10v7H7l-3 2.5V11H3z',
    assign: 'M8 8a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM3.5 13.5c.6-2.3 2.4-3.5 4.5-3.5s3.9 1.2 4.5 3.5', structure: 'M3 4h4v4H3zM9 8h4v4H9zM5 8v2h4', other: 'M3 8h10M8 3v10',
  };
  return (
    <div className="pm-feed-line">
      {d.system || a.source === 'import'
        ? <span className="pm-feed-ic"><Icon d={icon[d.kind]} size={12} /></span>
        : <Avatar name={personName(p)} id={a.actor_id || undefined} color={p?.color} size={20} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <span className="pm-feed-who">{who}</span> <span className="pm-feed-t">{d.text}</span>
        {context && <div className="pm-feed-ctx">{context}</div>}
      </div>
      <span className="pm-feed-at" title={new Date(a.created_at).toLocaleString('es-CO')}>{ago(a.created_at)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Agrupación: una acción del usuario = una transacción = mismo instante
// (now() es igual para todas las filas de una transacción). Eliminar una etapa
// con 63 ítems se ve como UNA línea, con el detalle desplegable.
// ---------------------------------------------------------------------------
export type FeedEntry = { a: ActivityRow; d: NonNullable<ReturnType<typeof describe>> };
export interface FeedGroup { key: string; head: FeedEntry; rows: FeedEntry[]; summary: React.ReactNode | null }

function verb(a: ActivityRow): string {
  const ch = a.changes || {};
  if (a.action === 'insert') return 'create';
  if (ch.deleted_at) return ch.deleted_at[1] ? 'delete' : 'restore';
  if (ch.state_id) return `state:${ch.state_id[1]}`;
  if (ch.module_id || ch.parent_id) return 'move';
  if (ch.start_date || ch.target_date || ch.actual_end || ch.actual_start) return 'dates';
  if (a.action.startsWith('insert:work_item_comments')) return 'comment';
  return 'other';
}

export function groupActivity(lines: FeedEntry[], L: ReturnType<typeof useLookups>, d: PmData, moduleName?: (id: string) => string | undefined): FeedGroup[] {
  const map = new Map<string, FeedEntry[]>();
  lines.forEach((l) => {
    const k = `${l.a.actor_id}|${l.a.created_at}|${l.a.project_id}|${l.a.source}`;
    map.set(k, [...(map.get(k) || []), l]);
  });
  return [...map.entries()].map(([key, rows]) => {
    if (rows.length === 1) return { key, head: rows[0], rows: [], summary: null };
    const mod = rows.find((r) => r.a.entity === 'module');
    const items = rows.filter((r) => r.a.entity === 'work_item');
    const n = items.length;
    const vs = new Set(items.map((r) => verb(r.a)));
    const one = vs.size === 1 ? [...vs][0] : null;
    const plural = (x: number, s: string, p: string) => `${x} ${x === 1 ? s : p}`;
    let summary: React.ReactNode;
    if (mod) {
      const m = d.modules.find((x) => x.id === mod.a.entity_id);
      const name = m ? L.moduleName(m) : moduleName?.(mod.a.entity_id) || 'sin nombre';
      const v = verb(mod.a);
      summary = <>{v === 'delete' ? 'eliminó' : v === 'restore' ? 'restauró' : v === 'create' ? 'creó' : 'cambió'} la etapa <b>{name}</b>{n ? ` con ${plural(n, 'ítem', 'ítems')}` : ''}</>;
    } else if (one === 'delete') summary = <>eliminó <b>{plural(n, 'ítem', 'ítems')}</b></>;
    else if (one === 'restore') summary = <>restauró <b>{plural(n, 'ítem', 'ítems')}</b></>;
    else if (one === 'create') summary = <>creó <b>{plural(n, 'ítem', 'ítems')}</b></>;
    else if (one === 'move') summary = <>movió <b>{plural(n, 'ítem', 'ítems')}</b></>;
    else if (one === 'dates') summary = <>cambió fechas de <b>{plural(n, 'ítem', 'ítems')}</b></>;
    else if (one?.startsWith('state:')) summary = <>cambió <b>{plural(n, 'ítem', 'ítems')}</b> a <b>{L.state.get(one.slice(6))?.name || '?'}</b></>;
    else summary = <>hizo <b>{plural(rows.length, 'cambio', 'cambios')}</b></>;
    return { key, head: mod || rows[0], rows: rows.filter((r) => r !== mod), summary };
  });
}

export function FeedGroupLine({ g, context, detail }: { g: FeedGroup; context?: React.ReactNode; detail: (a: ActivityRow) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!g.summary) return <FeedLine a={g.head.a} d={g.head.d} context={context} />;
  return (
    <div className="pm-feed-group">
      <FeedLine a={g.head.a} d={{ ...g.head.d, text: g.summary }} context={
        <>
          {context}
          <button type="button" className="pm-feed-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon d={open ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'} size={11} />{open ? 'Ocultar detalle' : `Ver ${g.rows.length} ${g.rows.length === 1 ? 'cambio' : 'cambios'}`}
          </button>
        </>
      } />
      {open && (
        <div className="pm-feed-sub">
          {g.rows.map(({ a, d }) => (
            <div key={a.id} className="pm-feed-subline">
              <span className="pm-feed-subname">{detail(a)}</span>
              <span className="pm-feed-t">{d.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
