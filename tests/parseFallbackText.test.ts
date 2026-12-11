import { describe, expect, it } from 'vitest';

import { parseFallbackText } from '../src/core/parseFallbackText.js';

describe('parseFallbackText', () => {
  it('parses a realistic Ukrainian TikTok profile dump while ignoring header stats', () => {
    const raw = `
      TikTok
      @my_creator_ua
      Мій основний блог
      154
      Підписки
      12.4K
      Підписники
      250.1K
      Вподобання
      Короткі відео щодня
      Відео
      Репости
      Закріплено
      45.2K
      12.1K
      843
      1.2M
    `;

    const result = parseFallbackText(raw, { platform: 'tiktok' });
    expect(result.ignoredHeaderStats).toBe(3);
    expect(result.videos).toEqual([
      { views: 45_200, isPinned: true },
      { views: 12_100 },
      { views: 843 },
      { views: 1_200_000 },
    ]);

    const withoutPinned = parseFallbackText(raw, {
      platform: 'tiktok',
      excludePinned: true,
    });
    expect(withoutPinned.videos).toEqual([
      { views: 12_100 },
      { views: 843 },
      { views: 1_200_000 },
    ]);
  });

  it('parses a realistic Ukrainian YouTube Shorts dump, attaching titles and ignoring navbar badges', () => {
    const raw = `
      YouTube
      3
      Пошук
      Мій Канал UA
      @mychannel_ua
      15,2 тис. підписників • 84 відео
      Головна
      Відео
      Shorts
      Найновіші
      Популярні
      Як набрати перших 1000 підписників
      12,5 тис. переглядів
      Тест нового мікрофона
      4 320 переглядів
      Щойно завантажене відео
      Немає переглядів
    `;

    const result = parseFallbackText(raw, { platform: 'youtube' });
    expect(result.videos).toEqual([
      {
        title: 'Як набрати перших 1000 підписників',
        views: 12_500,
      },
      {
        title: 'Тест нового мікрофона',
        views: 4_320,
      },
      {
        title: 'Щойно завантажене відео',
        views: 0,
      },
    ]);
  });

  it('parses an Instagram Reels profile dump in both split-line and inline header formats', () => {
    const raw = `
      my_insta_reels
      48
      дописів
      12,4 тис.
      читачів
      150
      стежить
      Публікації
      Reels
      Позначені
      18,5 тис.
      2 450
      1,1 млн
    `;

    const result = parseFallbackText(raw, { platform: 'instagram' });
    expect(result.ignoredHeaderStats).toBe(3);
    expect(result.videos).toEqual([
      { views: 18_500 },
      { views: 2_450 },
      { views: 1_100_000 },
    ]);
  });

  it('parses an English Facebook Reels dump', () => {
    const raw = `
      Creator Page
      1.8K followers • 12 following
      Posts
      About
      Reels
      Pinned
      24.5K plays
      3.1K plays
      920 plays
    `;

    const result = parseFallbackText(raw, { platform: 'facebook' });
    expect(result.videos).toEqual([
      { views: 24_500, isPinned: true },
      { views: 3_100 },
      { views: 920 },
    ]);
  });

  it('parses semicolon-separated and space-separated quick lists', () => {
    expect(parseFallbackText('12,5 тис.; 850; 1,2 млн').videos).toEqual([
      { views: 12_500 },
      { views: 850 },
      { views: 1_200_000 },
    ]);

    expect(parseFallbackText('12.5K 850 1.2M').videos).toEqual([
      { views: 12_500 },
      { views: 850 },
      { views: 1_200_000 },
    ]);

    expect(parseFallbackText('   ').videos).toEqual([]);
  });
});
