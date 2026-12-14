import assert from 'node:assert/strict';
import { productionArtifactSchema, productionRecipes } from '@maxsocial/shared';
import { selectPublishAssets } from '../publishing/publishing.service.js';

const base = { id: 'final', kind: 'video', filename: 'final.mp4', contentType: 'video/mp4', byteSize: 5000,
  storageMode: 'managed_artifact', storageUrl: 'maxsocial-artifact://final', metadata: null, role: 'final_video', reviewStatus: 'approved' };
assert.deepEqual(selectPublishAssets('youtube', [{ ...base, role: 'preview' }]), []);
assert.deepEqual(selectPublishAssets('youtube', [{ ...base, reviewStatus: 'pending' }]), []);
assert.deepEqual(selectPublishAssets('youtube', [{ ...base, reviewStatus: 'rejected' }]), []);
assert.deepEqual(selectPublishAssets('youtube', [{ ...base, role: 'unclassified' }]), []);
assert.equal(selectPublishAssets('youtube', [base])[0]?.assetId, 'final');
assert.equal(selectPublishAssets('youtube', [base])[0]?.deliveryMode, 'manual_upload');
const manifest = { recipeId: 'github-trending-video', recipeVersion: '1.0.0', role: 'final_video', sha256: 'a'.repeat(64), width: 1440, height: 1920, duration: 84, dryRun: false };
assert.equal(productionArtifactSchema.safeParse(manifest).success, true);
for (const patch of [{ dryRun: true }, { sha256: 'invalid' }, { duration: 0 }, { width: undefined }, { recipeVersion: '9.0.0' }]) {
  assert.equal(productionArtifactSchema.safeParse({ ...manifest, ...patch }).success, false);
}
assert.deepEqual(productionRecipes[0].requiredRoles, ['preview', 'final_video']);
console.log('production manifest and publishing approval gate tests passed');
