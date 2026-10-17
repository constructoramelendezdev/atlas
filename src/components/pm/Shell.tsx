'use client';

import { Suspense } from 'react';
import { PmProvider, usePm } from '@/lib/pm/data';
import Sidebar from './Sidebar';

function Toasts() {
  const { toasts, dismiss } = usePm();
  return (
    <div className="pm-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="pm-toast">
          <span style={{ flex: 1 }}>{t.msg}</span>
          {t.undo && <button type="button" onClick={() => { dismiss(t.id); t.undo!(); }}>Deshacer</button>}
          <button type="button" aria-label="Cerrar aviso" style={{ color: '#bbb' }} onClick={() => dismiss(t.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}

function Body({ children }: { children: React.ReactNode }) {
  const { loading, error, reload, data } = usePm();
  const cut = data?.truncated || [];
  return (
    <main className="pm-main">
      {loading ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)' }}>Cargando…</div>
      ) : error ? (
        <div style={{ padding: 32 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>No se pudieron cargar los datos</div>
          <div style={{ color: 'var(--ink-3)', marginBottom: 12 }}>{error}</div>
          <button type="button" className="pm-btn" onClick={() => void reload()}>Reintentar</button>
        </div>
      ) : (
        <>
          {cut.length > 0 && (
            <div role="alert" style={{ padding: '8px 20px', fontSize: 12.5, background: '#FFF4E5', color: '#8A4B00', borderBottom: '1px solid #F5DDB8' }}>
              Hay más datos de los que la app puede cargar de una vez ({cut.join(', ')}): algunos totales pueden quedar incompletos. Avísale al administrador.
            </div>
          )}
          {children}
        </>
      )}
    </main>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  return (
    <PmProvider>
      <div className="pm pm-shell">
        <Suspense>
          <Sidebar />
        </Suspense>
        <Body>{children}</Body>
        <Toasts />
      </div>
    </PmProvider>
  );
}
