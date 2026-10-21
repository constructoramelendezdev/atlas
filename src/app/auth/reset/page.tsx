'use client';

// Paso 2 de «¿Olvidaste tu contraseña?»: el enlace del correo trae un código
// (?code=…) que se canjea por una sesión temporal; con ella se fija la nueva clave.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getBrowserSupabase } from '@/lib/supabase/client';
import { AuthShell } from '@/components/AuthShell';
import { PasswordInput } from '@/components/PasswordInput';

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

  return (
    <AuthShell>
      <h2>Nueva contraseña</h2>
      <p className="sub">Elige una contraseña de al menos 8 caracteres.</p>
      {ready === 'checking' && <p className="sub">Verificando el enlace…</p>}
      {ready === 'bad' && (
        <>
          <div className="au-msg err">El enlace no es válido o ya venció{err ? ` (${err})` : ''}. Pide uno nuevo desde «¿Olvidaste tu contraseña?» y ábrelo en el mismo navegador donde lo pediste.</div>
          <a className="au-link" href="/login">Volver a iniciar sesión</a>
        </>
      )}
      {ready === 'ok' && (
        <form onSubmit={submit}>
          <div className="au-field"><label htmlFor="pw1">Nueva contraseña</label><PasswordInput id="pw1" value={pw} onChange={setPw} autoFocus autoComplete="new-password" /></div>
          <div className="au-field"><label htmlFor="pw2">Repítela</label><PasswordInput id="pw2" value={pw2} onChange={setPw2} autoComplete="new-password" /></div>
          {err && <div className="au-msg err" role="alert">{err}</div>}
          <button type="submit" className="au-submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y entrar'}</button>
        </form>
      )}
    </AuthShell>
  );
}
