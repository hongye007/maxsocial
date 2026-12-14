import assert from 'node:assert/strict';
import { isPackageFrozen, releaseSafeProjectStatus, RELEASE_HOLD_PROVIDER } from './release-freeze.js';

// Draft package with only held jobs stays editable.
assert.equal(isPackageFrozen({ status: 'draft', jobs: [{ status: 'scheduled', provider: RELEASE_HOLD_PROVIDER }] }), false);
assert.equal(isPackageFrozen({ status: 'draft', jobs: [] }), false);
// Confirmed or archived packages are frozen.
assert.equal(isPackageFrozen({ status: 'ready', jobs: [] }), true);
assert.equal(isPackageFrozen({ status: 'archived', jobs: [] }), true);
// Any real job freezes the package, cancelled ones do not.
assert.equal(isPackageFrozen({ status: 'draft', jobs: [{ status: 'published', provider: 'manual_handoff' }] }), true);
assert.equal(isPackageFrozen({ status: 'draft', jobs: [{ status: 'cancelled', provider: 'manual_handoff' }] }), false);

// Before release, project status follows copy operations.
assert.equal(releaseSafeProjectStatus(false, 'editing'), 'editing');
assert.equal(releaseSafeProjectStatus(false, 'reviewing'), 'reviewing');
// In release, the creative lifecycle never moves backwards.
assert.equal(releaseSafeProjectStatus(true, 'editing'), undefined);
assert.equal(releaseSafeProjectStatus(true, 'reviewing'), undefined);
assert.equal(releaseSafeProjectStatus(true, 'approved'), 'approved');

console.log('release-freeze tests passed');
