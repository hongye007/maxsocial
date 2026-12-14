import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnoseExternalPublish, externalPublishUploadMaxBytes, formatExternalPublishBody } from '../dist/index.js';

test('counts the final YouTube description in UTF-8 bytes, including appended hashtags', () => {
  const check = (body) => diagnoseExternalPublish('youtube', { title: 'Title', body }).find(({ field }) => field === 'body');
  assert.equal(check('中'.repeat(1666) + 'ab').state, 'ok');
  const over = check(formatExternalPublishBody('中'.repeat(1666), ['tag']));
  assert.equal(over.actual, 5004);
  assert.equal(over.state, 'blocked');
});

test('counts X emoji, CJK text and links using standard post weights', () => {
  const [copy] = diagnoseExternalPublish('x', { title: '', body: '中👨‍👩‍👧‍👦 https://example.com' });
  assert.equal(copy.actual, 28);
  const [over] = diagnoseExternalPublish('x', { title: '', body: '中'.repeat(141) });
  assert.equal(over.actual, 282);
  assert.equal(over.state, 'warning');
});

test('distinguishes platform video guidance from workspace limits and missing metadata', () => {
  const input = { title: 'Title', body: '', video: { bytes: externalPublishUploadMaxBytes + 1, metadata: { width: 640, height: 360, duration: 181 } } };
  const [duration, ratio, size] = diagnoseExternalPublish('tiktok', input);
  assert.equal(duration.state, 'warning');
  assert.equal(ratio.state, 'warning');
  assert.equal(ratio.actual, '16:9 · 640 × 360');
  assert.equal(size.state, 'blocked');
  assert.equal(size.scope, 'workspace');
  const [unknownDuration, unknownRatio] = diagnoseExternalPublish('tiktok', { ...input, video: { bytes: 100 } });
  assert.equal(unknownDuration.state, 'pending');
  assert.equal(unknownRatio.state, 'pending');
  assert.deepEqual(diagnoseExternalPublish('facebook_page', input), []);
});
