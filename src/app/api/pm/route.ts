import { NextResponse } from 'next/server';
import { asUser, toError } from '@/lib/db/pool';
import { currentUser } from '@/lib/db/session';
import { run, type QuerySpec } from '@/lib/db/sql';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Única puerta a los datos: la consulta corre con la identidad de la sesión y la RLS decide.
export async function POST(request: Request) {
  try {
    // Exigir JSON impide que un formulario de otro sitio llegue aquí con la cookie de la persona.
    if (!request.headers.get('content-type')?.startsWith('application/json')) return NextResponse.json({ error: { message: 'Formato no válido', code: 'FORMATO' } }, { status: 415 });
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: { message: 'Tu sesión venció. Vuelve a iniciar sesión.', code: 'SESION' } }, { status: 401 });
    const spec = (await request.json()) as QuerySpec;
    const json = await asUser(user.id, (c) => run(c, spec), spec.kind === 'select');
    return new NextResponse(`{"data":${json}}`, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  } catch (e) {
    const { status, error } = toError(e);
    return NextResponse.json({ error }, { status });
  }
}
