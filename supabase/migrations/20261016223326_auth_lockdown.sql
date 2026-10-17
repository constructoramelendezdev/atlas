-- =============================================================================
-- ATLAS · Cierre de acceso (aplicada en producción el 2026-10-16)
--  1. Registro solo con dominios permitidos (pm.settings 'allowed_email_domains';
--     sin configuración = nadie se registra).
--  2. Tablas de la app actual (public.*): fin del modo demo; solo admins con sesión.
--  3. Enlace de cuentas existentes con su persona.
-- =============================================================================

create or replace function pm.email_domain_allowed(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from pm.settings s
     cross join lateral jsonb_array_elements_text(
             case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) d
     where s.key = 'allowed_email_domains'
       and lower(split_part(coalesce(p_email, ''), '@', 2)) = lower(btrim(d)))
$$;

create or replace function pm.enforce_signup_domain()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not pm.email_domain_allowed(new.email) then
    raise exception 'Solo se permiten cuentas con correo corporativo.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger pm_enforce_signup_domain before insert or update of email on auth.users
  for each row execute function pm.enforce_signup_domain();

do $$
declare t text;
begin
  for t in select tablename from pg_policies where schemaname = 'public' and policyname = 'demo_all' loop
    execute format('alter policy demo_all on public.%I to authenticated
                      using (public.is_admin()) with check (public.is_admin())', t);
    execute format('alter policy demo_all on public.%I rename to admin_only', t);
  end loop;
end $$;

update pm.people p set auth_id = u.id
  from auth.users u
 where p.auth_id is null and p.email is not null and lower(p.email) = lower(u.email)
   and not exists (select 1 from pm.people x where x.auth_id = u.id);

update public.staff s set auth_id = u.id
  from auth.users u
 where s.auth_id is null and coalesce(s.email, '') <> '' and lower(s.email) = lower(u.email)
   and not exists (select 1 from public.staff x where x.auth_id = u.id);
