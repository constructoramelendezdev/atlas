-- D20 · Avisos en tiempo real.
-- La Bandeja dejaba de consultar cada 60 s; ahora la app se suscribe a los cambios de
-- pm.notifications (Supabase Realtime) y solo consulta al recibir uno. Realtime respeta la RLS:
-- cada persona recibe únicamente los avisos donde es destinataria (política notifications_own_read).

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'pm' and tablename = 'notifications') then
    alter publication supabase_realtime add table pm.notifications;
  end if;
end $$;
