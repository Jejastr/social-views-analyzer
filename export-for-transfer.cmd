@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Перенесення проєкту на інший ПК — Аналіз переглядів

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Node.js не знайдено.
  pause
  exit /b 1
)

echo.
echo Збираємо легкий переносний ZIP-архів у папку exports\
echo (весь код, запускові файли, ваша база даних із відео/папками/історією/AI-розборами,
echo  без важкої папки node_modules).
echo.

set "INCLUDE_ENV_FLAG="
if exist ".env" (
  choice /C YN /N /M "Включити ваші API-ключі (.env) в архів? [Y - так / N - ні, безпечніше]: "
  if errorlevel 2 (
    set "INCLUDE_ENV_FLAG="
  ) else (
    set "INCLUDE_ENV_FLAG=--include-env"
  )
)

node "%~dp0scripts\export-portable.mjs" %INCLUDE_ENV_FLAG%
if %ERRORLEVEL% neq 0 (
  echo.
  echo [ПОМИЛКА] Не вдалося створити переносний архів.
  pause
  exit /b 1
)

start "" explorer "%~dp0exports"
pause
