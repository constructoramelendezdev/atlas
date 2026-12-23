import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/db/cookie';

// Rutas accesibles sin sesión.
const PUBLIC_PATHS = ['/login', '/auth', '/api/auth'];

// Primer filtro: sin cookie de sesión se va a /login (las API responden 401).
// Aquí no hay acceso a la base; que la sesión sea válida lo comprueban el layout
// de la app y cada ruta de API.
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (isPublic || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Inicia sesión para continuar.' }, { status: 401 });
  const login = new URL('/login', request.url);
  login.searchParams.set('next', pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Todo menos archivos estáticos e imágenes.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|assets/|.*\\.(?:png|jpg|jpeg|svg|webp|ico|mjs)$).*)', '/api/:path*'],
};
