@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Оновлення — Аналіз переглядів

where git >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [!] Git не знайдено. Для оновлення без Git розпакуйте свіжий переносний архів і збережіть вашу папку data\ та файл .env.
  pause
  exit /b 1
)

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo [!] Node.js не знайдено. Встановіть Node.js 22.13+ (LTS) з https://nodejs.org/
  pause
  exit /b 1
)

echo [1/3] Завантаження оновлень із GitHub...
git pull origin main
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Не вдалося оновити репозиторій через git pull.
  pause
  exit /b 1
)

echo [2/3] Оновлення залежностей...
call npm install
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Не вдалося оновити залежності npm.
  pause
  exit /b 1
)

echo [3/3] Повторна збірка сервера та веб-інтерфейсу...
call npm run build
if %ERRORLEVEL% neq 0 (
  echo [ПОМИЛКА] Помилка під час збірки проєкту.
  pause
  exit /b 1
)

node -e "const fs=require('fs');const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/.build-version',(pkg.version||'0.0.0')+'\n','utf8');"

echo.
echo [OK] Програму успішно оновлено! Запускайте start.cmd.
echo.
pause
