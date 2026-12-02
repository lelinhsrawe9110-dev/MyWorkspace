@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText((Join-Path (Get-Location).Path 'setup-remote.ps1'))))"
pause
