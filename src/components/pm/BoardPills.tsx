'use client';

// Pills de filtro del tablero (Personas / Proyectos): botón redondeado que abre
// una lista con búsqueda y casillas. Elegir varios suma (cualquiera de ellos).

import { useEffect, useMemo, useRef, useState } from 'react';

export default function MultiPill({ label, options, value, onChange }: {
  label: string; options: string[]; value: string[]; onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const shown = useMemo(() => options.filter((o) => o.toLowerCase().includes(q.trim().toLowerCase())), [options, q]);
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const on = value.length > 0;
  return (
    <div className="pm-bpill" ref={box}>
      <button type="button" className={`pm-bpill-btn ${on ? 'is-on' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen((o) => !o); setQ(''); }}>
        {label}{on && <b>{value.length === 1 ? `: ${value[0]}` : `: ${value.length}`}</b>}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
      </button>
      {on && <button type="button" className="pm-bpill-x" aria-label={`Quitar filtro de ${label.toLowerCase()}`} onClick={() => onChange([])}>×</button>}
      {open && (
        <div className="pm-bpill-menu" role="listbox" aria-multiselectable="true" aria-label={label}>
          <input className="pm-input" autoFocus placeholder={`Buscar ${label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="pm-bpill-list">
            {shown.map((o) => (
              <label key={o} role="option" aria-selected={value.includes(o)}>
                <input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} />{o}
              </label>
            ))}
            {!shown.length && <span className="pm-help" style={{ padding: 8 }}>Sin resultados</span>}
          </div>
        </div>
      )}
    </div>
  );
}
