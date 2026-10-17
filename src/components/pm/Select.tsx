'use client';

// Lista desplegable de la plataforma (estilo «filter-sort» de opensourceui):
// caja con etiqueta pequeña + valor, chevron que gira, panel con borde suave,
// sombra difusa y filas con borde izquierdo de 2 px para la opción elegida.
// Teclado: ↑ ↓ Inicio Fin, Enter, Esc, y escribir para saltar o filtrar.
// El panel se dibuja en un portal para que nunca quede tapado por una fila,
// un encabezado pegajoso o un contenedor con overflow.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface Opt<V extends string = string> { value: V; label: string; hint?: string; group?: string; icon?: React.ReactNode; disabled?: boolean }

interface Props<V extends string> {
  value: V | '' | null | undefined;
  onChange: (v: V) => void;
  options: Opt<V>[];
  /** Etiqueta pequeña arriba del valor (variante caja). */
  label?: string;
  placeholder?: string;
  /** caja = control con borde (formularios, barras); inline = sin borde hasta pasar el cursor (tablas, propiedades). */
  variant?: 'box' | 'inline';
  size?: 'sm' | 'md';
  ariaLabel?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Muestra un valor distinto al de la opción elegida (p. ej. «Mover a…»). */
  display?: React.ReactNode;
  menuWidth?: number;
}

export function Select<V extends string = string>({
  value, onChange, options, label, placeholder = 'Elige…', variant = 'box', size = 'md', ariaLabel, disabled,
  searchable, className, style, display, menuWidth,
}: Props<V>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; maxH: number } | null>(null);
  const id = useId();
  const sel = options.find((o) => o.value === value);
  const canSearch = searchable ?? options.length > 9;
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t) || (o.hint || '').toLowerCase().includes(t)) : options;
  }, [options, q]);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 220 && above > below;
    const width = Math.max(r.width, menuWidth || 0, 180);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    setPos({ left, top: up ? r.top - 4 : r.bottom + 4, width, up, maxH: Math.min(340, (up ? above : below)) });
  }, [menuWidth]);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (panel.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const re = () => place();
    window.addEventListener('mousedown', close);
    window.addEventListener('resize', re);
    window.addEventListener('scroll', re, true);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('resize', re); window.removeEventListener('scroll', re, true); };
  }, [open, place]);
  useEffect(() => {
    if (open) { setQ(''); setActive(Math.max(0, options.findIndex((o) => o.value === value))); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (o: Opt<V> | undefined) => {
    if (!o || o.disabled) return;
    setOpen(false);
    btn.current?.focus();
    if (o.value !== value) onChange(o.value);
  };
  const typed = useRef({ s: '', t: 0 });
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); return; }
    if (e.key === 'Home') { e.preventDefault(); setActive(0); return; }
    if (e.key === 'End') { e.preventDefault(); setActive(shown.length - 1); return; }
    if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (!canSearch && e.key.length === 1) {
      const now = Date.now();
      typed.current = { s: (now - typed.current.t < 700 ? typed.current.s : '') + e.key.toLowerCase(), t: now };
      const i = shown.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.s));
      if (i >= 0) setActive(i);
    }
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button ref={btn} type="button" className={`pm-sel pm-sel-${variant} pm-sel-${size} ${open ? 'is-open' : ''} ${className || ''}`} style={style}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={ariaLabel || label} disabled={disabled}
        onClick={() => setOpen((o) => !o)} onKeyDown={onKey}>
        <span className="pm-sel-text">
          {label && variant === 'box' && <span className="pm-sel-label">{label}</span>}
          <span className={`pm-sel-value ${sel || display ? '' : 'is-ph'}`}>
            {display ?? (sel ? <>{sel.icon}{sel.label}</> : placeholder)}
          </span>
        </span>
        <svg className="pm-sel-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div ref={panel} className="pm pm-sel-panel" role="presentation" onKeyDown={onKey}
          style={{ left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}>
          {canSearch && (
            <div className="pm-sel-search">
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} placeholder="Buscar…" aria-label="Buscar opción" />
            </div>
          )}
          <div id={id} role="listbox" aria-label={ariaLabel || label} className="pm-sel-list" style={{ maxHeight: pos.maxH - (canSearch ? 40 : 0) }}
            tabIndex={-1} ref={(el) => { if (el && !canSearch) el.focus({ preventScroll: true }); }}>
            {shown.length === 0 && <div className="pm-sel-empty">Sin resultados</div>}
            {shown.map((o, i) => {
              const head = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <div key={`${o.value}-${i}`}>
                  {head && <div className="pm-sel-group">{head}</div>}
                  <div role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined} data-i={i}
                    className={`pm-sel-opt ${o.value === value ? 'is-sel' : ''} ${i === active ? 'is-active' : ''}`}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}>
                    {o.icon}
                    <span className="truncate" style={{ flex: 1 }}>{o.label}</span>
                    {o.hint && <span className="pm-sel-hint">{o.hint}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
