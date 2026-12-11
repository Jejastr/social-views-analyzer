import { describe, expect, it } from 'vitest';

import { FacebookAdapter } from '../src/adapters/facebookAdapter.js';
import { InstagramAdapter } from '../src/adapters/instagramAdapter.js';
import type { FetchLike } from '../src/adapters/types.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('InstagramAdapter (Meta Graph API)', () => {
  it('throws CONFIG_MISSING with fallbackRecommended=true when credentials are missing', async () => {
    const adapter = new InstagramAdapter();
    await expect(
      adapter.fetchVideos('https://www.instagram.com/creator_ua/reels/'),
    ).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
      platform: 'instagram',
      fallbackRecommended: true,
    });
  });

  it('fetches paginated Reels, extracts views/plays insights, and ignores IMAGE posts', async () => {
    const authHeaders: string[] = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      authHeaders.push(headers.get('Authorization') ?? '');

      if (url.includes('after=page2')) {
        return jsonResponse({
          data: [
            {
              id: 'ig_reel_2',
              caption: 'Second Reel\n#ua',
              media_type: 'VIDEO',
              media_product_type: 'REELS',
              permalink: 'https://www.instagram.com/reel/ig_reel_2/',
              play_count: 8_900,
            },
          ],
        });
      }

      return jsonResponse({
        data: [
          {
            id: 'ig_photo_1',
            caption: 'Static photo',
            media_type: 'IMAGE',
            media_product_type: 'FEED',
          },
          {
            id: 'ig_reel_1',
            caption: 'Viral Reel Title\nMore text',
            media_type: 'VIDEO',
            media_product_type: 'REELS',
            permalink: 'https://www.instagram.com/reel/ig_reel_1/',
            insights: {
              data: [
                { name: 'plays', values: [{ value: 30_000 }] },
                { name: 'views', values: [{ value: 32_500 }] },
              ],
            },
          },
        ],
        paging: {
          next: 'https://graph.facebook.com/v21.0/1784140000/media?after=page2',
        },
      });
    };

    const adapter = new InstagramAdapter({
      metaAccessToken: 'secret-meta-token',
      instagramBusinessAccountId: '1784140000',
      fetchFn: mockFetch,
    });

    const result = await adapter.fetchVideos('https://www.instagram.com/creator/reels/');
    expect(authHeaders).toEqual([
      'Bearer secret-meta-token',
      'Bearer secret-meta-token',
    ]);
    expect(result.provider).toBe('meta-graph-api');
    expect(result.videos).toEqual([
      {
        externalId: 'ig_reel_1',
        title: 'Viral Reel Title',
        url: 'https://www.instagram.com/reel/ig_reel_1/',
        views: 32_500,
      },
      {
        externalId: 'ig_reel_2',
        title: 'Second Reel',
        url: 'https://www.instagram.com/reel/ig_reel_2/',
        views: 8_900,
      },
    ]);
  });

  it('maps expired OAuth token (code 190) to AUTH_REQUIRED', async () => {
    const mockFetch: FetchLike = async () =>
      jsonResponse(
        {
          error: {
            message: 'Error validating access token: Session has expired',
            type: 'OAuthException',
            code: 190,
          },
        },
        401,
      );

    const adapter = new InstagramAdapter({
      metaAccessToken: 'expired-token',
      instagramBusinessAccountId: '1784140000',
      fetchFn: mockFetch,
    });

    await expect(
      adapter.fetchVideos('https://www.instagram.com/creator/reels/'),
    ).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      platform: 'instagram',
      fallbackRecommended: true,
    });
  });
});

describe('FacebookAdapter (Meta Graph API)', () => {
  it('throws CONFIG_MISSING when token or facebookPageId is missing', async () => {
    const adapter = new FacebookAdapter({ metaAccessToken: 'only-token' });
    await expect(
      adapter.fetchVideos('https://www.facebook.com/my_page/reels/'),
    ).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
      platform: 'facebook',
      fallbackRecommended: true,
    });
  });

  it('fetches Facebook Page Reels and normalizes relative permalink URLs', async () => {
    const mockFetch: FetchLike = async () =>
      jsonResponse({
        data: [
          {
            id: 'fb_reel_1',
            description: 'FB Reel One\nDetails',
            permalink_url: '/reel/111222333/',
            views: 19_400,
          },
          {
            id: 'fb_reel_2',
            description: 'FB Reel Two',
            permalink_url: 'https://www.facebook.com/reel/444555666/',
            views: 6_100,
          },
        ],
      });

    const adapter = new FacebookAdapter({
      metaAccessToken: 'secret-meta-token',
      facebookPageId: '99887766',
      fetchFn: mockFetch,
    });

    const result = await adapter.fetchVideos('https://www.facebook.com/my_page/reels/');
    expect(result.provider).toBe('meta-graph-api');
    expect(result.videos).toEqual([
      {
        externalId: 'fb_reel_1',
        title: 'FB Reel One',
        url: 'https://www.facebook.com/reel/111222333/',
        views: 19_400,
      },
      {
        externalId: 'fb_reel_2',
        title: 'FB Reel Two',
        url: 'https://www.facebook.com/reel/444555666/',
        views: 6_100,
      },
    ]);
  });
});
