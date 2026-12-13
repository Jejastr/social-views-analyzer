@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Аналіз переглядів — Social Views Analyzer

where node >nul 2>nul
if %ERRORLEVEL% equ 0 goto :launch

echo.
echo [!] Node.js не знайдено на цьому комп'ютері.
echo     Для роботи програми потрібен Node.js v22.5 або новіший (LTS).
echo.

where winget >nul 2>nul
if %ERRORLEVEL% neq 0 goto :manual_node

choice /C YN /N /M "Встановити Node.js (LTS) автоматично через winget? [Y - так / N - ні]: "
if errorlevel 2 goto :manual_node

echo.
echo Завантаження та встановлення OpenJS.NodeJS.LTS через winget...
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
if %ERRORLEVEL% neq 0 (
  echo.
  echo [ПОМИЛКА] Автоматичне встановлення не вдалося.
  goto :manual_node
)

echo.
echo [OK] Node.js встановлено!
echo      Закрийте це вікно і запустіть start.cmd ще раз, щоб підхопився оновлений PATH.
pause
exit /b 0

:manual_node
echo.
echo Встановіть Node.js (LTS) вручну з https://nodejs.org/ і після встановлення запустіть start.cmd знову.
start "" "https://nodejs.org/"
pause
exit /b 1

:launch
node "%~dp0scripts\launch.mjs" %*
if %ERRORLEVEL% neq 0 (
  echo.
  pause
  exit /b %ERRORLEVEL%
)
