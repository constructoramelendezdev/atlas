// Lee un libro de Excel (.xlsx/.xlsm) o un .csv a filas simples para
// parseScheduleExcel. ExcelJS se carga solo cuando hace falta (pesa ~1 MB).
// Funciona en el navegador y en Node (pruebas).

import type { Cell, XRow, XSheet } from './parseScheduleExcel';

const MAX_ROWS = 5000;
const MAX_COLS = 60;

/* eslint-disable @typescript-eslint/no-explicit-any */
function cellValue(v: any): Cell {
  if (v == null) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return v;
  if (Array.isArray(v.richText)) return v.richText.map((t: any) => t.text ?? '').join('');
  if ('result' in v) return cellValue(v.result); // fórmula: se toma el resultado guardado
  if (typeof v.text === 'string') return v.text; // hipervínculo
  if ('error' in v) return null;
  return null;
}

export async function readWorkbook(data: ArrayBuffer, fileName: string): Promise<XSheet[]> {
  if (/\.csv$/i.test(fileName)) return [readCsv(decode(data), fileName.replace(/\.csv$/i, ''))];
  if (/\.xls$/i.test(fileName)) {
    throw new Error('El formato .xls (Excel 97-2003) no se puede leer. Ábrelo en Excel y guárdalo como «Libro de Excel (.xlsx)».');
  }
  const mod: any = await import('exceljs');
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new Error('No se pudo abrir el Excel. Verifica que sea un .xlsx sin contraseña.');
  }
  const sheets: XSheet[] = [];
  wb.worksheets.forEach((ws: any) => {
    if (ws.state && ws.state !== 'visible') return;
    const cols = Math.min(ws.columnCount || 0, MAX_COLS);
    const rows: XRow[] = [];
    ws.eachRow({ includeEmpty: false }, (row: any, n: number) => {
      if (rows.length >= MAX_ROWS) return;
      const cells: Cell[] = [];
      const indents: number[] = [];
      const bold: boolean[] = [];
      for (let c = 1; c <= cols; c++) {
        const cell = row.getCell(c);
        cells.push(cellValue(cell.value));
        indents.push(Number(cell.alignment?.indent) || 0);
        bold.push(!!cell.font?.bold);
      }
      if (cells.every((x) => x == null || x === '')) return;
      rows.push({ n, cells, outline: Number(row.outlineLevel) || 0, indents, bold });
    });
    if (rows.length) sheets.push({ name: ws.name, rows });
  });
  if (!sheets.length) throw new Error('El Excel no tiene hojas visibles con datos.');
  return sheets;
}

// Los .csv que guarda Excel en español suelen venir en Windows-1252 y separados por «;».
function decode(data: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

function readCsv(text: string, name: string): XSheet {
  const head = text.split(/\r?\n/).slice(0, 10).join('\n');
  const count = (ch: string) => head.split(ch).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows: XRow[] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  let n = 1;
  const push = () => {
    if (row.some((x) => x.trim())) {
      const cells = row.slice(0, MAX_COLS).map((x) => (x === '' ? null : x));
      rows.push({ n, cells, outline: 0, indents: cells.map(() => 0), bold: cells.map(() => false) });
    }
    row = []; n++;
  };
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; push();
    } else field += ch;
  }
  if (field || row.length) { row.push(field); push(); }
  return { name, rows };
}
