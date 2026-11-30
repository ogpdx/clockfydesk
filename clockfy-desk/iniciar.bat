@echo off
REM Sobe o servidor do Clockfy Desk minimizado e abre o app em janela própria
cd /d "%~dp0"
start "Clockfy Desk - servidor" /min node serve.js
timeout /t 1 /nobreak >nul
start "" msedge --app=http://localhost:5173
