// Asistente de ATLAS: un turno de Claude por petición.
// El navegador lleva la conversación y ejecuta las herramientas (solo lectura)
// sobre sus propios datos; aquí solo se valida la sesión, se llama a Claude con
// la llave del servidor (ANTHROPIC_API_KEY, nunca llega al navegador) y se
// devuelve el contenido de la respuesta. Si Claude pide herramientas, el
// navegador las ejecuta y vuelve a llamar con los resultados.

import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase/server';
import { assistantTurn, type AssistantMessage } from '@/lib/assistant/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_BODY = 1_500_000; // bytes de la conversación enviada
const MAX_MESSAGES = 120;

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

export async function POST(req: Request) {
  // 1) Sesión y membresía (la misma regla que el layout de la app).
  const sb = getServerSupabase();
  if (!sb) return fail(503, 'no_supabase', 'La app no tiene configurada la base de datos.');
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return fail(401, 'no_session', 'Tu sesión expiró. Vuelve a iniciar sesión.');
  const pm = sb.schema('pm');
  const { data: ws } = await pm.from('workspaces').select('id').order('created_at').limit(1);
  const wsId = ws?.[0]?.id as string | undefined;
  const { data: role } = wsId ? await pm.rpc('workspace_role', { p_workspace: wsId }) : { data: null };
  if (!role) return fail(403, 'not_member', 'Tu cuenta no es miembro del espacio de trabajo.');

  if (!process.env.ANTHROPIC_API_KEY) {
    return fail(503, 'no_key', 'El asistente no está configurado: falta ANTHROPIC_API_KEY en las variables de entorno del servidor (Vercel → Settings → Environment Variables).');
  }

  // 2) Conversación.
  const raw = await req.text();
  if (raw.length > MAX_BODY) return fail(413, 'too_long', 'La conversación es muy larga. Empieza una nueva.');
  let body: { messages?: unknown; context?: { userName?: unknown; today?: unknown; page?: unknown } };
  try { body = JSON.parse(raw); } catch { return fail(400, 'bad_json', 'Petición inválida.'); }
  const messages = body.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) return fail(400, 'bad_messages', 'Conversación inválida.');
  if (!messages.every((m) => m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant'))) return fail(400, 'bad_messages', 'Conversación inválida.');

  // Contexto del día y de quién pregunta: cambia poco, va después del prompt fijo.
  const ctx = body.context || {};
  const today = typeof ctx.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.today) ? ctx.today : new Date().toISOString().slice(0, 10);
  const who = typeof ctx.userName === 'string' ? ctx.userName.slice(0, 80) : '';
  const page = typeof ctx.page === 'string' ? ctx.page.slice(0, 200) : '';
  const context = `Hoy es ${today}.${who ? ` Quien pregunta: ${who} (cuando diga «yo», «mis tareas» o «mi carga», se refiere a esta persona).` : ''}${page ? ` Está viendo: ${page}.` : ''}`;

  // 3) Un turno de Claude.
  const client = new Anthropic();
  try {
    const message = await assistantTurn(client, messages as AssistantMessage[], context);
    return NextResponse.json({
      content: message.content,
      stop_reason: message.stop_reason,
      usage: { input: message.usage.input_tokens, output: message.usage.output_tokens, cache_read: message.usage.cache_read_input_tokens ?? 0 },
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fail(502, 'bad_key', 'La llave ANTHROPIC_API_KEY del servidor no es válida.');
    if (e instanceof Anthropic.RateLimitError) return fail(429, 'rate_limited', 'El asistente recibió muchas consultas seguidas. Espera un momento e intenta de nuevo.');
    if (e instanceof Anthropic.BadRequestError) return fail(400, 'bad_request', `Claude rechazó la petición: ${e.message}`);
    if (e instanceof Anthropic.APIError) return fail(502, 'api_error', 'El servicio de IA no respondió. Intenta de nuevo en un momento.');
    return fail(500, 'server_error', 'Error inesperado del asistente.');
  }
}
