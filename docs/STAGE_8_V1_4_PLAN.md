# План Етапу 8 (`v1.4.0`): Майстер об’єднання проєктів, 1-клік закладка для Instagram/Facebook Reels та налаштування Meta API (`feat/v1-4-projects-wizard-reels-bookmarklet`)

> **Призначення документа:** детальна специфікація для реалізації на моделі **Carbon** поверх стабільної бази **Obsidian Arc** (`v1.3.0`).
> **Обов’язкові правила:** `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md`, `.agents/rules/ux-copywriting.md`, скіли `feature-delivery` і `modern-web-guidance`.
> **Гілка розробки:** `feat/v1-4-projects-wizard-reels-bookmarklet` (від `main`).

---

## 1. Видима кнопка та вікно «Об’єднати в проєкт» (`MergeProjectModal.tsx`)

### Проблема, яку вирішуємо
У `v1.3.0` прив’язка сторінок до спільного проєкту схована всередині меню `⋯` кожної окремої картки, тому користувачу неочевидно, як швидко зв’язати 4 акаунти (YouTube + TikTok + Instagram + Facebook) в один спільний проєкт.

### Рішення (Obsidian Arc, без візуального шуму)
1. **Точка входу на головному екрані:**
   - Коли в поточній вибірці (або в усьому додатку) є `>= 2` сторінок, показати спокійну кнопку **`Об’єднати в проєкт`** (іконка `Layers`) у рядку підказки / `ScopeFilterBar` над списком сторінок.
2. **Модальне вікно `web/src/components/MergeProjectModal.tsx`:**
   - Поле **«Назва спільного проєкту»** (з `<datalist>` існуючих проєктів + швидкі чіпси існуючих проєктів, якщо вони вже є).
   - Список усіх акаунтів із кольоровим міні-бейджем платформи (`YT`, `TT`, `IG`, `FB`), назвою акаунта, папкою ГЕО та **чекбоксом (`Checkbox`)** для вибору.
   - Якщо введена назва збігається з уже існуючим проєктом — автоматично відмічати сторінки цього проєкту.
   - При збереженні: оновити `projectName` для всіх відмічених сторінок (через `updateAccount(id, { projectName })`), а якщо сторінка раніше належала до цього ж проєкту і користувач зняв з неї галочку — зняти `projectName: null`.
   - Показати чітке підтвердження: *«Об’єднано N сторінок у проєкт «…»»*.

---

## 2. 1-клік закладка для Instagram Reels та Facebook Reels (CSP-proof Bookmarklet + Import API)

### Чому `Ctrl+A` не спрацьовує на Reels і чому не можна робити `fetch('http://localhost:3000')` зі сторінок Meta
1. В Instagram і Facebook лічильники переглядів на плитках Reels часто захищені через `user-select: none` або лежать у `aria-label` / сусідніх `<span>` біля іконки `Play`, тому `Ctrl+A` їх пропускає.
2. Заголовки `Content-Security-Policy (connect-src)` на `instagram.com` і `facebook.com` блокують прямий `fetch()` до `http://localhost:3000`.

### Надійне рішення (100% обходить проблему `user-select: none` і не блокується CSP)
1. **Генератор букмарклета (`web/src/utils/bookmarklet.ts`) + юніт-тести (`tests/v14Utils.test.ts`):**
   - Генерує компактний, самодостатній `javascript:(...)()` скрипт (100% локальний, без зовнішніх скриптів і без збору паролів/токенів!), який на відкритій сторінці `instagram.com` або `facebook.com`:
     - Знаходить усі плитки/посилання Reels у DOM (`a[href*="/reel/"], a[href*="/reels/"]`, а також видимі контейнери Reels).
     - Для кожної унікальної URL-адреси Reels витягує реальну кількість переглядів із `aria-label`, `innerText` усіх вкладених елементів (включно з `user-select: none`!) та підписів біля іконки відтворення, використовуючи парсер UA/EN скорочень (`12,5 тис.`, `1.2M`, `12.5K`, `1 234`).
     - Формує JSON-пакет: `{ v: 1, platform: 'instagram' | 'facebook', profileUrl: location.href, videos: [{ url, title, views }] }`.
     - Кодує його в UTF-8 Base64URL і відкриває `window.open('http://localhost:3000/#sva-import=' + encoded, '_blank')` (навігація не блокується `connect-src` CSP!).
     - Якщо браузер заблокував спливаюче вікно — копіює рядок `SVA_IMPORT_V1:<json>` у буфер обміну та показує зрозуміле повідомлення, що дані скопійовано для вставки у вікно програми.
   - Чиста функція `decodeBookmarkletImportPayload(rawHashOrText: string)` для безпечного декодування й валідації імпортованих відео (0 вигаданих цифр: лише реальні `views >= 0`, дедуплікація за URL).
2. **Backend-ендпоінт імпорту (`src/server/app.ts`):**
   - Додати **`POST /api/accounts/:id/scan/imported`**:
     - Приймає `{ videos: Array<{ title?: string; url?: string; views: number }> }`.
     - Валідує, що масив непорожній, кожне `views` є невід’ємним цілим числом.
     - Зберігає знімок у SQLite (`repository.createSnapshot({ accountId, source: 'fallback', videos })`) і повертає `{ snapshot }`.
   - Також оновити **`POST /api/accounts/:id/scan/fallback`**: якщо `rawText` починається з `SVA_IMPORT_V1:`, розпарсити точний JSON-масив відео замість текстового fallback-парсера.
3. **Автоматичний прийом `#sva-import=...` в `App.tsx` + вікно `ReelsBookmarkletModal.tsx`:**
   - При відкритті `http://localhost:3000/#sva-import=...`:
     - `App.tsx` декодує payload, одразу очищає hash через `window.history.replaceState(null, '', window.location.pathname)`, знаходить відповідний акаунт за збігом URL/handle (або відкриває короткий діалог вибору акаунта / створення нового), зберігає знімок через `POST /api/accounts/:id/scan/imported` та показує повідомлення: *«Отримано N відео з Instagram/Facebook — усього X переглядів!»*.
   - Модальне вікно **`web/src/components/ReelsBookmarkletModal.tsx`**:
     - Доступне з банера/помилки на картках Instagram і Facebook (кнопка **`Як порахувати Reels в 1 клік`**) та з компактного пункту в сайдбарі.
     - Містить кнопку-посилання **`Порахувати Reels`** для перетягування на панель закладок Chrome/Edge (встановлювати `href` через `ref.current.setAttribute('href', code)` у `useEffect`, без React-попереджень), кнопку **`Копіювати код закладки`** (за правилами `copy-button` із `modern-web-guidance`) та 3 короткі кроки простою українською мовою.

---

## 3. Вікно «Налаштування Meta API» (`MetaSettingsModal.tsx`) — опційно для повного автопідрахунку IG/FB

1. **Backend (`src/server/app.ts` + `src/server/envSettings.ts`):**
   - `GET /api/settings/meta`: повертає `{ hasToken: boolean, instagramBusinessAccountId: string }` — **ніколи не віддає сирий токен на фронтенд**!
   - `POST /api/settings/meta`: приймає `{ metaAccessToken?: string; instagramBusinessAccountId?: string }`, оновлює локальний `.env` (зберігаючи інші рядки, не чіпаючи `.gitignore`), оновлює `process.env` та динамічно оновлює конфігурацію адаптерів у пам’яті (щоб працювало миттєво без перезапуску сервера!).
   - Важливо: у `createDefaultAdapterRegistry()` або `InstagramAdapter`/`FacebookAdapter` читати актуальний токен через getter `() => process.env.META_ACCESS_TOKEN ?? ''`, щоб оновлення з UI працювало одразу!
2. **Frontend (`web/src/components/MetaSettingsModal.tsx`):**
   - Компактна іконка/кнопка **`Налаштування`** у нижній частині Arc-сайдбару (нуль шуму на головному екрані!).
   - Показує статус підключення Meta API (підключено / не підключено), поля для `Meta Access Token` (`PasswordInput`) та `Instagram Business Account ID`, кнопку збереження та коротку підказку, що для швидкого старту без токенів достатньо закладки Reels.

---

## 4. Критерії приймання (Definition of Done)

1. `npm test` — усі існуючі (`59`) + нові юніт-тести (`tests/v14Utils.test.ts`, тести `POST /api/accounts/:id/scan/imported` та `GET/POST /api/settings/meta` у `tests/server.test.ts`) проходять з кодом `0`.
2. `npm run build` — чиста збірка сервера та фронтенду (`strict: true`, нуль `any`).
3. Повна відповідність `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md` та `.agents/rules/ux-copywriting.md`.
4. PR створено через `gh pr create`, змерджено в `main`, оновлено `GEMINI.md`, тег `v1.4.0`, сервер перезапущено на порту `3000`.
