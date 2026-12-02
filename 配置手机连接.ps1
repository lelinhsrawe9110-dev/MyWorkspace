$ErrorActionPreference='Stop'
try {
 & (Join-Path $PSScriptRoot 'runtime/node.exe') (Join-Path $PSScriptRoot 'launch.mjs') --background
 $data=(Invoke-RestMethod 'http://127.0.0.1:17656/api/storage-settings').location
 $addresses=@(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred'})
 if(!$addresses.Count){throw '没有可用的本机 IPv4，请先连接网络并登录 Tailscale'}
 for($i=0;$i -lt $addresses.Count;$i++){Write-Host ("{0}: {1} ({2})" -f ($i+1),$addresses[$i].IPAddress,$addresses[$i].InterfaceAlias)}
 $index=0
 if(![int]::TryParse((Read-Host '输入网卡序号，建议选择 Tailscale'),[ref]$index) -or $index -lt 1 -or $index -gt $addresses.Count){throw '网卡序号无效'}
 & (Join-Path $PSScriptRoot 'setup-mobile.ps1') -Address $addresses[$index-1].IPAddress -DataDirectory $data
 & (Join-Path $PSScriptRoot 'setup-remote.ps1') -DataDirectory $data
 & (Join-Path $PSScriptRoot 'runtime/node.exe') (Join-Path $PSScriptRoot 'launch.mjs') --background
 Write-Host '手机主机地址：'
 Get-Content (Join-Path $data '.mobile-host/外网地址.txt')
 Write-Host '访问码保存在数据目录 .mobile-host/连接信息.txt，请勿发送给他人。'
} catch {Write-Host $_.Exception.Message -ForegroundColor Red}
Read-Host '按回车关闭'
