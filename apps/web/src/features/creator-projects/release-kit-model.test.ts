import assert from 'node:assert/strict';
import {
  carouselSampleTimes,
  carouselSlideCount,
  coverSampleTimes,
  defaultDeliveryFormat,
  formatReleaseClipboardText,
  releasePlatformLabel
} from './release-kit-model';

assert.equal(releasePlatformLabel('youtube', true), 'YouTube');
assert.equal(releasePlatformLabel('xiaohongshu', true), '小红书');
assert.equal(releasePlatformLabel('xiaohongshu', false), 'Xiaohongshu');
assert.equal(releasePlatformLabel('custom_channel', true), 'custom_channel');

assert.equal(
  formatReleaseClipboardText({ platform: 'youtube', title: ' OpenWeGo 20 秒介绍 ', body: ' 看中画面直接拿走配方 #AI ' }),
  'OpenWeGo 20 秒介绍\n\n看中画面直接拿走配方 #AI'
);
assert.equal(formatReleaseClipboardText({ platform: 'tiktok', title: '仅标题', body: '   ' }), '仅标题');

assert.deepEqual(coverSampleTimes(20), [3, 9, 16]);
assert.deepEqual(coverSampleTimes(0.2), [0]);
assert.deepEqual(coverSampleTimes(NaN), [0]);

assert.equal(defaultDeliveryFormat('xiaohongshu'), 'image_text');
assert.equal(defaultDeliveryFormat('x'), 'image_text');
assert.equal(defaultDeliveryFormat('wechat_official'), 'image_text');
assert.equal(defaultDeliveryFormat('youtube'), 'video');
assert.equal(defaultDeliveryFormat('douyin'), 'video');
assert.equal(carouselSlideCount('xiaohongshu'), 5);
assert.equal(carouselSlideCount('x'), 4);
assert.equal(carouselSampleTimes(20, 5).length, 5);
assert.equal(carouselSampleTimes(20, 4).length, 4);

console.log('release kit model tests passed');
