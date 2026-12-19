@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "RUNTIME=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%RUNTIME%" set "RUNTIME=node.exe"
"%RUNTIME%" check-release.js
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
