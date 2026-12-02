# My Workspace - register logon autostart + keep-running guard (no admin required)
# Idempotent: re-running replaces the existing task.
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$scriptPath = Join-Path $root 'keep-running.ps1'
if (-not (Test-Path -LiteralPath $scriptPath)) { throw 'keep-running.ps1 not found' }
$taskName = 'MyWorkspaceKeepRunning'

if ($Remove) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output '[OK] Task removed: ' + $taskName
    return
}

# Remove old task if present
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $scriptPath) `
    -WorkingDirectory $root

# Fire at logon of the current user (no admin rights needed), then retry every 15 minutes.
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$triggerInterval = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskName -Action $action `
    -Trigger $triggerLogon, $triggerInterval -Settings $settings | Out-Null

Start-ScheduledTask -TaskName $taskName

Write-Output ('[OK] Task registered and started: {0}' -f $taskName)
Write-Output ('     Logon trigger (user: {0}) + 15-minute retry loop' -f $env:USERNAME)
Write-Output ('     Runs: powershell -WindowStyle Hidden -File "{0}"' -f $scriptPath)

# --- Diagnostics -------------------------------------------------------
Write-Output ''
Write-Output '--- Tailscale check ---'
$ts = Get-Command tailscale.exe -ErrorAction SilentlyContinue
if (-not $ts) { $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path -LiteralPath $ts)) {
    $service = Get-CimInstance Win32_Service -Filter "Name='Tailscale'"
    if ($service.PathName -match '^"([^"]+)"|^(.+?\.exe)(?:\s|$)') {
        $daemon = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
        $ts = Join-Path (Split-Path -Parent $daemon) 'tailscale.exe'
    }
}
if (Test-Path -LiteralPath $ts) {
    $statusJson = & $ts status --json | ConvertFrom-Json
    Write-Output ('  BackendState : {0}' -f $statusJson.BackendState)
    Write-Output ('  Self DNS     : {0}' -f ([string]$statusJson.Self.DNSName).TrimEnd('.'))
    if ($statusJson.Self.KeyExpiry) {
        $left = ([datetime]$statusJson.Self.KeyExpiry) - (Get-Date)
        Write-Output ('  Key expiry   : {0}  ({1:N0} days left)' -f $statusJson.Self.KeyExpiry, $left.TotalDays)
        if ($left.TotalDays -lt 30) {
            Write-Output '  [WARN] Key expiring soon. Disable expiry: https://login.tailscale.com/admin/machines -> this machine -> Disable key expiry'
        }
    }
    $service = Get-CimInstance Win32_Service -Filter "Name='Tailscale'"
    Write-Output ('  Service start mode: {0}' -f $service.StartMode)
    $serveJson = & $ts serve status --json | ConvertFrom-Json
    if ($serveJson.Web) {
        Write-Output '  Serve config : present (HTTPS -> 127.0.0.1:17659)'
    } else {
        Write-Output '  [WARN] No tailscale serve config. Re-run: setup-remote.ps1'
    }
} else {
    Write-Output '  [WARN] tailscale.exe not found'
}

Write-Output ''
Write-Output '--- Wake-on-LAN check (optional, for remote power-on) ---'
try {
    Get-NetAdapterPowerManagement | ForEach-Object {
        Write-Output ('  {0,-20} WakeOnMagicPacket = {1}' -f $_.Name, $_.WakeOnMagicPacket)
    }
} catch {
    Write-Output '  (could not read adapter power settings)'
}
