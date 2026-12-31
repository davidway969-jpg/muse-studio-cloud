@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=3890
start "" cmd /c "timeout /t 1 /nobreak >nul && start http://127.0.0.1:3890"
node server.mjs
pause
