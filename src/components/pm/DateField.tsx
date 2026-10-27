'use client';

// Selector de fecha con el mismo lenguaje visual que <Select>: caja con etiqueta
// y valor, panel con borde suave, cuadrícula del mes, «Hoy» y «Borrar».
// Valor en formato ISO (AAAA-MM-DD) o '' / null cuando está vacío.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); };
// Solo se aceptan fechas ISO (AAAA-MM-DD). Cualquier otro valor (p. ej. «14» que
// quedó de un filtro «en los próximos (días)») se trata como vacío en vez de romper.
export const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(v);
export function fmtDate(v: string | null | undefined, withYear = true) {
  if (!isIsoDate(v)) return '';
  const [y, m, d] = v.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}${withYear ? ` ${y}` : ''}`;
}

interface Props {
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  label?: string;
  placeholder?: string;
  variant?: 'box' | 'inline';
  size?: 'sm' | 'md';
  ariaLabel?: string;
  disabled?: boolean;
  clearable?: boolean;
  min?: string;
  max?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function DateField({ value, onChange, label, placeholder = 'Sin fecha', variant = 'box', size = 'md', ariaLabel, disabled, clearable = true, min, max, className, style }: Props) {
  const v = isIsoDate(value) ? value.slice(0, 10) : '';
  const [open, setOpen] = useState(false);
  const base = v || todayIso();
  const [cur, setCur] = useState({ y: +base.slice(0, 4), m: +base.slice(5, 7) - 1 });
  const [focus, setFocus] = useState(base);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 330 && r.top > 330;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 262)), top: up ? r.top - 4 : r.bottom + 4, up });
  }, []);
  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const b = v || todayIso();
    setCur({ y: +b.slice(0, 4), m: +b.slice(5, 7) - 1 }); setFocus(b);
    const close = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const re = () => place();
    window.addEventListener('mousedown', close); window.addEventListener('resize', re); window.addEventListener('scroll', re, true);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('resize', re); window.removeEventListener('scroll', re, true); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max);
  const pick = (d: string | null) => {
    if (d && !allowed(d)) return;
    setOpen(false); btn.current?.focus();
    if (d !== (v || null)) onChange(d);
  };
  const shift = (days: number) => {
    const dt = new Date(focus + 'T00:00:00'); dt.setDate(dt.getDate() + days);
    const n = iso(dt.getFullYear(), dt.getMonth(), dt.getDate());
    setFocus(n); setCur({ y: dt.getFullYear(), m: dt.getMonth() });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) { if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } return; }
    const map: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageUp: -30, PageDown: 30 };
    if (e.key in map) { e.preventDefault(); shift(map[e.key]); return; }
    if (e.key === 'Enter') { e.preventDefault(); pick(focus); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
    if (e.key === 'Tab') setOpen(false);
  };

  const first = new Date(cur.y, cur.m, 1);
  const lead = (first.getDay() + 6) % 7; // lunes primero
  const cells: { d: string; n: number; out: boolean; we: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(cur.y, cur.m, 1 - lead + i);
    cells.push({ d: iso(dt.getFullYear(), dt.getMonth(), dt.getDate()), n: dt.getDate(), out: dt.getMonth() !== cur.m, we: dt.getDay() === 0 || dt.getDay() === 6 });
  }
  const today = todayIso();
  const move = (k: number) => setCur(({ y, m }) => { const n = new Date(y, m + k, 1); return { y: n.getFullYear(), m: n.getMonth() }; });

  return (
    <>
      <button ref={btn} type="button" className={`pm-sel pm-sel-${variant} pm-sel-${size} ${open ? 'is-open' : ''} ${className || ''}`} style={style}
        aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel || label} disabled={disabled}
        onClick={() => setOpen((o) => !o)} onKeyDown={onKey}>
        <span className="pm-sel-text">
          {label && variant === 'box' && <span className="pm-sel-label">{label}</span>}
          <span className={`pm-sel-value ${v ? '' : 'is-ph'}`}>{v ? fmtDate(v) : placeholder}</span>
        </span>
        <svg className="pm-sel-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="2.5" y="3.5" width="11" height="10" rx="2" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" strokeLinecap="round" />
        </svg>
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div ref={panel} className="pm pm-sel-panel pm-dp" role="dialog" aria-label={ariaLabel || label || 'Elegir fecha'} onKeyDown={onKey}
          tabIndex={-1} style={{ left: pos.left, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}>
          <div className="pm-dp-head">
            <button type="button" className="pm-dp-nav" onClick={() => move(-1)} aria-label="Mes anterior">‹</button>
            <b>{MONTHS[cur.m]} {cur.y}</b>
            <button type="button" className="pm-dp-nav" onClick={() => move(1)} aria-label="Mes siguiente">›</button>
          </div>
          <div className="pm-dp-grid" role="grid">
            {DOW.map((d) => <div key={d} className="pm-dp-dow" aria-hidden="true">{d}</div>)}
            {cells.map((c) => (
              <button key={c.d} type="button" role="gridcell" aria-selected={c.d === v} disabled={!allowed(c.d)}
                className={`pm-dp-day ${c.out ? 'is-out' : ''} ${c.we && !c.out ? 'is-we' : ''} ${c.d === today ? 'is-today' : ''} ${c.d === v ? 'is-sel' : ''}`}
                style={c.d === focus && c.d !== v ? { borderColor: '#D4D4D4' } : undefined}
                ref={(el) => { if (el && c.d === focus && open) el.focus({ preventScroll: true }); }}
                onClick={() => pick(c.d)} aria-label={fmtDate(c.d)}>{c.n}</button>
            ))}
          </div>
          <div className="pm-dp-foot">
            <button type="button" onClick={() => pick(today)}>Hoy</button>
            {clearable && <button type="button" onClick={() => pick(null)}>Borrar</button>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
