import { describe, expect, it } from 'vitest';

import { hasExplicitViewsKeyword, parseViewCount } from '../src/core/parseViewCount.js';

describe('parseViewCount', () => {
  describe('plain and grouped integers', () => {
    it('parses plain integers', () => {
      expect(parseViewCount('0')).toBe(0);
      expect(parseViewCount('1')).toBe(1);
      expect(parseViewCount('450')).toBe(450);
      expect(parseViewCount('987654')).toBe(987_654);
    });

    it('parses space-grouped integers including non-breaking spaces', () => {
      expect(parseViewCount('1 234')).toBe(1_234);
      expect(parseViewCount('12\u00A0345')).toBe(12_345);
      expect(parseViewCount('1\u202F234\u202F567')).toBe(1_234_567);
    });

    it('parses comma-grouped and dot-grouped integers', () => {
      expect(parseViewCount('1,234')).toBe(1_234);
      expect(parseViewCount('12,345,678')).toBe(12_345_678);
      expect(parseViewCount('1.234.567')).toBe(1_234_567);
    });
  });

  describe('Ukrainian and English multiplier suffixes', () => {
    it('parses English K / M / B suffixes', () => {
      expect(parseViewCount('12.5K')).toBe(12_500);
      expect(parseViewCount('12.5k')).toBe(12_500);
      expect(parseViewCount('0.9K')).toBe(900);
      expect(parseViewCount('1.2M')).toBe(1_200_000);
      expect(parseViewCount('1.25m')).toBe(1_250_000);
      expect(parseViewCount('2.1B')).toBe(2_100_000_000);
      expect(parseViewCount('1,234.5K')).toBe(1_234_500);
    });

    it('parses Ukrainian тис. / млн / млрд and Cyrillic suffixes', () => {
      expect(parseViewCount('12,5 тис.')).toBe(12_500);
      expect(parseViewCount('12,5 тис')).toBe(12_500);
      expect(parseViewCount('500 тис.')).toBe(500_000);
      expect(parseViewCount('1,2 млн')).toBe(1_200_000);
      expect(parseViewCount('1,25 млн.')).toBe(1_250_000);
      expect(parseViewCount('1,5 млрд')).toBe(1_500_000_000);
      expect(parseViewCount('15 К')).toBe(15_000);
      expect(parseViewCount('2,4 М')).toBe(2_400_000);
    });
  });

  describe('explicit views labels', () => {
    it('parses trailing and leading Ukrainian and English view words', () => {
      expect(parseViewCount('12,5 тис. переглядів')).toBe(12_500);
      expect(parseViewCount('1 перегляд')).toBe(1);
      expect(parseViewCount('2 перегляди')).toBe(2);
      expect(parseViewCount('4 320 переглядів')).toBe(4_320);
      expect(parseViewCount('12 тис. відтворень')).toBe(12_000);
      expect(parseViewCount('1.4K views')).toBe(1_400);
      expect(parseViewCount('1 view')).toBe(1);
      expect(parseViewCount('15.2K plays')).toBe(15_200);
      expect(parseViewCount('Перегляди: 12,5 тис.')).toBe(12_500);
      expect(parseViewCount('Перегляди:450')).toBe(450);
      expect(parseViewCount('Views: 1.2M')).toBe(1_200_000);
    });

    it('parses zero-views phrases', () => {
      expect(parseViewCount('Немає переглядів')).toBe(0);
      expect(parseViewCount('Без переглядів')).toBe(0);
      expect(parseViewCount('No views')).toBe(0);
      expect(parseViewCount('0 переглядів')).toBe(0);
      expect(parseViewCount('0 views')).toBe(0);
    });

    it('detects explicit view keywords accurately', () => {
      expect(hasExplicitViewsKeyword('12,5 тис. переглядів')).toBe(true);
      expect(hasExplicitViewsKeyword('1.4K views')).toBe(true);
      expect(hasExplicitViewsKeyword('Немає переглядів')).toBe(true);
      expect(hasExplicitViewsKeyword('12,5 тис.')).toBe(false);
      expect(hasExplicitViewsKeyword('12.5K')).toBe(false);
    });
  });

  describe('invalid inputs and false-positive rejection', () => {
    it('rejects empty strings, words, decimals without multipliers, dates, durations, and other stats', () => {
      expect(parseViewCount('')).toBeNull();
      expect(parseViewCount('   ')).toBeNull();
      expect(parseViewCount('Reels')).toBeNull();
      expect(parseViewCount('12,5')).toBeNull();
      expect(parseViewCount('1.5')).toBeNull();
      expect(parseViewCount('05')).toBeNull();
      expect(parseViewCount('0:45')).toBeNull();
      expect(parseViewCount('12:30')).toBeNull();
      expect(parseViewCount('12.05.2026')).toBeNull();
      expect(parseViewCount('12/05/2026')).toBeNull();
      expect(parseViewCount('@username123')).toBeNull();
      expect(parseViewCount('#100')).toBeNull();
      expect(parseViewCount('+1200')).toBeNull();
      expect(parseViewCount('-500')).toBeNull();
      expect(parseViewCount('1080p')).toBeNull();
      expect(parseViewCount('12,4 тис. читачів')).toBeNull();
      expect(parseViewCount('15,2 тис. підписників')).toBeNull();
      expect(parseViewCount('48 дописів')).toBeNull();
    });
  });
});
