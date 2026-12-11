@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Підрахунок переглядів — Social Views Analyzer

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Node.js не знайдено. Встановіть Node.js v22.5+ з https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Встановлення залежностей проєкту...
  call npm install
  if %ERRORLEVEL% neq 0 (
    echo [ПОМИЛКА] Не вдалося встановити залежності.
    pause
    exit /b 1
  )
)

if not exist "dist\server\index.js" (
  goto :build
)
if not exist "web\dist\index.html" (
  goto :build
)
goto :run

:build
echo Збірка програми (сервер + веб-інтерфейс)...
call npm run build
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Помилка під час збірки проєкту.
  pause
  exit /b 1
)

:run
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a >nul 2>nul
)
echo Запуск локального сервера http://localhost:3000 ...
start "" cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:3000"
node dist/server/index.js
pause
