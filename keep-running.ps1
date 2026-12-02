param([switch]$OpenBrowser)
$ErrorActionPreference = 'Stop'
$mutex = $null
$acquired = $false
if (-not $OpenBrowser) {
    $mutex = New-Object Threading.Mutex($false,'Local\MyWorkspaceKeepRunning')
    try { $acquired = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
    if (-not $acquired) { $mutex.Dispose(); exit }
}
try {
    do {
        try {
            $runtime = Join-Path $PSScriptRoot 'runtime\node.exe'
            if (-not (Test-Path -LiteralPath $runtime)) {
                $runtime = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
            }
            if (-not $runtime) {
                $runtime = Get-ChildItem -Path 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.*\dependencies\node\bin\node.exe' -ErrorAction SilentlyContinue |
                    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
            }
            if (-not $runtime) { throw '找不到 Node.js 运行环境' }
            $codex = (Get-Command codex.exe -ErrorAction SilentlyContinue).Source
            if (-not $codex) {
                $package = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
                if ($package) {
                    $candidate = Join-Path $package.InstallLocation 'app\resources\codex.exe'
                    if (Test-Path -LiteralPath $candidate) { $codex = $candidate }
                }
            }
            if ($codex) { $env:RESOURCE_DESK_CODEX = $codex }
            $arguments = @((Join-Path $PSScriptRoot 'launch.mjs'))
            if (-not $OpenBrowser) { $arguments += '--background' }
            $output = Join-Path $PSScriptRoot 'launcher-output.log'
            $errors = Join-Path $PSScriptRoot 'launcher-error.log'
            $launchArguments = '"' + $arguments[0] + '"'
            if (-not $OpenBrowser) { $launchArguments += ' --background' }
            $process = Start-Process -FilePath $runtime -ArgumentList $launchArguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardOutput $output -RedirectStandardError $errors -PassThru -Wait
            if ($process.ExitCode -ne 0) { throw "工作台启动失败，请查看 $errors" }
        } catch {
            if ($OpenBrowser) {
                Add-Type -AssemblyName System.Windows.Forms
                [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'My Workspace')
                exit 1
            }
        }
        if (-not $OpenBrowser) { Start-Sleep -Seconds 30 }
    } while (-not $OpenBrowser)
} finally {
    if ($acquired) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
