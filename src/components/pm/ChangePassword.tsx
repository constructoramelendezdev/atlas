'use client';

// Cambiar la contraseña sin correo: se confirma la actual (inicio de sesión de
// verificación) y se guarda la nueva con auth.updateUser. No envía emails.

import { useState } from 'react';
import { usePm } from '@/lib/pm/data';
import { PasswordInput } from '@/components/PasswordInput';
import { Field, Modal } from './ui';

export function ChangePassword({ onClose }: { onClose: () => void }) {
  const { sb, toast } = usePm();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const weak = pw.length > 0 && (pw.length < 8 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!sb) return;
    if (pw.length < 8 || !/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) { setErr('Usa al menos 8 caracteres, con letras y números.'); return; }
    if (pw !== pw2) { setErr('Las dos contraseñas nuevas no coinciden.'); return; }
    if (pw === cur) { setErr('La nueva contraseña debe ser distinta de la actual.'); return; }
    setBusy(true);
    const { data: u } = await sb.auth.getUser();
    const email = u.user?.email;
    if (!email) { setBusy(false); setErr('Tu sesión venció. Vuelve a iniciar sesión.'); return; }
    // Verifica la contraseña actual antes de cambiarla.
    const check = await sb.auth.signInWithPassword({ email, password: cur });
    if (check.error) { setBusy(false); setErr('La contraseña actual no es correcta.'); return; }
    const { error } = await sb.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      setErr(/same/i.test(error.message) ? 'La nueva contraseña debe ser distinta de la actual.'
        : /weak|short|characters/i.test(error.message) ? 'Supabase considera débil esa contraseña. Prueba una más larga.'
        : error.message);
      return;
    }
    toast('Contraseña actualizada');
    onClose();
  };

  return (
    <Modal title="Cambiar contraseña" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, width: 380 }}>
        <Field label="Contraseña actual"><PasswordInput id="cp-cur" value={cur} onChange={setCur} autoFocus autoComplete="current-password" /></Field>
        <Field label="Nueva contraseña"><PasswordInput id="cp-new" value={pw} onChange={setPw} autoComplete="new-password" placeholder="Mínimo 8 caracteres, letras y números" /></Field>
        {weak && <div style={{ fontSize: 12, color: 'var(--orange)', marginTop: -6 }}>Mínimo 8 caracteres, con letras y números.</div>}
        <Field label="Repite la nueva"><PasswordInput id="cp-new2" value={pw2} onChange={setPw2} autoComplete="new-password" /></Field>
        {err && <div style={{ color: 'var(--red)', fontSize: 12.5 }} role="alert">{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="pm-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="pm-btn primary" disabled={busy || !cur || !pw || !pw2}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
