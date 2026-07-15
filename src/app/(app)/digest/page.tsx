'use client';

// Resumen semanal — per-project digest: what slipped, what unblocked,
// what's due this week and which milestones are coming.

import { useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { TODAY, colf } from '@/lib/design/tokens';
import { fmtShort } from '@/lib/data/dates';
import { computeRules, reschedulePatches } from '@/lib/pm/rules';
import type { WorkItem } from '@/lib/data/types';

const plusDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 864e5).toISOString().slice(0, 10);

interface Row { n: WorkItem; extra?: string }

export default function DigestPage() {
  const router = useRouter();
  const { store } = useStore();

  // current week (Mon–Sun)
  const t = new Date(Date.parse(TODAY));
  const monday = plusDays(TODAY, -((t.getDay() + 6) % 7));
  const sunday = plusDays(monday, 6);
  const in14 = plusDays(TODAY, 14);

  const cards = store.projects
    .filter((p) => p.tree.length)
    .map((p) => {
      const rules = computeRules(p.tree, TODAY);
      const leaves: WorkItem[] = [];
      const walk = (arr: WorkItem[]) => arr.forEach((n) => (n.children.length ? walk(n.children) : leaves.push(n)));
      walk(p.tree);

      const overdue: Row[] = [];
      const dueWeek: Row[] = [];
      const unblocked: Row[] = [];
      const milestones: Row[] = [];
      leaves.forEach((n) => {
        const c = rules.get(n.id);
        if (!c) return;
        if (c.status === 'overdue') overdue.push({ n, extra: c.delayDays ? `+${c.delayDays}d` : '' });
        else if (n.progress < 100 && n.end && n.end >= monday && n.end <= sunday) dueWeek.push({ n });
        if (c.status === 'ready' && (n.deps || []).length > 0) unblocked.push({ n });
        if (n.isMilestone && n.progress < 100 && n.end && n.end >= TODAY && n.end <= in14) milestones.push({ n });
      });
      const pendResched = reschedulePatches(p.tree, TODAY).length;
      const quiet = !overdue.length && !dueWeek.length && !unblocked.length && !milestones.length && !pendResched;
      return { p, overdue, dueWeek, unblocked, milestones, pendResched, quiet };
    });

  const allQuiet = cards.every((c) => c.quiet);

  const list = (title: string, color: string, bg: string, rows: Row[], dateOf: (n: WorkItem) => string | null) =>
    rows.length ? (
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 10.5, fontWeight: 800, color, letterSpacing: 0.3, marginBottom: 5 }}>
          {title.toUpperCase()} <span style={{ opacity: 0.65 }}>{rows.length}</span>
        </div>
        {rows.slice(0, 5).map(({ n, extra }) => (
          <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '3px 0', fontSize: 12 }}>
            <span style={{ width: 7, height: 7, borderRadius: n.isMilestone ? 1.5 : '50%', background: bg, transform: n.isMilestone ? 'rotate(45deg)' : 'none', flex: '0 0 7px' }} />
            <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.title}</span>
            {extra && <span className="mono" style={{ fontSize: 10.5, fontWeight: 700, color }}>{extra}</span>}
            {dateOf(n) && <span className="mono" style={{ fontSize: 10.5, color: '#a39e97', flex: '0 0 auto' }}>{fmtShort(dateOf(n)!)}</span>}
          </div>
        ))}
        {rows.length > 5 && <div style={{ fontSize: 11, color: '#a39e97', paddingLeft: 14 }}>+{rows.length - 5} más</div>}
      </div>
    ) : null;

  return (
    <div style={{ padding: '22px 24px 48px' }}>
      <div style={{ fontSize: 12.5, color: '#6b6760', marginBottom: 16 }}>
        Semana del <b>{fmtShort(monday)}</b> al <b>{fmtShort(sunday)}</b>
      </div>

      {allQuiet && (
        <div style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 40, textAlign: 'center', fontSize: 14 }}>
          <div style={{ fontSize: 26, marginBottom: 8 }}>✅</div>
          Sin novedades esta semana: nada vencido, nada por vencer.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
        {cards.map(({ p, overdue, dueWeek, unblocked, milestones, pendResched, quiet }) => {
          const cc = colf(p.color);
          return (
            <div key={p.id} style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: '15px 17px', display: 'flex', flexDirection: 'column' }}>
              <div
                onClick={() => router.push(`/projects/${p.id}`)}
                title="Abrir proyecto"
                style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12, cursor: 'pointer' }}
              >
                <span style={{ width: 10, height: 10, borderRadius: 3, background: cc.base, flex: '0 0 10px' }} />
                <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 5, padding: '2px 6px' }}>{p.code}</span>
                <span style={{ fontSize: 13.5, fontWeight: 700, flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                <span className="mono" style={{ fontSize: 12.5, fontWeight: 800, color: cc.base }}>{p.overall}%</span>
              </div>
              {quiet ? (
                <div style={{ fontSize: 12, color: '#a39e97' }}>Sin novedades esta semana.</div>
              ) : (
                <>
                  {list('Vencidas', '#9A1118', '#C0392B', overdue, (n) => n.end)}
                  {list('Vencen esta semana', '#7A5C00', '#D9A400', dueWeek, (n) => n.end)}
                  {list('Se desbloquearon', '#0A6553', '#1E9E6A', unblocked, (n) => n.end)}
                  {list('Hitos próximos (14 días)', '#52617A', '#52617A', milestones, (n) => n.end)}
                </>
              )}
              {pendResched > 0 && (
                <div
                  onClick={() => router.push(`/projects/${p.id}`)}
                  style={{ marginTop: 'auto', paddingTop: 8, fontSize: 11.5, fontWeight: 700, color: '#8F2566', cursor: 'pointer' }}
                >
                  ↻ {pendResched} tarea(s) por reprogramar →
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
