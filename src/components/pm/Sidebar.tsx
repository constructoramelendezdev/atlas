'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { DONE, personName, useLookups, usePm } from '@/lib/pm/data';
import { Avatar, Icon, StateIcon } from './ui';

// Sidebar de tres niveles: sección → proyecto → etapa. Se colapsa a un riel de
// íconos; el estado (colapsado y ramas abiertas) se recuerda en el navegador.
const KEY = 'atlas.sidebar';
function readPrefs(): { collapsed: boolean; open: string[] } {
  try { return { collapsed: false, open: ['projects'], ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { collapsed: false, open: ['projects'] }; }
}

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
  const [open, setOpen] = useState<Set<string>>(new Set(['projects']));
  const [filter, setFilter] = useState('');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const p = readPrefs();
    setCollapsed(p.collapsed);
    setOpen(new Set(p.open));
  }, []);
  const save = (c: boolean, o: Set<string>) => {
    try { localStorage.setItem(KEY, JSON.stringify({ collapsed: c, open: [...o] })); } catch { /* sin almacenamiento */ }
  };
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    save(collapsed, n);
    return n;
  });
  const toggleCollapsed = () => { setCollapsed((c) => { save(!c, open); return !c; }); };

  // El proyecto abierto en pantalla siempre aparece desplegado.
  const currentProject = path.startsWith('/proyectos/') ? path.split('/')[2] : null;
  const currentModule = params.get('etapa');

  const projects = useMemo(() => {
    if (!data) return [];
    const f = filter.trim().toLowerCase();
    return data.projects
      .filter((p) => (showAll || f ? true : !DONE.includes(L.groupOf(p.state_id)) && L.groupOf(p.state_id) !== 'paused') || p.id === currentProject)
      .filter((p) => !f || p.name.toLowerCase().includes(f) || p.identifier.toLowerCase().includes(f))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, L, filter, showAll, currentProject]);

  const modulesOf = (pid: string) =>
    (data?.modules || [])
      .filter((m) => m.project_id === pid)
      .sort((a, b) => (L.mtype.get(a.module_type_id)?.sort_order ?? 0) - (L.mtype.get(b.module_type_id)?.sort_order ?? 0) || a.iteration - b.iteration);

  const projectsOpen = open.has('projects');
  const me = data?.me;

  return (
    <aside className={`pm-side ${collapsed ? 'is-collapsed' : ''}`} aria-label="Navegación principal">
      <div className="pm-side-top">
        <Link href="/proyectos" className="pm-side-logo" aria-label="Constructora Meléndez · inicio">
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
      {collapsed && (
        <div style={{ padding: '0 8px 6px' }}>
          <button type="button" className="pm-nav" aria-label="Expandir menú" title="Expandir menú" onClick={toggleCollapsed}>
            <Icon size={16}><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M6 3v10" /></Icon>
          </button>
        </div>
      )}

      <nav className="pm-side-scroll">
        {!collapsed && (
          <label className="pm-side-search">
            <Icon size={13}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></Icon>
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar proyecto…" aria-label="Buscar proyecto" />
          </label>
        )}

        {/* Nivel 1 */}
        <div className="pm-side-label">Espacio de trabajo</div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <Link href="/proyectos" className={`pm-nav ${path === '/proyectos' ? 'is-active' : ''}`} title="Proyectos">
            {!collapsed && <Twisty open={projectsOpen} onClick={() => toggle('projects')} label="Mostrar proyectos" />}
            <Icon size={15}><rect x="2.5" y="2.5" width="11" height="11" rx="2" /><path d="M2.5 6.5h11M6.5 6.5v7" /></Icon>
            <span className="pm-nav-text">Proyectos</span>
            <span className="count">{data?.projects.length ?? ''}</span>
          </Link>
        </div>

        {/* Nivel 2: proyectos · Nivel 3: etapas */}
        {projectsOpen && !collapsed && (
          <div className="pm-tree" role="group" aria-label="Proyectos">
            {projects.map((p) => {
              const isOpen = open.has(p.id) || p.id === currentProject;
              const mods = isOpen ? modulesOf(p.id) : [];
              return (
                <div key={p.id}>
                  <Link href={`/proyectos/${p.id}`} className={`pm-nav l2 ${p.id === currentProject && !currentModule ? 'is-active' : ''}`} title={p.name}>
                    <Twisty open={isOpen} onClick={() => toggle(p.id)} label={`Etapas de ${p.name}`} />
                    <span className="pm-nav-text">{p.name}</span>
                    <span className="count">{p.identifier}</span>
                  </Link>
                  {isOpen && mods.map((m) => (
                    <Link key={m.id} href={`/proyectos/${p.id}?etapa=${m.id}`} className={`pm-nav l3 ${currentModule === m.id ? 'is-active' : ''}`} title={L.moduleName(m)}>
                      <StateIcon group={L.groupOf(m.state_id)} size={12} />
                      <span className="pm-nav-text">{L.moduleName(m)}</span>
                    </Link>
                  ))}
                  {isOpen && !mods.length && <div className="pm-nav l3" style={{ color: 'var(--ink-3)', cursor: 'default' }}><span className="pm-nav-text">Sin etapas</span></div>}
                </div>
              );
            })}
            {!filter && (
              <button type="button" className="pm-nav l2" style={{ color: 'var(--ink-3)' }} onClick={() => setShowAll((s) => !s)}>
                <span style={{ width: 16 }} />
                <span className="pm-nav-text">{showAll ? 'Solo activos' : 'Ver pausados y terminados'}</span>
              </button>
            )}
          </div>
        )}

        <Link href="/capacidad" className={`pm-nav ${path.startsWith('/capacidad') ? 'is-active' : ''}`} title="Capacidad" style={{ marginTop: 2 }}>
          {!collapsed && <span style={{ width: 16 }} />}
          <Icon size={15} d="M2 13h12M4.5 13V8.5M8 13V4M11.5 13V6.5" />
          <span className="pm-nav-text">Capacidad</span>
        </Link>
        <Link href="/ajustes" className={`pm-nav ${path.startsWith('/ajustes') ? 'is-active' : ''}`} title="Ajustes">
          {!collapsed && <span style={{ width: 16 }} />}
          <Icon size={15}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4" /></Icon>
          <span className="pm-nav-text">Ajustes</span>
        </Link>
      </nav>

      <div className="pm-side-foot">
        <Avatar name={personName(me)} id={me?.id} size={26} color={me?.color} />
        {!collapsed && (
          <>
            <div style={{ minWidth: 0, flex: 1, lineHeight: 1.25 }}>
              <div className="truncate" style={{ fontWeight: 600, fontSize: 12.5 }}>{personName(me)}</div>
              <div className="truncate" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{me ? (L.role.get(me.role_id || '')?.name || '—') : ''}</div>
            </div>
            <form action="/auth/signout" method="post">
              <button type="submit" className="pm-icon-btn" aria-label="Cerrar sesión" title="Cerrar sesión">
                <Icon size={15} d="M6 3H3.5v10H6M10 5l3 3-3 3M13 8H6.5" />
              </button>
            </form>
          </>
        )}
      </div>
    </aside>
  );
}
