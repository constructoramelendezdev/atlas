'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { AuthShell } from '@/components/AuthShell';
import { PasswordInput } from '@/components/PasswordInput';

export default function LoginPage() {
  return <Suspense><LoginInner /></Suspense>;
}

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  // Solo rutas propias: un enlace ajeno no puede llevar a otro sitio después de entrar.
  const raw = params.get('next') || '/';
  const next = /^\/(?![\/\\])/.test(raw) ? raw : '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Si ya hay sesión, salir del login.
  useEffect(() => {
    void getDb().auth.getUser().then(({ data, error }) => {
      if (data.user) { router.replace(next); router.refresh(); }
      else if (error) setErr(error.message);
    });
  }, [next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    const { error } = await getDb().auth.signIn(email, password);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.replace(next); router.refresh();
  }

  return (
    <AuthShell>
      <h2>Bienvenido de nuevo</h2>
      <p className="sub">Inicia sesión con tu correo corporativo.</p>

      <form onSubmit={submit}>
        <div className="au-field">
          <label htmlFor="au-email">Correo</label>
          <div className="au-input">
            <input id="au-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@constructoramelendez.com"
              autoComplete="email" autoFocus required />
          </div>
        </div>
        <div className="au-field">
          <label htmlFor="au-pass">Contraseña</label>
          <PasswordInput id="au-pass" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />
        </div>

        {err && <div className="au-msg err" role="alert">{err}</div>}

        <button type="submit" className="au-submit" disabled={busy}>{busy ? 'Un momento…' : 'Entrar'}</button>
      </form>

      <div className="au-note">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 1 }}>
          <rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        <span>Acceso solo para el equipo de Constructora Meléndez con correo @constructoramelendez.com. Si no tienes cuenta u olvidaste la contraseña, pídela a un administrador.</span>
      </div>
    </AuthShell>
  );
}
