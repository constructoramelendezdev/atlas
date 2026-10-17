// Migradores de configuración guardada en JSON (widgets y vistas).
// Cada configuración lleva `v`. Al leerla se sube a la versión actual paso a
// paso; al guardarla se escribe con la versión actual. Agregar un cambio de
// formato = subir CURRENT y agregar el paso en STEPS.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cfg = Record<string, any>;

export const WIDGET_CONFIG_VERSION = 1;
const WIDGET_STEPS: Record<number, (c: Cfg) => Cfg> = {
  // 0 → 1: configuraciones sin versión (formato inicial de consultas). Sin cambios de forma.
  0: (c) => ({ ...c, filters: Array.isArray(c.filters) ? c.filters : [] }),
};
export function migrateWidgetConfig(cfg: Cfg | null | undefined): Cfg {
  let c: Cfg = { ...(cfg || {}) };
  let v = Number(c.v) || 0;
  while (v < WIDGET_CONFIG_VERSION) { c = WIDGET_STEPS[v] ? WIDGET_STEPS[v](c) : c; v++; }
  return { ...c, v: WIDGET_CONFIG_VERSION };
}

export const VIEW_DISPLAY_VERSION = 1;
const VIEW_STEPS: Record<number, (c: Cfg) => Cfg> = {
  0: (c) => c,
};
export function migrateViewDisplay(display: Cfg | null | undefined): Cfg {
  let c: Cfg = { ...(display || {}) };
  let v = Number(c.v) || 0;
  while (v < VIEW_DISPLAY_VERSION) { c = VIEW_STEPS[v] ? VIEW_STEPS[v](c) : c; v++; }
  return { ...c, v: VIEW_DISPLAY_VERSION };
}
