'use client';

// Paso 2 de «¿Olvidaste tu contraseña?»: el enlace del correo trae un código
// (?code=…) que se canjea por una sesión temporal; con ella se fija la nueva clave.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getBrowserSupabase } from '@/lib/supabase/client';

export default function ResetPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const router = useRouter();
  const params = useSearchParams();
  const [ready, setReady] = useState<'checking' | 'ok' | 'bad'>('checking');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) { setReady('bad'); return; }
    const code = params.get('code');
    const run = async () => {
      if (code) {
        const { error } = await sb.auth.exchangeCodeForSession(code);
        if (error) { setErr(error.message); setReady('bad'); return; }
      }
      const { data } = await sb.auth.getUser();
      setReady(data.user ? 'ok' : 'bad');
    };
    void run();
  }, [params]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pw.length < 8) { setErr('Usa al menos 8 caracteres.'); return; }
    if (pw !== pw2) { setErr('Las dos contraseñas no coinciden.'); return; }
    const sb = getBrowserSupabase();
    if (!sb) return;
    setBusy(true);
    const { error } = await sb.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.replace('/');
    router.refresh();
  };

  const inp: React.CSSProperties = { width: '100%', height: 44, border: '1px solid #E2E0DB', borderRadius: 10, padding: '0 13px', fontSize: 14 };
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F3F3F0', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ width: 420, maxWidth: '100%', background: '#fff', border: '1px solid #E7E5E0', borderRadius: 18, padding: '32px 30px', boxShadow: '0 24px 70px rgba(0,0,0,.10)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Nueva contraseña</div>
        {ready === 'checking' && <div style={{ fontSize: 13, color: '#8d8983' }}>Verificando el enlace…</div>}
        {ready === 'bad' && (
          <div style={{ fontSize: 13, color: '#A8121A', display: 'grid', gap: 12 }}>
            <span>El enlace no es válido o ya venció{err ? ` (${err})` : ''}. Pide uno nuevo desde «¿Olvidaste tu contraseña?» y ábrelo en el mismo navegador donde lo pediste.</span>
            <a href="/login" style={{ color: '#C00000', fontWeight: 600 }}>Volver a iniciar sesión</a>
          </div>
        )}
        {ready === 'ok' && (
          <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
            <input type="password" style={inp} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Nueva contraseña" aria-label="Nueva contraseña" autoFocus required />
            <input type="password" style={inp} value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Repítela" aria-label="Repite la contraseña" required />
            {err && <div style={{ fontSize: 11.5, color: '#A8121A', background: '#FCE7E8', borderRadius: 8, padding: '9px 12px' }}>{err}</div>}
            <button type="submit" disabled={busy} style={{ height: 44, border: 'none', borderRadius: 10, background: '#C00000', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', opacity: busy ? 0.7 : 1 }}>
              {busy ? 'Guardando…' : 'Guardar y entrar'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
