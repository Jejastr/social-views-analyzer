#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "[ПОМИЛКА] Node.js не знайдено."
  echo "Встановіть Node.js 22.13+ (LTS) з https://nodejs.org/ або через пакетний менеджер вашої ОС."
  echo ""
  exit 1
fi

exec node ./scripts/launch.mjs "$@"
