// Crea una cuenta de ATLAS o le cambia la contraseña.
//   npm run usuario -- correo@constructoramelendez.com
//   npm run usuario -- correo@constructoramelendez.com --inicial "Nombre Completo"
// --inicial prepara una base vacía: crea el espacio de trabajo, autoriza el dominio
// del correo y deja a esa persona como administradora. No lo uses si vas a copiar
// los datos de la base anterior: esos datos ya traen el espacio y las personas.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const [email, flag, name] = process.argv.slice(2);
if (!email?.includes('@') || (flag && (flag !== '--inicial' || !name))) {
  console.error('Uso: npm run usuario -- correo@dominio.com [--inicial "Nombre Completo"]'); process.exit(1);
}
const env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
const url = process.env.DATABASE_URL || env.match(/^DATABASE_URL=(.*)$/m)?.[1].trim().replace(/^(["'])(.*)\1$/, '$2');
if (!url || /CONTRASEÑA/.test(url)) { console.error('Completa DATABASE_URL en .env.local.'); process.exit(1); }

const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 8000 });
try {
  await db.connect();
  await db.query("begin; set local createrole_self_grant = 'set'");
  if (flag) {
    if ((await db.query('select 1 from pm.workspaces limit 1')).rowCount) throw new Error('La base ya tiene un espacio de trabajo; usa el comando sin --inicial.');
    const ws = (await db.query("insert into pm.workspaces (slug, name) values ('atlas', 'ATLAS') returning id")).rows[0].id;
    await db.query("insert into pm.settings (workspace_id, key, value) values ($1, 'allowed_email_domains', $2::jsonb)", [ws, JSON.stringify([email.split('@')[1].toLowerCase()])]);
    const person = (await db.query('insert into pm.people (full_name, email) values ($1, $2) returning id', [name, email])).rows[0].id;
    await db.query("insert into pm.workspace_members (workspace_id, person_id, role) values ($1, $2, 'admin')", [ws, person]);
  }
  const password = randomBytes(9).toString('base64url') + '7a';
  const hash = await bcrypt.hash(password, 10);
  const up = await db.query('update auth.users set encrypted_password = $2 where lower(email) = lower($1) returning id', [email, hash]);
  if (up.rowCount) await db.query('delete from auth.sesiones where user_id = $1', [up.rows[0].id]);
  else await db.query('insert into auth.users (email, encrypted_password, email_confirmed_at) values (lower($1), $2, now())', [email, hash]);
  const linked = (await db.query('select 1 from pm.people p join auth.users u on u.id = p.auth_id where lower(u.email) = lower($1)', [email])).rowCount;
  await db.query('commit');
  console.log(`${up.rowCount ? 'Contraseña cambiada' : 'Cuenta creada'}: ${email}\nContraseña temporal: ${password}\nCámbiala al entrar.`);
  if (!linked) console.log('Aviso: ninguna persona tiene este correo. Agrégala en Ajustes › Personal para que pueda entrar.');
} catch (e) { console.error('No se pudo:', e.message || e.code); process.exitCode = 1; }
finally { await db.end().catch(() => {}); }
