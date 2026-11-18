'use client';

// Importar cronograma (PDF o XML de Project, o Excel de otras áreas) dentro de un proyecto.
// Solo toma las filas del responsable de diseño (código GDIS por defecto), conserva
// las fechas del cronograma y asigna por defecto al líder del proyecto. La persona
// revisa las filas, elige la etapa de destino y, si quiere, cambia el responsable
// de filas sueltas. Las fechas quedan como fechas de trabajo, sin publicar.

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { fmtDate, personName, type Module, type Project, type WorkItem } from '@/lib/pm/data';
import type { ParsedNode } from '@/lib/import/parseSchedule';
import { detectLayout, layoutAt, scheduleFromSheet, splitCodes, type Layout, type XSheet } from '@/lib/import/parseScheduleExcel';
import { Field, Modal } from '@/components/pm/ui';
import { Select } from '../Select';
import { type Lk, type Pm } from './shared';
import { ExcelLayout } from './ExcelLayout';

type Cls = 'epic' | 'task' | 'milestone';
interface Row {
  key: string; parentKey: string | null; depth: number; name: string; cls: Cls;
  start: string | null; end: string | null; deps: ParsedNode['deps'];
  on: boolean; owner: string; dup: boolean;
}

const NEW = '__new__';
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function ImportSchedule({ project, modules, items, pmc, L, onClose }: {
  project: Project; modules: Module[]; items: WorkItem[]; pmc: Pm; L: Lk; onClose: () => void;
}) {
  const { data, sb, reload, toast } = pmc;
  const router = useRouter();
  const [code, setCode] = useState('GDIS');
  const [parsed, setParsed] = useState<{ nodes: ParsedNode[]; file: string } | null>(null);
  // Excel: hojas leídas y cómo se interpretan (detectado, corregible por la persona).
  const [excel, setExcel] = useState<{ file: string; sheets: XSheet[]; layout: Layout } | null>(null);
  const [flatPhases, setFlatPhases] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [target, setTarget] = useState(modules.find((m) => !L.groupOf(m.state_id).match(/completed|cancelled/))?.id || modules[0]?.id || NEW);
  const [newType, setNewType] = useState(data?.moduleTypes[0]?.id || '');
  const [owner, setOwner] = useState(project.lead_id || data?.me?.id || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const people = useMemo(() => (data?.people || []).filter((p) => p.active).sort((a, b) => personName(a).localeCompare(personName(b))), [data]);
  const personOpts = people.map((p) => ({ value: p.id, label: personName(p) + (p.id === project.lead_id ? ' · líder del proyecto' : '') }));

  // Nombres que ya existen en la etapa de destino: se desmarcan para no duplicar.
  const existing = useMemo(() => new Set(items.filter((w) => w.module_id === target).map((w) => norm(w.name))), [items, target]);

  const build = (nodes: ParsedNode[], flatten: boolean, dupSet: Set<string>) => {
    const out: Row[] = [];
    const walk = (ns: ParsedNode[], parentKey: string | null, depth: number) => ns.forEach((n) => {
      const kids = n.children.length > 0;
      const cls: Cls = kids ? 'epic' : n.isMilestone ? 'milestone' : 'task';
      const dup = dupSet.has(norm(n.title));
      out.push({ key: n.srcId, parentKey, depth, name: n.title, cls, start: n.start, end: n.end, deps: n.deps, on: !dup, owner: '', dup });
      walk(n.children, n.srcId, depth + 1);
    });
    if (flatten) nodes.forEach((ph) => (ph.children.length ? walk(ph.children, null, 0) : walk([ph], null, 0)));
    else walk(nodes, null, 0);
    return out;
  };

  // Muestra el árbol del Excel con la disposición actual, o explica por qué no hay filas.
  const applyExcel = (ex: { file: string; sheets: XSheet[]; layout: Layout }, codeText: string) => {
    const sheet = ex.sheets.find((s) => s.name === ex.layout.sheet) || ex.sheets[0];
    const codes = splitCodes(codeText);
    const fail = (msg: string) => { setParsed(null); setRows([]); setErr(msg); };
    if (ex.layout.cols.name < 0) return fail('No encontré la columna con el nombre de las actividades: elígela en «Cómo se leyó el Excel».');
    if (codes.length && ex.layout.cols.resp < 0) return fail('No encontré la columna del responsable: elígela en «Cómo se leyó el Excel», o borra el código para traer todas las filas.');
    const r = scheduleFromSheet(sheet, ex.layout, codes);
    if (!r.nodes.length) {
      return fail(codes.length
        ? `Ninguna fila tiene «${codes.join(', ')}» como responsable.${r.respValues.length ? ` Responsables en el archivo: ${r.respValues.join(' · ')}.` : ''} Ajusta el código (puedes poner varios separados por coma) o la columna del responsable.`
        : 'La hoja no tiene filas con actividades.');
    }
    setErr(null);
    const flatten = r.nodes.length === 1 && r.nodes[0].children.length > 0;
    setFlatPhases(flatten);
    setParsed({ nodes: r.nodes, file: ex.file });
    setRows(build(r.nodes, flatten, existing));
  };
  const changeLayout = (layout: Layout) => {
    if (!excel) return;
    const ex = { ...excel, layout };
    setExcel(ex);
    applyExcel(ex, code);
  };

  const read = async (file: File) => {
    setBusy(true); setErr(null);
    // PDF y XML usan un solo código; el Excel acepta varios («GDIS, DISEÑO»).
    const first = splitCodes(code)[0] || '';
    try {
      let nodes: ParsedNode[];
      if (/\.(xlsx|xlsm|xls|csv)$/i.test(file.name)) {
        const { readWorkbook } = await import('@/lib/import/readWorkbook');
        const sheets = await readWorkbook(await file.arrayBuffer(), file.name);
        const ex = { file: file.name, sheets, layout: detectLayout(sheets) || layoutAt(sheets[0], 0) };
        setExcel(ex);
        applyExcel(ex, code);
        return;
      }
      setExcel(null);
      if (/\.xml$/i.test(file.name)) {
        const { parseMsProjectXml } = await import('@/lib/import/parseMsProjectXml');
        const r = parseMsProjectXml(await file.text(), first);
        if (first && r.matched === 0) throw new Error(`Ninguna fila del XML tiene «${first}» como responsable.`);
        nodes = r.nodes;
      } else if (/\.pdf$/i.test(file.name)) {
        const { parseScheduleFile } = await import('@/lib/import/parseScheduleClient');
        nodes = (await parseScheduleFile(file, first || 'GDIS')).nodes;
      } else if (/\.mpp$/i.test(file.name)) {
        throw new Error('El .mpp no se puede leer en el navegador. En Project: Archivo → Guardar como → XML, y sube ese archivo.');
      } else throw new Error('Sube un Excel (.xlsx o .csv), el PDF exportado de Project o el XML de Project.');
      if (!nodes.length) throw new Error(`No se encontraron filas con responsable «${first}» en el archivo.`);
      // Si el cronograma tiene una sola fase (p. ej. «DISEÑO»), la etapa ya la representa.
      const flatten = nodes.length === 1 && nodes[0].children.length > 0;
      setFlatPhases(flatten);
      setParsed({ nodes, file: file.name });
      setRows(build(nodes, flatten, existing));
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  const reshape = (flatten: boolean) => {
    if (!parsed) return;
    setFlatPhases(flatten);
    setRows(build(parsed.nodes, flatten, existing));
  };
  const changeTarget = (v: string) => {
    setTarget(v);
    if (!parsed) return;
    const dupSet = new Set(items.filter((w) => w.module_id === v).map((w) => norm(w.name)));
    setRows(build(parsed.nodes, flatPhases, dupSet));
  };

  // Un capítulo entra si alguna de sus filas hijas entra.
  const included = useMemo(() => {
    const inc = new Set(rows.filter((r) => r.on && r.cls !== 'epic').map((r) => r.key));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    [...inc].forEach((k) => { let p = byKey.get(k)?.parentKey; while (p) { inc.add(p); p = byKey.get(p)?.parentKey ?? null; } });
    return inc;
  }, [rows]);
  const leafCount = rows.filter((r) => r.cls !== 'epic' && included.has(r.key)).length;

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const toggle = (r: Row) => {
    if (r.cls !== 'epic') { setRow(r.key, { on: !r.on }); return; }
    // capítulo: marca o desmarca todo lo que tiene debajo
    const under = new Set<string>([r.key]);
    rows.forEach((x) => { if (x.parentKey && under.has(x.parentKey)) under.add(x.key); });
    const next = !included.has(r.key);
    setRows((rs) => rs.map((x) => (under.has(x.key) ? { ...x, on: next } : x)));
  };

  if (!data || !sb) return null;
  const typeTaken = modules.some((m) => m.module_type_id === newType);
  const targetOk = target !== NEW || (!!newType && !typeTaken);

  const submit = async () => {
    if (!leafCount) { setErr('Marca al menos una tarea o hito.'); return; }
    setBusy(true); setErr(null);
    const pm = sb.schema('pm');
    let moduleId = target;
    if (target === NEW) {
      const start = rows.map((r) => r.start).filter((x): x is string => !!x).sort()[0] ?? null;
      const { data: mid, error } = await pm.rpc('create_module', { p_project: project.id, p_module_type: newType, p_start: start });
      if (error) { setErr(error.message); setBusy(false); return; }
      moduleId = mid as string;
    }
    const payload = rows.filter((r) => included.has(r.key)).map((r) => ({
      key: r.key, parent_key: r.parentKey && included.has(r.parentKey) ? r.parentKey : null,
      class: r.cls, name: r.name, start: r.start, end: r.end, owner: r.owner || null,
      deps: r.deps.map((d) => ({ key: d.srcId, type: d.type.toLowerCase(), lag: d.lag })),
    }));
    const { data: n, error } = await pm.rpc('import_schedule', { p_project: project.id, p_module: moduleId, p_items: payload, p_owner: owner || null, p_source: parsed?.file ?? null });
    if (error) { setErr(error.message); setBusy(false); return; }
    await reload();
    setBusy(false);
    toast(`${n} fila${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'}. Las fechas quedan sin publicar: revísalas y publícalas con «Publicar fechas».`);
    onClose();
    router.push(`/proyectos/${project.id}?etapa=${moduleId}`);
  };

  const moduleOpts = [
    ...modules.map((m) => ({ value: m.id, label: L.moduleName(m), hint: `${items.filter((w) => w.module_id === m.id).length} ítems` })),
    { value: NEW, label: 'Nueva etapa…' },
  ];

  return (
    <Modal title="Importar cronograma del proyecto" onClose={onClose} width={parsed || excel ? 860 : 520}>
      <div style={{ display: 'grid', gap: 12 }}>
        {/* El cuerpo se desplaza; los botones de abajo quedan siempre a la vista. */}
        <div style={{ display: 'grid', gap: 12, maxHeight: 'calc(88vh - 130px)', overflowY: 'auto', margin: '0 -4px', padding: '0 4px' }}>
        {!parsed && (
          <>
            <p className="pm-help">Sube el <b>Excel</b> del cronograma de otra área (ítems, fases, capítulos…), o el <b>PDF</b> / <b>XML</b> exportado de Project. Solo se toman las filas cuyo responsable es de diseño, con sus fases y capítulos, y se conservan sus fechas. Antes de crear nada podrás revisar las filas, la etapa y los responsables.</p>
            <Field label="Responsable de diseño (código o nombre del área; en Excel puedes poner varios separados por coma)">
              <input className="pm-input mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="GDIS, DISEÑO" />
            </Field>
            {excel && <ExcelLayout sheets={excel.sheets} layout={excel.layout} onChange={changeLayout} open />}
            {excel && (
              <button type="button" className="pm-btn" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => applyExcel(excel, code)}>
                Volver a leer «{excel.file}» con este responsable
              </button>
            )}
            <label className="pm-drop">
              <input type="file" accept=".xlsx,.xlsm,.xls,.csv,.pdf,.xml,.mpp" style={{ display: 'none' }} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
              {busy ? 'Leyendo…' : excel ? 'Elegir otro archivo' : 'Elegir archivo Excel, PDF o XML'}
            </label>
          </>
        )}

        {parsed && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Etapa de destino">
                <Select className="pm-sel-block" value={target} onChange={changeTarget} options={moduleOpts} />
              </Field>
              <Field label="Responsable (por defecto en todas las filas)">
                <Select className="pm-sel-block" value={owner} onChange={setOwner} options={personOpts} searchable placeholder="Sin responsable" />
              </Field>
            </div>
            {target === NEW && (
              <Field label="Tipo de la nueva etapa">
                <Select className="pm-sel-block" value={newType} onChange={setNewType} options={data.moduleTypes.map((m) => ({ value: m.id, label: m.name }))} />
              </Field>
            )}
            {target === NEW && typeTaken && <div style={{ fontSize: 12.5, color: 'var(--red)' }}>El proyecto ya tiene esa etapa: elígela como destino. Para repetirla (reproceso) créala con «Nueva etapa», que pide el motivo.</div>}
            {excel && <ExcelLayout sheets={excel.sheets} layout={excel.layout} onChange={changeLayout} />}
            {!project.lead_id && <div style={{ fontSize: 12.5, color: 'var(--amber)' }}>El proyecto no tiene líder: elige el responsable a mano o asígnale líder en Detalles.</div>}

            <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <span className="pm-help">{parsed.file} · <b>{leafCount}</b> tareas e hitos marcados{rows.some((r) => r.dup) ? ` · ${rows.filter((r) => r.dup).length} ya existen en la etapa (desmarcados)` : ''}</span>
              {parsed.nodes.some((n) => n.children.length) && (
                <label className="pm-check" style={{ marginLeft: 'auto' }}>
                  <input type="checkbox" checked={flatPhases} onChange={(e) => reshape(e.target.checked)} />
                  Omitir el nivel de fase (la etapa ya la representa)
                </label>
              )}
            </div>

            <div role="table" aria-label="Filas a importar" style={{ maxHeight: excel ? '42vh' : '52vh', overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
              <div role="row" style={{ display: 'grid', gridTemplateColumns: '28px 1fr 150px 190px', gap: 8, padding: '6px 10px', fontSize: 11.5, color: 'var(--ink-3)', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1 }}>
                <span /> <span>Nombre</span> <span>Fechas</span> <span>Responsable</span>
              </div>
              {rows.map((r) => {
                const on = included.has(r.key);
                return (
                  <div role="row" key={r.key} style={{ display: 'grid', gridTemplateColumns: '28px 1fr 150px 190px', gap: 8, alignItems: 'center', padding: '4px 10px', fontSize: 12.5, opacity: on ? 1 : 0.5, borderBottom: '1px solid var(--line)' }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(r)} aria-label={`Importar ${r.name}`} />
                    <span className="truncate" style={{ paddingLeft: r.depth * 16, fontWeight: r.cls === 'epic' ? 600 : 400 }} title={r.name}>
                      {r.cls === 'milestone' ? '◆ ' : ''}{r.name}
                      {r.dup && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--amber)' }}>ya existe</span>}
                    </span>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
                      {r.cls === 'milestone' ? fmtDate(r.end) : `${fmtDate(r.start)} → ${fmtDate(r.end)}`}
                    </span>
                    {r.cls === 'epic' ? <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Capítulo</span> : (
                      <Select variant="inline" size="sm" value={r.owner} onChange={(v) => setRow(r.key, { owner: v === owner ? '' : v })} searchable
                        options={personOpts} display={r.owner ? personName(people.find((p) => p.id === r.owner)) : <span style={{ color: 'var(--ink-3)' }}>{owner ? personName(people.find((p) => p.id === owner)) : 'Sin responsable'}</span>} />
                    )}
                  </div>
                );
              })}
            </div>
            <p className="pm-help">Se crean con las fechas del cronograma, sin reprogramar, y con las predecesoras entre filas de diseño. Quedan como fechas de trabajo: publícalas con «Publicar fechas» cuando estén socializadas.</p>
          </>
        )}

        {err && <div role="alert" style={{ color: 'var(--red)', fontSize: 12.5 }}>{err}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {parsed && <button type="button" className="pm-btn" style={{ marginRight: 'auto' }} disabled={busy} onClick={() => { setParsed(null); setRows([]); setExcel(null); setErr(null); }}>Cambiar archivo</button>}
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          {parsed && <button type="button" className="pm-btn primary" disabled={busy || !leafCount || !targetOk} onClick={() => void submit()}>{busy ? 'Importando…' : `Importar ${leafCount}`}</button>}
        </div>
      </div>
    </Modal>
  );
}
