@echo off
setlocal
cd /d "%~dp0"
node "%~dp0tools\launch.cjs" --demo
if errorlevel 1 pause
