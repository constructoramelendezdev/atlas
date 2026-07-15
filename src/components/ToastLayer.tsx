'use client';

// Bottom-center undo toasts — destructive actions apply immediately and offer
// "Deshacer" for a few seconds instead of blocking with a confirm() dialog.

import { useStore } from '@/state/store';

export default function ToastLayer() {
  const { toasts, undoToast, closeToast } = useStore();
  if (!toasts.length) return null;
  return (
    <div style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 100, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
      {toasts.map((t) => (
        <div
          key={t.id}
          style={{
            display: 'flex', alignItems: 'center', gap: 14, background: '#1F1D1A', color: '#fff',
            borderRadius: 12, padding: '11px 14px 11px 18px', boxShadow: '0 12px 34px rgba(0,0,0,.35)',
            fontSize: 13, fontWeight: 500, maxWidth: 'min(560px, 92vw)',
          }}
        >
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.msg}</span>
          {t.canUndo && (
            <button
              onClick={() => undoToast(t.id)}
              style={{ border: 'none', background: 'transparent', color: '#FF8A80', fontSize: 13, fontWeight: 800, cursor: 'pointer', padding: '2px 4px', flex: '0 0 auto', letterSpacing: 0.2 }}
            >
              Deshacer
            </button>
          )}
          <button
            onClick={() => closeToast(t.id)}
            title="Cerrar"
            style={{ border: 'none', background: 'transparent', color: '#8a8580', fontSize: 15, cursor: 'pointer', padding: 0, lineHeight: 1, flex: '0 0 auto' }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
