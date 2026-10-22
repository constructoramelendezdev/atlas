'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getBrowserSupabase, supabaseConfigured } from '@/lib/supabase/client';
import { AuthShell } from '@/components/AuthShell';
import { PasswordInput } from '@/components/PasswordInput';

type Mode = 'signin' | 'signup' | 'forgot';

const COPY: Record<Mode, { title: string; sub: string; cta: string }> = {
  signin: { title: 'Bienvenido de nuevo', sub: 'Inicia sesión con tu correo corporativo.', cta: 'Entrar' },
  signup: { title: 'Crea tu cuenta', sub: 'Usa el mismo correo con el que te registraron en el área.', cta: 'Crear cuenta' },
  forgot: { title: 'Recupera tu contraseña', sub: 'Te enviamos un enlace para crear una nueva.', cta: 'Enviarme el enlace' },
};

export default function LoginPage() {
  return <Suspense><LoginInner /></Suspense>;
}

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/';
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Si ya hay sesión, salir del login.
  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    sb.auth.getUser().then(({ data }) => {
      if (data.user) { router.replace(next); router.refresh(); }
    });
  }, [next, router]);

  const go = (m: Mode) => { setMode(m); setErr(null); setMsg(null); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setMsg(null);
    const sb = getBrowserSupabase();
    if (!sb) { setErr('Supabase no está configurado. Define NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.'); return; }
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/reset` });
        if (error) throw error;
        setMode('signin');
        setMsg('Si el correo está registrado, te llegará un enlace para crear una contraseña nueva. Ábrelo en este mismo navegador.');
      } else if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(next); router.refresh();
      } else {
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name } } });
        if (error) throw error;
        if (data.session) { router.replace(next); router.refresh(); }
        else { setMode('signin'); setMsg('Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.'); }
      }
    } catch (e) {
      const m = (e as Error).message || '';
      // El trigger de dominio en auth.users rechaza correos no corporativos;
      // Supabase Auth lo devuelve como un error genérico de base de datos.
      if (mode === 'signup' && /database error|corporativo/i.test(m)) setErr('Solo se pueden crear cuentas con el correo corporativo.');
      else if (/invalid login credentials/i.test(m)) setErr('Correo o contraseña incorrectos.');
      else if (/rate limit|frecuencia|over_email_send_rate/i.test(m)) setErr('No se pudo enviar el correo (límite de envíos de Supabase). Pide a un administrador que cree tu cuenta con una contraseña temporal; luego la cambias desde la app.');
      else if (/email not confirmed/i.test(m)) setErr('Aún no confirmas tu correo. Busca el mensaje de confirmación en tu bandeja.');
      else setErr(m || 'No se pudo completar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  const c = COPY[mode];
  return (
    <AuthShell>
      <h2>{c.title}</h2>
      <p className="sub">{c.sub}</p>

      {!supabaseConfigured && <div className="au-msg err">Supabase no está configurado: completa <span className="mono">.env.local</span> para habilitar el acceso.</div>}

      <form onSubmit={submit} noValidate={false}>
        {mode === 'signup' && (
          <div className="au-field">
            <label htmlFor="au-name">Nombre completo</label>
            <div className="au-input"><input id="au-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Camila Restrepo" autoComplete="name" required /></div>
          </div>
        )}
        <div className="au-field">
          <label htmlFor="au-email">Correo</label>
          <div className="au-input">
            <input id="au-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@constructoramelendez.com"
              autoComplete="email" autoFocus required />
          </div>
        </div>
        {mode !== 'forgot' && (
          <div className="au-field">
            <label htmlFor="au-pass">Contraseña</label>
            <PasswordInput id="au-pass" value={password} onChange={setPassword} placeholder={mode === 'signup' ? 'Mínimo 8 caracteres' : '••••••••'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
          </div>
        )}
        {mode === 'signin' && (
          <div className="au-row-between">
            <span />
            <button type="button" className="au-link" onClick={() => go('forgot')}>¿Olvidaste tu contraseña?</button>
          </div>
        )}

        {err && <div className="au-msg err" role="alert">{err}</div>}
        {msg && <div className="au-msg ok" role="status">{msg}</div>}

        <button type="submit" className="au-submit" disabled={busy}>{busy ? 'Un momento…' : c.cta}</button>
      </form>

      <div className="au-alt">
        {mode === 'signin' && <>¿Primera vez en ATLAS? <button type="button" className="au-link" onClick={() => go('signup')}>Crea tu cuenta</button></>}
        {mode === 'signup' && <>¿Ya tienes cuenta? <button type="button" className="au-link" onClick={() => go('signin')}>Inicia sesión</button></>}
        {mode === 'forgot' && <>¿La recordaste? <button type="button" className="au-link" onClick={() => go('signin')}>Volver a iniciar sesión</button></>}
      </div>

      <div className="au-note">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 1 }}>
          <rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        <span>Acceso solo para el equipo de Constructora Meléndez con correo @constructoramelendez.com. Si no puedes entrar, pide a un administrador que te agregue en Ajustes › Personal.</span>
      </div>
    </AuthShell>
  );
}
