@echo off
setlocal
chcp 65001 >nul
if exist "%~dp0node.exe" (set "NODE=%~dp0node.exe") else (set "NODE=node")
"%NODE%" "%~dp0apps\cli\index.cjs" %*
exit /b %errorlevel%
