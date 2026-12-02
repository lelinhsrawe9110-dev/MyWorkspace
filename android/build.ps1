param(
    [Parameter(Mandatory)][string]$JavaHome,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][string]$AndroidJar,
    [Parameter(Mandatory)][string]$Keystore,
    [Parameter(Mandatory)][string]$Output
)
$ErrorActionPreference = 'Stop'
if (-not $env:MW_APK_KEY_PASS) { throw '请设置 MW_APK_KEY_PASS' }
$env:JAVA_HOME = (Resolve-Path -LiteralPath $JavaHome).Path
$buildToolsPath = (Resolve-Path -LiteralPath $BuildTools).Path
$AndroidJar = (Resolve-Path -LiteralPath $AndroidJar).Path
$Keystore = (Resolve-Path -LiteralPath $Keystore).Path
$dist = [IO.Path]::GetFullPath($Output)
$work = Join-Path ([IO.Path]::GetTempPath()) ('mw-apk-' + [guid]::NewGuid().ToString('N'))
$classes = Join-Path $work 'classes'
$res = Join-Path $work 'res'
$drawable = Join-Path $res 'drawable-nodpi'
$compiledRes = Join-Path $work 'resources.zip'
$compiledClasses = Join-Path $work 'classes.jar'
$unsigned = Join-Path $work 'unsigned.apk'
$aligned = Join-Path $work 'aligned.apk'
function Run-Native([string]$Executable,[string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE) { throw "$Executable 退出码 $LASTEXITCODE" }
}
try {
    New-Item -ItemType Directory -Path $drawable,$classes -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../assets/workspace-512.png') -Destination (Join-Path $drawable 'workspace.png')
    $aapt = Join-Path $buildToolsPath 'aapt2.exe'
    Run-Native $aapt @('compile','--dir',$res,'-o',$compiledRes)
    Run-Native $aapt @('link','-I',$AndroidJar,'--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),'-o',$unsigned,$compiledRes)
    Run-Native (Join-Path $env:JAVA_HOME 'bin/javac.exe') @('-encoding','UTF-8','--release','8','-classpath',$AndroidJar,'-d',$classes,(Join-Path $PSScriptRoot 'MainActivity.java'))
    Run-Native (Join-Path $env:JAVA_HOME 'bin/jar.exe') @('cf',$compiledClasses,'-C',$classes,'.')
    Run-Native (Join-Path $buildToolsPath 'd8.bat') @('--lib',$AndroidJar,'--min-api','29','--output',$work,$compiledClasses)
    Run-Native (Join-Path $env:JAVA_HOME 'bin/jar.exe') @('uf',$unsigned,'-C',$work,'classes.dex')
    Run-Native (Join-Path $buildToolsPath 'zipalign.exe') @('-f','4',$unsigned,$aligned)
    Run-Native (Join-Path $buildToolsPath 'apksigner.bat') @('sign','--ks',$Keystore,'--ks-key-alias','my-workspace','--ks-pass','env:MW_APK_KEY_PASS','--out',$dist,$aligned)
    Run-Native (Join-Path $buildToolsPath 'apksigner.bat') @('verify','--verbose','--print-certs',$dist)
} finally {
    if ([IO.Directory]::Exists($work)) { [IO.Directory]::Delete($work,$true) }
}
