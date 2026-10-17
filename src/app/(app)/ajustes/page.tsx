'use client';

// Ajustes: la sección viene del sidebar (?s=).
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import TemplatesSettings from '@/components/pm/Templates';
import { FactorSettings, GeneralSettings, PeopleSettings, RolesSettings } from '@/components/pm/Settings';

const SECTIONS = {
  general: { title: 'General', C: GeneralSettings },
  phases: { title: 'Etapas y plantillas', C: TemplatesSettings },
  factors: { title: 'Factores de duración', C: FactorSettings },
  roles: { title: 'Roles', C: RolesSettings },
  personal: { title: 'Personal', C: PeopleSettings },
} as const;
type Section = keyof typeof SECTIONS;

function Inner() {
  const s = useSearchParams().get('s') || 'general';
  const section: Section = s in SECTIONS ? (s as Section) : 'general';
  const { title, C } = SECTIONS[section];
  return (
    <>
      <div className="pm-header"><span className="pm-crumb">Ajustes</span><span aria-hidden="true" style={{ color: 'var(--line-strong)' }}>›</span><h1>{title}</h1></div>
      {section === 'phases' ? <C /> : <div className="pm-page"><C /></div>}
    </>
  );
}

export default function Ajustes() {
  return <Suspense><Inner /></Suspense>;
}
