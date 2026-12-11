---
name: feature-delivery
description: >-
  Use this skill whenever implementing a milestone or feature from docs/SPEC.md
  in Social Views Analyzer. Guides branch creation, implementation, unit testing,
  PR creation via gh CLI, merging to main, updating GEMINI.md, and model-handoff prompts.
---

# Feature Delivery Runbook (Social Views Analyzer)

Виконуй ці кроки для кожного етапу з `docs/SPEC.md`:

## 1. Підготовка гілки
1. Переконайся, що локальна гілка `main` актуальна:
   `git checkout main; git pull origin main`
2. Створи нову гілку згідно з етапом:
   `git checkout -b feat/<milestone-name>`

## 2. Реалізація та тестування
1. Прочитай відповідний розділ `docs/SPEC.md` і `GEMINI.md`.
2. Реалізуй код із суворим TypeScript (`strict: true`, без `any`).
3. Для фронтенд-задач (HTML/CSS/React/PWA) обов'язково активуй скіл `modern-web-guidance`.
4. Напиши юніт-тести в `Vitest` для всієї бізнес-логіки (парсери чисел, агрегація метрик, адаптери).
5. Запусти перевірки:
   - `npm test`
   - `npm run build`
   Обидві команди мають завершитися з кодом 0.

## 3. Коміт, Push і Pull Request
1. Перевір `git status` і `git diff` — переконайся, що не потрапили секрети (`.env`) або локальна БД (`data/`).
2. Зроби коміт у форматі Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
3. Відправ гілку на GitHub:
   `git push -u origin feat/<milestone-name>`
4. Створи Pull Request через GitHub CLI:
   `gh pr create --title "feat: <short title>" --body "<summary + test results>"`

## 4. Оновлення пам'яті та передача моделі
1. Після мерджу PR у `main` онови секцію **«Поточний статус проєкту»** у `GEMINI.md`.
2. Якщо реалізацію завершено і потрібен Code Review або планування наступного етапу — повідом користувача про оптимальний момент перемкнутися між **Carbon** і **Neon**.
