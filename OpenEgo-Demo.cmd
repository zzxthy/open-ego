@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0node.exe" (set "NODE=%~dp0node.exe") else (set "NODE=node")
"%NODE%" "%~dp0tools\launch.cjs" --demo
if errorlevel 1 pause
