'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DONE, useLookups, usePm, type WorkItem } from '@/lib/pm/data';
import Board from '@/components/pm/Board';
import GanttView from '@/components/pm/Gantt';
import { Empty, FilterChips, GROUP_COLOR, Icon, Pill, StateIcon } from '@/components/pm/ui';
import { ModuleGroup } from '@/components/pm/project/ModuleGroup';
import { ItemPanel } from '@/components/pm/project/ItemPanel';
import { Details } from '@/components/pm/project/Details';
import { NewModule } from '@/components/pm/project/NewModule';
import { ImportSchedule } from '@/components/pm/project/ImportSchedule';
import { BulkBar, makeOps } from '@/components/pm/project/ItemOps';
import { FavStar } from '@/components/pm/Social';
import { Versions } from '@/components/pm/project/Versions';
import type { ItemFilter } from '@/components/pm/project/shared';
import { PublishDates, canPublish, isPending } from '@/components/pm/project/Releases';

type Tab = 'home' | 'items' | 'timeline' | 'versions' | 'details';

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pmc = usePm();
  const { data } = pmc;
  const L = useLookups();
  const [tab, setTab] = useState<Tab>(params.get('etapa') || params.get('item') ? 'items' : (params.get('tab') as Tab) || 'home');
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [selected, setSelected] = useState<string | null>(params.get('item'));
  const [dragId, setDragId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [newModule, setNewModule] = useState(false);
  const [importing, setImporting] = useState(false);
  const [publish, setPublish] = useState<{ module?: string | null } | null>(null);
  const focusModule = params.get('etapa');

  useEffect(() => { if (focusModule) setTab('items'); }, [focusModule]);
  useEffect(() => { const it = params.get('item'); if (it) { setSelected(it); setTab('items'); } }, [params]);

  const project = data?.projects.find((p) => p.id === id);
  const modules = useMemo(() => (data?.modules || [])
    .filter((m) => m.project_id === id)
    .sort((a, b) => (L.mtype.get(a.module_type_id)?.sort_order ?? 0) - (L.mtype.get(b.module_type_id)?.sort_order ?? 0) || a.iteration - b.iteration),
  [data, id, L]);
  const items = useMemo(() => (data?.items || []).filter((w) => w.project_id === id), [data, id]);

  if (!data) return null;
  if (!project) return <Empty title="Proyecto no encontrado"><Link href="/proyectos" className="pm-btn" style={{ marginTop: 10 }}>Volver a proyectos</Link></Empty>;

  const isDone = (w: WorkItem) => DONE.includes(L.groupOf(w.state_id));
  const leaves = items.filter((w) => w.class !== 'epic');
  const counts = { open: leaves.filter((w) => !isDone(w)).length, done: leaves.filter(isDone).length, all: leaves.length };
  const sel = items.find((w) => w.id === selected) || null;
  const pendingCount = items.filter(isPending).length;
  const ops = makeOps({ pmc, L, project, items, modules, picked, setPicked, anchor, onSelect: setSelected });

  return (
    <>
      <header className="pm-header">
        <Link href="/proyectos" className="pm-crumb">Proyectos</Link>
        <span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>›</span>
        <h1 className="truncate" style={{ maxWidth: 360 }}>{project.name}</h1>
        <FavStar entity="project" id={project.id} label={project.name} />
        <button type="button" className="mono pm-idchip" title="Cambiar el prefijo de los códigos" onClick={() => { setTab('details'); setTimeout(() => document.getElementById('p-ident')?.focus(), 50); }}>{project.identifier}</button>
        <Pill base={GROUP_COLOR[L.groupOf(project.state_id)]}><StateIcon group={L.groupOf(project.state_id)} size={12} />{L.state.get(project.state_id)?.name}</Pill>
        <div role="tablist" aria-label="Vistas del proyecto" className="pm-chips" style={{ marginLeft: 8 }}>
          {([['home', 'Inicio'], ['items', 'Ítems'], ['timeline', 'Cronograma'], ['versions', 'Versiones'], ['details', 'Detalles']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" className="pm-chip" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {canPublish(data, project) && (
            <button type="button" className="pm-btn" onClick={() => setPublish({})} title="Publicar los fines ya socializados como versión nueva">
              Publicar fechas{pendingCount ? <span className="pm-count">{pendingCount}</span> : null}
            </button>
          )}
          <button type="button" className="pm-btn" onClick={() => setImporting(true)} title="Crear los ítems de diseño desde el Excel del cronograma de otra área, o el PDF o XML de Project">Importar cronograma</button>
          <button type="button" className="pm-btn primary" onClick={() => setNewModule(true)}>Nueva etapa</button>
        </div>
      </header>

      {tab === 'home' && (() => {
        const home = data.dashboards.find((b) => b.project_id === project.id) || data.dashboards.find((b) => b.scope === 'project' && !b.project_id);
        return home ? <Board key={home.id} dashboard={home} projectId={project.id} embedded /> : <Empty title="No hay tablero de inicio de proyecto" />;
      })()}
      {tab === 'items' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <section aria-label="Ítems por etapa" style={{ flex: '999 1 520px', minWidth: 0, overflow: 'auto', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 20px', borderBottom: '1px solid var(--line)' }}>
              <FilterChips<ItemFilter> label="Filtrar ítems" value={filter} onChange={setFilter} options={[
                { key: 'open', label: 'Abiertos', count: counts.open, dot: GROUP_COLOR.started },
                { key: 'done', label: 'Terminados', count: counts.done, dot: GROUP_COLOR.completed },
                { key: 'all', label: 'Todos', count: counts.all },
              ]} />
              {focusModule && (
                <button type="button" className="pm-btn" style={{ marginLeft: 'auto' }} onClick={() => router.push(`/proyectos/${id}`)}>
                  Ver todas las etapas
                </button>
              )}
            </div>
            {picked.size > 0 && <BulkBar ops={ops} picked={picked} modules={modules} items={items} L={L} pmc={pmc} />}
            {!modules.length && !items.length && <Empty title="Este proyecto aún no tiene etapas">Crea la primera con «Nueva etapa» o trae el cronograma con «Importar cronograma».</Empty>}
            {modules.filter((m) => !focusModule || m.id === focusModule).map((m) => (
              <ModuleGroup key={m.id} m={m} project={project} items={items.filter((w) => w.module_id === m.id)} filter={filter}
                selected={selected} onSelect={setSelected} pmc={pmc} L={L} dragId={dragId} setDragId={setDragId} allItems={items} ops={ops} picked={picked} onPublish={(mid) => setPublish({ module: mid ?? 'none' })}
                defaultOpen={focusModule ? m.id === focusModule : !DONE.includes(L.groupOf(m.state_id))} />
            ))}
            {!focusModule && (items.some((w) => !w.module_id) || dragId) && (
              <ModuleGroup m={null} project={project} items={items.filter((w) => !w.module_id)} filter={filter}
                selected={selected} onSelect={setSelected} pmc={pmc} L={L} defaultOpen dragId={dragId} setDragId={setDragId} allItems={items} ops={ops} picked={picked} onPublish={() => setPublish({ module: 'none' })} />
            )}
            {!focusModule && (
              <button type="button" className="pm-add-stage" onClick={() => setNewModule(true)}>
                <Icon d="M8 3.5v9M3.5 8h9" size={14} /> Agregar etapa (sprint) — vacía o desde plantilla
              </button>
            )}
          </section>
          {sel && <ItemPanel key={sel.id} w={sel} project={project} modules={modules} items={items} pmc={pmc} L={L} onClose={() => setSelected(null)} />}
        </div>
      )}
      {tab === 'timeline' && <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}><GanttView projectId={project.id} /></div>}
      {tab === 'versions' && <Versions project={project} modules={modules} items={items} pmc={pmc} L={L} />}
      {tab === 'details' && <Details project={project} pmc={pmc} L={L} />}
      {publish && <PublishDates project={project} modules={modules} items={items} pmc={pmc} L={L} module={publish.module} onClose={() => setPublish(null)} />}
      {importing && <ImportSchedule project={project} modules={modules} items={items} pmc={pmc} L={L} onClose={() => setImporting(false)} />}
      {newModule && <NewModule project={project} modules={modules} pmc={pmc} L={L} onClose={() => setNewModule(false)} />}
    </>
  );
}
