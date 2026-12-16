@echo off
setlocal
node "%~dp0apps\cli\index.cjs" %*
exit /b %errorlevel%
