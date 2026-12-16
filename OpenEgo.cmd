@echo off
setlocal
cd /d "%~dp0"
node "%~dp0tools\launch.cjs" %*
if errorlevel 1 pause
