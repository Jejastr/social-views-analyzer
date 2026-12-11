# Детальний архітектурний план — Етап 2 (`feat/platform-adapters`)

Цей документ є технічним завданням для моделі **Carbon** на реалізацію Етапу 2 у гілці `feat/platform-adapters`.

---

## 1. Мета етапу
Створити модульний шар адаптерів (`src/adapters/`), який забезпечує автоматичне отримання списку коротких відео та їхніх переглядів для **YouTube Shorts**, **TikTok**, **Instagram Reels** і **Facebook Reels**, а також оркестратор (`AccountScannerService`), що поєднує автозбір, fallback-парсер і збереження замірів у `AnalyticsRepository`.

---

## 2. Структура файлів
```text
.env.example
src/
  adapters/
    types.ts                # PlatformAdapter, AdapterFetchResult, PlatformAdapterError, AdapterConfig
    ytDlpRunner.ts          # Injectable yt-dlp CLI runner (NDJSON parser + timeout + error mapping)
    youtubeAdapter.ts       # YouTube Shorts (YouTube Data API v3 if key set, else yt-dlp /shorts)
    tiktokAdapter.ts        # TikTok (yt-dlp + graceful AUTH_REQUIRED/RATE_LIMITED fallback hint)
    instagramAdapter.ts     # Instagram Reels (official Meta Graph API for Professional/Creator accounts)
    facebookAdapter.ts      # Facebook Reels (official Meta Graph API for Facebook Pages)
    adapterRegistry.ts      # Registry mapping Platform / URL -> PlatformAdapter
    scannerService.ts       # AccountScannerService (auto scan + fallback scan -> AnalyticsRepository)
    index.ts                # Barrel exports
tests/
  ytDlpRunner.test.ts
  youtubeAdapter.test.ts
  tiktokAdapter.test.ts
  metaAdapters.test.ts
  scannerService.test.ts
```

---

## 3. Ключові контракти та обробка помилок

### 3.1. `PlatformAdapterError` (`src/adapters/types.ts`)
Кожна прогнозована помилка адаптера має кидати типізований `PlatformAdapterError`:
- `code`: `'AUTH_REQUIRED' | 'RATE_LIMITED' | 'NOT_FOUND' | 'TOOL_MISSING' | 'CONFIG_MISSING' | 'NETWORK_ERROR' | 'PARSE_ERROR' | 'UNSUPPORTED_URL'`
- `platform`: `Platform`
- `fallbackRecommended`: `boolean` (`true` для `AUTH_REQUIRED`, `RATE_LIMITED`, `TOOL_MISSING`, `CONFIG_MISSING`)
- `userMessageUk`: зрозуміле повідомлення українською для інтерфейсу (наприклад, *«Для автозбору Instagram Reels додайте `META_ACCESS_TOKEN` у `.env` або скористайтеся швидкою вставкою (`Ctrl+V`).»*).

> [!IMPORTANT]
> Жодних спроб обходу CAPTCHA чи anti-bot викликів! Якщо платформа повертає login wall, captcha або rate limit — адаптер коректно повертає `PlatformAdapterError` з `fallbackRecommended: true`.

### 3.2. `PlatformAdapter`
```ts
export type AdapterProvider = 'youtube-api' | 'yt-dlp' | 'meta-graph-api';

export interface AdapterFetchResult {
  platform: Platform;
  source: 'auto';
  provider: AdapterProvider;
  videos: VideoEntry[];
  warnings: string[];
}

export interface PlatformAdapter {
  readonly platform: Platform;
  canHandle(url: string): boolean;
  fetchVideos(url: string): Promise<AdapterFetchResult>;
}
```

---

## 4. Вимоги до кожного адаптера

1. **`ytDlpRunner.ts`**:
   - Приймає ін'єктований `execCommand` (для 100% офлайн юніт-тестів без виклику реального `yt-dlp`).
   - Запускає `yt-dlp --flat-playlist --dump-json --no-warnings <url>` з таймаутом (за замовчуванням `30_000` мс).
   - Парсить NDJSON (по одному JSON-об'єкту на рядок), витягує `id`, `title`, `webpage_url ?? url`, `view_count`.
   - Якщо `ENOENT` → `TOOL_MISSING` (`fallbackRecommended: true`).
   - Якщо stderr містить ознаки login/cookie/captcha/429 → `AUTH_REQUIRED` або `RATE_LIMITED` (`fallbackRecommended: true`).

2. **`YouTubeAdapter` (`youtubeAdapter.ts`)**:
   - Нормалізує URL каналу (наприклад, `https://www.youtube.com/@handle` → `https://www.youtube.com/@handle/shorts`, якщо ще не містить `/shorts`).
   - Якщо передано `youtubeApiKey`: робить запити через `fetch` до **YouTube Data API v3** (`channels` → `uploads` playlist → `playlistItems` → `videos?part=snippet,statistics,contentDetails`), фільтрує короткі відео (тривалість ≤ 180с).
   - Якщо `youtubeApiKey` не заданий: використовує `ytDlpRunner` (`provider: 'yt-dlp'`).

3. **`TikTokAdapter` (`tiktokAdapter.ts`)**:
   - Використовує `ytDlpRunner` для `tiktok.com/@username`.
   - Якщо `yt-dlp` не знайшов жодного відео або повернув rate-limit / auth-помилку — кидає `PlatformAdapterError` з `fallbackRecommended: true`.

4. **`InstagramAdapter` (`instagramAdapter.ts`) та `FacebookAdapter` (`facebookAdapter.ts`)**:
   - Працюють через офіційний **Meta Graph API** (з ін'єктованим `fetch` для тестів):
     - Instagram: `GET https://graph.facebook.com/v21.0/{igUserId}/media?fields=id,caption,media_type,media_product_type,permalink,insights.metric(plays,views)` (фільтр `media_product_type === 'REELS'` або `media_type === 'VIDEO'`).
     - Facebook: `GET https://graph.facebook.com/v21.0/{fbPageId}/video_reels?fields=id,description,permalink_url,views`.
   - Якщо відсутній `metaAccessToken` або відповідний account/page ID → кидає `PlatformAdapterError('CONFIG_MISSING', ..., fallbackRecommended: true)`.
   - HTTP 401/403 або OAuth error code 190 → `AUTH_REQUIRED`; HTTP 429 → `RATE_LIMITED`.

5. **`AccountScannerService` (`scannerService.ts`)**:
   - `scanAccountAuto(accountId: number)` → знаходить акаунт у `AnalyticsRepository`, викликає відповідний адаптер, зберігає `SnapshotRecord` із `source: 'auto'`, повертає `{ snapshot, provider, warnings }`.
   - `scanAccountFallback(accountId: number, rawText: string, options?: { excludePinned?: boolean })` → парсить текст через `parseFallbackText`, кидає зрозумілу помилку якщо знайдено 0 відео, зберігає `SnapshotRecord` із `source: 'fallback'`, повертає `{ snapshot, ignoredHeaderStats }`.

---

## 5. Перевірка та критерії готовності (Definition of Done)
- Створено `.env.example` (без реальних секретів).
- Усі адаптери експортуються з `src/adapters/index.ts` та `src/index.ts`.
- Написано юніт-тести в `Vitest` (100% офлайн із моками `fetch` та `execCommand`) для всіх 4 адаптерів, `ytDlpRunner` і `AccountScannerService`.
- `npm test` і `npm run build` завершуються з кодом `0` (суворий TypeScript без `any`).
- Зроблено коміт у гілці `feat/platform-adapters` і створено PR (або підготовлено команди для `gh pr create`).
