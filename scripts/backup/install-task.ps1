<#
  Registra el respaldo semanal en el Programador de tareas de Windows.
  Ejecutar UNA vez, en PowerShell normal (no hace falta administrador):
    powershell -ExecutionPolicy Bypass -File .\install-task.ps1
  Para cambiar el día u hora, edita -DaysOfWeek / -At y vuelve a ejecutarlo.
#>
$script = Join-Path $PSScriptRoot 'atlas-backup.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 8pm
# StartWhenAvailable: si el equipo estaba apagado el domingo, corre al encenderlo.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName 'ATLAS respaldo semanal' -Action $action -Trigger $trigger -Settings $settings `
  -Description 'pg_dump de ATLAS (Supabase) a OneDrive\Respaldos\ATLAS' -Force | Out-Null
Write-Host 'Listo: tarea «ATLAS respaldo semanal» (domingos 8:00 p. m.).'
Write-Host 'Pruébala ahora con: Start-ScheduledTask -TaskName "ATLAS respaldo semanal"'
