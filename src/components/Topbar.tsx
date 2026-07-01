'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { ACCESS_ES, STATUS_ES, colf, type Access } from '@/lib/design/tokens';

const ROLE_TIPS: Record<Access, string> = {
  admin: 'Acceso total: crear y editar todo',
  staff: 'Editor: marca entregables y gestiona sus horas',
  viewer: 'Lector: solo lectura',
};

export default function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { store, currentUser, role, source, openConnect } = useStore();

  const isProjectDetail = pathname.startsWith('/projects/');
  const projectId = isProjectDetail ? pathname.split('/')[2] : null;
  const project = projectId ? store.projects.find((p) => p.id === projectId) : null;

  let title = 'Proyectos';
  let subtitle = '';
  const counts = { all: store.projects.length, active: store.projects.filter((p) => p.status === 'Active').length };

  if (isProjectDetail && project) {
    title = project.name;
    subtitle = `${project.client} · ${project.cat} · ${STATUS_ES[project.status]}`;
  } else if (pathname.startsWith('/staffing')) {
    title = 'Capacidad del equipo';
    subtitle = 'Utilización semanal de horas';
  } else if (pathname.startsWith('/team')) {
    title = 'Equipo';
    subtitle = `${store.staff.length} personas`;
  } else if (pathname.startsWith('/settings')) {
    title = 'Ajustes';
    subtitle = 'Fases, plantillas y personal';
  } else {
    title = 'Proyectos';
    subtitle = `${counts.all} proyectos · ${counts.active} activos`;
  }

  const connected = source === 'supabase';
  const connDot = connected ? '#1E9E6A' : '#b3aea7';
  const connLabel = connected ? 'Supabase activo' : 'Datos locales';
  const cc = project ? colf(project.color) : null;

  async function signOut() {
    await fetch('/auth/signout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  return (
    <header
      style={{
        height: 66,
        flex: '0 0 66px',
        background: '#fff',
        borderBottom: '1px solid #E7E5E0',
        display: 'flex',
        alignItems: 'center',
        padding: '0 24px',
        gap: 16,
        zIndex: 20,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, paddingRight: 18, borderRight: '1px solid #ECEAE5' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/assets/melendez-logo.png"
          alt="Constructora Meléndez"
          title="Constructora Meléndez"
          style={{ height: 46, width: 'auto', borderRadius: 6 }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        {isProjectDetail && (
          <button
            onClick={() => router.push('/')}
            title="Volver a proyectos"
            style={{
              border: '1px solid #E2E0DB',
              background: '#fff',
              borderRadius: 8,
              width: 32,
              height: 32,
              cursor: 'pointer',
              fontSize: 16,
              color: '#666',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ‹
          </button>
        )}
        {project && cc && (
          <span
            className="mono"
            style={{ fontSize: 11, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 6, padding: '3px 8px' }}
          >
            {project.code}
          </span>
        )}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: -0.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {title}
          </div>
          <div style={{ fontSize: 11, color: '#8d8983', fontWeight: 500 }}>{subtitle}</div>
        </div>
      </div>

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 14 }}>
        <button
          onClick={openConnect}
          title="Estado de la base de datos"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            border: `1px solid ${connected ? '#BCE3D2' : '#E7E5E0'}`,
            background: connected ? '#E8F5EF' : '#fff',
            color: connected ? '#0A6553' : '#8d8983',
            borderRadius: 9,
            padding: '7px 12px',
            fontSize: 11.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: connDot }} />
          {connLabel}
        </button>

        <div
          title="Tu nivel de acceso lo define el administrador"
          style={{ display: 'flex', background: '#F1F0EC', borderRadius: 9, padding: 3 }}
        >
          {(['admin', 'staff', 'viewer'] as Access[]).map((r) => {
            const on = role === r;
            return (
              <div
                key={r}
                title={ROLE_TIPS[r]}
                style={{
                  background: on ? '#fff' : 'transparent',
                  color: on ? '#1A1A1A' : '#c3bfb8',
                  boxShadow: on ? '0 1px 3px rgba(0,0,0,.08)' : 'none',
                  borderRadius: 7,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {ACCESS_ES[r]}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: currentUser.color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: 700,
              fontSize: 12,
            }}
          >
            {currentUser.initials}
          </div>
          <div style={{ lineHeight: 1.2, whiteSpace: 'nowrap' }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{currentUser.name}</div>
            <div style={{ fontSize: 10.5, color: '#9a958e' }}>{currentUser.role}</div>
          </div>
          <button
            onClick={signOut}
            title="Cerrar sesión"
            style={{
              width: 32,
              height: 32,
              border: '1px solid #E2E0DB',
              background: '#fff',
              borderRadius: 8,
              cursor: 'pointer',
              color: '#9a958e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
