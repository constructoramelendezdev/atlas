'use client';

// Loads the Store from Supabase (projects, staff, workflow phases, templates)
// and derives the timeline / capacity data via buildStore. Falls back to local
// sample data when Supabase isn't configured or the load fails. Also exposes
// fire-and-forget write-through helpers used by the mutation layer.

import type { SupabaseClient } from '@supabase/supabase-js';
import { buildSeedStore, buildStore, type ProjectInput, type StaffInput } from './seed';
import type { PhaseDef } from '../design/tokens';
import type { PhaseTemplate, Store } from './types';

export interface LoadResult {
  store: Store;
  source: 'supabase' | 'local';
}

export async function loadStore(sb: SupabaseClient | null): Promise<LoadResult> {
  if (!sb) return { store: buildSeedStore(), source: 'local' };

  try {
    const [projRes, staffRes, wfRes, tplRes] = await Promise.all([
      sb.from('projects').select('*').order('code', { ascending: true }),
      sb.from('staff').select('*').order('created_at', { ascending: true }),
      sb.from('workflow_phases').select('*').order('sort', { ascending: true }),
      sb.from('phase_templates').select('*').order('created_at', { ascending: true }),
    ]);

    if (projRes.error) throw projRes.error;

    const projects: ProjectInput[] = (projRes.data || []).map((p) => ({
      id: p.id,
      code: p.code || '',
      name: p.name,
      client: p.client || '—',
      cat: p.category || 'Residencial',
      color: p.color || 'red',
      status: (p.status || 'Active') as ProjectInput['status'],
      start: p.start_date || '2026-01-01',
      end: p.end_date || '2026-12-31',
    }));

    const staff: StaffInput[] = (staffRes.data || []).map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role || 'Diseñador',
      access: (s.access || 'staff') as StaffInput['access'],
      color: s.color || '#52617A',
      capacity: s.capacity ?? 40,
      email: s.email || undefined,
    }));

    const workflowPhases: PhaseDef[] = (wfRes.data || []).map((w) => ({
      key: w.key,
      name: w.name,
      w: Number(w.weight),
    }));

    const templates: PhaseTemplate[] = (tplRes.data || []).map((t) => ({
      id: t.id,
      name: t.name,
      phases: Array.isArray(t.phases) ? t.phases : [],
    }));

    // If the project is empty (schema created but not seeded), fall back to the
    // local sample so the app is never blank.
    if (!projects.length && !staff.length) {
      return { store: buildSeedStore(), source: 'local' };
    }

    const store = buildStore(projects, staff, { workflowPhases, templates });
    return { store, source: 'supabase' };
  } catch {
    return { store: buildSeedStore(), source: 'local' };
  }
}

// ---- write-through helpers (best-effort; UI is optimistic) -----------------

const swallow = () => {};

export function insertRow(sb: SupabaseClient | null, table: string, row: Record<string, unknown>) {
  if (!sb) return;
  sb.from(table).insert(row).then(swallow, swallow);
}

export function updateRow(
  sb: SupabaseClient | null,
  table: string,
  match: Record<string, unknown>,
  patch: Record<string, unknown>,
) {
  if (!sb) return;
  sb.from(table).update(patch).match(match).then(swallow, swallow);
}
