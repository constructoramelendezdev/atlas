// Copia los datos de ATLAS desde Supabase a la base de DATABASE_URL (.env.local).
//   npm run migrar -- --simular   copia, compara y deshace: no deja nada escrito
//   npm run migrar                copia de verdad (solo si el destino está vacío)
// Origen: ATLAS_DB_URL en .env.local (contraseña tal cual, sin codificar) o como
// variable de usuario de Windows (Supabase → Connect → Session pooler).
// Adjuntos: además ATLAS_SERVICE_ROLE_KEY (Supabase → Project Settings → API Keys).
// En Supabase solo lee. En el destino todo va en una transacción: si algo falla o
// no coincide, no queda nada a medias.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const simular = process.argv.includes('--simular');
const userVar = (n) => {
  if (process.env[n]) return process.env[n];
  if (process.platform !== 'win32') return '';
  // Una variable recién guardada no llega a las terminales ya abiertas: se lee del registro.
  try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${n}','User')`], { encoding: 'utf8' }).trim(); } catch { return ''; }
};
const stop = (m) => { throw new Error(m); };
const id = (s) => `"${s.replace(/"/g, '""')}"`;
const conn = (url) => new pg.Client({
  connectionString: url, connectionTimeoutMillis: 10000,
  // El pooler de Supabase usa un certificado propio: va cifrado, sin validar la autoridad.
  ssl: /@(127\.0\.0\.1|localhost)[:/]/.test(url) ? false : { rejectUnauthorized: false },
});
const colsOf = async (c, t) => (await c.query("select attname::text n from pg_attribute where attrelid = to_regclass($1) and attnum > 0 and not attisdropped and attgenerated = '' order by attnum", [t])).rows.map((r) => r.n);
const print = async (c, t, cols) => (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x, '' order by x collate "C"), '')) h from (select md5(row_to_json(r)::text) x from (select ${cols.map(id).join(', ')} from ${t}) r) s`)).rows[0];

let src, dst;
try {
  const env = fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8') : '';
  const to = process.env.DATABASE_URL || env.match(/^DATABASE_URL=(.*)$/m)?.[1].trim();
  const local = (n) => env.match(new RegExp(`^${n}=(.*)$`, 'm'))?.[1].trim() ?? '';
  // En .env.local la contraseña se escribe tal cual: aquí se codifican sus símbolos.
  const from = local('ATLAS_DB_URL').replace(/^(postgres(?:ql)?:\/\/[^:]+:)(.*)(@[^@]+)$/, (_, a, k, z) => a + (k === 'CONTRASEÑA_SUPABASE' ? k : encodeURIComponent(k)) + z) || userVar('ATLAS_DB_URL');
  if (!to || /CONTRASEÑA/.test(to)) stop('Completa DATABASE_URL en .env.local.');
  if (!from) stop('Falta ATLAS_DB_URL: guarda la URI de Supabase (Connect → Session pooler).');
  if (/CONTRASEÑA_SUPABASE|YOUR-/i.test(from)) stop('Escribe la contraseña de Supabase en ATLAS_DB_URL (.env.local) y guarda el archivo.');
  src = conn(from); dst = conn(to);
  await src.connect().catch((e) => stop(`No conecta con Supabase: ${e.message}`));
  await dst.connect().catch((e) => stop(`No conecta con el destino (¿túnel abierto?): ${e.message}`));
  await src.query("begin isolation level repeatable read read only; set local timezone = 'UTC'");
  await dst.query("begin; set local timezone = 'UTC'; set local createrole_self_grant = 'set'");

  const list = (c) => c.query("select 'pm.' || quote_ident(relname) t from pg_class where relnamespace = to_regnamespace('pm') and relkind = 'r' order by 1").then((r) => r.rows.map((x) => x.t));
  const tables = ['auth.users', ...(await list(dst))];
  const extra = (await list(src)).filter((t) => !tables.includes(t));
  const problems = [];
  for (const t of extra) if ((await src.query(`select 1 from ${t} limit 1`)).rowCount) problems.push(`la tabla ${t} tiene datos y no existe en el destino`);
  const plan = [];
  for (const t of tables) {
    if ((await dst.query(`select 1 from ${t} limit 1`)).rowCount) stop(`El destino ya tiene datos en ${t}. No se copió nada.`);
    const a = await colsOf(src, t), b = await colsOf(dst, t);
    if (!a.length) { console.log(`Aviso: ${t} no existe en el origen; queda vacía.`); continue; }
    if (t !== 'auth.users') for (const col of a.filter((x) => !b.includes(x))) if ((await src.query(`select 1 from ${t} where ${id(col)} is not null limit 1`)).rowCount) problems.push(`la columna ${t}.${col} tiene datos y no existe en el destino`);
    plan.push({ t, cols: b.filter((x) => a.includes(x)) });
  }
  if (problems.length) stop(`Las estructuras no coinciden:\n  - ${problems.join('\n  - ')}`);

  // Sin triggers (no deben generar avisos ni historial) y sin llaves foráneas mientras se
  // carga; al volver a crearlas, Postgres verifica todas las filas.
  const fks = (await dst.query("select conrelid::regclass::text t, conname::text n, pg_get_constraintdef(oid) d from pg_constraint where contype = 'f' and connamespace = 'pm'::regnamespace")).rows;
  for (const k of fks) await dst.query(`alter table ${k.t} drop constraint ${id(k.n)}`);
  for (const { t } of plan) await dst.query(`alter table ${t} disable trigger user`);

  for (const { t, cols } of plan) {
    const l = cols.map(id).join(', ');
    await src.query(`declare cur no scroll cursor for select row_to_json(r)::text j from (select ${l} from ${t}) r`);
    for (;;) {
      const { rows } = await src.query('fetch 1000 from cur');
      if (!rows.length) break;
      await dst.query(`insert into ${t} (${l}) overriding system value select ${l} from json_populate_recordset(null::${t}, $1::json)`, [`[${rows.map((r) => r.j).join(',')}]`]);
    }
    await src.query('close cur');
  }
  for (const k of fks) await dst.query(`alter table ${k.t} add constraint ${id(k.n)} ${k.d}`);
  for (const { t } of plan) await dst.query(`alter table ${t} enable trigger user`);
  // Los contadores siguen desde el último número copiado.
  for (const { t, cols } of plan) for (const col of cols) {
    const s = (await dst.query('select pg_get_serial_sequence($1, $2) s', [t, col])).rows[0].s;
    if (s) await dst.query(`select setval($1, coalesce((select max(${id(col)}) from ${t}), 0) + 1, false)`, [s]);
  }

  let total = 0; const wrong = [];
  for (const { t, cols } of plan) {
    const a = await print(src, t, cols), b = await print(dst, t, cols);
    total += b.n; const same = a.n === b.n && a.h === b.h;
    if (!same) wrong.push(t);
    if (a.n || !same) console.log(`${same ? 'OK   ' : 'DIFIERE'} ${t.padEnd(32)} ${a.n} → ${b.n}`);
  }
  if (wrong.length) stop(`No coinciden: ${wrong.join(', ')}`);

  let files = [];
  if ((await src.query("select to_regclass('storage.objects') is not null x")).rows[0].x)
    files = (await src.query("select name, owner_id::text owner, metadata->>'mimetype' mime, (metadata->>'size')::bigint::int size from storage.objects where bucket_id = 'adjuntos' and name not like '%.emptyFolderPlaceholder' order by name")).rows;
  if (files.length) {
    const key = local('ATLAS_SERVICE_ROLE_KEY') || userVar('ATLAS_SERVICE_ROLE_KEY');
    const ref = from.match(/postgres\.([a-z0-9]+):/)?.[1] ?? from.match(/@db\.([a-z0-9]+)\.supabase\.co/)?.[1];
    if (!key) stop(`Hay ${files.length} adjuntos y falta ATLAS_SERVICE_ROLE_KEY para descargarlos.`);
    for (const f of files) {
      const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/adjuntos/${f.name.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: key, authorization: `Bearer ${key}` } });
      if (!r.ok) stop(`No se pudo descargar el adjunto ${f.name} (${r.status}).`);
      const body = Buffer.from(await r.arrayBuffer());
      if (f.size != null && body.length !== f.size) stop(`El adjunto ${f.name} llegó incompleto.`);
      await dst.query('insert into archivos.objetos (ruta, owner_id, mime_type, contenido) values ($1, (select id from auth.users where id::text = $2), $3, $4)', [f.name, f.owner, f.mime, body]);
    }
  }
  await dst.query(simular ? 'rollback' : 'commit');
  console.log(`\n${simular ? 'SIMULACIÓN correcta (no se guardó nada)' : 'MIGRACIÓN COMPLETA'}: ${total} filas y ${files.length} adjuntos, idénticos al origen.`);
} catch (e) {
  await dst?.query('rollback').catch(() => {});
  console.error(`\nNo se migró nada. ${e.message || e.code}`); process.exitCode = 1;
} finally { await src?.end().catch(() => {}); await dst?.end().catch(() => {}); }
