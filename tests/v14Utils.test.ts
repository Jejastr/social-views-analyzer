import { describe, expect, it } from 'vitest';

import type { Account } from '../web/src/types.js';
import {
  buildReelsBookmarkletHref,
  decodeBookmarkletImportPayload,
  encodeUtf8Base64Url,
  extractProfileHandleKey,
  matchAccountForBookmarkletImport,
} from '../web/src/utils/bookmarklet.js';

describe('v1.4 Reels Bookmarklet & Account Matcher Utilities', () => {
  it('encodes and decodes UTF-8 Ukrainian Reels payloads via #sva-import= and SVA_IMPORT_V1:', () => {
    const rawPayload = {
      v: 1,
      platform: 'instagram',
      profileUrl: 'https://www.instagram.com/budni_ua/reels/',
      videos: [
        {
          title: 'Перший кліп українською',
          url: 'https://www.instagram.com/reel/C123/',
          views: 12_500,
        },
        // Duplicate URL should be deduplicated
        {
          title: 'Дублікат',
          url: 'https://www.instagram.com/reel/C123/',
          views: 12_500,
        },
        {
          title: 'Другий кліп',
          url: 'https://www.instagram.com/reel/C456/',
          views: 946,
        },
      ],
    };

    const encoded = encodeUtf8Base64Url(JSON.stringify(rawPayload));
    const fromHash = decodeBookmarkletImportPayload(`#sva-import=${encoded}`);

    expect(fromHash).not.toBeNull();
    expect(fromHash?.platform).toBe('instagram');
    expect(fromHash?.videos).toHaveLength(2);
    expect(fromHash?.videos[0]).toEqual({
      title: 'Перший кліп українською',
      url: 'https://www.instagram.com/reel/C123/',
      views: 12_500,
    });

    const fromClipboard = decodeBookmarkletImportPayload(
      `SVA_IMPORT_V1:${JSON.stringify(rawPayload)}`,
    );
    expect(fromClipboard?.videos).toHaveLength(2);

    expect(decodeBookmarkletImportPayload('')).toBeNull();
    expect(decodeBookmarkletImportPayload('#sva-import=not-valid')).toBeNull();
  });

  it('matches imported Instagram and Facebook profile URLs to saved accounts accurately', () => {
    expect(
      extractProfileHandleKey(
        'https://www.instagram.com/budni_ua/reels/',
        'instagram',
      ),
    ).toBe('budni_ua');
    expect(
      extractProfileHandleKey(
        'https://www.facebook.com/profile.php?id=1000889977&sk=reels_tab',
        'facebook',
      ),
    ).toBe('id:1000889977');

    const accounts: Account[] = [
      {
        id: 1,
        name: 'Будні YT',
        platform: 'youtube',
        url: 'https://www.youtube.com/@budni',
        folderId: null,
        projectName: null,
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 2,
        name: 'Будні Instagram',
        platform: 'instagram',
        url: 'https://instagram.com/budni_ua',
        folderId: null,
        projectName: null,
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ];

    const matched = matchAccountForBookmarkletImport(
      {
        v: 1,
        platform: 'instagram',
        profileUrl: 'https://www.instagram.com/budni_ua/reels/',
        videos: [{ views: 5_000 }],
      },
      accounts,
    );
    expect(matched.exactMatch?.id).toBe(2);
    expect(matched.platformCandidates).toHaveLength(1);
  });

  it('builds a valid CSP-safe javascript: bookmarklet pointing to the local app origin', () => {
    const href = buildReelsBookmarkletHref('http://localhost:3000/');
    expect(href.startsWith('javascript:(function(){')).toBe(true);
    expect(href).toContain('http://localhost:3000');
    expect(href).toContain('#sva-import=');
    expect(href).toContain('SVA_IMPORT_V1:');
    // Must not use fetch() against localhost from Meta pages (blocked by connect-src CSP)
    expect(href).not.toContain('fetch(');
  });
});
