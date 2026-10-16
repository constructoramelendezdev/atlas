'use client';

// Ajustes (roles, etapas, plantillas, personal) sigue usando la pantalla
// anterior mientras se rediseña; corre con su propio estado.
import { StoreProvider } from '@/state/store';
import ModalLayer from '@/components/ModalLayer';
import ToastLayer from '@/components/ToastLayer';
import Tooltips from '@/components/Tooltips';
import SettingsPage from '@/components/legacy/SettingsPage';

export default function Ajustes() {
  return (
    <StoreProvider>
      <Tooltips />
      <div className="pm-header"><h1>Ajustes</h1></div>
      <div className="pm-page" style={{ background: '#F3F3F0', fontFamily: "'Archivo', system-ui, sans-serif" }}>
        <SettingsPage />
      </div>
      <ModalLayer />
      <ToastLayer />
    </StoreProvider>
  );
}
