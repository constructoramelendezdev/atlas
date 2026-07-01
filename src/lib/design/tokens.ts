// Design tokens ported from the Atlas prototype (Constructora Meléndez brand).
// Clean white surface, architectural red accent, Archivo + JetBrains Mono.

export const ACCENT = '#D81E27';

export type ColorKey =
  | 'red'
  | 'amber'
  | 'teal'
  | 'blue'
  | 'violet'
  | 'magenta'
  | 'green'
  | 'slate';

export interface ColorTriple {
  base: string;
  deep: string;
  soft: string;
}

export const PC: Record<ColorKey, ColorTriple> = {
  red: { base: '#D81E27', deep: '#9A1118', soft: '#FCE7E8' },
  amber: { base: '#D98200', deep: '#9A5A00', soft: '#FBEFD8' },
  teal: { base: '#0E8A6E', deep: '#0A6553', soft: '#D9F0EA' },
  blue: { base: '#2563C9', deep: '#1B4894', soft: '#DEE8FA' },
  violet: { base: '#6D3BD1', deep: '#4F2A99', soft: '#E8DEFA' },
  magenta: { base: '#C2348A', deep: '#8F2566', soft: '#FADEF0' },
  green: { base: '#4F9A1C', deep: '#3A7314', soft: '#E5F2D8' },
  slate: { base: '#52617A', deep: '#3A4658', soft: '#E4E8EF' },
};

export const COLOR_NAMES: Record<ColorKey, string> = {
  red: 'Rojo',
  amber: 'Ámbar',
  teal: 'Verde azulado',
  blue: 'Azul',
  violet: 'Violeta',
  magenta: 'Magenta',
  green: 'Verde',
  slate: 'Pizarra',
};

export function colf(c: string): ColorTriple {
  return (PC as Record<string, ColorTriple>)[c] || PC.red;
}

// Map an arbitrary hex (e.g. a staff color) back to the nearest named triple.
export function tripleForHex(hex: string): ColorTriple {
  return Object.values(PC).find((c) => c.base === hex) || PC.slate;
}

export interface PhaseDef {
  key: string;
  name: string;
  w: number;
}

export const DEFAULT_PHASES: PhaseDef[] = [
  { key: 'PreD', name: 'Prediseño', w: 0.12 },
  { key: 'DE', name: 'Diseño Esquemático', w: 0.18 },
  { key: 'DD', name: 'Desarrollo de Diseño', w: 0.25 },
  { key: 'DC', name: 'Documentación de Construcción', w: 0.3 },
  { key: 'AO', name: 'Administración de Obra', w: 0.15 },
];

// Default deliverables generated per phase for seed projects.
export const DELS: Record<string, string[]> = {
  PreD: ['Análisis del sitio', 'Informe de programación', 'Estudio de factibilidad'],
  DE: ['Plantas esquemáticas', 'Estudio volumétrico', 'Memoria de diseño'],
  DD: [
    'Plantas y secciones desarrolladas',
    'Paleta de materiales',
    'Especificaciones preliminares',
  ],
  DC: ['Planos constructivos', 'Especificaciones técnicas', 'Set de licencia'],
  AO: ['Revisión de entregas', 'Informes de visita de obra', 'Lista de pendientes'],
};

export const MN = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

export type Status = 'Active' | 'Paused' | 'Completed';
export const STATUS_ES: Record<Status, string> = {
  Active: 'Activo',
  Paused: 'Pausado',
  Completed: 'Completado',
};

export type Access = 'admin' | 'staff' | 'viewer';
export const ACCESS_ES: Record<Access, string> = {
  admin: 'Admin',
  staff: 'Editor',
  viewer: 'Lector',
};

export const ROLE_OPTS = [
  'Principal',
  'Director de Proyecto',
  'Arquitecto de Proyecto',
  'Diseñador',
  'Practicante',
];

export const CATEGORY_OPTS = [
  'Residencial',
  'Multifamiliar',
  'Comercial',
  'Urbanización',
  'Industrial',
];

// "Today" reference used by the timelines. Matches the prototype.
export const TODAY = '2026-06-30';

// Month width (px) and week width (px) for the gantt / capacity grids.
export const MW = 92;
export const WW = 86;

// Status pill colors [fg, bg]
export const STATUS_PILL: Record<Status, [string, string]> = {
  Active: ['#1E9E6A', '#E8F5EF'],
  Paused: ['#D98200', '#FBEFD8'],
  Completed: ['#52617A', '#EDEFF2'],
};

// Access pill colors [fg, bg]
export const ACCESS_PILL: Record<Access, [string, string]> = {
  admin: ['#9A1118', '#FCE7E8'],
  staff: ['#1B4894', '#DEE8FA'],
  viewer: ['#52617A', '#E4E8EF'],
};
