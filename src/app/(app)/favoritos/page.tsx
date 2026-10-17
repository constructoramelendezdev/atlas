'use client';

import Link from 'next/link';
import { projectStats, useLookups, usePm } from '@/lib/pm/data';
import { Empty, GROUP_COLOR, Pill, StateIcon } from '@/components/pm/ui';
import { FavStar } from '@/components/pm/Social';
import { TaskRow } from '@/components/pm/Work';

export default function FavoritesPage() {
  const { data } = usePm();
  const L = useLookups();
  if (!data) return null;
  const ids = (e: string) => [...data.favorites].filter((k) => k.startsWith(e + ':')).map((k) => k.slice(e.length + 1));
  const projects = ids('project').map((id) => data.projects.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const items = ids('work_item').map((id) => data.items.find((w) => w.id === id)).filter((w): w is NonNullable<typeof w> => !!w);
  const boards = ids('dashboard').map((id) => data.dashboards.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b);
  const none = !projects.length && !items.length && !boards.length;
  return (
    <>
      <header className="pm-header"><h1>Favoritos</h1><span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Proyectos, ítems y tableros marcados con ★ para tenerlos a mano</span></header>
      <div className="pm-page" style={{ padding: '16px 24px 40px' }}>
        {none && <Empty title="Aún no tienes favoritos">Marca la estrella ★ en un proyecto (lista de proyectos), en un ítem (panel de detalle) o en un tablero.</Empty>}
        {projects.length > 0 && (
          <section style={{ marginBottom: 28 }}>
            <h2 className="pm-sec">Proyectos <span>{projects.length}</span></h2>
            <div className="pm-pgrid">
              {projects.map((p) => {
                const st = projectStats(data, p, L.groupOf, new Map(data.moduleTypes.map((m) => [m.id, m.sort_order])));
                const g = L.groupOf(p.state_id);
                return (
                  <Link key={p.id} href={`/proyectos/${p.id}`} className="pm-pcard">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{p.identifier}</span>
                      <span style={{ marginLeft: 'auto' }}><FavStar entity="project" id={p.id} label={p.name} /></span>
                    </div>
                    <b className="truncate">{p.name}</b>
                    <Pill base={GROUP_COLOR[g]}><StateIcon group={g} size={11} />{L.state.get(p.state_id)?.name}</Pill>
                    <div className="pm-pbar"><i style={{ width: `${st.progress}%` }} /></div>
                    <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                      {st.done}/{st.total} terminados{st.late ? <> · <span style={{ color: 'var(--red)' }}>{st.late} vencidos</span></> : ''}{st.currentModule ? ` · ${L.moduleName(st.currentModule)}` : ''}
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
        {items.length > 0 && (
          <section style={{ marginBottom: 28, maxWidth: 1100 }}>
            <h2 className="pm-sec">Ítems <span>{items.length}</span></h2>
            <div className="pm-tgroup">{items.map((w) => <TaskRow key={w.id} w={w} />)}</div>
          </section>
        )}
        {boards.length > 0 && (
          <section>
            <h2 className="pm-sec">Tableros <span>{boards.length}</span></h2>
            <div className="pm-tgroup" style={{ maxWidth: 600 }}>
              {boards.map((b) => (
                <Link key={b.id} href={b.is_default ? '/tablero' : `/tablero/${b.id}`} className="pm-trow">
                  <span aria-hidden="true">▦</span><span style={{ flex: 1 }}>{b.name}</span><FavStar entity="dashboard" id={b.id} label={b.name} size={13} />
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
