'use client';

// Custom calendar date picker (replaces native <input type="date">).
// - Opens at the selected date, or at `min` when empty (so an end-date picker
//   lands right where the start date is).
// - Days before `min` are disabled.
// - Emits ISO yyyy-mm-dd strings; empty string = cleared.

import { useEffect, useRef, useState } from 'react';
import { ACCENT, MN } from '@/lib/design/tokens';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const todayISO = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth() + 1, t.getDate());
};

interface Props {
  value: string;
  onChange: (v: string) => void;
  min?: string; // ISO; days strictly before are disabled
  placeholder?: string;
  clearable?: boolean;
}

export default function DatePicker({ value, onChange, min, placeholder = 'Elegir fecha', clearable = true }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ y: number; m: number }>({ y: 2026, m: 1 }); // m: 1-12
  // fixed positioning so the popover escapes overflow containers (modals, rows)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggleOpen = () => {
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const H = 352; // approx popover height
      const top = r.bottom + 6 + H > window.innerHeight ? Math.max(8, r.top - H - 6) : r.bottom + 6;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 284));
      setPos({ top, left });
    }
    setOpen(true);
  };

  // where the calendar opens: selection > min > today
  useEffect(() => {
    if (!open) return;
    const base = value || min || todayISO();
    const [y, m] = base.split('-').map(Number);
    setView({ y, m });
  }, [open, value, min]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const label = value
    ? (() => { const [y, m, d] = value.split('-').map(Number); return `${d} ${MN[m - 1]} ${y}`; })()
    : '';

  const shift = (dm: number) => {
    setView((v) => {
      let m = v.m + dm;
      let y = v.y;
      if (m < 1) { m = 12; y--; }
      if (m > 12) { m = 1; y++; }
      return { y, m };
    });
  };

  // build a 6-week grid starting on Monday
  const first = new Date(view.y, view.m - 1, 1);
  const offset = (first.getDay() + 6) % 7; // Mon=0
  const cells: { y: number; m: number; d: number; other: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(view.y, view.m - 1, 1 - offset + i);
    cells.push({ y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate(), other: dt.getMonth() !== view.m - 1 });
  }
  const tISO = todayISO();

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        style={{
          width: '100%', height: 40, border: `1px solid ${open ? '#1A1A1A' : '#E2E0DB'}`, borderRadius: 9,
          padding: '0 12px', fontSize: 13, background: '#fff', cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 8, color: value ? '#1A1A1A' : '#a39e97', textAlign: 'left',
        }}
      >
        <svg width={14} height={14} viewBox="0 0 14 14" style={{ flex: '0 0 14px' }}>
          <rect x={1} y={2.5} width={12} height={10.5} rx={2} fill="none" stroke="#a39e97" strokeWidth={1.4} />
          <line x1={1} y1={5.8} x2={13} y2={5.8} stroke="#a39e97" strokeWidth={1.4} />
          <line x1={4.4} y1={1} x2={4.4} y2={3.6} stroke="#a39e97" strokeWidth={1.4} strokeLinecap="round" />
          <line x1={9.6} y1={1} x2={9.6} y2={3.6} stroke="#a39e97" strokeWidth={1.4} strokeLinecap="round" />
        </svg>
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label || placeholder}</span>
        {clearable && value && (
          <span
            onClick={(e) => { e.stopPropagation(); onChange(''); }}
            title="Limpiar"
            style={{ color: '#b3aea7', fontSize: 13, lineHeight: 1, padding: '2px 2px', cursor: 'pointer' }}
          >
            ×
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: 'fixed', top: pos.top, left: pos.left, zIndex: 90, width: 268,
            background: '#fff', border: '1px solid #E7E5E0', borderRadius: 12, padding: 12,
            boxShadow: '0 14px 40px rgba(20,18,16,.18)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
            <button type="button" onClick={() => shift(-1)} style={navBtn}>‹</button>
            <div style={{ flex: 1, textAlign: 'center', fontSize: 13, fontWeight: 700 }}>
              {MESES[view.m - 1]} {view.y}
            </div>
            <button type="button" onClick={() => shift(1)} style={navBtn}>›</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', marginBottom: 2 }}>
            {DIAS.map((d, i) => (
              <div key={i} style={{ textAlign: 'center', fontSize: 10, fontWeight: 700, color: '#b3aea7', padding: '3px 0' }}>{d}</div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 2 }}>
            {cells.map((c, i) => {
              const v = iso(c.y, c.m, c.d);
              const disabled = !!min && v < min;
              const selected = v === value;
              const isToday = v === tISO;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  onClick={() => { onChange(v); setOpen(false); }}
                  style={{
                    height: 30, border: 'none', borderRadius: 8, fontSize: 12, cursor: disabled ? 'default' : 'pointer',
                    fontWeight: selected ? 800 : 500,
                    background: selected ? ACCENT : 'transparent',
                    color: disabled ? '#DDD9D3' : selected ? '#fff' : c.other ? '#c4bfb8' : '#1A1A1A',
                    boxShadow: isToday && !selected ? `inset 0 0 0 1.5px ${ACCENT}` : 'none',
                  }}
                >
                  {c.d}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
            <button
              type="button"
              onClick={() => { const t = tISO; if (!min || t >= min) { onChange(t); setOpen(false); } else { const [y, m] = t.split('-').map(Number); setView({ y, m }); } }}
              style={{ border: 'none', background: 'transparent', color: ACCENT, fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '4px 6px' }}
            >
              Hoy
            </button>
            <button type="button" onClick={() => setOpen(false)} style={{ border: 'none', background: 'transparent', color: '#8d8983', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: '4px 6px' }}>
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const navBtn: React.CSSProperties = {
  width: 28, height: 28, border: '1px solid #EDEBE6', borderRadius: 8, background: '#fff',
  color: '#6b6760', fontSize: 15, cursor: 'pointer', lineHeight: 1,
};
