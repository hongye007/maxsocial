import assert from 'node:assert/strict';

import {
  parseDouyinBillboardPayload,
  parseGenericTrendFeedPayload,
  parseInvidiousTrendingPayload,
  parseYouTubeDataApiPayload
} from './platform-trending.parsers.js';

const douyin = parseDouyinBillboardPayload({
  active_time: '2026-11-28 11:27:43',
  status_code: 0,
  word_list: [
    { word: 'AI 短视频新玩法', hot_value: 11642036, label: 3, sentence_id: 's1' },
    { word: '新品评测对比', hot_value: 9200000, label: 1 }
  ]
});
assert.equal(douyin.items.length, 2);
assert.equal(douyin.items[0]?.rank, 1);
assert.equal(douyin.items[0]?.platform, 'douyin');
assert.equal(douyin.items[0]?.badge?.label, '热');
assert.equal(douyin.items[0]?.heatValue, 11642036);
assert.match(douyin.items[0]?.url ?? '', /^https:\/\/www\.douyin\.com\/search\//);

const youtube = parseYouTubeDataApiPayload({
  items: [
    {
      id: 'abc123XYZ',
      snippet: {
        title: 'Building an AI Video Pipeline',
        description: 'Full walkthrough #ai #video',
        channelTitle: 'Creator Lab',
        publishedAt: '2026-11-27T10:00:00Z',
        tags: ['ai', 'video'],
        thumbnails: { high: { url: 'https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg' } }
      },
      statistics: { viewCount: '1500000', likeCount: '42000', commentCount: '1200' }
    }
  ]
});
assert.equal(youtube.items.length, 1);
assert.equal(youtube.items[0]?.platform, 'youtube');
assert.equal(youtube.items[0]?.metrics.viewCount, 1500000);
assert.equal(youtube.items[0]?.badge?.label, '百万热播');

const invidious = parseInvidiousTrendingPayload([
  {
    videoId: 'vid999',
    title: 'Trending Demo',
    author: 'Demo Channel',
    viewCount: 320000,
    published: 1732700000,
    videoThumbnails: [{ quality: 'high', url: 'https://i.ytimg.com/vi/vid999/hqdefault.jpg' }]
  }
]);
assert.equal(invidious.items.length, 1);
assert.equal(invidious.items[0]?.url, 'https://www.youtube.com/watch?v=vid999');

const generic = parseGenericTrendFeedPayload('tiktok', {
  items: [
    {
      id: 'tt-1',
      title: 'Viral hook breakdown',
      url: 'https://www.tiktok.com/@demo/video/123456',
      author: 'demo',
      views: 880000,
      hashtags: ['#creator', 'hooks']
    }
  ]
});
assert.equal(generic.items.length, 1);
assert.deepEqual(generic.items[0]?.hashtags, ['creator', 'hooks']);

console.log('platform-trending.parsers.test.ts passed');
