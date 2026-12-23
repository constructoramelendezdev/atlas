// Conexión al Postgres de ATLAS (DATABASE_URL). Solo servidor.
import { Pool, types, type PoolClient } from 'pg';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// El JSON armado por Postgres pasa tal cual al navegador, sin decodificarlo aquí.
const TEXT_JSON = { getTypeParser: (oid: number, fmt?: any) => (oid === 114 || oid === 3802 ? (v: string) => v : types.getTypeParser(oid, fmt)) };

const g = globalThis as unknown as { atlasPool?: Pool };

export class ConfigError extends Error {}

export function getPool(): Pool {
  if (g.atlasPool) return g.atlasPool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfigError('Falta DATABASE_URL en .env.local.');
  if (/:CONTRASE(Ñ|%C3%91)A@/i.test(url)) throw new ConfigError('Escribe la contraseña de la base en DATABASE_URL (.env.local) y reinicia la app.');
  const pool = new Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 8000, idleTimeoutMillis: 30000, statement_timeout: 60000, application_name: 'atlas', types: TEXT_JSON as any });
  pool.on('error', (e) => console.error('[atlas] conexión perdida:', e.message));
  g.atlasPool = pool;
  return pool;
}

/** Ejecuta en una transacción con la identidad de la persona: la RLS decide qué ve y qué edita. */
export async function asUser<T>(userId: string, fn: (c: PoolClient) => Promise<T>, readOnly = false): Promise<T> {
  if (!UUID.test(userId)) throw new Error('Usuario no válido');
  const c = await getPool().connect();
  let broken = false;
  try {
    await c.query(`begin${readOnly ? ' read only' : ''}; set local timezone = 'UTC'; set local createrole_self_grant = ''; set local "request.jwt.claim.sub" = '${userId}'`);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    try { await c.query('rollback'); } catch { broken = true; }
    throw e;
  } finally {
    c.release(broken);
  }
}

/** Traduce errores de Postgres y de red al formato { message, code, details, hint } que usa la app. */
export function toError(e: any): { status: number; error: { message: string; code: string; details: string | null; hint: string | null } } {
  const mk = (status: number, message: string, code: string) => ({ status, error: { message, code, details: e?.detail ?? null, hint: e?.hint ?? null } });
  if (e instanceof ConfigError) return mk(503, e.message, 'CONFIG');
  const code = String(e?.code ?? '');
  if (/^(ECONN|ETIMEDOUT|EHOST|ENOTFOUND|EPIPE)/.test(code) || /timeout exceeded when trying to connect|Connection terminated/i.test(e?.message ?? ''))
    return mk(503, 'No hay conexión con la base de datos. Revisa que el túnel SSH esté abierto.', 'CONEXION');
  if (code === '28P01') return mk(503, 'La base rechazó la contraseña de DATABASE_URL.', code);
  if (code.length === 5) return mk(400, e.message, code);
  console.error('[atlas]', e);
  return mk(400, e?.message || 'Error inesperado', code || 'ERROR');
}
