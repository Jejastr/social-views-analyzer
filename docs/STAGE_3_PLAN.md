# Детальний архітектурний план — Етап 3 (`feat/web-ui`)

Цей документ є технічним завданням для моделі **Carbon** на реалізацію Етапу 3 у гілці `feat/web-ui`.

> [!IMPORTANT]
> Перед написанням HTML/CSS/React-компонентів обов'язково активуй вбудований скіл **`modern-web-guidance`** (згідно з правилами скілу `feature-delivery`).

---

## 1. Мета етапу
Створити локальний REST API сервер на **Fastify** (`src/server/`), сучасний україномовний веб-інтерфейс на **React + TypeScript + Vite** (`web/`), підтримку **PWA** (встановлення як окремого вікна програми в Chrome/Edge) та скрипт запуску в 1 клік для Windows (`start.cmd`).

---

## 2. Структура файлів
```text
start.cmd                        # 1-клік запуск на Windows (автозбірка при потребі + старт сервера + відкриття браузера)
src/
  server/
    app.ts                       # buildServer(options) — Fastify-інстанс (зручно тестувати через app.inject())
    index.ts                     # Entry point: завантаження .env (process.loadEnvFile), запуск на PORT (3000)
web/
  index.html                     # Український <html lang="uk">, підключення manifest.webmanifest та icon.svg
  vite.config.ts                 # Vite + React + proxy /api -> http://localhost:3000 + outDir: dist
  tsconfig.json                  # Strict TypeScript для фронтенду
  public/
    manifest.webmanifest         # PWA manifest ("Аналіз переглядів", display: "standalone", lang: "uk")
    icon.svg                     # Векторна іконка додатку
    sw.js                        # Мінімальний Service Worker для PWA (НЕ кешує /api/*)
  src/
    main.tsx                     # Монтування React + реєстрація Service Worker
    api.ts                       # Типізований HTTP-клієнт до /api/*
    types.ts                     # Фронтенд-типи відповідей API
    utils/format.ts              # Форматування чисел (uk-UA), дат, бейджів приросту (+14 200)
    styles/global.css            # Сучасний адаптивний CSS (світла/темна тема через color-scheme + CSS variables)
    components/
      DashboardHeader.tsx        # Шапка, перемикач теми, кнопка "+ Додати акаунт"
      GlobalStatsBar.tsx         # Загальні KPI по всіх акаунтах (всього переглядів, відео, середнє, акаунти)
      AccountCard.tsx            # Картка акаунта: 4 метрики, приріст, кнопки Оновити / Вставка / Історія / Редагувати / Видалити
      AccountFormDialog.tsx      # Додавання / редагування акаунта (нативний <dialog>, автовизначення платформи з URL)
      FallbackPasteDialog.tsx    # Вставка тексту сторінки (Ctrl+A -> Ctrl+C -> Ctrl+V), чекбокс "Ігнорувати закріплені"
      HistoryDialog.tsx          # Історія замірів акаунта + перегляд списку відео обраного заміру
    App.tsx                      # Головний екран, керування станом, тости/повідомлення, швидкий перехід у Fallback
tests/
  server.test.ts                 # Інтеграційні тести всіх REST API ендпоінтів через Fastify app.inject()
```

---

## 3. Контракт REST API (`src/server/app.ts`)

| Метод | Маршрут | Призначення | Коди відповідей |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Перевірка стану сервера | `200 { status: 'ok', timestamp }` |
| `GET` | `/api/dashboard` | Загальна статистика + список усіх акаунтів з останнім заміром і `diff` | `200 DashboardSummary` |
| `GET` | `/api/accounts` | Список усіх акаунтів | `200 Account[]` |
| `POST` | `/api/accounts` | Створення акаунта `{ name, url, platform? }` | `201 Account`, `400` при невалідних даних |
| `PATCH` | `/api/accounts/:id` | Редагування `{ name?, url?, platform? }` | `200 Account`, `404` якщо не знайдено |
| `DELETE` | `/api/accounts/:id` | Видалення акаунта (каскадно із замірами) | `204`, `404` якщо не знайдено |
| `POST` | `/api/accounts/:id/scan/auto` | Автозбір переглядів через адаптер платформи | `200 { snapshot, provider, warnings }`, `422 { error: { code, platform, userMessageUk, fallbackRecommended } }` |
| `POST` | `/api/accounts/:id/scan/fallback` | Парсинг вставленого тексту `{ rawText, excludePinned? }` | `200 { snapshot, ignoredHeaderStats }`, `422` якщо 0 відео |
| `GET` | `/api/accounts/:id/snapshots` | Історія замірів акаунта | `200 SnapshotRecord[]`, `404` |
| `GET` | `/api/snapshots/:id/videos` | Список відео в конкретному замірі | `200 StoredVideoRecord[]`, `404` |

- **Статика у production:** якщо існує `web/dist/`, Fastify роздає її через `@fastify/static` зі SPA fallback на `index.html` для не-API маршрутів.
- **Завантаження `.env`:** у `src/server/index.ts` використовувати вбудований `process.loadEnvFile('.env')` у `try/catch` (ігноруючи `ENOENT`), без зайвих залежностей.

---

## 4. Вимоги до UI та UX (`web/`)
1. **Мова інтерфейсу:** 100% українська, зрозумілі підписи, форматування чисел через `Intl.NumberFormat('uk-UA')`.
2. **Безшовний Fallback-сценарій:** якщо натиснути «Оновити» на картці (наприклад, Instagram чи TikTok без токена або з rate-limit) і сервер поверне `fallbackRecommended: true`, на картці з'являється зрозуміле повідомлення українською з кнопкою **«Відкрити швидку вставку (Ctrl+V)»**, яка одразу відкриває `FallbackPasteDialog` для цього акаунта.
3. **Нативні сучасні веб-API:** використовувати `<dialog>` (`showModal()` / `close()`) для модальних вікон, семантичний HTML, доступні `aria-label` та коректний фокус, світлу/темну тему.
4. **PWA:** коректний `manifest.webmanifest`, `icon.svg`, мінімальний `sw.js` (щоб Chrome/Edge показували кнопку «Встановити як додаток»).

---

## 5. Скрипти в `package.json` та `start.cmd`
- `npm run dev:server` — запуск сервера в dev-режимі (`node --experimental-strip-types` або `tsx` / `tsc --watch`).
- `npm run dev:web` — запуск Vite dev-сервера (`vite --config web/vite.config.ts`).
- `npm run build` — збірка бекенду (`tsc -p tsconfig.build.json`) + перевірка типів + збірка фронтенду (`vite build --config web/vite.config.ts`).
- `npm start` — запуск зібраного сервера (`node dist/server/index.js`).
- `npm test` — запуск усіх тестів у `tests/**/*.test.ts` (включаючи новий `tests/server.test.ts`).
- `start.cmd` — Windows-скрипт: перевіряє `node_modules` / `dist` / `web/dist`, за потреби збирає проєкт, відкриває `http://localhost:3000` у браузері і запускає `node dist/server/index.js`.

---

## 6. Критерії готовності (Definition of Done)
- Усі REST API ендпоінти покриті тестами у `tests/server.test.ts` через `app.inject()` (офлайн, на `:memory:` SQLite).
- `npm test` та `npm run build` (бекенд + фронтенд) завершуються з кодом `0`.
- Сервер реально запускається і віддає зібраний UI + `/api/health` та `/api/dashboard`.
- Зроблено коміт у гілці `feat/web-ui` і підготовлено PR.
