'use client';

// Piezas compartidas de la vista de proyecto.
import { DONE, useLookups, usePm, type PmData, type WorkItem } from '@/lib/pm/data';
import { Tag } from '@/components/pm/ui';

export type ItemFilter = 'open' | 'done' | 'all';
export type Pm = ReturnType<typeof usePm>;
export type Lk = ReturnType<typeof useLookups>;

export const CLASS_LABEL: Record<string, string> = { epic: 'Capítulo', task: 'Tarea', milestone: 'Hito', deliverable: 'Entregable', issue: 'Incidencia' };

// Variación en días hábiles: la calcula la base (pm.v_item_schedule), única fuente.
export function variance(d: PmData, w: WorkItem, done: boolean) {
  const s = d.schedule.get(w.id);
  if (!s || !s.planned) return null;
  if (w.actual_end && s.variance_wd != null) return { kind: 'real' as const, days: s.variance_wd, planned: s.planned };
  if (!done && s.late_wd != null && s.late_wd > 0) return { kind: 'late' as const, days: s.late_wd, planned: s.planned };
  return null;
}
export function isDoneItem(L: Lk, w: WorkItem) { return DONE.includes(L.groupOf(w.state_id)); }
export function VarianceTag({ v, done, hasPlan }: { v: ReturnType<typeof variance>; done: boolean; hasPlan: boolean }) {
  if (v?.kind === 'late') return <Tag base="#B42318">Vencido {v.days} d</Tag>;
  if (v?.kind === 'real') {
    if (v.days > 0) return <Tag base="#C2410C">+{v.days} d hábiles</Tag>;
    if (v.days < 0) return <Tag base="#2F7D4F">{v.days} d hábiles</Tag>;
    return <Tag base="#2F7D4F">A tiempo</Tag>;
  }
  if (done && !hasPlan) return <Tag>Sin fecha planillada</Tag>;
  return null;
}
