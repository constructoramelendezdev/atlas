'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { personName, useLookups, usePm } from '@/lib/pm/data';
import { Avatar, Icon } from './ui';
import { ChangePassword } from './ChangePassword';

// Sidebar por funciones, en tres niveles:
//   sección (Tableros, Proyectos, Capacidad, Ajustes)
//     → función o vista (Tablero general, Activos, Historial, Roles…)
//       → detalle (widgets de cada tablero)
// Se colapsa a un riel de íconos; el estado se recuerda en el navegador.
const KEY = 'atlas.sidebar.v2';
type SectionId = 'boards' | 'projects' | 'capacity' | 'settings';

function readPrefs(): { collapsed: boolean; open: string[] } {
  try { return { collapsed: false, open: ['boards', 'projects'], ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { collapsed: false, open: ['boards', 'projects'] }; }
}

const ICONS: Record<SectionId | 'home', React.ReactNode> = {
  home: <Icon size={15} d="M2.5 7.2 8 2.8l5.5 4.4V13a.5.5 0 0 1-.5.5H9.5V10h-3v3.5H3a.5.5 0 0 1-.5-.5z" />,
  boards: <Icon size={15}><rect x="2.5" y="2.5" width="4.5" height="5.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="3.5" rx="1" /><rect x="2.5" y="10" width="4.5" height="3.5" rx="1" /><rect x="9" y="8" width="4.5" height="5.5" rx="1" /></Icon>,
  projects: <Icon size={15}><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M2.5 6.5h11M6.5 6.5v7" /></Icon>,
  capacity: <Icon size={15} d="M2 13h12M4.5 13V8.5M8 13V4M11.5 13V6.5" />,
  settings: <Icon size={15}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4" /></Icon>,
};

function Twisty({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className={`pm-twisty ${open ? 'is-open' : ''}`} aria-expanded={open} aria-label={label}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }}>
      <Icon d="M6 4l4 4-4 4" size={12} sw={1.8} />
    </button>
  );
}

export default function Sidebar() {
  const { data } = usePm();
  const L = useLookups();
  const path = usePathname();
  const params = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set(['boards', 'projects']));
  const [pwOpen, setPwOpen] = useState(false);

  useEffect(() => { const p = readPrefs(); setCollapsed(p.collapsed); setOpen(new Set(p.open)); }, []);
  // La sección de la pantalla actual siempre aparece desplegada.
  useEffect(() => {
    const sec: SectionId | null = path.startsWith('/tablero') ? 'boards' : path.startsWith('/proyectos') || path === '/cronograma' ? 'projects'
      : path.startsWith('/capacidad') ? 'capacity' : path.startsWith('/ajustes') ? 'settings' : null;
    if (sec) setOpen((o) => (o.has(sec) ? o : new Set([...o, sec])));
  }, [path]);
  const save = (c: boolean, o: Set<string>) => {
    try { localStorage.setItem(KEY, JSON.stringify({ collapsed: c, open: [...o] })); } catch { /* sin almacenamiento */ }
  };
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    save(collapsed, n);
    return n;
  });
  const toggleCollapsed = () => setCollapsed((c) => { save(!c, open); return !c; });

  const q = (k: string) => params.get(k);
  const at = (p: string, key?: string, val?: string | null) => path === p && (key === undefined || (q(key) || null) === (val ?? null));

  const myDashboards = (data?.dashboards || []).filter((d) => !d.is_default && d.scope !== 'project' && !d.project_id);
  const general = (data?.dashboards || []).find((d) => d.is_default);
  const currentBoard = path.startsWith('/tablero/') ? path.split('/')[2] : path === '/tablero' ? general?.id : null;
  const widgetsOf = (id: string) => (data?.widgets || []).filter((w) => w.dashboard_id === id).sort((a, b) => a.position - b.position);

  const Section = ({ id, label, href, children, active }: { id: SectionId; label: string; href: string; children: React.ReactNode; active: boolean }) => {
    const isOpen = open.has(id) && !collapsed;
    return (
      <div>
        <Link href={href} className={`pm-nav ${active && (collapsed || !isOpen) ? 'is-active' : ''}`} title={label}>
          {!collapsed && <Twisty open={isOpen} onClick={() => toggle(id)} label={`${isOpen ? 'Ocultar' : 'Mostrar'} ${label}`} />}
          {ICONS[id]}
          <span className="pm-nav-text" style={{ fontWeight: 500 }}>{label}</span>
        </Link>
        {isOpen && <div className="pm-tree" role="group" aria-label={label}>{children}</div>}
      </div>
    );
  };
  const Item = ({ href, label, active, count, level = 2, icon }: { href: string; label: string; active: boolean; count?: number | string; level?: 2 | 3; icon?: React.ReactNode }) => (
    <Link href={href} className={`pm-nav l${level} ${active ? 'is-active' : ''}`} title={label}>
      {icon ?? <span style={{ width: 16 }} />}
      <span className="pm-nav-text">{label}</span>
      {count !== undefined && <span className="count">{count}</span>}
    </Link>
  );

  const counts = (() => {
    if (!data) return { active: '', paused: '', done: '' };
    const g = data.projects.map((p) => L.groupOf(p.state_id));
    return {
      active: g.filter((x) => !['paused', 'completed', 'cancelled'].includes(x)).length,
      paused: g.filter((x) => x === 'paused').length,
      done: g.filter((x) => x === 'completed' || x === 'cancelled').length,
    };
  })();
  const me = data?.me;
  const unread = (data?.notifications || []).filter((n) => !n.read_at).length;
  const myOpen = data && me ? data.items.filter((w) => w.class !== 'epic' && (data.assignees.get(w.id) || []).includes(me.id)
    && !['completed', 'cancelled'].includes(L.groupOf(w.state_id))).length : undefined;
  const favs = data ? [...data.favorites].flatMap((k) => {
    const [entity, id] = k.split(':');
    if (entity === 'project') { const p = data.projects.find((x) => x.id === id); return p ? [{ href: `/proyectos/${p.id}`, label: p.name }] : []; }
    if (entity === 'dashboard') { const b = data.dashboards.find((x) => x.id === id); return b ? [{ href: `/tablero/${b.id}`, label: b.name }] : []; }
    return [];
  }).slice(0, 8) : [];
  const boardIcon = <span aria-hidden="true" style={{ width: 16, display: 'inline-flex', justifyContent: 'center', color: 'var(--ink-3)' }}>▦</span>;

  return (
    <aside className={`pm-side ${collapsed ? 'is-collapsed' : ''}`} aria-label="Navegación principal">
      <div className="pm-side-top">
        <Link href="/tablero" className="pm-side-logo" aria-label="Constructora Meléndez · tablero general">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="mark" src="/assets/melendez-mark-red.png" alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="word" src="/assets/melendez-wordmark.png" alt="Constructora Meléndez" />
        </Link>
        {!collapsed && (
          <button type="button" className="pm-icon-btn" aria-label="Colapsar menú" title="Colapsar menú" onClick={toggleCollapsed}>
            <Icon size={16}><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" /></Icon>
          </button>
        )}
      </div>

      <nav className="pm-side-scroll">
        {collapsed && (
          <button type="button" className="pm-nav" aria-label="Expandir menú" title="Expandir menú" onClick={toggleCollapsed} style={{ marginBottom: 6 }}>
            <Icon size={16}><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" /></Icon>
          </button>
        )}

        <Link href="/tablero" className={`pm-nav ${path === '/tablero' ? 'is-active' : ''}`} title="Tablero general" style={{ marginBottom: 6 }}>
          {!collapsed && <span style={{ width: 16 }} />}
          {ICONS.home}
          <span className="pm-nav-text" style={{ fontWeight: 600 }}>Tablero general</span>
        </Link>

        {([
          ['/bandeja', 'Bandeja', 'M2.5 9.5 4 3.5h8l1.5 6M2.5 9.5V13h11V9.5M2.5 9.5h3l.8 1.5h3.4l.8-1.5h3', unread],
          ['/mis-tareas', 'Mis tareas', 'M3 4.5l1.2 1.2L6.5 3.4M3 10l1.2 1.2 2.3-2.3M8.5 4.5h5M8.5 10h5', myOpen],
          ['/calendario', 'Calendario', 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2.5v2.5M10.5 2.5v2.5', undefined],
          ['/actividad', 'Actividad', 'M1.5 8h3l1.8-4.5 3.4 9 1.8-4.5h3', undefined],
          ['/asistente', 'Asistente IA', 'M7 1.8l1.2 3.4 3.4 1.2-3.4 1.2L7 11l-1.2-3.4L2.4 6.4l3.4-1.2zM12.2 9.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z', undefined],
        ] as [string, string, string, number | undefined][]).map(([href, label, d, n]) => (
          <Link key={href} href={href} className={`pm-nav ${path === href ? 'is-active' : ''}`} title={label}>
            {!collapsed && <span style={{ width: 16 }} />}
            <Icon size={15} d={d} />
            <span className="pm-nav-text" style={{ fontWeight: 500 }}>{label}</span>
            {!!n && <span className={`count ${href === '/bandeja' ? 'is-badge' : ''}`}>{n}</span>}
          </Link>
        ))}
        <Link href="/favoritos" className={`pm-nav ${path === '/favoritos' ? 'is-active' : ''}`} title="Favoritos">
          {!collapsed && <span style={{ width: 16 }} />}
          <Icon size={15} d="M8 1.8l1.9 3.9 4.2.6-3.05 3 .72 4.2L8 11.5l-3.77 2 .72-4.2-3.05-3 4.2-.6z" />
          <span className="pm-nav-text" style={{ fontWeight: 500 }}>Favoritos</span>
        </Link>
        {!collapsed && favs.length > 0 && (
          <div className="pm-tree" role="group" aria-label="Favoritos">
            {favs.map((f) => <Item key={f.href} href={f.href} label={f.label} active={false} icon={<span aria-hidden="true" style={{ width: 16, textAlign: 'center', color: '#B7791F', fontSize: 10 }}>★</span>} />)}
          </div>
        )}

        <div className="pm-side-label">Espacio de trabajo</div>

        <Section id="boards" label="Tableros" href="/tablero" active={path.startsWith('/tablero')}>
          {general && (
            <>
              <Item href="/tablero" label={general.name} active={path === '/tablero' && !q('w')} icon={boardIcon} />
              {currentBoard === general.id && widgetsOf(general.id).map((w) => (
                <Item key={w.id} level={3} href={`/tablero?w=${w.id}`} label={w.title || 'Widget'} active={q('w') === w.id} />
              ))}
            </>
          )}
          {myDashboards.map((d) => (
            <div key={d.id}>
              <Item href={`/tablero/${d.id}`} label={d.name} active={currentBoard === d.id && !q('w')} icon={boardIcon} />
              {currentBoard === d.id && widgetsOf(d.id).map((w) => (
                <Item key={w.id} level={3} href={`/tablero/${d.id}?w=${w.id}`} label={w.title || 'Widget'} active={q('w') === w.id} />
              ))}
            </div>
          ))}
          <Item href="/tablero?nuevo=1" label="Nuevo tablero" active={false} icon={<span aria-hidden="true" style={{ width: 16, textAlign: 'center', color: 'var(--ink-3)' }}>+</span>} />
        </Section>

        <Section id="projects" label="Proyectos" href="/proyectos" active={path.startsWith('/proyectos') || path === '/cronograma'}>
          <Item href="/proyectos" label="Activos" count={counts.active} active={at('/proyectos', 'vista', null) || at('/proyectos', 'vista', 'active')} />
          <Item href="/proyectos?vista=paused" label="En pausa" count={counts.paused} active={at('/proyectos', 'vista', 'paused')} />
          <Item href="/proyectos?vista=done" label="Terminados" count={counts.done} active={at('/proyectos', 'vista', 'done')} />
          <Item href="/proyectos?vista=all" label="Todos" count={data?.projects.length ?? ''} active={at('/proyectos', 'vista', 'all')} />
          <Item href="/cronograma" label="Cronograma general" active={path === '/cronograma'} icon={<Icon size={14} d="M2.5 4h6M5 8h7M3.5 12h5" />} />
          <Item href="/proyectos?nuevo=1" label="Nuevo proyecto" active={false} icon={<span aria-hidden="true" style={{ width: 16, textAlign: 'center', color: 'var(--ink-3)' }}>+</span>} />
        </Section>

        <Section id="capacity" label="Capacidad" href="/capacidad" active={path.startsWith('/capacidad')}>
          <Item href="/capacidad" label="Equipo" active={at('/capacidad', 'vista', null)} />
          <Item href="/capacidad?vista=over" label="Sobre su capacidad" active={at('/capacidad', 'vista', 'over')} />
          <Item href="/capacidad?vista=free" label="Sin asignación" active={at('/capacidad', 'vista', 'free')} />
          <Item href="/capacidad?vista=pronostico" label="Pronóstico" active={at('/capacidad', 'vista', 'pronostico')} />
          <Item href="/capacidad?vista=historial" label="Historial semanal" active={at('/capacidad', 'vista', 'historial')} />
        </Section>

        <Section id="settings" label="Ajustes" href="/ajustes" active={path.startsWith('/ajustes')}>
          <Item href="/ajustes" label="General" active={at('/ajustes', 's', null) || at('/ajustes', 's', 'general')} />
          <Item href="/ajustes?s=phases" label="Etapas y plantillas" active={at('/ajustes', 's', 'phases')} />
          <Item href="/ajustes?s=factors" label="Factores de duración" active={at('/ajustes', 's', 'factors')} />
          <Item href="/ajustes?s=roles" label="Roles" active={at('/ajustes', 's', 'roles')} />
          <Item href="/ajustes?s=personal" label="Personal" active={at('/ajustes', 's', 'personal')} />
        </Section>
      </nav>

      <div className="pm-side-foot">
        <Avatar name={personName(me)} id={me?.id} size={26} color={me?.color} />
        {!collapsed && (
          <>
            <div style={{ minWidth: 0, flex: 1, lineHeight: 1.25 }}>
              <div className="truncate" style={{ fontWeight: 600, fontSize: 12.5 }}>{personName(me)}</div>
              <div className="truncate" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{me ? (L.role.get(me.role_id || '')?.name || '—') : ''}</div>
            </div>
            <button type="button" className="pm-icon-btn" aria-label="Cambiar contraseña" title="Cambiar contraseña" onClick={() => setPwOpen(true)}>
              <Icon size={15} d="M10 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM7.5 8.5 2.5 13.5v1h2v-1.5h1.5v-1.5h1.5l1-1" />
            </button>
            <form action="/auth/signout" method="post">
              <button type="submit" className="pm-icon-btn" aria-label="Cerrar sesión" title="Cerrar sesión">
                <Icon size={15} d="M6 3H3.5v10H6M10 5l3 3-3 3M13 8H6.5" />
              </button>
            </form>
          </>
        )}
      </div>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
    </aside>
  );
}
