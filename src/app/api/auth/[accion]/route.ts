import { NextResponse } from 'next/server';
import { toError } from '@/lib/db/pool';
import { checkPassword, currentUser, openSession, setPassword } from '@/lib/db/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Freno a los intentos repetidos: 8 fallos por correo cada 15 minutos (por proceso).
const fails = new Map<string, { n: number; until: number }>();
const WINDOW = 15 * 60e3;
const blocked = (k: string) => { const f = fails.get(k); if (f && f.until < Date.now()) { fails.delete(k); return false; } return !!f && f.n >= 8; };
const fail = (k: string) => { if (fails.size > 5000) fails.clear(); const f = fails.get(k); fails.set(k, { n: (f?.n ?? 0) + 1, until: Date.now() + WINDOW }); };
const err = (status: number, message: string, code: string) => NextResponse.json({ error: { message, code } }, { status });

export async function GET(_: Request, { params }: { params: { accion: string } }) {
  if (params.accion !== 'usuario') return err(404, 'No existe', '404');
  try { return NextResponse.json({ data: { user: await currentUser() } }, { headers: { 'cache-control': 'no-store' } }); }
  catch (e) { const { status, error } = toError(e); return NextResponse.json({ error }, { status }); }
}

export async function POST(request: Request, { params }: { params: { accion: string } }) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return err(415, 'Formato no válido', 'FORMATO');
    const b = await request.json();
    const password = String(b.password ?? '');
    if (params.accion === 'entrar') {
      const key = String(b.email ?? '').trim().toLowerCase();
      if (blocked(key)) return err(429, 'Demasiados intentos. Espera 15 minutos.', 'INTENTOS');
      const user = await checkPassword(key, password);
      if (!user) { fail(key); return err(400, 'Correo o contraseña incorrectos.', 'CREDENCIALES'); }
      fails.delete(key);
      const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol;
      await openSession(user.id, proto.startsWith('https'));
      return NextResponse.json({ data: { user } });
    }
    if (params.accion === 'clave') {
      const user = await currentUser();
      if (!user) return err(401, 'Tu sesión venció. Vuelve a iniciar sesión.', 'SESION');
      const key = `clave:${user.id}`;
      if (blocked(key)) return err(429, 'Demasiados intentos. Espera 15 minutos.', 'INTENTOS');
      if (!(await checkPassword(user.email, String(b.actual ?? '')))) { fail(key); return err(400, 'La contraseña actual no es correcta.', 'CREDENCIALES'); }
      if (password.length < 8 || Buffer.byteLength(password) > 72) return err(400, 'Usa entre 8 y 72 caracteres.', 'DEBIL');
      await setPassword(user.id, password);
      return NextResponse.json({ data: { user } });
    }
    return err(404, 'No existe', '404');
  } catch (e) { const { status, error } = toError(e); return NextResponse.json({ error }, { status }); }
}
