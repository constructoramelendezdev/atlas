'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { STATUS_ES, colf } from '@/lib/design/tokens';

export default function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { store, currentUser } = useStore();

  const isProjectDetail = pathname.startsWith('/projects/');
  const projectId = isProjectDetail ? pathname.split('/')[2] : null;
  const project = projectId ? store.projects.find((p) => p.id === projectId) : null;

  let title = 'Proyectos';
  let subtitle = '';
  const activeCount = store.projects.filter((p) => p.status === 'Active').length;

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
  } else if (pathname.startsWith('/today')) {
    title = 'Mi día';
    subtitle = 'Tus tareas en todos los proyectos, por urgencia';
  } else if (pathname.startsWith('/digest')) {
    title = 'Resumen semanal';
    subtitle = 'Qué se atrasó, qué se desbloqueó y qué vence';
  } else {
    title = 'Proyectos';
    subtitle = `${store.projects.length} proyectos · ${activeCount} activos`;
  }

  const cc = project ? colf(project.color) : null;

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
              border: '1px solid #E2E0DB', background: '#fff', borderRadius: 8, width: 32, height: 32,
              cursor: 'pointer', fontSize: 16, color: '#666', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            ‹
          </button>
        )}
        {project && cc && (
          <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 6, padding: '3px 8px' }}>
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

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 9 }}>
        <div
          style={{
            width: 34, height: 34, borderRadius: '50%', background: currentUser.color,
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: 12,
          }}
        >
          {currentUser.initials}
        </div>
        <div style={{ lineHeight: 1.2, whiteSpace: 'nowrap' }}>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{currentUser.name}</div>
          <div style={{ fontSize: 10.5, color: '#9a958e' }}>{currentUser.role}</div>
        </div>
      </div>
    </header>
  );
}
