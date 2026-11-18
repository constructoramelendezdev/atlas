'use client';

// Cómo se leyó el Excel: hoja, fila de encabezados, columna de cada dato y la
// jerarquía. Todo viene detectado; aquí la persona puede corregirlo si el
// cronograma de otra área tiene un formato distinto.

import { useMemo } from 'react';
import {
  FIELD_LABEL, HIERARCHY_LABEL, detectLayout, hierarchyOptions, layoutAt,
  type Field, type Hierarchy, type Layout, type XSheet,
} from '@/lib/import/parseScheduleExcel';
import { Select } from '../Select';

const SHOWN: Field[] = ['name', 'resp', 'start', 'end', 'dur', 'pred', 'wbs', 'id', 'level', 'milestone'];
const NONE = '-1';

const colLetter = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export function ExcelLayout({ sheets, layout, onChange, open }: {
  sheets: XSheet[]; layout: Layout; onChange: (l: Layout) => void; open?: boolean;
}) {
  const sheet = sheets.find((s) => s.name === layout.sheet) || sheets[0];
  const header = sheet.rows[layout.headerIdx];
  const colOpts = useMemo(() => [
    { value: NONE, label: '— No hay —' },
    ...header.cells.map((c, i) => ({ value: String(i), label: `${colLetter(i)} · ${String(c ?? '').trim() || '(sin título)'}` })),
  ], [header]);
  const hierOpts = hierarchyOptions(sheet, layout).map((h) => ({ value: h, label: HIERARCHY_LABEL[h] }));

  const setCol = (f: Field, v: string) => {
    const next: Layout = { ...layout, cols: { ...layout.cols, [f]: Number(v) } };
    // Si la jerarquía elegida ya no tiene en qué apoyarse, se vuelve a sugerir.
    const opts = hierarchyOptions(sheet, next);
    if (!opts.includes(next.hierarchy)) next.hierarchy = opts[0];
    onChange(next);
  };
  const setSheet = (name: string) => {
    const sh = sheets.find((s) => s.name === name);
    if (sh) onChange(detectLayout(sheets, name) || layoutAt(sh, 0));
  };
  const setHeaderRow = (idx: string) => onChange(layoutAt(sheet, Number(idx)));

  const summary = [
    FIELD_LABEL.name + ': ' + (layout.cols.name >= 0 ? colLetter(layout.cols.name) : '—'),
    FIELD_LABEL.resp + ': ' + (layout.cols.resp >= 0 ? colLetter(layout.cols.resp) : '—'),
    'Jerarquía: ' + HIERARCHY_LABEL[layout.hierarchy].toLowerCase(),
  ].join(' · ');

  return (
    <details open={open} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 12px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 12.5 }}>
        <b>Cómo se leyó el Excel</b> <span style={{ color: 'var(--ink-3)' }}>· hoja «{layout.sheet}» · {summary}</span>
      </summary>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10, marginTop: 10 }}>
        {sheets.length > 1 && (
          <Lbl text="Hoja">
            <Select size="sm" value={layout.sheet} onChange={setSheet} options={sheets.map((s) => ({ value: s.name, label: s.name, hint: `${s.rows.length} filas` }))} />
          </Lbl>
        )}
        <Lbl text="Fila de encabezados">
          <Select size="sm" value={String(layout.headerIdx)} onChange={setHeaderRow}
            options={sheet.rows.slice(0, 40).map((r, i) => ({ value: String(i), label: `Fila ${r.n}`, hint: r.cells.filter((c) => c != null && c !== '').slice(0, 3).map(String).join(' · ').slice(0, 40) }))} />
        </Lbl>
        {SHOWN.map((f) => (
          <Lbl key={f} text={FIELD_LABEL[f]}>
            <Select size="sm" value={String(layout.cols[f])} onChange={(v) => setCol(f, v)} options={colOpts} searchable />
          </Lbl>
        ))}
        <Lbl text="Columnas de fase / capítulo">
          <span className="pm-help" style={{ fontSize: 11.5 }}>
            {layout.groupCols.length ? layout.groupCols.map((g) => `${colLetter(g)} · ${String(header.cells[g] ?? '')}`).join(' › ') : 'Ninguna'}
          </span>
        </Lbl>
        <Lbl text="Jerarquía (capítulos y tareas)">
          <Select size="sm" value={layout.hierarchy} onChange={(v) => onChange({ ...layout, hierarchy: v as Hierarchy })} options={hierOpts} />
        </Lbl>
      </div>
    </details>
  );
}

function Lbl({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 4, fontSize: 11.5, color: 'var(--ink-3)' }}>
      {text}
      {children}
    </label>
  );
}
