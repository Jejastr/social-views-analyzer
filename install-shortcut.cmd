@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Ярлик на Робочий стіл — Аналіз переглядів

set "SVA_ROOT=%~dp0"
if "%SVA_ROOT:~-1%"=="\" set "SVA_ROOT=%SVA_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$root = $env:SVA_ROOT; $desktop = [Environment]::GetFolderPath('Desktop'); $shortcutPath = Join-Path $desktop 'Аналіз переглядів.lnk'; $shell = New-Object -ComObject WScript.Shell; $s = $shell.CreateShortcut($shortcutPath); $s.TargetPath = Join-Path $root 'start.cmd'; $s.WorkingDirectory = $root; $s.Description = 'Підрахунок переглядів TikTok, YouTube Shorts, Instagram та Facebook Reels'; $s.IconLocation = \"$env:SystemRoot\\System32\\shell32.dll,21\"; $s.Save(); Write-Host ('[OK] Ярлик створено: ' + $shortcutPath)"

if %ERRORLEVEL% neq 0 (
  echo.
  echo [ПОМИЛКА] Не вдалося створити ярлик на Робочому столі.
)

echo.
pause
