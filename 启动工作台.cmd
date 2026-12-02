@echo off
cd /d "%~dp0"
set "MW_NODE=node"
if exist "%~dp0runtime\node.exe" set "MW_NODE=%~dp0runtime\node.exe"
if not "%~1"=="" set "MW_NODE=%~1"
"%MW_NODE%" launch.mjs
if errorlevel 1 pause

