import assert from 'node:assert/strict';

import { selectLruEvictionKeys, type LocalCachedVideoMeta } from './local-video-lru-cache';

const entries: LocalCachedVideoMeta[] = [
  { key: 'a', byteSize: 400, lastAccessedAt: 100 },
  { key: 'b', byteSize: 400, lastAccessedAt: 300 },
  { key: 'c', byteSize: 400, lastAccessedAt: 200 }
];

// Fits without eviction
assert.deepEqual(selectLruEvictionKeys(entries, 'd', 200, 1500, 10), []);

// Exceeds byte budget -> evict oldest (a=100, then c=200), keep newest (b=300)
assert.deepEqual(selectLruEvictionKeys(entries, 'd', 600, 1000, 10), ['a', 'c']);

// Exceeds entry count -> evict oldest (a=100)
assert.deepEqual(selectLruEvictionKeys(entries, 'd', 50, 10000, 3), ['a']);

// Overwriting an existing key ('a') replaces its bytes instead of double-counting
assert.deepEqual(selectLruEvictionKeys(entries, 'a', 400, 1200, 3), []);

console.log('local-video-lru-cache.test.ts passed');
