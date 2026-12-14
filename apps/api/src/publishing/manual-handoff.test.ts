import assert from 'node:assert/strict';
import { prepareManualHandoffInputSchema, recordManualHandoffInputSchema, requiredPublishPlatforms } from '@maxsocial/shared';
import { handoffItemsSchema, nativeHandoffUrl, manualHandoffNextStatus } from './manual-handoff.js';

assert.equal(prepareManualHandoffInputSchema.safeParse({ targets: [{ platform: 'youtube', channelId: 'a' }] }).success, false);
assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'No URL' }).success, false);
assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'failed', note: 'No failure reason' }).success, false);
for (const releaseUrl of ['javascript:alert(1)', 'file:///tmp/evidence', 'ftp://example.com/proof']) {
  assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'test', releaseUrl }).success, false);
}
assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'published', note: 'Operator report', releaseUrl: 'https://evidence.invalid/simulated' }).success, true);
assert.equal(nativeHandoffUrl('youtube', { nativeDestination: 'javascript:alert(1)' }), 'https://studio.youtube.com/');
assert.equal(nativeHandoffUrl('tiktok', null), 'https://www.tiktok.com/tiktokstudio');
assert.equal(nativeHandoffUrl('custom', null), null);
assert.deepEqual(requiredPublishPlatforms([{ platform: 'youtube' }], ['youtube', 'tiktok']), ['youtube', 'tiktok']);
assert.equal(handoffItemsSchema.safeParse([{ platform: 'youtube', title: 'Untraceable payload' }]).success, false);
console.log('manual handoff contract tests passed');

assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'cancel', note: 'Cancel stale local handoff' }).success, true);
assert.equal(recordManualHandoffInputSchema.safeParse({ confirmation: 'RECORD_MANUAL_HANDOFF', action: 'cancel', note: '' }).success, false);
for (const status of ['scheduled', 'failed', 'cancelled']) assert.equal(manualHandoffNextStatus(status, 'cancel'), 'cancelled');
for (const status of ['publishing', 'published']) assert.equal(manualHandoffNextStatus(status, 'cancel'), null);
