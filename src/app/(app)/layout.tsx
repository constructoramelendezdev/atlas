import AppShell from '@/components/AppShell';

// Demo mode: no authentication gate — render the shell directly.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
