@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "AIMATCH_MODE=demo"
set "RUNTIME=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%RUNTIME%" set "RUNTIME=node.exe"
"%RUNTIME%" server.js --open
if errorlevel 1 pause
