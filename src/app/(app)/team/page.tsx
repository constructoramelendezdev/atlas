'use client';

import { useStore } from '@/state/store';
import { tripleForHex } from '@/lib/design/tokens';
import { heat } from '@/lib/data/dates';
import { newActionBtn } from '@/components/ui';

export default function Team() {
  const { store, isAdmin, openNewStaff, openEditStaff, deleteStaff } = useStore();

  return (
    <div style={{ padding: '22px 24px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 18 }}>
        <div style={{ fontSize: 13, color: '#8d8983' }}>{store.staff.length} personas · capacidad y proyectos activos</div>
        <button
          onClick={openNewStaff}
          title={isAdmin ? 'Crear un nuevo usuario de personal' : 'Solo Admin puede crear personal'}
          style={{ ...newActionBtn(isAdmin), marginLeft: 'auto' }}
        >
          + Nuevo personal
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 14 }}>
        {store.staff.map((p) => {
          const load = p.pct[0] || 0;
          const h = heat(load);
          const projCount = new Set(p.assign.map((a) => a.pid)).size;
          const rc = tripleForHex(p.color);
          return (
            <div key={p.id} style={{ background: '#fff', border: '1px solid #E7E5E0', borderRadius: 14, padding: 18 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ width: 46, height: 46, borderRadius: '50%', background: p.color, color: '#fff', fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 46px' }}>{p.initials}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
                  <div title={p.email} style={{ fontSize: 11.5, color: '#9a958e', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.email}</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flex: '0 0 auto' }}>
                  <button
                    onClick={() => openEditStaff(p.id)}
                    title="Editar información"
                    style={{ width: 30, height: 30, border: '1px solid #E7E5E0', borderRadius: 8, background: '#fff', cursor: 'pointer', fontSize: 13, color: '#9a958e' }}
                  >
                    ⚙
                  </button>
                  <button
                    onClick={() => { if (confirm(`¿Eliminar a ${p.name}?`)) deleteStaff(p.id); }}
                    title="Eliminar personal"
                    style={{ width: 30, height: 30, border: '1px solid #EFE3E3', borderRadius: 8, background: '#fff', cursor: 'pointer', fontSize: 12, color: '#C0392B' }}
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: rc.deep, background: rc.soft, borderRadius: 6, padding: '3px 9px' }}>{p.role}</span>
                <span style={{ fontSize: 11, color: '#a39e97' }} className="mono">{p.capacity}h/sem</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, paddingTop: 13, borderTop: '1px solid #F0EEE9' }}>
                <span style={{ fontSize: 11.5, color: '#8d8983' }}>{projCount} proyectos activos</span>
                <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 6, padding: '3px 8px', background: h.bg, color: h.fg }}>{load}% carga</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
