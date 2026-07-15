'use client';

import { StoreProvider, useStore } from '@/state/store';
import Sidebar from '@/components/Sidebar';
import Topbar from '@/components/Topbar';
import ModalLayer from '@/components/ModalLayer';
import ToastLayer from '@/components/ToastLayer';
import Tooltips from '@/components/Tooltips';
import { ACCENT } from '@/lib/design/tokens';

function Loader() {
  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          width: 34,
          height: 34,
          border: `3px solid ${ACCENT}`,
          borderTopColor: 'transparent',
          borderRadius: '50%',
          animation: 'spin .8s linear infinite',
        }}
      />
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { loading } = useStore();
  return (
    <div style={{ display: 'flex', height: '100vh', width: '100%', background: '#F3F3F0', overflow: 'hidden' }}>
      <Sidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Topbar />
        <div style={{ flex: 1, overflow: 'auto', position: 'relative' }}>{loading ? <Loader /> : children}</div>
      </div>
      <ModalLayer />
      <ToastLayer />
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <Tooltips />
      <Shell>{children}</Shell>
    </StoreProvider>
  );
}
