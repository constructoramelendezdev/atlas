# Scripts manuales de ATLAS

Hay dos tipos de scripts:

- **`scripts/sql/`**: cambios en la base que no se aplican solos. Se pegan en el editor SQL de Supabase.
- **`scripts/backup/`**: el respaldo semanal a OneDrive. Corre en tu computador con Windows.

Los cambios normales de la base ya no necesitan nada de esto. Van en `supabase/migrations/` y GitHub Actions los aplica solo al llegar a `main` (ver «CI» al final).

---

## A. Cómo correr un script SQL (paso a paso)

1. Entra a <https://supabase.com/dashboard> → proyecto **ATLAS PMO** → menú izquierdo **SQL Editor** → **New query**.
2. Abre el archivo `.sql` en GitHub (repositorio `nvarela21/atlas`, carpeta `scripts/sql`). Pulsa **Raw**, selecciona todo y copia.
3. Pégalo en el editor y pulsa **Run** (o Ctrl+Enter).
4. Abajo aparece el resultado de la consulta de verificación con que termina cada script. Compáralo con lo esperado en la tabla.
5. Si sale un error en rojo, no sigas con el siguiente script. Copia el mensaje y envíamelo. Los scripts con `begin … commit` no dejan cambios a medias.

Córrelos **en este orden**, uno por uno:

| # | Archivo | Para qué | Resultado esperado | ¿Se puede deshacer? |
|---|---------|----------|--------------------|---------------------|
| 0 | — | Respaldo previo con el script de la sección B (en el plan gratuito, Supabase no hace copias automáticas) | Un archivo `.dump` de hoy | — |
| 1 | `01_purga_programada.sql` | Borra de verdad lo que lleva más de 90 días en la papelera. Corre cada domingo a las 2 a. m. | Una fila `atlas-purge-deleted` y un JSON con conteos (probablemente en 0) | Sí: `select cron.unschedule('atlas-purge-deleted');` |
| 2 | `02_retirar_v1.sql` | Elimina las tablas y funciones de ATLAS v1 (esquema `public`) | `tablas_en_public = 0` | Solo desde el respaldo |
| 3 | `03_tableros_de_proyecto.sql` | Unifica los tableros propios de cada proyecto | Filas `project / false` (la plantilla) y `project / true` (los propios) | Sí, se revierte a mano |
| 4 | `04_permisos_anonimos.sql` | Quita permisos de funciones a visitantes sin sesión | `funciones_pm_para_anon = 0` | Sí |
| 5 | `05_limpieza.sql` | Quita columnas y ajustes que ya no se usan | Solo queda la clave `allowed_email_domains` | Solo desde el respaldo |
| 7 | `07_limpiar_restos_v1.sql` | Borra las líneas base migradas de la v1 y vacía la papelera (ítems, etapas y proyectos eliminados) | Ceros en líneas base v1, ítems y proyectos en papelera | Solo desde el respaldo |

Antes de correr el **2**, prueba que puedes registrar e iniciar sesión con una cuenta nueva del dominio. Repite la prueba al terminar.

---

## B. Respaldo semanal a OneDrive (Windows)

**Qué guarda.** Cada domingo a las 8 p. m. se genera `atlas-AAAA-MM-DD.dump` en `OneDrive\Respaldos\ATLAS\`. El archivo contiene toda la estructura y los datos de ATLAS (esquema `pm`), comprimido: hoy pesa unos pocos MB. OneDrive lo sube a la nube por su cuenta. Se guardan 12 semanas y las anteriores se borran solas. Cada corrida deja una línea en `respaldo.log`, en la misma carpeta.

**Por qué hace falta.** Supabase solo hace copias diarias automáticas en los planes pagos (Pro, Team y Enterprise). Para proyectos gratuitos recomienda exportar los datos uno mismo y guardarlos fuera de Supabase. Este script hace exactamente eso, con 3 meses de historia, en un lugar que ya controlas. Al pasar a Pro tendrás también las copias diarias de Supabase, y este respaldo sigue siendo útil como copia externa.

### Instalación (una vez, unos 10 minutos)

1. **Instala las herramientas de PostgreSQL 17.**
   - Descarga el instalador de Windows en <https://www.postgresql.org/download/windows/> (EDB).
   - En «Select Components» marca **solo Command Line Tools**.
2. **Guarda la conexión.**
   - En Supabase → botón **Connect** (arriba) → pestaña **Session pooler**, copia la URI. Se ve así: `postgresql://postgres.opzbhptqyzvdjqhcfedh:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`.
   - Reemplaza `[YOUR-PASSWORD]` por la contraseña de la base. Si no la recuerdas, se cambia en **Project Settings → Database → Reset database password**.
   - Abre PowerShell y ejecuta:
     ```powershell
     [Environment]::SetEnvironmentVariable('ATLAS_DB_URL', 'postgresql://…tu URI completa…', 'User')
     ```
   - La variable queda solo en tu usuario de Windows. No la pegues en archivos ni en el repositorio.
3. **Descarga la carpeta** `scripts/backup` del repositorio a, por ejemplo, `C:\ATLAS\backup`.
4. **Programa la tarea.**
   ```powershell
   cd C:\ATLAS\backup
   powershell -ExecutionPolicy Bypass -File .\install-task.ps1
   ```
5. **Pruébala ahora.**
   ```powershell
   Start-ScheduledTask -TaskName "ATLAS respaldo semanal"
   ```
   Al minuto debe aparecer el `.dump` en `OneDrive\Respaldos\ATLAS` y la palabra `OK` en `respaldo.log`.

Si el equipo está apagado el domingo, la tarea corre la próxima vez que se encienda.

### Restaurar (solo en caso de desastre)

1. Crea un proyecto nuevo en Supabase. No restaures encima del de producción.
2. Corre:
   ```powershell
   pg_restore --dbname="URI del proyecto nuevo" --no-owner --no-privileges --clean --if-exists "C:\…\atlas-AAAA-MM-DD.dump"
   ```
3. Las cuentas de usuario (`auth`) no van en el respaldo. Las personas se vuelven a registrar con su correo y se vinculan solas por el correo.

---

## C. CI: migraciones automáticas (GitHub Actions)

Un cambio de base es un archivo nuevo en `supabase/migrations/` con nombre `AAAAMMDDHHMMSS_descripcion.sql`.

- **En cada pull request**, el job `migrations-plan` lista qué migraciones se aplicarían, sin tocar nada.
- **Al hacer merge a `main`**, `migrations-apply` corre `supabase db push`. Ese comando aplica solo las migraciones que la base aún no tiene y las registra en `supabase_migrations.schema_migrations`.
- **Antes**, los jobs `check` verifican los tipos y el build de Next.js. Si fallan, no se aplica nada.

**Configuración (una vez):**

1. En GitHub → repositorio → **Settings → Secrets and variables → Actions → New repository secret**, crea `SUPABASE_DB_URL` con la misma URI del paso B.2.
2. En **Settings → Environments → New environment**, crea `production`. Opcional: en «Required reviewers» agrégate para aprobar cada aplicación a producción.

Mientras el secreto no exista, los jobs de migraciones se saltan el paso de la base. El resto del CI funciona igual.
