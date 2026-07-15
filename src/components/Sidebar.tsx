'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { ACCENT } from '@/lib/design/tokens';

interface NavItem {
  key: string;
  href: string;
  label: string;
  tip: string;
}

const NAV: NavItem[] = [
  { key: 'projects', href: '/', label: 'Proyectos', tip: 'Ver todos los proyectos' },
  { key: 'today', href: '/today', label: 'Mi día', tip: 'Mis tareas por urgencia' },
  { key: 'digest', href: '/digest', label: 'Resumen', tip: 'Resumen semanal por proyecto' },
  { key: 'staffing', href: '/staffing', label: 'Capacidad', tip: 'Capacidad y asignación del equipo' },
  { key: 'team', href: '/team', label: 'Equipo', tip: 'Directorio de personal' },
  { key: 'config', href: '/settings', label: 'Ajustes', tip: 'Configuración: fases, plantillas y personal' },
];

function icon(key: string, active: boolean) {
  const col = active ? '#fff' : '#8a8580';
  switch (key) {
    case 'projects':
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          <rect x={1} y={2} width={11} height={3} rx={1.5} fill={col} />
          <rect x={4} y={7.5} width={13} height={3} rx={1.5} fill={col} />
          <rect x={2} y={13} width={8} height={3} rx={1.5} fill={col} />
        </svg>
      );
    case 'staffing':
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          {[[1, 1], [10, 1], [1, 10], [10, 10]].map((c, i) => (
            <rect key={i} x={c[0]} y={c[1]} width={7} height={7} rx={1.5} fill={col} />
          ))}
        </svg>
      );
    case 'today':
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          <circle cx={9} cy={9} r={7} fill="none" stroke={col} strokeWidth={2} />
          <path d="M5.8 9.2l2.2 2.2 4.2-4.6" fill="none" stroke={col} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'digest':
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          <rect x={2.5} y={1.5} width={13} height={15} rx={2.5} fill="none" stroke={col} strokeWidth={2} />
          <line x1={5.7} y1={6} x2={12.3} y2={6} stroke={col} strokeWidth={1.8} strokeLinecap="round" />
          <line x1={5.7} y1={9} x2={12.3} y2={9} stroke={col} strokeWidth={1.8} strokeLinecap="round" />
          <line x1={5.7} y1={12} x2={9.8} y2={12} stroke={col} strokeWidth={1.8} strokeLinecap="round" />
        </svg>
      );
    case 'team':
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          <circle cx={6} cy={6} r={3.4} fill={col} />
          <circle cx={12.5} cy={7.5} r={2.6} fill={col} opacity={0.6} />
        </svg>
      );
    default:
      return (
        <svg width={18} height={18} viewBox="0 0 18 18">
          <rect x={1} y={3.5} width={16} height={2} rx={1} fill={col} />
          <circle cx={5.5} cy={4.5} r={2.6} fill={col} />
          <rect x={1} y={12} width={16} height={2} rx={1} fill={col} />
          <circle cx={12.5} cy={13} r={2.6} fill={col} />
        </svg>
      );
  }
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { currentUser, source } = useStore();

  const activeKey =
    pathname === '/' || pathname.startsWith('/projects')
      ? 'projects'
      : pathname.startsWith('/today')
        ? 'today'
        : pathname.startsWith('/digest')
          ? 'digest'
          : pathname.startsWith('/staffing')
            ? 'staffing'
            : pathname.startsWith('/team')
              ? 'team'
              : pathname.startsWith('/settings')
                ? 'config'
                : '';

  const connDot = source === 'supabase' ? '#1E9E6A' : '#b3aea7';

  return (
    <aside
      style={{
        width: 76,
        flex: '0 0 76px',
        background: '#171513',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '14px 0',
        gap: 5,
        zIndex: 30,
      }}
    >
      <div
        title="Constructora Meléndez"
        style={{
          width: 46,
          height: 46,
          borderRadius: 12,
          background: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 6,
          boxShadow: '0 3px 10px rgba(0,0,0,.3)',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/melendez-mark.png" alt="Meléndez" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      </div>
      <div style={{ fontSize: 13, fontWeight: 800, color: '#fff', letterSpacing: 1.5, margin: '6px 0 12px' }}>ATLAS</div>

      {NAV.map((n) => {
        const active = activeKey === n.key;
        return (
          <button
            key={n.key}
            onClick={() => router.push(n.href)}
            title={n.tip}
            style={{
              width: 58,
              border: 'none',
              background: active ? ACCENT : 'transparent',
              color: active ? '#fff' : '#8a8580',
              borderRadius: 11,
              padding: '8px 0 6px',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 5,
              transition: 'background .12s',
            }}
          >
            <span style={{ display: 'flex' }}>{icon(n.key, active)}</span>
            <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: 0.2 }}>{n.label}</span>
          </button>
        );
      })}

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div
          title={source === 'supabase' ? 'Base de datos conectada' : 'Datos locales'}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, color: '#8a8580' }}
        >
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: connDot }} />
          <span style={{ fontSize: 8, fontWeight: 600 }}>DB</span>
        </div>
        <div
          title={currentUser.name}
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            background: currentUser.color,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontWeight: 700,
            fontSize: 13,
            border: '2px solid #2a2724',
          }}
        >
          {currentUser.initials}
        </div>
      </div>
    </aside>
  );
}
