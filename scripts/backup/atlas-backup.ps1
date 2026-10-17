<#
  ATLAS · respaldo semanal de la base de datos a OneDrive

  Qué hace
    1. Lee la cadena de conexión de la variable de usuario ATLAS_DB_URL.
    2. Con pg_dump genera un archivo .dump (formato comprimido de Postgres) con
       los esquemas de ATLAS: pm (datos y estructura) y public (v1, mientras exista).
    3. Lo guarda en la carpeta de OneDrive: <OneDrive>\Respaldos\ATLAS\
       con nombre atlas-AAAA-MM-DD.dump. OneDrive lo sube a la nube solo.
    4. Borra los respaldos con más de N semanas (por defecto 12) y deja un log.

  Uso manual (PowerShell):
    powershell -ExecutionPolicy Bypass -File .\atlas-backup.ps1
  Programado: ver install-task.ps1 (domingo 8:00 p. m.).
#>
param(
  [int]$KeepWeeks = 12,
  [string]$Folder = $(Join-Path ($env:OneDriveCommercial, $env:OneDrive, "$env:USERPROFILE\OneDrive" | Where-Object { $_ } | Select-Object -First 1) 'Respaldos\ATLAS')
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Folder | Out-Null
$log = Join-Path $Folder 'respaldo.log'
function Log($msg) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg" | Tee-Object -FilePath $log -Append }

try {
  $url = [Environment]::GetEnvironmentVariable('ATLAS_DB_URL', 'User')
  if (-not $url) { throw 'Falta la variable ATLAS_DB_URL (ver README, paso 2).' }

  $pgdump = (Get-Command pg_dump -ErrorAction SilentlyContinue).Source
  if (-not $pgdump) {
    $pgdump = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
      Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
  }
  if (-not $pgdump) { throw 'No se encontró pg_dump. Instala PostgreSQL 17 (solo «Command Line Tools").' }

  $file = Join-Path $Folder ("atlas-{0}.dump" -f (Get-Date -Format 'yyyy-MM-dd'))
  Log "Inicio → $file"
  & $pgdump --dbname=$url --format=custom --compress=9 --no-owner --no-privileges `
    --schema=pm --schema=public --file=$file
  if ($LASTEXITCODE -ne 0) { throw "pg_dump terminó con código $LASTEXITCODE" }

  $size = [math]::Round((Get-Item $file).Length / 1MB, 2)
  if ($size -lt 0.01) { throw "El respaldo quedó vacío ($size MB)" }
  Log "OK ($size MB)"

  Get-ChildItem $Folder -Filter 'atlas-*.dump' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7 * $KeepWeeks) } |
    ForEach-Object { Remove-Item $_.FullName; Log "Borrado por antigüedad: $($_.Name)" }
  exit 0
}
catch {
  Log "ERROR: $($_.Exception.Message)"
  exit 1
}
