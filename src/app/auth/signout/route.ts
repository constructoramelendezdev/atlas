import { closeSession } from '@/lib/db/session';

export const runtime = 'nodejs';

export async function POST() {
  // Aunque la base no responda, la cookie ya se borró.
  try { await closeSession(); } catch (e) { console.error('[atlas] cierre de sesión:', (e as Error).message); }
  return new Response(null, { status: 303, headers: { location: '/login' } });
}
