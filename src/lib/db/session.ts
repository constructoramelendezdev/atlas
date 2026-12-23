// Cuentas y sesiones propias (auth.users / auth.sesiones). Solo servidor.
import { createHash, randomBytes } from 'crypto';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { getPool } from './pool';
import { SESSION_COOKIE } from './cookie';

const DAYS = 14;
const DUMMY = bcrypt.hashSync(randomBytes(12).toString('hex'), 10);
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
export interface SessionUser { id: string; email: string }

export async function currentUser(): Promise<SessionUser | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const { rows } = await getPool().query(
    'select u.id, u.email from auth.sesiones s join auth.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [hash(token)]);
  return rows[0] ?? null;
}

export async function checkPassword(email: string, password: string): Promise<SessionUser | null> {
  const { rows } = await getPool().query('select id, email, encrypted_password from auth.users where lower(email) = lower($1)', [email.trim()]);
  // Se compara siempre, exista o no la cuenta, para no revelar por el tiempo qué correos hay.
  const ok = await bcrypt.compare(password, rows[0]?.encrypted_password || DUMMY);
  return ok && rows[0]?.encrypted_password ? { id: rows[0].id, email: rows[0].email } : null;
}

export async function openSession(userId: string, secure: boolean) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + DAYS * 864e5);
  const pool = getPool();
  await pool.query('delete from auth.sesiones where expires_at < now()');
  await pool.query('insert into auth.sesiones (token_hash, user_id, expires_at) values ($1, $2, $3)', [hash(token), userId, expires]);
  await pool.query('update auth.users set last_sign_in_at = now() where id = $1', [userId]);
  cookies().set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, path: '/', expires });
}

export async function closeSession() {
  const token = cookies().get(SESSION_COOKIE)?.value;
  cookies().delete(SESSION_COOKIE);
  if (token) await getPool().query('delete from auth.sesiones where token_hash = $1', [hash(token)]);
}

/** Cambia la contraseña y cierra las demás sesiones de la cuenta. */
export async function setPassword(userId: string, password: string) {
  const token = cookies().get(SESSION_COOKIE)?.value ?? '';
  await getPool().query('update auth.users set encrypted_password = $2 where id = $1', [userId, await bcrypt.hash(password, 10)]);
  await getPool().query('delete from auth.sesiones where user_id = $1 and token_hash <> $2', [userId, hash(token)]);
}
