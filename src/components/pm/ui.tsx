'use client';

import { useEffect, useRef, useState } from 'react';
import type { Priority, StateGroup } from '@/lib/pm/data';
import { colorFor, initials } from '@/lib/pm/data';

export function Icon({ d, size = 15, sw = 1.6, children }: { d?: string; size?: number; sw?: number; children?: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d ? <path d={d} /> : children}
    </svg>
  );
}

export const GROUP_COLOR: Record<StateGroup, string> = {
  backlog: '#8E8D88', triage: '#C2410C', unstarted: '#8E8D88', started: '#B7791F',
  paused: '#6E6D68', completed: '#2F7D4F', cancelled: '#8E8D88',
};
export const GROUP_LABEL: Record<StateGroup, string> = {
  backlog: 'Backlog', triage: 'Por revisar', unstarted: 'Por iniciar', started: 'En curso',
  paused: 'En pausa', completed: 'Terminado', cancelled: 'Cancelado',
};

// Ícono de estado a la Linear: la forma cambia con el grupo (no solo el color).
export function StateIcon({ group, size = 14, label }: { group: StateGroup; size?: number; label?: string }) {
  const c = GROUP_COLOR[group];
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const };
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" {...a11y} style={{ flex: 'none' }}>
      {group === 'backlog' || group === 'triage' ? (
        <circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="1.6" strokeDasharray="2.2 2" />
      ) : group === 'unstarted' ? (
        <circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="1.6" />
      ) : group === 'started' ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="1.6" />
          <path d="M8 4a4 4 0 0 1 0 8z" fill={c} />
        </>
      ) : group === 'paused' ? (
        <>
          <circle cx="8" cy="8" r="6" fill="none" stroke={c} strokeWidth="1.6" />
          <path d="M6.6 5.6v4.8M9.4 5.6v4.8" stroke={c} strokeWidth="1.6" />
        </>
      ) : group === 'completed' ? (
        <>
          <circle cx="8" cy="8" r="6.8" fill={c} />
          <path d="M5.2 8.2 7.1 10l3.7-3.9" fill="none" stroke="#fff" strokeWidth="1.6" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6.8" fill={c} />
          <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="#fff" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}

export const PRIORITY_LABEL: Record<Priority, string> = { none: 'Sin prioridad', urgent: 'Urgente', high: 'Alta', medium: 'Media', low: 'Baja' };
export function PriorityIcon({ p, size = 14 }: { p: Priority; size?: number }) {
  if (p === 'urgent')
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label="Prioridad urgente" style={{ flex: 'none' }}>
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="var(--red)" />
        <path d="M8 4.5v4.2M8 10.8v.6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  const n = p === 'high' ? 3 : p === 'medium' ? 2 : p === 'low' ? 1 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={PRIORITY_LABEL[p]} style={{ flex: 'none' }}>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={2 + i * 4.5} y={11 - i * 3.5} width="3" height={3 + i * 3.5} rx="1" fill={i < n ? 'var(--ink-2)' : '#D6D5D0'} />
      ))}
    </svg>
  );
}

export function Avatar({ name, id, size = 22, color }: { name: string; id?: string; size?: number; color?: string | null }) {
  return (
    <span className="pm-avatar" title={name} style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: color || colorFor(id || name) }}>
      {initials(name)}
    </span>
  );
}

export function Pill({ base, children }: { base: string; children: React.ReactNode }) {
  return <span className="pm-pill" style={{ ['--base' as string]: base }}>{children}</span>;
}
export function Tag({ base = '#6E6D68', children, title }: { base?: string; children: React.ReactNode; title?: string }) {
  return <span className="pm-tag" title={title} style={{ ['--base' as string]: base }}>{children}</span>;
}

export function FilterChips<K extends string>({ options, value, onChange, label }: {
  options: { key: K; label: string; count?: number; dot?: string }[];
  value: K; onChange: (k: K) => void; label: string;
}) {
  return (
    <div className="pm-chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className="pm-chip" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.dot && <span className="dot" style={{ background: o.dot }} />}
          {o.label}
          {o.count != null && <span className="n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// Encabezado de tabla con orden y redimensionado de columna.
export function Th({ label, icon, sortKey, sort, onSort, width, onResize, sticky }: {
  label: string; icon?: React.ReactNode; sortKey?: string; sort?: { key: string; dir: 1 | -1 };
  onSort?: (k: string) => void; width: number; onResize: (w: number) => void; sticky?: boolean;
}) {
  const [resizing, setResizing] = useState(false);
  const active = sort && sortKey && sort.key === sortKey;
  const start = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX; const w0 = width;
    setResizing(true);
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    const move = (ev: PointerEvent) => onResize(Math.max(80, w0 + ev.clientX - x0));
    const end = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end);
      document.body.style.cursor = ''; document.body.style.userSelect = ''; setResizing(false);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end);
  };
  return (
    <th className={sticky ? 'sticky' : undefined} style={{ width }} aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="pm-th" onClick={() => sortKey && onSort?.(sortKey)} disabled={!sortKey} style={{ cursor: sortKey ? 'pointer' : 'default' }}>
        {icon && <span style={{ color: 'var(--ink-3)', display: 'inline-flex' }}>{icon}</span>}
        <span className="truncate">{label}</span>
        {sortKey && (
          <span className={`sort ${active ? 'on' : ''}`} style={{ transform: active && sort!.dir === -1 ? 'rotate(180deg)' : undefined }}>
            <Icon d="M8 3.5v9M4.5 9 8 12.5 11.5 9" size={12} />
          </span>
        )}
      </button>
      <span role="separator" aria-orientation="vertical" aria-label={`Ajustar ancho de ${label}`} aria-valuenow={Math.round(width)} aria-valuemin={80} aria-valuemax={800} tabIndex={0}
        title="Flechas ← → para ajustar (Mayús: más rápido)" className={`pm-resize ${resizing ? 'on' : ''}`} onPointerDown={start}
        onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); onResize(Math.max(80, Math.min(800, width + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 48 : 16)))); }} />
    </th>
  );
}

export function Modal({ title, onClose, children, width }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,select,textarea')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="pm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pm-modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} style={width ? { width } : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
          <button type="button" className="pm-icon-btn" style={{ marginLeft: 'auto' }} aria-label="Cerrar" onClick={onClose}>
            <Icon d="M4 4l8 8M12 4l-8 8" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 5, fontSize: 12.5, color: 'var(--ink-3)' }}>
      {label}
      {children}
    </label>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div style={{ padding: '48px 20px', textAlign: 'center', color: 'var(--ink-3)' }}>
      <div style={{ fontWeight: 600, color: 'var(--ink-2)', marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}
