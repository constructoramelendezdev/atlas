'use client';

// Ajustes (general, etapas y plantillas, roles, personal) sigue usando la
// pantalla anterior mientras se rediseña; la sección viene del sidebar (?s=).
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { StoreProvider } from '@/state/store';
import ModalLayer from '@/components/ModalLayer';
import ToastLayer from '@/components/ToastLayer';
import Tooltips from '@/components/Tooltips';
import SettingsPage, { type SettingsSection } from '@/components/legacy/SettingsPage';
import TemplatesSettings from '@/components/pm/Templates';

const TITLES: Record<SettingsSection, string> = {
  general: 'General', phases: 'Etapas y plantillas', roles: 'Roles', personal: 'Personal',
};

function Inner() {
  const s = (useSearchParams().get('s') || 'general') as SettingsSection;
  const section: SettingsSection = s in TITLES ? s : 'general';
  if (section === 'phases') {
    return (
      <>
        <div className="pm-header"><span className="pm-crumb">Ajustes</span><span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>›</span><h1>{TITLES.phases}</h1></div>
        <TemplatesSettings />
      </>
    );
  }
  return (
    <StoreProvider>
      <Tooltips />
      <div className="pm-header"><span className="pm-crumb">Ajustes</span><span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>›</span><h1>{TITLES[section]}</h1></div>
      <div className="pm-page" style={{ background: '#F3F3F0', fontFamily: "'Archivo', system-ui, sans-serif" }}>
        <SettingsPage section={section} />
      </div>
      <ModalLayer />
      <ToastLayer />
    </StoreProvider>
  );
}

export default function Ajustes() {
  return <Suspense><Inner /></Suspense>;
}
