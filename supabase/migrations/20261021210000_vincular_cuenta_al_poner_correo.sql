-- Si a una persona se le pone (o corrige) el correo DESPUÉS de que ya creó su
-- cuenta, se vincula de inmediato con esa cuenta. Antes solo se vinculaba al
-- registrarse (pm.link_auth_user sobre auth.users).
create or replace function pm.people_link_auth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.auth_id is null and new.email is not null and new.email <> '' then
    select u.id into new.auth_id from auth.users u
     where lower(u.email) = lower(new.email)
       and not exists (select 1 from pm.people x where x.auth_id = u.id and x.id <> new.id)
     limit 1;
  end if;
  return new;
end $$;

create or replace trigger people_link_auth before insert or update of email on pm.people
  for each row execute function pm.people_link_auth();

revoke execute on function pm.people_link_auth() from public, anon, authenticated;
