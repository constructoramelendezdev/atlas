'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getBrowserSupabase, supabaseConfigured } from '@/lib/supabase/client';
const ACCENT = '#C00000';

type Mode = 'signin' | 'signup' | 'forgot';

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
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

  const configured = supabaseConfigured;

  // If already signed in, leave the login screen.
  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    sb.auth.getUser().then(({ data }) => {
      if (data.user) {
        router.replace(next);
        router.refresh();
      }
    });
  }, [next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const sb = getBrowserSupabase();
    if (!sb) {
      setErr('Supabase no está configurado. Define NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'forgot') {
        // El enlace del correo vuelve a /auth/reset, donde se elige la nueva contraseña.
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/reset` });
        if (error) throw error;
        setMsg('Si el correo está registrado, te llegará un enlace para crear una contraseña nueva. Ábrelo en este mismo navegador.');
        setMode('signin');
      } else if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(next);
        router.refresh();
      } else {
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: { data: { name } },
        });
        if (error) throw error;
        if (data.session) {
          router.replace(next);
          router.refresh();
        } else {
          setMsg('Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.');
          setMode('signin');
        }
      }
    } catch (e) {
      const m = (e as Error).message || '';
      // El trigger de dominio en auth.users rechaza correos no corporativos;
      // Supabase Auth lo devuelve como un error genérico de base de datos.
      if (mode === 'signup' && /database error|corporativo/i.test(m)) {
        setErr('Solo se pueden crear cuentas con el correo corporativo.');
      } else if (/invalid login credentials/i.test(m)) {
        setErr('Correo o contraseña incorrectos.');
      } else {
        setErr(m || 'No se pudo autenticar.');
      }
    } finally {
      setBusy(false);
    }
  }

  const inp: React.CSSProperties = {
    width: '100%',
    height: 44,
    border: '1px solid #E2E0DB',
    borderRadius: 10,
    padding: '0 13px',
    fontSize: 14,
    background: '#fff',
    color: '#1A1A1A',
  };
  const lbl: React.CSSProperties = {
    display: 'block',
    fontSize: 11.5,
    fontWeight: 700,
    color: '#6b6760',
    marginBottom: 7,
    letterSpacing: 0.2,
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#F3F3F0',
        padding: 24,
      }}
    >
      <div
        style={{
          width: 420,
          maxWidth: '100%',
          background: '#fff',
          border: '1px solid #E7E5E0',
          borderRadius: 18,
          padding: '32px 30px',
          boxShadow: '0 24px 70px rgba(0,0,0,.10)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 12,
              background: '#171513',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 6,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/melendez-mark.png"
              alt="Meléndez"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: -0.3 }}>ATLAS</div>
            <div style={{ fontSize: 12, color: '#8d8983' }}>Constructora Meléndez</div>
          </div>
        </div>

        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
          {mode === 'signin' ? 'Inicia sesión' : mode === 'forgot' ? 'Recupera tu contraseña' : 'Crea tu cuenta'}
        </div>
        <div style={{ fontSize: 12.5, color: '#8d8983', marginBottom: 20 }}>
          Rastreador de proyectos, hitos, entregables y capacidad del equipo.
        </div>

        {!configured && (
          <div
            style={{
              fontSize: 12,
              color: '#9A5A00',
              background: '#FBEFD8',
              border: '1px solid #F1DDB0',
              borderRadius: 10,
              padding: '10px 12px',
              marginBottom: 16,
            }}
          >
            Supabase no está configurado — completa <span className="mono">.env.local</span> para
            habilitar el acceso.
          </div>
        )}

        <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          {mode === 'signup' && (
            <div>
              <label style={lbl}>Nombre completo</label>
              <input value={name} onChange={(e) => setName(e.target.value)} style={inp} placeholder="p. ej. Camila Restrepo" />
            </div>
          )}
          <div>
            <label style={lbl}>Correo</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              required
              style={inp}
              placeholder="nombre@constructoramelendez.com"
            />
          </div>
          {mode !== 'forgot' && <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <label style={lbl}>Contraseña</label>
              {mode === 'signin' && (
                <button type="button" onClick={() => { setMode('forgot'); setErr(null); setMsg(null); }}
                  style={{ border: 'none', background: 'transparent', color: ACCENT, fontWeight: 600, cursor: 'pointer', fontSize: 11.5, padding: 0 }}>
                  ¿Olvidaste tu contraseña?
                </button>
              )}
            </div>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              required
              style={inp}
              placeholder="••••••••"
            />
          </div>}
          {err && (
            <div style={{ fontSize: 11.5, color: '#A8121A', background: '#FCE7E8', borderRadius: 8, padding: '9px 12px' }}>
              {err}
            </div>
          )}
          {msg && (
            <div style={{ fontSize: 11.5, color: '#0A6553', background: '#E8F5EF', borderRadius: 8, padding: '9px 12px' }}>
              {msg}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            style={{
              height: 44,
              border: 'none',
              borderRadius: 10,
              background: ACCENT,
              color: '#fff',
              fontSize: 14,
              fontWeight: 700,
              cursor: busy ? 'default' : 'pointer',
              opacity: busy ? 0.7 : 1,
              boxShadow: '0 2px 8px rgba(216,30,39,.28)',
            }}
          >
            {busy ? 'Un momento…' : mode === 'signin' ? 'Entrar' : mode === 'forgot' ? 'Enviarme el enlace' : 'Registrarme'}
          </button>
        </form>

        <div style={{ marginTop: 18, fontSize: 12.5, color: '#8d8983', textAlign: 'center' }}>
          {mode === 'signin' ? '¿No tienes cuenta? ' : mode === 'forgot' ? '¿La recordaste? ' : '¿Ya tienes cuenta? '}
          <button
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setErr(null);
              setMsg(null);
            }}
            style={{ border: 'none', background: 'transparent', color: ACCENT, fontWeight: 700, cursor: 'pointer', fontSize: 12.5 }}
          >
            {mode === 'signin' ? 'Regístrate' : 'Inicia sesión'}
          </button>
        </div>
      </div>
    </div>
  );
}
