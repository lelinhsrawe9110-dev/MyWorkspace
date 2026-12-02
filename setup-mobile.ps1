param(
    [Parameter(Mandatory)][System.Net.IPAddress]$Address,
    [ValidateRange(1024,65535)][int]$Port = 17657,
    [string]$DataDirectory = (Join-Path $PSScriptRoot 'data')
)
$ErrorActionPreference = 'Stop'
if ($Address.AddressFamily -ne 'InterNetwork' -or [Net.IPAddress]::IsLoopback($Address) -or
    -not (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $Address.IPAddressToString -ErrorAction SilentlyContinue)) {
    throw '请输入这台电脑当前使用的局域网 IPv4 地址'
}
$dir = Join-Path (Resolve-Path -LiteralPath $DataDirectory).Path '.mobile-host'
$configuration = Join-Path $dir 'host.json'
if (Test-Path -LiteralPath $configuration) { throw "手机访问已配置。配置文件位于 $dir" }
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $dir /inheritance:r /grant:r "*${sid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw '无法保护手机访问配置目录' }

$rootKey = [Security.Cryptography.RSA]::Create(); $rootKey.KeySize = 3072
$serverKey = [Security.Cryptography.RSA]::Create(); $serverKey.KeySize = 2048
$now = [DateTimeOffset]::UtcNow
$sha = [Security.Cryptography.HashAlgorithmName]::SHA256
$padding = [Security.Cryptography.RSASignaturePadding]::Pkcs1
$rootRequest = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=My Workspace Mobile CA',$rootKey,$sha,$padding)
$rootRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$true,0,$true))
$rootRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('KeyCertSign,CrlSign',$true))
$rootRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($rootRequest.PublicKey,$false))
$ca = $rootRequest.CreateSelfSigned($now.AddDays(-1),$now.AddYears(3))
$request = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=My Workspace',$serverKey,$sha,$padding)
$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('DigitalSignature,KeyEncipherment',$true))
$usage = [Security.Cryptography.OidCollection]::new()
[void]$usage.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage,$false))
$san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$san.AddIpAddress($Address)
$request.CertificateExtensions.Add($san.Build())
function New-RandomBytes([int]$count) { $bytes=New-Object byte[] $count; $rng=[Security.Cryptography.RandomNumberGenerator]::Create(); try {$rng.GetBytes($bytes)} finally {$rng.Dispose()}; return ,$bytes }
$serial = New-RandomBytes 16
$leaf = $request.Create($ca,$now.AddDays(-1),$now.AddYears(2),[byte[]]$serial)
$serverCertificate = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($leaf,$serverKey)

$access = ([BitConverter]::ToString((New-RandomBytes 12))).Replace('-','').ToLowerInvariant()
$certificatePass = [Convert]::ToBase64String((New-RandomBytes 24))
$salt = (New-RandomBytes 32)
$hash = (($access + ':' + [Convert]::ToBase64String($salt)) | & (Join-Path $PSScriptRoot 'runtime/node.exe') -e "const [access,salt]=require('fs').readFileSync(0,'utf8').trim().split(':');console.log(require('crypto').scryptSync(access,Buffer.from(salt,'base64'),32).toString('base64'))")
if ($LASTEXITCODE -ne 0) { throw '无法生成访问码凭据' }
$addressText = $Address.IPAddressToString
$url = "https://${addressText}:$Port/"
[IO.File]::WriteAllBytes((Join-Path $dir 'MW-Mobile-CA.cer'),$ca.Export('Cert'))
[IO.File]::WriteAllBytes((Join-Path $dir 'server.pfx'),$serverCertificate.Export('Pfx',$certificatePass))
@("访问地址 $url","访问码 $access") | Set-Content -LiteralPath (Join-Path $dir '连接信息.txt') -Encoding utf8
@{address=$addressText;port=$Port;salt=[Convert]::ToBase64String($salt);hash=$hash;certificatePass=$certificatePass} |
    ConvertTo-Json | Set-Content -LiteralPath $configuration -Encoding utf8
$serverCertificate.Dispose()
$leaf.Dispose()
$ca.Dispose()
$serverKey.Dispose()
$rootKey.Dispose()
Write-Output "已配置手机访问 $url"
