param([string]$DataDirectory = (Join-Path $PSScriptRoot 'data'))
$ErrorActionPreference = 'Stop'
$dir = Join-Path $DataDirectory '.mobile-host'
if (-not (Test-Path -LiteralPath (Join-Path $dir 'host.json'))) {
    throw '请先完成手机访问设置（setup-mobile.ps1）'
}
$tailscale = (Get-Command tailscale.exe -ErrorAction SilentlyContinue).Source
if (-not $tailscale) { $tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path -LiteralPath $tailscale)) {
    $service = Get-CimInstance Win32_Service -Filter "Name='Tailscale'"
    if ($service.PathName -match '^"([^"]+)"|^(.+?\.exe)(?:\s|$)') {
        $daemon = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
        $tailscale = Join-Path (Split-Path -Parent $daemon) 'tailscale.exe'
    }
}
if (-not (Test-Path -LiteralPath $tailscale)) { throw '请先在主电脑安装并登录 Tailscale' }
$statusJson = & $tailscale status --json
if ($LASTEXITCODE) { throw '无法读取 Tailscale 状态' }
$status = $statusJson | ConvertFrom-Json
$dns = ([string]$status.Self.DNSName).TrimEnd('.')
if ($status.BackendState -ne 'Running' -or $dns -notmatch '^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$') {
    throw '请在主电脑登录并连接 Tailscale，确认设备已取得 MagicDNS 名称'
}
$origin = "https://$dns"
$target = 'http://127.0.0.1:17659'
$serveJson = & $tailscale serve status --json
if ($LASTEXITCODE) { throw '无法检查现有 Tailscale Serve 设置' }
$serve = $serveJson | ConvertFrom-Json
$endpoint = "${dns}:443"
if ($serve.TCP -and $serve.TCP.'443'.TCPForward) {
    throw '此 Tailscale 主机的 443 端口已有 TCP 转发'
}
if ($serve.Web -and $serve.Web.PSObject.Properties[$endpoint]) {
    $currentRoot = $serve.Web.PSObject.Properties[$endpoint].Value.Handlers.'/'
    if ($currentRoot -and $currentRoot.Proxy -ne $target) {
        throw '此 Tailscale 主机的 HTTPS 根地址已有其他服务'
    }
}
if ($serve.AllowFunnel -and $serve.AllowFunnel.PSObject.Properties[$endpoint].Value) {
    throw '此 HTTPS 端口正在用 Funnel 向公网公开，请先确认并关闭 Funnel'
}
& $tailscale serve --bg --https=443 $target
if ($LASTEXITCODE) { throw 'Tailscale Serve 配置失败。请检查 HTTPS 是否已启用，以及终端是否有权限' }
$configuration = @{origin=$origin} | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $dir 'remote.json'),$configuration)
[IO.File]::WriteAllText((Join-Path $dir '外网地址.txt'),$origin)
Write-Output '请从桌面启动 My Workspace'
Write-Output "安卓 APP 填写 $origin"
