'use client';

// Cliente de datos del navegador. Conserva la forma de encadenar consultas que
// usan las pantallas (schema().from().select().eq()…), pero todo va a /api/pm,
// que lo ejecuta en el Postgres de ATLAS con la identidad de la sesión.
import type { Op, QuerySpec } from './sql';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface DbError { message: string; code?: string; details?: string | null; hint?: string | null }
export interface DbResult { data: any; error: DbError | null }

async function call(url: string, init?: RequestInit): Promise<DbResult> {
  try {
    const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
    const j = await r.json().catch(() => null);
    if (!r.ok || j?.error) return { data: null, error: j?.error ?? { message: `Error ${r.status} del servidor` } };
    return { data: j?.data ?? null, error: null };
  } catch { return { data: null, error: { message: 'No hay conexión con el servidor.', code: 'RED' } }; }
}
const post = (url: string, body: unknown) => call(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

class Query implements PromiseLike<DbResult> {
  private one: false | 'single' | 'maybe' = false;
  constructor(private spec: QuerySpec) {}
  private f(col: string, op: Op, val: unknown, not = false) { (this.spec.filters ??= []).push({ col, op, val, not }); return this; }
  select(columns = '*') { this.spec.columns = columns; return this; }
  eq(c: string, v: unknown) { return this.f(c, 'eq', v); }
  neq(c: string, v: unknown) { return this.f(c, 'neq', v); }
  gt(c: string, v: unknown) { return this.f(c, 'gt', v); }
  gte(c: string, v: unknown) { return this.f(c, 'gte', v); }
  lt(c: string, v: unknown) { return this.f(c, 'lt', v); }
  lte(c: string, v: unknown) { return this.f(c, 'lte', v); }
  is(c: string, v: null | boolean) { return this.f(c, 'is', v); }
  in(c: string, v: readonly unknown[]) { return this.f(c, 'in', v); }
  not(c: string, op: Op, v: unknown) { return this.f(c, op, v, true); }
  order(col: string, o?: { ascending?: boolean }) { (this.spec.order ??= []).push({ col, asc: o?.ascending !== false }); return this; }
  limit(n: number) { this.spec.limit = n; return this; }
  range(from: number, to: number) { this.spec.offset = from; this.spec.limit = to - from + 1; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  private async exec(): Promise<DbResult> {
    const r = await post('/api/pm', this.spec);
    if (r.error || !this.one) return r;
    const rows = (r.data ?? []) as any[];
    if (rows.length === 1 || (rows.length === 0 && this.one === 'maybe')) return { data: rows[0] ?? null, error: null };
    return { data: null, error: { message: rows.length ? 'La consulta devolvió varias filas' : 'No se encontró el registro', code: 'PGRST116' } };
  }
  then<A = DbResult, B = never>(ok?: ((v: DbResult) => A | PromiseLike<A>) | null, ko?: ((e: any) => B | PromiseLike<B>) | null): Promise<A | B> { return this.exec().then(ok, ko); }
}

const pm = {
  from: (target: string) => ({
    select: (columns = '*') => new Query({ kind: 'select', target, columns }),
    insert: (values: any) => new Query({ kind: 'insert', target, values }),
    update: (values: any) => new Query({ kind: 'update', target, values }),
    upsert: (values: any, o?: { onConflict?: string }) => new Query({ kind: 'upsert', target, values, onConflict: o?.onConflict }),
    delete: () => new Query({ kind: 'delete', target }),
  }),
  rpc: (target: string, values?: Record<string, unknown>) => new Query({ kind: 'rpc', target, values }),
};

const fileUrl = (path: string, name?: string) => `/api/archivos?ruta=${encodeURIComponent(path)}${name ? `&nombre=${encodeURIComponent(name)}` : ''}`;

const client = {
  schema: (_: 'pm') => pm,
  auth: {
    getUser: async () => { const r = await call('/api/auth/usuario'); return { data: { user: (r.data?.user ?? null) as { id: string; email: string } | null }, error: r.error }; },
    signIn: (email: string, password: string) => post('/api/auth/entrar', { email, password }),
    changePassword: (actual: string, password: string) => post('/api/auth/clave', { actual, password }),
  },
  files: {
    upload: (path: string, f: File) => call(fileUrl(path), { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f }),
    remove: (path: string) => call(fileUrl(path), { method: 'DELETE' }),
    url: fileUrl,
  },
};
export type DbClient = typeof client;
export const getDb = (): DbClient => client;
