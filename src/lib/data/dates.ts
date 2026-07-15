// Date / timeline math ported from the Atlas prototype.
// Everything works in an "absolute month float": year*12 + (month-1) + dayFraction.

import { MN } from '../design/tokens';

export interface YMD {
  y: number;
  m: number;
  d: number;
}

export function parse(s: string): YMD {
  const p = s.split('-').map(Number);
  return { y: p[0], m: p[1], d: p[2] || 1 };
}

export function dim(y: number, m: number): number {
  return new Date(y, m, 0).getDate();
}

export function mfloat(s: string): number {
  const o = parse(s);
  return o.y * 12 + (o.m - 1) + (o.d - 1) / dim(o.y, o.m);
}

export function fmtDate(s: string): string {
  const o = parse(s);
  return o.d + ' ' + MN[o.m - 1] + ' ' + o.y;
}

// Always includes the year ('26) — these projects span multiple years and
// "18 Mar" alone forces the user to guess which year they're looking at.
export function fmtShort(s: string): string {
  const o = parse(s);
  return o.d + ' ' + MN[o.m - 1] + ' ’' + String(o.y).slice(2);
}

export function isoFromAbs(abs: number): string {
  const y = Math.floor(abs / 12);
  const m = Math.floor(abs % 12) + 1;
  const frac = abs - Math.floor(abs);
  const days = dim(y, m);
  const d = Math.max(1, Math.min(days, Math.round(frac * days) + 1));
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

export function initials(n: string): string {
  return n
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function emailFromName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z ]/g, '')
      .replace(/ /g, '.') + '@constructora.com'
  );
}

export interface MonthCol {
  label: string;
  year: string;
  x: number;
  yr: boolean;
}

export function monthCols(start: number, end: number, mw: number): MonthCol[] {
  const cols: MonthCol[] = [];
  for (let a = start; a < end; a++) {
    const y = Math.floor(a / 12);
    const m = a % 12;
    cols.push({
      label: MN[m],
      year: m === 0 ? String(y) : '',
      x: (a - start) * mw,
      yr: m === 0,
    });
  }
  return cols;
}

// Heat-map color for a utilization percentage.
export function heat(p: number | null | undefined): { bg: string; fg: string } {
  if (p === 0 || p == null) return { bg: '#F6F5F2', fg: '#cfcac3' };
  if (p > 115) return { bg: '#F6C9CC', fg: '#9A1118' };
  if (p > 100) return { bg: '#FBDFC6', fg: '#9A5A00' };
  if (p >= 80) return { bg: '#FCF4D8', fg: '#7A5C00' };
  return { bg: '#fff', fg: '#5a564f' };
}
