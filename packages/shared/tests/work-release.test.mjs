import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isWorkReleaseComplete } from '../dist/index.js';

test('release requires every required delivery to succeed', () => {
  for (const status of ['scheduled', 'publishing', 'failed']) {
    assert.equal(isWorkReleaseComplete([{ status: 'published' }, { status }]), false);
  }
  assert.equal(isWorkReleaseComplete([{ status: 'published' }, { status: 'published' }]), true);
});

test('cancelled deliveries do not block success, but cannot establish it', () => {
  assert.equal(isWorkReleaseComplete([]), false);
  assert.equal(isWorkReleaseComplete([{ status: 'cancelled' }]), false);
  assert.equal(isWorkReleaseComplete([{ status: 'published' }, { status: 'cancelled' }]), true);
});

test('release evidence on a failed job does not imply success', () => {
  assert.equal(isWorkReleaseComplete([{ status: 'failed', releaseUrl: 'https://example.com/post', externalId: '123' }]), false);
});

test('required platform coverage cannot be satisfied by one success or a cancelled missing target', () => {
  const success = { status: 'published', platform: 'youtube', provider: 'manual_handoff', releaseUrl: 'https://evidence.invalid/youtube' };
  const targets = ['youtube', 'tiktok'];
  assert.equal(isWorkReleaseComplete([success], targets), false);
  assert.equal(isWorkReleaseComplete([success, { status: 'cancelled', platform: 'tiktok' }], targets), false);
  assert.equal(isWorkReleaseComplete([success, { status: 'failed', platform: 'tiktok' }], targets), false);
  assert.equal(isWorkReleaseComplete([success, { ...success, platform: 'tiktok', releaseUrl: null }], targets), false);
  assert.equal(isWorkReleaseComplete([success, { ...success, platform: 'tiktok' }], targets), true);
});

test('a successful explicit replacement supersedes only its own failed publish attempt', () => {
  const failed = { id: 'old', publishPackageId: 'pkg', status: 'failed', platform: 'youtube' };
  const replacement = { id: 'new', retryOfJobId: 'old', publishPackageId: 'pkg', status: 'published', platform: 'youtube' };
  assert.equal(isWorkReleaseComplete([failed, replacement], ['youtube']), true);
  assert.equal(isWorkReleaseComplete([failed, { ...replacement, status: 'scheduled' }], ['youtube']), false);
  assert.equal(isWorkReleaseComplete([failed, { ...replacement, platform: 'tiktok' }], ['youtube', 'tiktok']), false);
  assert.equal(isWorkReleaseComplete([failed, { ...replacement, publishPackageId: 'other' }], ['youtube']), false);
});
