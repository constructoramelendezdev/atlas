import { redirect } from 'next/navigation';
import Shell from '@/components/pm/Shell';
import { getServerSupabase } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// El middleware exige sesión; aquí se valida que la persona sea miembro del
// espacio con pm.workspace_role(), la misma regla que aplican las políticas RLS.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = getServerSupabase();
  if (!sb) redirect('/login');

  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect('/login');

  const pm = sb.schema('pm');
  const { data: ws, error: wsErr } = await pm.from('workspaces').select('id').order('created_at').limit(1);
  if (wsErr) return <Restricted email={user.email ?? ''} detail={`No se pudo verificar el acceso: ${wsErr.message}`} />;
  const wsId = ws?.[0]?.id as string | undefined;
  const { data: role } = wsId ? await pm.rpc('workspace_role', { p_workspace: wsId }) : { data: null };
  // Cualquier miembro activo del espacio entra; lo que puede ver y editar lo deciden las políticas RLS.
  if (!role) return <Restricted email={user.email ?? ''} />;

  return <Shell>{children}</Shell>;
}

function Restricted({ email, detail }: { email: string; detail?: string }) {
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
          width: 440,
          maxWidth: '100%',
          background: '#fff',
          border: '1px solid #E7E5E0',
          borderRadius: 18,
          padding: '30px 28px',
          boxShadow: '0 24px 70px rgba(0,0,0,.10)',
        }}
      >
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>Acceso restringido</div>
        <div style={{ fontSize: 13.5, color: '#55524c', lineHeight: 1.55, marginBottom: 18 }}>
          Tu cuenta <b>{email}</b> quedó registrada, pero todavía no es miembro del espacio de
          trabajo. Pide a un administrador que te agregue en Ajustes › Personal con este mismo correo.
        </div>
        {detail && (
          <div style={{ fontSize: 11.5, color: '#A8121A', background: '#FCE7E8', borderRadius: 8, padding: '9px 12px', marginBottom: 16 }}>
            {detail}
          </div>
        )}
        <form action="/auth/signout" method="post">
          <button
            type="submit"
            style={{
              height: 40,
              padding: '0 16px',
              border: '1px solid #E2E0DB',
              borderRadius: 10,
              background: '#fff',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );
}
