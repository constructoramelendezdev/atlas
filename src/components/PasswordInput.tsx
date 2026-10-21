'use client';

import { useState } from 'react';

export function PasswordInput({ value, onChange, placeholder, autoFocus, id, autoComplete }: {
  value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; id: string; autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="au-input">
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        autoFocus={autoFocus} autoComplete={autoComplete} required style={{ paddingRight: 44 }} />
      <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed={show}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {show && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}
