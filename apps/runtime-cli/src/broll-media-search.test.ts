import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fetchBrollAssetsForQuery } from './broll-media-search.js';

test('fetchBrollAssetsForQuery prefers Mixkit live-action MP4 videos and deduplicates across calls', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-broll-test-'));
  try {
    const fakeMp4 = Buffer.alloc(90_000, 0x42);
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://mixkit.co/free-stock-video/')) {
        return new Response(
          '<a href="https://assets.mixkit.co/videos/1781/1781-1080.mp4">clip1</a>' +
          '<a href="https://assets.mixkit.co/videos/242/242-720.mp4">clip2</a>',
          { status: 200, headers: { 'content-type': 'text/html' } }
        );
      }
      if (url.endsWith('.mp4')) {
        return new Response(fakeMp4, { status: 200, headers: { 'content-type': 'video/mp4' } });
      }
      return new Response('', { status: 404 });
    };

    const used = new Set<string>();
    const first = await fetchBrollAssetsForQuery('typing', { outDir: dir, limit: 1, excludeUrls: used, fetchImpl: mockFetch });
    assert.equal(first.length, 1);
    assert.equal(first[0]?.provider, 'mixkit');
    assert.equal(first[0]?.kind, 'video');
    assert.ok(first[0]?.downloadUrl.endsWith('1781-720.mp4'));
    assert.equal(first[0]?.sha256.length, 64);

    const second = await fetchBrollAssetsForQuery('typing', { outDir: dir, limit: 1, excludeUrls: used, fetchImpl: mockFetch });
    assert.equal(second.length, 1);
    assert.ok(second[0]?.downloadUrl.endsWith('242-720.mp4'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('fetchBrollAssetsForQuery falls back to Openverse commercial photos and filters non-modern titles', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-broll-photo-test-'));
  try {
    const fakeJpg = Buffer.alloc(24_000, 0xff);
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.openverse.org/v1/images/')) {
        return new Response(JSON.stringify({
          results: [
            {
              title: 'Vintage newspaper scan 1954',
              url: 'https://example.com/old.jpg',
              foreign_landing_url: 'https://example.com/old',
              width: 1200,
              height: 900,
              license: 'cc0',
              license_version: '1.0'
            },
            {
              title: 'Modern desk coffee workspace',
              url: 'https://example.com/modern.jpg',
              foreign_landing_url: 'https://example.com/modern',
              creator: 'Jane Doe',
              width: 1440,
              height: 1080,
              license: 'by',
              license_version: '2.0'
            }
          ]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === 'https://example.com/modern.jpg') {
        return new Response(fakeJpg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      }
      return new Response('', { status: 404 });
    };

    const assets = await fetchBrollAssetsForQuery('workspace desk', {
      outDir: dir,
      limit: 1,
      preferVideo: false,
      fetchImpl: mockFetch
    });
    assert.equal(assets.length, 1);
    assert.equal(assets[0]?.provider, 'openverse');
    assert.equal(assets[0]?.kind, 'image');
    assert.equal(assets[0]?.author, 'Jane Doe');
    assert.equal(assets[0]?.license, 'CC BY 2.0');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
