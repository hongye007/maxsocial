import assert from 'node:assert/strict';

import { parseSocialTrendingPayload, parseSocialTrendingStats } from './social-trending.parsers.js';

const payload = parseSocialTrendingPayload({
  updatedAt: '2026-09-28T02:27:24.352Z',
  scanCount: 604,
  effectiveHours: 24,
  items: [
    {
      tweetId: '2104209304777900039',
      authorHandle: 'example',
      displayName: 'Example',
      content: 'A fast-moving post',
      status: 'fire',
      viewsPerMin: 2105.3,
      publishTime: '2026-09-27T13:59:27.000Z',
      followersCount: 4331,
      currentStats: { viewCount: 1935328, likeCount: 7330, retweetCount: 280, replyCount: 49 },
      snapshotCount: 256,
      lastCheckTime: '2026-09-28T02:25:55.327Z',
      tweetAge: '12小时前',
      history: [1892114, 1935328],
      hotCount: 13
    }
  ],
  total: 2357,
  page: 2,
  pageSize: 20
});

assert.equal(payload.items[0]?.rank, 21);
assert.equal(payload.items[0]?.url, 'https://x.com/example/status/2104209304777900039');
assert.equal(payload.items[0]?.currentStats.likeCount, 7330);
assert.equal(payload.items[0]?.status, 'fire');

const stats = parseSocialTrendingStats({ burst: 151, rising: 580, stable: 950, cool: 685, total: 2366, totalAll: 830757 });
assert.deepEqual(stats, { burst: 151, rising: 580, stable: 950, cool: 685, total: 2366, totalAll: 830757 });

console.log('Social trending parsers passed.');
