import { redirect } from 'next/navigation';
import { getServerSupabase } from '@/lib/supabase/server';
import AppShell from '@/components/AppShell';

// Server-side auth gate. Runs in the Node.js runtime (no Edge restrictions), so
// there is no middleware to bundle. If Supabase is configured and there is no
// signed-in user, send them to /login. If it isn't configured, the app runs
// open on local sample data.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = getServerSupabase();
  if (sb) {
    const {
      data: { user },
    } = await sb.auth.getUser();
    if (!user) redirect('/login');
  }
  return <AppShell>{children}</AppShell>;
}
