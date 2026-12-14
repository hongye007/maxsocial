import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeWorkRelease, packagedPlatformsFromItems } from '../dist/index.js';

const at = (minute) => new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString();

test('no packaged platforms means no release yet', () => {
  assert.equal(summarizeWorkRelease({ packagedPlatforms: [], jobs: [] }).phase, 'none');
});

test('held reservation jobs never count as delivery', () => {
  const summary = summarizeWorkRelease({ packagedPlatforms: ['tiktok'], jobs: [{ platform: 'tiktok', status: 'scheduled', provider: 'project_release_hold', createdAt: at(1) }] });
  assert.equal(summary.phase, 'pending');
  assert.equal(summary.pending, 1);
});

test('per-channel packages are aggregated, not only the latest package', () => {
  const summary = summarizeWorkRelease({
    packagedPlatforms: ['tiktok', 'youtube'],
    jobs: [
      { platform: 'tiktok', status: 'published', provider: 'youtube_api', createdAt: at(1) },
      { platform: 'youtube', status: 'published', provider: 'youtube_api', createdAt: at(2) }
    ]
  });
  assert.equal(summary.phase, 'complete');
  assert.equal(summary.published, 2);
});

test('adding a new target moves a complete work back to partial', () => {
  const summary = summarizeWorkRelease({
    packagedPlatforms: ['tiktok', 'youtube', 'xiaohongshu'],
    jobs: [
      { platform: 'tiktok', status: 'published', provider: 'youtube_api', createdAt: at(1) },
      { platform: 'youtube', status: 'published', provider: 'youtube_api', createdAt: at(2) }
    ]
  });
  assert.equal(summary.phase, 'partial');
  assert.equal(summary.pending, 1);
});

test('latest job per platform wins: a retry after failure counts', () => {
  const summary = summarizeWorkRelease({
    packagedPlatforms: ['tiktok'],
    jobs: [
      { platform: 'tiktok', status: 'failed', provider: 'custom', createdAt: at(1) },
      { platform: 'tiktok', status: 'published', provider: 'custom', createdAt: at(5) }
    ]
  });
  assert.equal(summary.phase, 'complete');
});

test('manual handoff needs a receipt URL; cancelled targets are excluded', () => {
  const summary = summarizeWorkRelease({
    packagedPlatforms: ['tiktok', 'youtube'],
    jobs: [
      { platform: 'tiktok', status: 'published', provider: 'manual_handoff', releaseUrl: null, createdAt: at(1) },
      { platform: 'youtube', status: 'cancelled', provider: 'manual_handoff', createdAt: at(2) }
    ]
  });
  assert.equal(summary.required, 1);
  assert.equal(summary.phase, 'pending');
  assert.equal(summary.inProgress, 1);
});

test('platforms are read from package items', () => {
  assert.deepEqual(packagedPlatformsFromItems([{ platform: 'tiktok' }, { nope: 1 }, { platform: 'youtube' }]), ['tiktok', 'youtube']);
  assert.deepEqual(packagedPlatformsFromItems(null), []);
});

import { deriveWorkLifecycle } from '../dist/index.js';
const none = summarizeWorkRelease({ packagedPlatforms: [], jobs: [] });
const pending = summarizeWorkRelease({ packagedPlatforms: ['x'], jobs: [] });
const partial = summarizeWorkRelease({ packagedPlatforms: ['x', 'youtube'], jobs: [{ platform: 'x', status: 'published', provider: 'custom', createdAt: at(1) }] });
const complete = summarizeWorkRelease({ packagedPlatforms: ['x'], jobs: [{ platform: 'x', status: 'published', provider: 'custom', createdAt: at(1) }] });

test('list groups follow finalization and release targets', () => {
  assert.equal(deriveWorkLifecycle({ status: 'editing' }, none).group, 'creating');
  assert.equal(deriveWorkLifecycle({ status: 'approved', finalizedAt: at(1), finalizedVersion: 1 }, none).group, 'ready');
  assert.equal(deriveWorkLifecycle({ status: 'approved', finalizedAt: at(1) }, pending).group, 'ready');
  assert.equal(deriveWorkLifecycle({ status: 'approved', finalizedAt: at(1) }, partial).group, 'publishing');
  assert.equal(deriveWorkLifecycle({ status: 'approved', finalizedAt: at(1) }, complete).group, 'published');
  assert.equal(deriveWorkLifecycle({ status: 'archived', finalizedAt: at(1) }, complete).group, 'archived');
});

test('an open revision request returns the work to creation without hiding published targets', () => {
  const revising = deriveWorkLifecycle({ status: 'editing', finalizedAt: at(1), revisionRequestedAt: at(2), finalizedVersion: 1 }, none);
  assert.equal(revising.creation, 'revising');
  assert.equal(revising.group, 'creating');
  assert.equal(deriveWorkLifecycle({ status: 'editing', finalizedAt: at(1), revisionRequestedAt: at(2) }, partial).group, 'publishing');
});
