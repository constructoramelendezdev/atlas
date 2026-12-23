import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/db/session';
import { parseScheduleBuffer } from '@/lib/import/parseSchedule';

export const runtime = 'nodejs';
export const maxDuration = 60;

// POST multipart/form-data { file: PDF, code?: string } → parsed GDIS tree.
export async function POST(request: Request) {
  try {
    if (!(await currentUser())) return NextResponse.json({ error: 'Inicia sesión para continuar.' }, { status: 401 });
    const form = await request.formData();
    const file = form.get('file');
    const code = (form.get('code') as string) || 'GDIS';
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Falta el archivo PDF.' }, { status: 400 });
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    const parsed = await parseScheduleBuffer(buf, code);
    if (!parsed.taskCount) {
      return NextResponse.json(
        { error: `No se encontraron tareas de "${code}" en el PDF.` },
        { status: 422 },
      );
    }
    return NextResponse.json(parsed);
  } catch (e) {
    return NextResponse.json(
      { error: (e as Error).message || 'No se pudo leer el PDF.' },
      { status: 500 },
    );
  }
}
