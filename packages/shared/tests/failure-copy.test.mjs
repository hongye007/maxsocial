import assert from 'node:assert/strict';
import test from 'node:test';
import { explainFailure } from '../dist/index.js';

test('usage limits keep the provider retry hint and link', () => {
  const copy = explainFailure("You've hit your usage limit. Upgrade to Pro (https://example.com/usage) or try again at Nov 23rd, 2026 12:45 AM.");
  assert.equal(copy.kind, 'usage_limit');
  assert.equal(copy.titleZh, 'AI 额度已用完');
  assert.match(copy.detailEn, /usage/i);
  assert.equal(copy.url, 'https://example.com/usage');
  assert.equal(typeof copy.retryAt, 'string');
  assert.equal(Number.isNaN(Date.parse(copy.retryAt)), false, copy.retryAt);
});

test('each failure class gets its own kind and copy', () => {
  assert.equal(explainFailure('429 Too Many Requests').kind, 'rate_limit');
  assert.equal(explainFailure('401 Unauthorized: invalid api key').kind, 'auth');
  assert.equal(explainFailure('Command timed out after 600s').kind, 'timeout');
  assert.equal(explainFailure('fetch failed: ECONNREFUSED 127.0.0.1:4000').kind, 'network');
  assert.equal(explainFailure('ENOTFOUND api.example.com').kind, 'network');
});

test('an unknown or empty reason is still actionable', () => {
  const unknown = explainFailure('Lease lost while rendering');
  assert.equal(unknown.kind, 'other');
  assert.equal(unknown.titleZh, '制作未完成');
  assert.equal(unknown.url, undefined);
  assert.equal(unknown.retryAt, undefined);
  const empty = explainFailure(undefined);
  assert.equal(empty.kind, 'other');
  assert.match(empty.detailZh, /重试/);
  assert.equal(explainFailure(null).kind, 'other');
});

test('a URL keeps its text but drops trailing punctuation', () => {
  const copy = explainFailure('配额不足，详见 https://example.com/limits。');
  assert.equal(copy.kind, 'usage_limit');
  assert.equal(copy.url, 'https://example.com/limits');
  assert.equal(copy.detailZh.length > 0, true);
});

test('plain provider text is preserved in neither title nor detail', () => {
  const copy = explainFailure('You have 0 credits left.');
  assert.equal(copy.kind, 'usage_limit');
  assert.equal(copy.titleEn, 'AI usage limit reached');
  assert.equal(copy.detailZh.includes('credits'), false);
});
