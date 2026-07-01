'use client';

import { createBrowserClient } from '@supabase/ssr';

// Browser Supabase client. Uses the public anon/publishable key — RLS enforces
// access. Returns null when env vars are absent so the app can run on local
// sample data with no backend configured.
export function getBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}

export const supabaseConfigured =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
