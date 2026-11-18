// Herramientas del asistente, ejecutadas en el navegador sobre los datos que la
// persona ya tiene cargados (PmData) y, para dependencias, comentarios y
// actividad, con consultas a Supabase con su propia sesión (aplican las RLS).
// Todas son de solo lectura y devuelven JSON compacto para Claude.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DONE, closedProjects, fmtDate, personLoad, personName, projectStats, todayIso,
  type ItemClass, type Module, type PmData, type Project, type StateGroup, type WorkItem,
} from '@/lib/pm/data';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Input = Record<string, any>;
export interface ToolCtx { data: PmData; sb: SupabaseClient | null }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const CLASS_ES: Record<ItemClass, string> = { epic: 'capítulo', task: 'tarea', milestone: 'hito', deliverable: 'entregable', issue: 'incidencia' };
const CLASS_IN: Record<string, ItemClass> = { capitulo: 'epic', tarea: 'task', hito: 'milestone', entregable: 'deliverable', incidencia: 'issue' };
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const isIso = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** Quita campos vacíos para ahorrar tokens. */
const compact = <T extends Record<string, any>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))) as Partial<T>;

function helpers(d: PmData) {
  const state = new Map(d.states.map((s) => [s.id, s]));
  const person = new Map(d.people.map((p) => [p.id, p]));
  const project = new Map(d.projects.map((p) => [p.id, p]));
  const module = new Map(d.modules.map((m) => [m.id, m]));
  const mtype = new Map(d.moduleTypes.map((m) => [m.id, m]));
  const item = new Map(d.items.map((w) => [w.id, w]));
  const groupOf = (id: string | null | undefined): StateGroup => (id && state.get(id)?.group) || 'unstarted';
  const moduleName = (m?: Module | null) => {
    if (!m) return '';
    const t = mtype.get(m.module_type_id)?.name || 'Etapa';
    return m.name || (m.iteration > 1 ? `${t} (${m.iteration})` : t);
  };
  const key = (w: WorkItem) => `${project.get(w.project_id)?.identifier || '?'}-${w.sequence_id}`;
  const names = (ids?: string[]) => (ids || []).map((id) => personName(person.get(id)));
  const findProject = (q?: string): Project | null | undefined => {
    if (!q) return undefined;
    const t = norm(q);
    return d.projects.find((p) => norm(p.identifier) === t || (p.code && norm(p.code) === t))
      || d.projects.find((p) => norm(p.name) === t)
      || d.projects.find((p) => norm(p.name).includes(t) || t.includes(norm(p.identifier)))
      || null;
  };
  const findPerson = (q?: string) => {
    if (!q) return undefined;
    const t = norm(q);
    return d.people.find((p) => norm(personName(p)) === t || (p.email && norm(p.email) === t))
      || d.people.find((p) => norm(p.full_name).includes(t) || norm(personName(p)).includes(t) || (p.email && norm(p.email).startsWith(t)))
      || null;
  };
  const row = (w: WorkItem) => {
    const p = project.get(w.project_id);
    const sch = d.schedule.get(w.id);
    const crit = d.critical.get(w.id);
    const st = state.get(w.state_id);
    const parent = w.parent_id ? item.get(w.parent_id) : null;
    return compact({
      clave: key(w), nombre: w.name, tipo: CLASS_ES[w.class],
      proyecto: p ? `${p.identifier} · ${p.name}` : undefined,
      etapa: moduleName(w.module_id ? module.get(w.module_id) : null),
      capitulo: parent?.name,
      estado: st?.name,
      responsables: names(d.assignees.get(w.id)), apoyo: names(d.support.get(w.id)),
      inicio: w.start_date, fin_vigente: w.target_date,
      fin_publicado: w.published_target && w.published_target !== w.target_date ? `${w.published_target} (V${w.published_version})` : undefined,
      inicio_real: w.actual_start, entrega_real: w.actual_end,
      avance_pct: w.progress || undefined,
      atraso_dias_habiles: sch?.late_wd || undefined,
      ruta_critica: crit?.is_critical || undefined,
      holgura_dias_habiles: crit && !crit.is_critical && crit.float_wd != null ? crit.float_wd : undefined,
    });
  };
  return { state, person, project, module, item, groupOf, moduleName, key, names, findProject, findPerson, row };
}

const notFound = (what: string, q: string) => ({ error: `No encontré ${what} «${q}». Usa listar_proyectos o equipo para ver los nombres disponibles.` });

// ---------------------------------------------------------------------------
function listarProyectos(ctx: ToolCtx, a: Input) {
  const d = ctx.data;
  const H = helpers(d);
  const mtypeOrder = new Map(d.moduleTypes.map((m) => [m.id, m.sort_order]));
  const closed = closedProjects(d);
  const t = a.texto ? norm(String(a.texto)) : '';
  const list = d.projects
    .filter((p) => a.incluir_cerrados || !closed.has(p.id))
    .filter((p) => !t || norm(p.identifier).includes(t) || norm(p.name).includes(t) || (p.code && norm(p.code).includes(t)));
  return {
    hoy: todayIso(),
    total: list.length,
    proyectos: list.map((p) => {
      const s = projectStats(d, p, H.groupOf, mtypeOrder);
      const team = d.assignments.filter((x) => x.project_id === p.id && x.status === 'active');
      return compact({
        prefijo: p.identifier, nombre: p.name, codigo: p.code,
        estado: H.state.get(p.state_id)?.name, lider: p.lead_id ? personName(H.person.get(p.lead_id)) : undefined,
        inicio: p.start_date, fin: p.target_date,
        etapa_actual: H.moduleName(s.currentModule),
        avance_pct: s.progress,
        items: { total: s.total, completados: s.done, vencidos: s.late, por_vencer_7_dias: s.dueSoon },
        proxima_entrega: s.nextDue,
        equipo: team.map((x) => `${personName(H.person.get(x.person_id))} ${x.allocation_pct}%${x.module_id ? ` (${H.moduleName(H.module.get(x.module_id))})` : ''}`),
      });
    }),
  };
}

function buscarItems(ctx: ToolCtx, a: Input) {
  const d = ctx.data;
  const H = helpers(d);
  const today = todayIso();
  let items = d.items;
  if (a.proyecto) {
    const p = H.findProject(a.proyecto);
    if (!p) return notFound('el proyecto', a.proyecto);
    items = items.filter((w) => w.project_id === p.id);
  } else if (!a.incluir_proyectos_cerrados) {
    // Sin proyecto concreto, lo de proyectos terminados o cancelados es ruido.
    const closed = closedProjects(d);
    items = items.filter((w) => !closed.has(w.project_id));
  }
  if (a.etapa) {
    const t = norm(String(a.etapa));
    items = items.filter((w) => w.module_id && norm(H.moduleName(H.module.get(w.module_id))).includes(t));
  }
  if (a.persona) {
    const per = H.findPerson(a.persona);
    if (!per) return notFound('a la persona', a.persona);
    items = items.filter((w) => d.assignees.get(w.id)?.includes(per.id) || d.support.get(w.id)?.includes(per.id));
  }
  const tipo = a.tipo || 'default';
  if (tipo === 'default') items = items.filter((w) => w.class !== 'epic');
  else if (tipo !== 'todos' && CLASS_IN[tipo]) items = items.filter((w) => w.class === CLASS_IN[tipo]);
  const g = (w: WorkItem) => H.groupOf(w.state_id);
  const open = (w: WorkItem) => !DONE.includes(g(w));
  const estado = a.estado || 'abiertos';
  const byState: Record<string, (w: WorkItem) => boolean> = {
    abiertos: open,
    vencidos: (w) => open(w) && !!w.target_date && w.target_date < today,
    por_vencer: (w) => open(w) && !!w.target_date && w.target_date >= today && w.target_date <= addDays(today, 7),
    en_curso: (w) => g(w) === 'started',
    sin_empezar: (w) => ['backlog', 'triage', 'unstarted'].includes(g(w)),
    pausados: (w) => g(w) === 'paused',
    completados: (w) => g(w) === 'completed',
    cancelados: (w) => g(w) === 'cancelled',
    todos: () => true,
  };
  items = items.filter(byState[estado] || open);
  if (isIso(a.desde) || isIso(a.hasta)) {
    const from = isIso(a.desde) ? a.desde : '0000-01-01';
    const to = isIso(a.hasta) ? a.hasta : '9999-12-31';
    items = items.filter((w) => {
      const s = w.start_date || w.target_date; const e = w.target_date || w.start_date;
      return !!s && !!e && s <= to && e >= from;
    });
  }
  if (a.solo_ruta_critica) items = items.filter((w) => d.critical.get(w.id)?.is_critical);
  if (a.texto) {
    const words = norm(String(a.texto)).split(' ').filter(Boolean);
    items = items.filter((w) => { const h = norm(`${w.name} ${w.description || ''} ${H.key(w)}`); return words.every((x) => h.includes(x)); });
  }
  items = [...items].sort((x, y) => (x.target_date || '9999').localeCompare(y.target_date || '9999'));
  const limit = Math.min(150, Math.max(1, Number(a.limite) || 40));
  return { hoy: today, total: items.length, mostrados: Math.min(limit, items.length), items: items.slice(0, limit).map(H.row) };
}

async function detalleItem(ctx: ToolCtx, a: Input) {
  const d = ctx.data;
  const H = helpers(d);
  const q = String(a.clave || '').trim();
  const m = q.match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
  let w: WorkItem | undefined;
  if (m) {
    const p = d.projects.find((x) => norm(x.identifier) === norm(m[1]));
    w = p ? d.items.find((x) => x.project_id === p.id && x.sequence_id === Number(m[2])) : undefined;
  }
  if (!w) {
    const t = norm(q);
    w = d.items.find((x) => norm(x.name) === t) || d.items.find((x) => norm(x.name).includes(t));
  }
  if (!w) return notFound('el ítem', q);
  const out: Record<string, any> = { ...H.row(w) };
  if (w.description) out.descripcion = w.description.length > 1500 ? w.description.slice(0, 1500) + '…' : w.description;
  if (w.class === 'epic') {
    const kids = d.items.filter((x) => x.parent_id === w!.id);
    out.contenido = { total: kids.length, abiertos: kids.filter((x) => !DONE.includes(H.groupOf(x.state_id))).length, items: kids.slice(0, 40).map((x) => `${H.key(x)} ${x.name} · ${H.state.get(x.state_id)?.name} · fin ${x.target_date || '—'}`) };
  }
  // Versiones publicadas del fin (V1, V2…) con su motivo.
  const rel = new Map(d.releases.map((r) => [r.id, r]));
  const area = new Map(d.lookups.map((l) => [l.id, l.name]));
  out.versiones_fin = d.releaseItems.filter((ri) => ri.work_item_id === w!.id).sort((x, y) => x.version - y.version).map((ri) => {
    const r = rel.get(ri.release_id);
    return compact({ version: `V${ri.version}`, fin: ri.target_date, antes: ri.prev_target, cambio_dias_habiles: ri.delta_wd, publicacion: r ? `P${r.number} ${r.created_at.slice(0, 10)}` : undefined, area: r?.area_id ? area.get(r.area_id) : undefined, motivo: r?.reason });
  });
  if (ctx.sb) {
    const pm = ctx.sb.schema('pm');
    const [{ data: preds }, { data: succs }, { data: comments }] = await Promise.all([
      pm.from('work_item_relations').select('from_id,type,lag_workdays').eq('to_id', w.id),
      pm.from('work_item_relations').select('to_id,type,lag_workdays').eq('from_id', w.id),
      pm.from('work_item_comments').select('author_id,body,created_at').eq('work_item_id', w.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(8),
    ]);
    const rel2 = (id: string, type: string, lag: number) => {
      const x = H.item.get(id);
      if (!x) return '(ítem no visible)';
      return `${H.key(x)} ${x.name} · ${type.toUpperCase()}${lag ? (lag > 0 ? '+' : '') + lag : ''} · ${H.state.get(x.state_id)?.name} · fin ${x.target_date || '—'}${DONE.includes(H.groupOf(x.state_id)) ? ' ✓' : ''}`;
    };
    out.predecesoras = (preds || []).map((r: any) => rel2(r.from_id, r.type, r.lag_workdays));
    out.sucesoras = (succs || []).map((r: any) => rel2(r.to_id, r.type, r.lag_workdays));
    out.comentarios_recientes = (comments || []).map((c: any) => `${c.created_at.slice(0, 10)} ${personName(H.person.get(c.author_id))}: ${String(c.body).replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1').slice(0, 400)}`);
  }
  return compact(out);
}

function equipo(ctx: ToolCtx, a: Input) {
  const d = ctx.data;
  const H = helpers(d);
  const today = todayIso();
  const closed = closedProjects(d);
  let people = d.people;
  if (a.proyecto) {
    const p = H.findProject(a.proyecto);
    if (!p) return notFound('el proyecto', a.proyecto);
    const ids = new Set(d.assignments.filter((x) => x.project_id === p.id && x.status === 'active').map((x) => x.person_id));
    d.items.filter((w) => w.project_id === p.id).forEach((w) => (d.assignees.get(w.id) || []).forEach((id) => ids.add(id)));
    people = people.filter((x) => ids.has(x.id));
  }
  let one: ReturnType<typeof H.findPerson>;
  if (a.persona) {
    one = H.findPerson(a.persona);
    if (!one) return notFound('a la persona', a.persona);
    people = [one];
  }
  const roleName = new Map(d.roles.map((r) => [r.id, r.name]));
  return {
    hoy: today,
    personas: people.map((per) => {
      const mine = d.items.filter((w) => d.assignees.get(w.id)?.includes(per.id) && w.class !== 'epic' && !DONE.includes(H.groupOf(w.state_id)) && !closed.has(w.project_id));
      const asg = d.assignments.filter((x) => x.person_id === per.id && x.status === 'active' && !closed.has(x.project_id) && (!x.end_date || x.end_date >= today));
      const base = compact({
        nombre: personName(per), rol: per.role_id ? roleName.get(per.role_id) : undefined, correo: per.email,
        capacidad_pct: per.capacity_pct ?? 100,
        carga_actual_pct: personLoad(d, per.id),
        asignaciones: asg.map((x) => `${H.project.get(x.project_id)?.identifier || '?'} ${x.allocation_pct}%${x.module_id ? ` · ${H.moduleName(H.module.get(x.module_id))}` : ''}${x.start_date || x.end_date ? ` (${x.start_date || '…'} a ${x.end_date || '…'})` : ''}`),
        items_abiertos: mine.length,
        items_vencidos: mine.filter((w) => w.target_date && w.target_date < today).length,
      });
      if (!one) return base;
      return { ...base, items: [...mine].sort((x, y) => (x.target_date || '9999').localeCompare(y.target_date || '9999')).slice(0, 40).map(H.row) };
    }),
  };
}

function publicaciones(ctx: ToolCtx, a: Input) {
  const d = ctx.data;
  const H = helpers(d);
  let rels = d.releases;
  if (a.proyecto) {
    const p = H.findProject(a.proyecto);
    if (!p) return notFound('el proyecto', a.proyecto);
    rels = rels.filter((r) => r.project_id === p.id);
  }
  if (isIso(a.desde)) rels = rels.filter((r) => r.created_at.slice(0, 10) >= a.desde);
  const area = new Map(d.lookups.map((l) => [l.id, l.name]));
  return {
    total: rels.length,
    publicaciones: rels.slice(-30).map((r) => {
      const ch = d.releaseItems.filter((ri) => ri.release_id === r.id);
      const moved = ch.filter((ri) => ri.prev_target && ri.prev_target !== ri.target_date)
        .sort((x, y) => Math.abs(y.delta_wd || 0) - Math.abs(x.delta_wd || 0));
      return compact({
        publicacion: `P${r.number}`, tipo: r.kind === 'initial' ? 'línea inicial' : 'cambio', fecha: r.created_at.slice(0, 10),
        proyecto: H.project.get(r.project_id)?.identifier, etapa: r.module_id ? H.moduleName(H.module.get(r.module_id)) : undefined,
        area: r.area_id ? area.get(r.area_id) : undefined, motivo: r.reason, publicada_por: r.published_by ? personName(H.person.get(r.published_by)) : undefined,
        items_publicados: ch.length, items_movidos: moved.length,
        cambios: moved.slice(0, 15).map((ri) => { const w = H.item.get(ri.work_item_id); return `${w ? `${H.key(w)} ${w.name}` : '(ítem)'}: ${fmtDate(ri.prev_target, true)} → ${fmtDate(ri.target_date, true)} (${(ri.delta_wd || 0) > 0 ? '+' : ''}${ri.delta_wd ?? '?'} d háb.)`; }),
      });
    }),
  };
}

async function actividad(ctx: ToolCtx, a: Input) {
  if (!ctx.sb) return { error: 'Sin conexión a la base.' };
  const d = ctx.data;
  const H = helpers(d);
  const dias = Math.min(60, Math.max(1, Number(a.dias) || 7));
  let q = ctx.sb.schema('pm').from('activity').select('entity,entity_id,project_id,action,actor_id,changes,created_at')
    .gte('created_at', new Date(Date.now() - dias * 864e5).toISOString()).not('actor_id', 'is', null)
    .order('id', { ascending: false }).limit(300);
  if (a.proyecto) {
    const p = H.findProject(a.proyecto);
    if (!p) return notFound('el proyecto', a.proyecto);
    q = q.eq('project_id', p.id);
  }
  if (a.persona) {
    const per = H.findPerson(a.persona);
    if (!per) return notFound('a la persona', a.persona);
    q = q.eq('actor_id', per.id);
  }
  const { data: rows, error } = await q;
  if (error) return { error: error.message };
  const FIELDS = new Set(['name', 'state_id', 'start_date', 'target_date', 'actual_start', 'actual_end', 'progress', 'module_id', 'parent_id', 'deleted_at', 'allocation_pct', 'lead_id', 'priority', 'published_target']);
  const val = (k: string, v: any) => {
    if (v == null || v === '') return '—';
    if (k === 'state_id') return H.state.get(v)?.name || '?';
    if (k === 'module_id') return H.moduleName(H.module.get(v)) || 'otra etapa';
    if (k === 'parent_id') return H.item.get(v)?.name || 'otro capítulo';
    if (k === 'lead_id' || k === 'person_id') return personName(H.person.get(v));
    return String(v).slice(0, 60);
  };
  const what = (r: any) => {
    if (r.entity === 'work_item') { const w = H.item.get(r.entity_id); return w ? `${H.key(w)} ${w.name}` : 'ítem eliminado'; }
    if (r.entity === 'project') return `proyecto ${H.project.get(r.entity_id)?.identifier || ''}`;
    if (r.entity === 'module') return `etapa ${H.moduleName(H.module.get(r.entity_id))}`;
    return r.entity;
  };
  const lines: string[] = [];
  for (const r of rows || []) {
    const who = personName(H.person.get(r.actor_id));
    const ch = r.changes || {};
    const when = r.created_at.slice(0, 16).replace('T', ' ');
    let text: string | null = null;
    if (r.action === 'insert:work_item_comments') {
      const w = H.item.get(ch.work_item_id);
      text = `comentó en ${w ? H.key(w) : 'un ítem'}: «${String(ch.body || '').replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1').slice(0, 140)}»`;
    } else if (r.action.endsWith(':work_item_assignees')) {
      const w = H.item.get(ch.work_item_id);
      text = `${r.action.startsWith('insert') ? 'asignó a' : 'quitó a'} ${val('person_id', ch.person_id)} ${r.action.startsWith('insert') ? 'en' : 'de'} ${w ? `${H.key(w)} ${w.name}` : 'un ítem'}`;
    } else if (r.action === 'insert') text = `creó ${what(r)}`;
    else if (r.action === 'update') {
      const ks = Object.keys(ch).filter((k) => FIELDS.has(k) && Array.isArray(ch[k]));
      if (!ks.length) continue;
      if (ks.includes('deleted_at')) text = `${ch.deleted_at[1] ? 'eliminó' : 'restauró'} ${what(r)}`;
      else text = `${what(r)}: ${ks.map((k) => `${k === 'state_id' ? 'estado' : k} ${val(k, ch[k][0])} → ${val(k, ch[k][1])}`).join(' · ')}`;
    }
    if (text) lines.push(`${when} ${who}: ${text}`);
    if (lines.length >= 120) break;
  }
  return { dias, cambios: lines.length, actividad: lines };
}

// ---------------------------------------------------------------------------
export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<{ content: string; isError: boolean }> {
  const a: Input = input && typeof input === 'object' ? (input as Input) : {};
  try {
    let r: any;
    switch (name) {
      case 'listar_proyectos': r = listarProyectos(ctx, a); break;
      case 'buscar_items': r = buscarItems(ctx, a); break;
      case 'detalle_item': r = await detalleItem(ctx, a); break;
      case 'equipo': r = equipo(ctx, a); break;
      case 'publicaciones_fechas': r = publicaciones(ctx, a); break;
      case 'actividad_reciente': r = await actividad(ctx, a); break;
      default: return { content: `Herramienta desconocida: ${name}`, isError: true };
    }
    return { content: JSON.stringify(r), isError: !!r?.error };
  } catch (e) {
    return { content: `Error al consultar: ${(e as Error).message}`, isError: true };
  }
}
