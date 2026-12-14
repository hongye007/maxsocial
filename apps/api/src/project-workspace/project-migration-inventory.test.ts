import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  createMigrationInventory,
  migrationInventoryMarkdown
} from './project-migration-inventory.js';
import type {
  LegacyPublishJobRecord,
  LegacyReleaseSnapshotRecord
} from './project-publishing.projector.js';

const now = '2026-11-08T00:00:00.000Z';

function snapshot(id: string, overrides: Partial<LegacyReleaseSnapshotRecord> = {}): LegacyReleaseSnapshotRecord {
  return {
    id, workspaceId: 'workspace-1', contentId: `content-${id}`, contentRevisionId: `revision-${id}`,
    status: 'ready', createdAt: now, updatedAt: now,
    packageItems: [{
      variantId: `variant-${id}`, variantVersionId: `version-${id}`, productionTaskId: `task-${id}`,
      platform: 'douyin', title: 'Same publish package title', body: 'Body', reviewStatus: 'approved',
      manualChecklist: [], media: []
    }],
    resolvedFileVersionIdsByVariant: { [`variant-${id}`]: [`file-${id}`] },
    ...overrides
  };
}

function job(id: string, packageId: string, overrides: Partial<LegacyPublishJobRecord> = {}): LegacyPublishJobRecord {
  return {
    id, workspaceId: 'workspace-1', publishPackageId: packageId, channelId: `channel-${id}`,
    platform: 'douyin', targetAccount: 'Account', provider: 'manual_handoff', status: 'scheduled',
    rootJobId: null, retryOfJobId: null, failureReason: null, releaseUrl: null, externalId: null,
    publishedAt: null, createdAt: now, updatedAt: now,
    channel: { id: `channel-${id}`, platform: 'douyin', accountName: 'Account', accountHandle: null },
    auditEvents: [], metricSnapshots: [], ...overrides
  };
}

const mapped = snapshot('mapped');
const mock = snapshot('mock');
const broken = snapshot('broken', { contentRevisionId: null });
const mappedJob = job('job-mapped', mapped.id);
const mockJob = job('job-mock', mock.id, {
  provider: 'controlled_mock_provider', status: 'published', publishedAt: now,
  releaseUrl: 'https://maxsocial.local/mock/job-mock'
});
const unattached = job('job-unattached', 'missing-package');
const input = {
  workspaceId: 'workspace-1', packages: [broken, mock, mapped], jobs: [unattached, mockJob, mappedJob], generatedAt: now
};
const first = createMigrationInventory(input);
const second = createMigrationInventory({ ...input, packages: [mapped, broken, mock], jobs: [mappedJob, unattached, mockJob], generatedAt: '2026-11-08T01:00:00.000Z' });

assert.equal(first.summary.packageCount, 3);
assert.equal(first.summary.packages.mapped, 1);
assert.equal(first.summary.packages.ambiguous, 1);
assert.equal(first.summary.packages.orphaned, 1);
assert.equal(first.summary.jobCount, 3);
assert.equal(first.summary.jobs.mapped, 1);
assert.equal(first.summary.jobs.ambiguous, 1);
assert.equal(first.summary.jobs.orphaned, 1);
assert.equal(first.inputDigest, second.inputDigest, 'Input ordering and report time must not change the inventory digest.');
assert.deepEqual(first.packages.map((entry) => entry.publishPackageId), ['broken', 'mapped', 'mock']);
assert.equal(first.packages.find((entry) => entry.publishPackageId === 'mock')?.reasonCodes.includes('RECEIPT_EVIDENCE_MISSING'), true);
assert.equal(first.unattachedJobs[0]?.reasonCodes.includes('PUBLISH_PACKAGE_MISSING'), true);
assert.equal(first.summary.packageCount, Object.values(first.summary.packages).reduce((sum, count) => sum + count, 0));
assert.equal(first.summary.jobCount, Object.values(first.summary.jobs).reduce((sum, count) => sum + count, 0));

const markdown = migrationInventoryMarkdown(first);
assert.match(markdown, /mapped 1, ambiguous 1, orphaned 1/);
assert.match(markdown, /job-unattached/);

const cliSource = readFileSync(new URL('../../../../scripts/project-workspace-inventory.mts', import.meta.url), 'utf8');
const databaseOperations = [...cliSource.matchAll(/db\.\w+\.(\w+)\(/g)].map((match) => match[1]);
assert.ok(databaseOperations.length > 0);
assert.deepEqual([...new Set(databaseOperations)], ['findMany'], 'Inventory database access must remain read-only.');

console.log('read-only migration inventory determinism and conservation tests passed');
