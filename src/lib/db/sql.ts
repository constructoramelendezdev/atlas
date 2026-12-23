// Convierte las consultas de la app en SQL con parámetros. Los valores nunca se
// concatenan; los identificadores se validan y se citan. Solo servidor.
import type { PoolClient } from 'pg';

export type Op = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'is' | 'in';
export interface Filter { col: string; op: Op; val: unknown; not?: boolean }
export interface QuerySpec {
  kind: 'select' | 'insert' | 'update' | 'upsert' | 'delete' | 'rpc';
  target: string;
  columns?: string | null;
  values?: any;
  onConflict?: string;
  filters?: Filter[];
  order?: { col: string; asc: boolean }[];
  limit?: number; offset?: number;
}

/** Funciones que la interfaz puede llamar. Las demás son internas. */
const RPC = new Set(['apply_module_factor', 'change_state', 'create_module', 'critical_path', 'delete_module', 'duration_factor', 'import_schedule',
  'instantiate_template', 'patch_work_items', 'publish_dates', 'renumber_project', 'repeat_epic', 'save_template_version', 'set_item_type', 'workdays_many', 'workspace_role']);
/** Registros que solo escriben los triggers, y el del importador, que no se expone. */
const READ_ONLY = new Set(['activity', 'state_changes']);
const HIDDEN = new Set(['import_map']);

const bad = (m: string) => Object.assign(new Error(m), { code: 'PGRST100' });
const id = (s: unknown) => { if (typeof s !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw bad(`Nombre no válido: ${String(s).slice(0, 60)}`); return `"${s}"`; };
const cols = (s: string | null | undefined) => (!s || s.trim() === '*' ? '*' : s.split(',').map((c) => id(c.trim())).join(', '));
const nat = (n: unknown) => { if (!Number.isInteger(n) || (n as number) < 0) throw bad('Límite no válido'); return n as number; };
const CMP: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function where(filters: Filter[] | undefined, a: string, p: unknown[]) {
  if (!filters?.length) return '';
  return ' where ' + filters.map((f) => {
    const c = `${a}.${id(f.col)}`;
    let x: string;
    if (f.op === 'is') {
      if (f.val !== null && typeof f.val !== 'boolean') throw bad('Filtro «is» no válido');
      x = `${c} is ${f.val === null ? 'null' : String(f.val)}`;
    } else if (f.op === 'in') {
      if (!Array.isArray(f.val)) throw bad('Filtro «in» no válido');
      p.push(f.val); x = `${c} = any($${p.length})`;
    } else if (CMP[f.op]) { p.push(f.val); x = `${c} ${CMP[f.op]} $${p.length}`; }
    else throw bad('Filtro no válido');
    return f.not ? `not (${x})` : x;
  }).join(' and ');
}
function tail(q: QuerySpec) {
  let s = '';
  if (q.order?.length) s += ' order by ' + q.order.map((o) => `t.${id(o.col)} ${o.asc ? 'asc' : 'desc'}`).join(', ');
  if (q.limit != null) s += ` limit ${nat(q.limit)}`;
  if (q.offset) s += ` offset ${nat(q.offset)}`;
  return s;
}
const agg = (inner: string) => `select coalesce(json_agg(q), '[]'::json)::text as j from (${inner}) q`;

/** Devuelve el resultado ya en JSON (texto), o 'null' si la operación no pide filas. */
export async function run(c: PoolClient, q: QuerySpec): Promise<string> {
  const p: unknown[] = [];
  if (q.kind === 'rpc') return runRpc(c, q, p);
  if (HIDDEN.has(q.target) || (READ_ONLY.has(q.target) && q.kind !== 'select')) throw Object.assign(new Error(`Sin permiso sobre ${q.target}`), { code: '42501' });
  const t = `pm.${id(q.target)}`;
  let sql: string;
  if (q.kind === 'select') {
    sql = `select ${cols(q.columns)} from ${t} t${where(q.filters, 't', p)}${tail(q)}`;
    return (await c.query(agg(sql), p)).rows[0].j;
  }
  if (q.kind === 'insert' || q.kind === 'upsert') {
    const rows: any[] = Array.isArray(q.values) ? q.values : [q.values];
    const names = Array.from(new Set(rows.flatMap((r) => Object.keys(r ?? {}))));
    if (!rows.length || !names.length) return 'null';
    const list = names.map(id).join(', ');
    p.push(JSON.stringify(rows));
    sql = `insert into ${t} as t (${list}) select ${list} from jsonb_populate_recordset(null::${t}, $1::jsonb)`;
    if (q.kind === 'upsert') {
      const key: string[] = q.onConflict ? q.onConflict.split(',').map((s) => s.trim())
        : (await c.query("select a.attname::text as n from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indisprimary and i.indrelid = to_regclass($1)", [t])).rows.map((r) => r.n);
      const set = names.filter((n) => !key.includes(n)).map((n) => `${id(n)} = excluded.${id(n)}`).join(', ');
      sql += ` on conflict (${key.map(id).join(', ')}) do ${set ? `update set ${set}` : 'nothing'}`;
    }
  } else {
    // Igual que antes: sin filtro no se modifica una tabla entera.
    if (!q.filters?.length) throw bad('Falta un filtro para modificar o borrar.');
    if (q.kind === 'update') {
      const names = Object.keys(q.values ?? {});
      if (!names.length) return q.columns != null ? '[]' : 'null';
      p.push(JSON.stringify(q.values));
      sql = `update ${t} as t set ${names.map((n) => `${id(n)} = s.${id(n)}`).join(', ')} from jsonb_populate_record(null::${t}, $1::jsonb) s${where(q.filters, 't', p)}`;
    } else if (q.kind === 'delete') sql = `delete from ${t} as t${where(q.filters, 't', p)}`;
    else throw bad('Operación no válida');
  }
  if (q.columns == null) { await c.query(sql, p); return 'null'; }
  return (await c.query(`with w as (${sql} returning t.*) ${agg(`select ${cols(q.columns)} from w`)}`, p)).rows[0].j;
}

interface Fn { names: string[]; types: string[]; defaults: number; set: boolean; ret: string; composite: boolean }
async function runRpc(c: PoolClient, q: QuerySpec, p: unknown[]) {
  if (!RPC.has(q.target)) throw Object.assign(new Error(`Función no disponible: ${String(q.target).slice(0, 60)}`), { code: 'PGRST202' });
  const args = Object.entries(q.values ?? {}).filter(([, v]) => v !== undefined);
  const { rows } = await c.query(
    `select (p.proargnames)[1:p.pronargs]::text[] as names,
            array(select format_type(x, null) from unnest(p.proargtypes::oid[]) with ordinality u(x, i) order by i)::text[] as types,
            p.pronargdefaults::int as defaults, p.proretset as set, format_type(p.prorettype, null) as ret, t.typtype = 'c' as composite
       from pg_proc p join pg_type t on t.oid = p.prorettype
      where p.pronamespace = 'pm'::regnamespace and p.proname = $1`, [q.target]);
  const fn = (rows as Fn[]).find((f) => args.every(([n]) => (f.names ?? []).includes(n)) && (f.names ?? []).slice(0, f.types.length - f.defaults).every((n) => args.some(([a]) => a === n)));
  if (!fn) throw Object.assign(new Error(`Argumentos no válidos para ${q.target}`), { code: 'PGRST202' });
  const call = `pm.${id(q.target)}(${args.map(([n, v]) => {
    const type = fn.types[fn.names.indexOf(n)];
    p.push(v !== null && /^jsonb?$/.test(type) ? JSON.stringify(v) : v);
    return `${id(n)} => $${p.length}::${type}`;
  }).join(', ')})`;
  if (fn.set) return (await c.query(agg(`select * from ${call} t${where(q.filters, 't', p)}${tail(q)}`), p)).rows[0].j as string;
  if (fn.ret === 'void') { await c.query(`select ${call}`, p); return 'null'; }
  return ((await c.query(`select to_json(x)::text as j from (select ${call} as x) y`, p)).rows[0].j ?? 'null') as string;
}
