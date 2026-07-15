'use client';

// "Mi día" — person-centric view: my open tasks across every project,
// grouped by urgency (vencidas → bloqueadas → en riesgo → esta semana → resto).

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useStore } from '@/state/store';
import { TODAY, colf } from '@/lib/design/tokens';
import { fmtShort } from '@/lib/data/dates';
import { computeRules, STATUS_COLOR, STATUS_ES, type TaskStatus } from '@/lib/pm/rules';
import type { WorkItem } from '@/lib/data/types';

interface Item {
  projId: string;
  code: string;
  pname: string;
  color: string;
  node: WorkItem;
  status: TaskStatus;
  delay: number;
}

const plusDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 864e5).toISOString().slice(0, 10);

export default function TodayPage() {
  const router = useRouter();
  const { store } = useStore();
  const [who, setWho] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('atlas-me');
      if (saved && store.staff.some((s) => s.id === saved)) setWho(saved);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.staff.length]);

  const pick = (id: string) => {
    setWho(id);
    try { localStorage.setItem('atlas-me', id); } catch {}
  };

  // gather this person's open leaves across all projects (computed per render —
  // the store mutates in place)
  const items: Item[] = [];
  if (who) {
    store.projects.forEach((p) => {
      const rules = computeRules(p.tree, TODAY);
      const mine = store.assignments.filter((a) => a.staffId === who && a.projectId === p.id);
      if (!mine.length) return;
      const whole = mine.some((a) => !a.workItemId);
      const subRoots = new Set(mine.map((a) => a.workItemId).filter(Boolean) as string[]);
      const walk = (n: WorkItem, inScope: boolean) => {
        const here = inScope || whole || subRoots.has(n.id);
        if (!n.children.length) {
          if (here && n.progress < 100) {
            const c = rules.get(n.id);
            items.push({ projId: p.id, code: p.code, pname: p.name, color: p.color, node: n, status: c?.status || 'ready', delay: c?.delayDays || 0 });
          }
          return;
        }
        n.children.forEach((ch) => walk(ch, here));
      };
      p.tree.forEach((n) => walk(n, false));
    });
  }

  const weekEnd = plusDays(TODAY, 7);
  const sections: { label: string; hint: string; pass: (i: Item) => boolean }[] = [
    { label: 'Vencidas', hint: 'Su fecha de fin ya pasó', pass: (i) => i.status === 'overdue' },
    { label: 'Bloqueadas', hint: 'Esperan que termine una predecesora', pass: (i) => i.status === 'blocked' },
    { label: 'En riesgo', hint: 'Una predecesora viene atrasada', pass: (i) => i.status === 'at_risk' },
    { label: 'Vencen esta semana', hint: `Antes del ${fmtShort(weekEnd)}`, pass: (i) => !!i.node.end && i.node.end >= TODAY && i.node.end <= weekEnd },
    { label: 'En curso', hint: 'Ya iniciadas', pass: (i) => i.status === 'in_progress' },
    { label: 'Listas para empezar', hint: 'Sin bloqueos', pass: (i) => true },
  ];
  const used = new Set<string>();
  const grouped = sections.map((s) => ({
    ...s,
    rows: items.filter((i) => {
      if (used.has(i.node.id)) return false;
      if (!s.pass(i)) return false;
      used.add(i.node.id);
      return true;
    }),
  }));
  const nOverdue = grouped[0].rows.length;
  const nWeek = grouped[3].rows.length;

  const card: React.CSSProperties = { background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14 };

  return (
    <div style={{ padding: '22px 24px 48px', maxWidth: 980 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12.5, color: '#6b6760', fontWeight: 600 }}>Ver el día de</span>
        <select value={who} onChange={(e) => pick(e.target.value)}
          style={{ height: 38, minWidth: 220, border: '1px solid #E2E0DB', borderRadius: 9, padding: '0 12px', fontSize: 13, background: '#fff' }}>
          <option value="">Elegir persona…</option>
          {store.staff.map((s) => (<option key={s.id} value={s.id}>{s.name} · {s.role}</option>))}
        </select>
        {who && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: nOverdue ? '#9A1118' : '#0A6553', background: nOverdue ? '#FCE7E8' : '#DCF2EA', borderRadius: 7, padding: '6px 10px' }}>
              {nOverdue} vencida{nOverdue === 1 ? '' : 's'}
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#7A5C00', background: '#FCF4D8', borderRadius: 7, padding: '6px 10px' }}>
              {nWeek} esta semana
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#52617A', background: '#E8ECF3', borderRadius: 7, padding: '6px 10px' }}>
              {items.length} abiertas
            </span>
          </div>
        )}
      </div>

      {!who && (
        <div style={{ ...card, padding: 40, textAlign: 'center', color: '#a39e97', fontSize: 13.5 }}>
          Elige una persona para ver sus tareas pendientes en todos los proyectos.
        </div>
      )}

      {who && items.length === 0 && (
        <div style={{ ...card, padding: 40, textAlign: 'center', fontSize: 14 }}>
          <div style={{ fontSize: 26, marginBottom: 8 }}>🎉</div>
          Sin pendientes. Nada asignado o todo completado.
        </div>
      )}

      {who && grouped.map((g) =>
        g.rows.length ? (
          <div key={g.label} style={{ ...card, marginBottom: 16, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, padding: '12px 18px', borderBottom: '1px solid #ECEAE5' }}>
              <span style={{ fontSize: 13, fontWeight: 800 }}>{g.label}</span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: '#9a958e' }}>{g.rows.length}</span>
              <span style={{ fontSize: 11, color: '#a39e97' }}>{g.hint}</span>
            </div>
            {g.rows.map((i) => {
              const cc = colf(i.color);
              const [fg, bg] = STATUS_COLOR[i.status];
              return (
                <div
                  key={i.node.id}
                  onClick={() => router.push(`/projects/${i.projId}`)}
                  title={`Abrir ${i.pname}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 18px', borderBottom: '1px solid #F4F2ED', cursor: 'pointer' }}
                >
                  <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: cc.deep, background: cc.soft, borderRadius: 5, padding: '2px 6px', flex: '0 0 auto' }}>{i.code}</span>
                  {i.node.isMilestone && <span title="Hito" style={{ width: 9, height: 9, background: '#fff', border: `2px solid ${cc.deep}`, transform: 'rotate(45deg)', borderRadius: 1.5, flex: '0 0 9px' }} />}
                  <span style={{ fontSize: 12.5, fontWeight: 500, flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.node.title}</span>
                  <span className="mono" style={{ fontSize: 10.5, fontWeight: 600, color: i.status === 'overdue' ? '#9A1118' : '#a39e97', flex: '0 0 auto' }}>
                    {i.node.end ? fmtShort(i.node.end) : '—'}
                  </span>
                  <span style={{ fontSize: 9.5, fontWeight: 700, color: fg, background: bg, borderRadius: 5, padding: '2px 6px', flex: '0 0 auto', whiteSpace: 'nowrap' }}>
                    {STATUS_ES[i.status]}{i.delay ? ` +${i.delay}d` : ''}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null,
      )}
    </div>
  );
}
