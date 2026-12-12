# План Етапу 9 (`v1.5.0`): Стабільність підрахунку (YouTube + TikTok), видалення знімків, фільтр відео за датою та чисті налаштування (`feat/v1-5-stability-and-date-filter`)

> **Призначення документа:** детальна, перевірена аудитом специфікація для реалізації на моделі **Carbon** поверх **Obsidian Arc** (`v1.4.0`).
> **Обов’язкові правила:** `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md`, `.agents/rules/ux-copywriting.md`, скіли `feature-delivery` і `modern-web-guidance`.
> **Гілка розробки:** `feat/v1-5-stability-and-date-filter` (від `main`).

---

## 1. Залізна стабільність підрахунку (YouTube + TikTok — нуль «обрізаних» сканів)

### 1.1. `src/adapters/youtubeAdapter.ts`
1. **М’якша конкурентність + Retry з backoff:**
   - Знизити `INNERTUBE_CONCURRENCY` з `12` до `4`.
   - Додати до **3 спроб** на кожен запит `youtubei/v1/player` із паузами (`retryDelayMs = 450` за замовчуванням, ін’єктований через опцію конструктора `retryDelayMs?: number` для миттєвих юніт-тестів `retryDelayMs: 0`) при HTTP `429`/`5xx`, мережевій помилці або відсутньому `videoDetails.viewCount`.
2. **Completeness Guard (захист від неповного сканування):**
   - Якщо `entries.length >= 5`, а успішно розв’язано менше ніж `Math.ceil(entries.length * 0.9)` відео (втрачено понад `10%` через rate-limit):
     - **НЕ повертати частковий результат** і не переписувати точні дані в SQLite!
     - Викидати `PlatformAdapterError('RATE_LIMITED', ...)` із текстом:
       `YouTube тимчасово обмежив часті запити (вдалося отримати лише X із Y відео). Попередні точні дані збережено — зачекайте 1–2 хвилини та повторіть спробу.`
3. **Динамічний `YOUTUBE_API_KEY`:**
   - Підтримати динамічне читання `process.env.YOUTUBE_API_KEY` (аналогічно `MetaAccessToken`, із `hasExplicitApiKey = options.youtubeApiKey !== undefined` у `YouTubeAdapter` та передачею в `adapterRegistry.ts` лише коли `options?.youtubeApiKey !== undefined`), щоб ключ, збережений у налаштуваннях, працював миттєво без перезапуску сервера.

### 1.2. `src/adapters/ytDlpRunner.ts`
1. Підняти `DEFAULT_TIMEOUT_MS` з `30_000` до `90_000` (90 секунд), щоб великі канали TikTok/YouTube не обривалися по таймауту.
2. Дедуплікувати відео за `externalId` (якщо `yt-dlp` повернув дублікат на межі сторінок пагінації).
3. Витягувати **реальну дату публікації (`publishedAt`)** з JSON `yt-dlp`:
   - `parsed.timestamp` (число в секундах → `new Date(ts * 1000).toISOString()`)
   - або `parsed.upload_date` (`YYYYMMDD` → `YYYY-MM-DD`).

### 1.3. `src/adapters/scannerService.ts` — Захист від обрізаної пагінації (TikTok & YouTube)
1. Перед збереженням нового `auto`-знімка перевірити останній попередній `auto`-знімок цього акаунта (`repository.getAccountOverview(accountId)?.latestSnapshot`):
   - Якщо попередній знімок існує, має `videoCount >= 10`, і новий автоматичний скан повернув **менше 50%** відео (`fetched.videos.length < Math.floor(prev.videoCount * 0.5)`) — **заблокувати збереження** (якщо не передано опцію `allowPartialDrop: true`) і викинути `PlatformAdapterError('RATE_LIMITED', ...)` із повідомленням:
     `Соцмережа повернула лише X відео замість попередніх Y (ймовірно, тимчасове обмеження). Попередні точні дані збережено — спробуйте ще раз за 1–2 хвилини.`
   - Це захищає і YouTube, і TikTok від раптових провалів типу `-200 000 переглядів` через обірвану пагінацію!
2. У `web/src/App.tsx` у `handleRecalculateScope` та `handleScanProject` додати спокійну паузу `700ms` між каналами, щоб масове оновлення не провокувало rate-limit.

---

## 2. Видалення помилкових/зайвих підрахунків (`DELETE /api/snapshots/:id`)

1. **Репозиторій (`src/db/repository.ts`):**
   - Додати метод `deleteSnapshot(snapshotId: number): boolean` (`DELETE FROM snapshots WHERE id = ?`, відео видаляються каскадно через `ON DELETE CASCADE`).
2. **REST API (`src/server/app.ts`, `web/src/api.ts`):**
   - Додати `DELETE /api/snapshots/:id` (`204` при успіху, `404` якщо не знайдено).
3. **UI у шторці (`web/src/components/HistoryDialog.tsx`):**
   - На вкладці *«Історія підрахунків»* у кожному рядку поруч із `Показати відео` додати компактну кнопку видалення (`Trash2`, `aria-label="Видалити підрахунок ..."`).
   - Після видалення оновити список знімків, графік росту (`ViewsGrowthChart`) і викликати `onSnapshotDeleted()` у `App.tsx`, щоб дашборд миттєво перерахувався.

---

## 3. Реальна дата публікації відео (`publishedAt`) та підрахунок «Усі відео / За датою»

### 3.1. Схема БД, типи та адаптери
1. **`src/db/schema.ts`:**
   - Додати `published_at TEXT` у `CREATE TABLE IF NOT EXISTS videos`.
   - Безпечна ідемпотентна міграція через `PRAGMA table_info(videos)`:
     `ALTER TABLE videos ADD COLUMN published_at TEXT;`
2. **`src/core/types.ts` та `web/src/types.ts`:**
   - `publishedAt?: string` у `VideoEntry`; `publishedAt: string | null` у `StoredVideoRecord`.
3. **`src/db/repository.ts`:**
   - Зберігати та повертати `published_at` у `createSnapshot` / `getSnapshotVideos`.
4. **Реальні дати в адаптерах (100% реальні дані, нуль вигаданих дат):**
   - `YouTubeAdapter` InnerTube: `payload.microformat.playerMicroformatRenderer.publishDate` (або `uploadDate`).
   - `YouTubeAdapter` Data API v3: `snippet.publishedAt`.
   - `YtDlpRunner` (TikTok / YouTube): `timestamp` / `upload_date`.
   - `InstagramAdapter` / `FacebookAdapter`: додати `timestamp` / `created_time` у `fields` і зберігати в `publishedAt`.

### 3.2. Фільтр періоду та динамічний перерахунок (`web/src/utils/dateFilter.ts` + `HistoryDialog.tsx`)
1. **Чиста утиліта `web/src/utils/dateFilter.ts` (+ юніт-тести `tests/v15Utils.test.ts`):**
   - Пресети: `'all'` (*Усі відео*), `'7d'` (*7 днів*), `'30d'` (*30 днів*), `'thisMonth'` (*Цей місяць*), `'custom'` (*Період від–до*).
   - `filterVideosByDate(videos, filter, nowDate)`:
     - При `'all'` повертає всі відео.
     - При часовому фільтрі відбирає відео з реальним `publishedAt` у вказаному діапазоні та повертає `{ videos, undatedCount }` (якщо `undatedCount > 0` — наприклад, для старих знімків до `v1.5.0` — інтерфейс чесно показує підказку натиснути «Перерахувати», щоб підтягнути дати публікації!).
   - `computeFilteredVideoMetrics(videos)`: перераховує точні `totalViews`, `videoCount`, `averageViews`, `topVideo` під обраний період.
2. **UI у `HistoryDialog.tsx`:**
   - Компактний рядок чіпсів періоду (`Усі відео`, `7 днів`, `30 днів`, `Цей місяць`, `Період`) + два нативні `<input type="date">` (з видимими `<label>` *Від* / *До* за `modern-web-guidance` `forms`) при виборі `Період`.
   - Верхня 4-блочна смужка підсумку в шторці (`Усього переглядів`, `Відео`, `У середньому`, `Найпопулярніше`) миттєво показує точні цифри саме за обраний період (із підписом активного періоду).
   - Додати стовпець **«Дата»** (із сортуванням!) у таблицю відео та в експорт `buildVideosCsv`.

---

## 4. Чисті «Налаштування» — сховати Meta API подалі з очей

1. **Бокова панель (`web/src/components/FolderSidebar.tsx`):**
   - Замінити кнопку *«Налаштування Meta API»* на одну спокійну кнопку **`Налаштування`** (`Settings` icon).
2. **Модалка налаштувань (`web/src/components/MetaSettingsModal.tsx` → оновити як загальні «Налаштування»):**
   - Заголовок: **«Налаштування»**.
   - Основний блок: **YouTube API Key (необов’язково)** — дає миттєвий підрахунок YouTube Shorts (по 50 відео за 1 запит, без затримок).
   - У самому низу, **згорнуто за замовчуванням** у нативному `<details className="yt-info-details">`: **«Додатково: Meta Graph API (для бізнес-акаунтів Instagram / Facebook)»** — усередині поля `Meta Access Token`, `Instagram Business Account ID`, `Facebook Page ID` (сховано, не мозолить очі!).
3. **Backend (`src/server/envSettings.ts`, `src/server/app.ts`):**
   - Розширити `GET/POST /api/settings/meta` (або додати `hasYoutubeApiKey`, `youtubeApiKey`, `clearYoutubeApiKey` із повною зворотною сумісністю — сирий ключ ніколи не повертається на фронтенд!).
4. **Повідомлення адаптерів IG/FB (`instagramAdapter.ts`, `facebookAdapter.ts`):**
   - Прибрати згадку про Meta API / бізнес-доступ із тексту помилки `CONFIG_MISSING` — залишити просте й зрозуміле:
     `Instagram (або Facebook) не віддає перегляди автоматично без входу. Натисніть «Порахувати Reels в 1 клік» за допомогою закладки браузера.`

---

## 5. Критерії приймання (Definition of Done)

1. `npm test` — усі існуючі (`63`) + нові тести (`youtubeAdapter.test.ts` для retry & Completeness Guard, `scannerService.test.ts` для захисту від падіння кількості відео, `repository.test.ts` для `deleteSnapshot` і `published_at` міграції, `server.test.ts` для `DELETE /api/snapshots/:id` та `youtubeApiKey`, `tests/v15Utils.test.ts` для фільтрації за датою) проходять з кодом `0`.
2. `npm run build` — чиста збірка сервера та фронтенду (`strict: true`, нуль `any`).
3. Повна відповідність `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md` та `.agents/rules/ux-copywriting.md`.
4. PR створено через `gh pr create`, змерджено в `main`, оновлено `GEMINI.md`, тег `v1.5.0`, сервер перезапущено на порту `3000`.
