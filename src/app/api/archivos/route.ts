import { NextResponse } from 'next/server';
import { asUser, toError } from '@/lib/db/pool';
import { currentUser } from '@/lib/db/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX = 25 * 1024 * 1024;
// Solo estos tipos se abren en el navegador; el resto se descarga (un HTML o SVG podría ejecutar código).
const INLINE = /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf)$/i;
const fail = (status: number, message: string) => NextResponse.json({ error: { message } }, { status });

// Mismas reglas que tenía el almacenamiento: leer si ve el proyecto, subir si lo edita,
// borrar si subió el archivo o administra el proyecto. La ruta empieza por el id del proyecto.
async function handle(request: Request, rule: 'can_read_project' | 'can_edit_project' | null, fn: (c: any, path: string, uid: string) => Promise<Response>) {
  try {
    const user = await currentUser();
    if (!user) return fail(401, 'Tu sesión venció. Vuelve a iniciar sesión.');
    const path = new URL(request.url).searchParams.get('ruta') ?? '';
    if (!path || path.length > 500) return fail(400, 'Ruta no válida');
    return await asUser(user.id, async (c) => {
      if (rule && !(await c.query(`select pm.${rule}(pm.safe_uuid(split_part($1, '/', 1))) as ok`, [path])).rows[0].ok) return fail(403, 'Sin permiso sobre este archivo');
      return fn(c, path, user.id);
    });
  } catch (e) { const { status, error } = toError(e); return NextResponse.json({ error }, { status }); }
}

export const GET = (request: Request) => handle(request, 'can_read_project', async (c, path) => {
  const { rows } = await c.query('select contenido, mime_type from archivos.objetos where ruta = $1', [path]);
  if (!rows[0]) return fail(404, 'El archivo no existe');
  const mime = rows[0].mime_type || 'application/octet-stream';
  const inline = INLINE.test(mime);
  const name = new URL(request.url).searchParams.get('nombre') || path.split('/').pop()!.replace(/^[0-9a-f-]{36}-/, '');
  return new Response(new Uint8Array(rows[0].contenido), { headers: {
    'content-type': inline ? mime : 'application/octet-stream',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => '%' + x.charCodeAt(0).toString(16))}`,
    'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
  } });
});

export const PUT = (request: Request) => handle(request, 'can_edit_project', async (c, path, uid) => {
  if (Number(request.headers.get('content-length') ?? 0) > MAX) return fail(413, 'El máximo es 25 MB');
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length > MAX) return fail(413, 'El máximo es 25 MB');
  await c.query('insert into archivos.objetos (ruta, owner_id, mime_type, contenido) values ($1, $2, $3, $4)', [path, uid, request.headers.get('content-type'), body]);
  return NextResponse.json({ data: { path } });
});

export const DELETE = (request: Request) => handle(request, null, async (c, path, uid) => {
  await c.query("delete from archivos.objetos where ruta = $1 and (owner_id = $2 or pm.is_project_admin(pm.safe_uuid(split_part(ruta, '/', 1))))", [path, uid]);
  return NextResponse.json({ data: { path } });
});
