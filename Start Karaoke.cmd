@echo off
title Karaoke
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is missing. Install it from https://nodejs.org and try again. & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start chrome http://localhost:5050/host"
call npm start
pause
