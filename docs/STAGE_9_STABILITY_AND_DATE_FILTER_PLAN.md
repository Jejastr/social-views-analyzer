# План Етапу 9 (`v1.5.0`): Стабільність підрахунку (захист від неповних сканів), видалення знімків та фільтр відео за датою (`feat/v1-5-stability-and-date-filter`)

> **Призначення документа:** детальна специфікація для реалізації на моделі **Carbon** поверх **Obsidian Arc** (`v1.4.0`).
> **Обов’язкові правила:** `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md`, `.agents/rules/ux-copywriting.md`, скіли `feature-delivery` і `modern-web-guidance`.
> **Гілка розробки:** `feat/v1-5-stability-and-date-filter` (від `main`).

---

## 1. Залізна стабільність YouTube Shorts та захист від неповних сканів

### Корінь проблеми
У `src/adapters/youtubeAdapter.ts` функція `resolveViaInnerTubePlayer`:
- запускала `INNERTUBE_CONCURRENCY = 12` одночасних запитів до `youtubei/v1/player` без повторних спроб;
- при тимчасовому rate-limit YouTube мовчки пропускала 40–50 відео з 71 і повертала частковий масив (19–24 відео), який зберігався в SQLite як новий «останній підрахунок».

### Обов’язкові виправлення (`src/adapters/youtubeAdapter.ts`)
1. **М’якша конкурентність + Retry з backoff:**
   - Знизити `INNERTUBE_CONCURRENCY` з `12` до `4`.
   - Для кожного запиту до `youtubei/v1/player` зробити до **3 спроб** (із паузами `400ms`, `1000ms` при мережевій помилці, HTTP `429`/`5xx` або відсутньому `videoDetails.viewCount`). Паузу зробити ін’єктованою через опцію конструктора (`retryDelayMs?: number`), щоб юніт-тести працювали миттєво (`retryDelayMs: 0`).
2. **Захист від неповного сканування (Completeness Guard):**
   - Якщо `entries.length >= 5`, а кількість успішно отриманих відео менша ніж `Math.ceil(entries.length * 0.9)` (тобто втрачено понад `10%` відео каналу через ліміт/помилки YouTube):
     - **КАТЕГОРИЧНО НЕ повертати частковий результат** і не переписувати точні дані в SQLite!
     - Викидати `PlatformAdapterError` з кодом `'RATE_LIMITED'` і зрозумілим українським текстом:
       `YouTube тимчасово обмежив часті запити (вдалося отримати лише X із Y відео). Попередні точні дані збережено — зачекайте 1–2 хвилини та повторіть спробу.`
   - Якщо втрачено лише 1–2 відео (наприклад, видалене або приватне відео на каналі з 70 роликів) — дозволяти збереження з попередженням у `warnings`.
3. **Пауза між акаунтами в `Оновити все` (`web/src/App.tsx`):**
   - У `handleRecalculateScope` та `handleScanProject` робити коротку паузу `700ms` між сусідніми акаунтами, щоб не провокувати спалах запитів до YouTube/TikTok.
4. **Опційне поле `YouTube Data API Key` у вікні налаштувань (`src/server/envSettings.ts`, `MetaSettingsModal.tsx`):**
   - Додати збереження `YOUTUBE_API_KEY` у `.env` (без віддачі сирого ключа на фронтенд — лише `hasYoutubeApiKey: boolean`) і динамічне читання `process.env.YOUTUBE_API_KEY` у `YouTubeAdapter` (аналогічно `MetaAccessToken`), оскільки офіційний YouTube API забирає по 50 відео за 1 запит і ніколи не обрізає 71 відео.

---

## 2. Видалення зіпсованих/зайвих підрахунків (`DELETE /api/snapshots/:id`)

Щоб користувач міг у 1 клік видалити випадкові неповні знімки (як-от ті 3 знімки на 19–24 відео) і миттєво очистити графік:
1. **Репозиторій (`src/db/repository.ts`):**
   - Додати метод `deleteSnapshot(snapshotId: number): boolean` (`DELETE FROM snapshots WHERE id = ?` — відео каскадно видаляються через `ON DELETE CASCADE`).
2. **REST API (`src/server/app.ts` та `web/src/api.ts`):**
   - Додати `DELETE /api/snapshots/:id` (повертає `204` або `404`).
3. **UI у шторці (`web/src/components/HistoryDialog.tsx`):**
   - На вкладці *«Історія підрахунків»* у кожному рядку таблиці поруч із кнопкою `Показати відео` додати компактну іконку-кнопку видалення (`Trash2`, із `Tooltip` *«Видалити цей підрахунок»*). Після видалення оновлювати список знімків, графік росту та дашборд (`onSnapshotDeleted`).

---

## 3. Реальна дата публікації відео (`publishedAt`) та підрахунок «Усі відео / За датою»

### 3.1. База даних, типи та адаптери
1. **Схема БД (`src/db/schema.ts`):**
   - Додати колонку `published_at TEXT` у `CREATE TABLE IF NOT EXISTS videos`.
   - Додати безпечну ідемпотентну міграцію через `PRAGMA table_info(videos)`:
     ```sql
     ALTER TABLE videos ADD COLUMN published_at TEXT;
     ```
2. **Типи (`src/core/types.ts` та `web/src/types.ts`):**
   - Додати `publishedAt?: string` у `VideoEntry` та `publishedAt: string | null` у `StoredVideoRecord`.
3. **Репозиторій (`src/db/repository.ts`):**
   - Зберігати та повертати `published_at` у `createSnapshot` / `getSnapshotVideos`.
4. **Збір реальної дати публікації в адаптерах (100% реальні дані, жодних вигаданих дат):**
   - **YouTube InnerTube (`src/adapters/youtubeAdapter.ts`):** читати `payload.microformat.playerMicroformatRenderer.publishDate` (або `uploadDate`) → нормалізувати в ISO (`YYYY-MM-DD` / ISO string).
   - **YouTube Data API v3 (`src/adapters/youtubeAdapter.ts`):** читати `snippet.publishedAt`.
   - **TikTok (`src/adapters/ytDlpRunner.ts`):** читати `entry.timestamp` (Unix seconds → `new Date(ts * 1000).toISOString()`) або `entry.upload_date` (`YYYYMMDD` → `YYYY-MM-DD`).
   - **Instagram / Facebook Meta Graph API (`instagramAdapter.ts`, `facebookAdapter.ts`):** додати `timestamp` / `created_time` у `fields` та зберігати в `publishedAt`.

### 3.2. Фільтр за датою та динамічний перерахунок у шторці (`HistoryDialog.tsx` + `web/src/utils/dateFilter.ts`)
1. **Чиста утиліта `web/src/utils/dateFilter.ts` (+ юніт-тести `tests/v15Utils.test.ts`):**
   - Пресети: `'all'` (*Усі відео*), `'7d'` (*7 днів*), `'30d'` (*30 днів*), `'thisMonth'` (*Цей місяць*), `'custom'` (*Період від–до*).
   - `filterVideosByDate(videos, filter, nowDate)`:
     - При `'all'` повертає всі відео.
     - При часовому фільтрі відбирає відео, у яких реальний `publishedAt` потрапляє у вказаний діапазон, і окремо повертає `undatedCount` (скільки відео не мають дати публікації, щоб чесно попередити користувача — наприклад, для старих знімків до `v1.5.0`, запропонувавши натиснути «Перерахувати» для підтягування дат!).
   - `computeFilteredVideoMetrics(videos)`: перераховує точні `totalViews`, `videoCount`, `averageViews`, `topVideo` для відфільтрованого списку!
2. **Інтерфейс у `HistoryDialog.tsx`:**
   - Компактний рядок вибору періоду прямо над таблицею відео (чіпси `Усі відео`, `7 днів`, `30 днів`, `Цей місяць`, `Період` + два поля `<input type="date">` при виборі `Період`).
   - Коли обрано будь-який період крім `Усі відео`, верхня 4-блочна смужка підсумку в шторці (`Усього переглядів`, `Відео`, `У середньому`, `Найпопулярніше`) миттєво перераховується під обраний діапазон дат (із бейджем обраного періоду)!
   - Додати стовпець **«Дата»** (із сортуванням!) у таблиці відео та в експорті `buildVideosCsv`.

---

## 4. Критерії приймання (Definition of Done)

1. `npm test` — усі існуючі (`63`) + нові тести (Completeness Guard & retry у `youtubeAdapter.test.ts`, `deleteSnapshot` та `published_at` міграція у `repository.test.ts`, `DELETE /api/snapshots/:id` у `server.test.ts`, `tests/v15Utils.test.ts`) проходять з кодом `0`.
2. `npm run build` — чиста збірка сервера та фронтенду (`strict: true`, нуль `any`).
3. Повна відповідність `.agents/rules/product-philosophy-and-design.md`, `.agents/rules/data-integrity.md` та `.agents/rules/ux-copywriting.md`.
4. PR створено через `gh pr create`, змерджено в `main`, оновлено `GEMINI.md`, тег `v1.5.0`, сервер перезапущено на порту `3000`.
