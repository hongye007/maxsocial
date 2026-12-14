import assert from 'node:assert/strict';

import {
  deriveChannelPosts,
  derivePublications,
  type LegacyPublishAuditRecord,
  type LegacyPublishJobRecord,
  type LegacyReleaseSnapshotRecord
} from './project-publishing.projector.js';

const t1 = '2026-11-08T01:00:00.000Z';
const t2 = '2026-11-08T02:00:00.000Z';
const t3 = '2026-11-08T03:00:00.000Z';

function snapshot(id: string, platform: string, versionId = `${id}-version`, revisionId = `${id}-revision`): LegacyReleaseSnapshotRecord {
  return {
    id,
    workspaceId: 'workspace-1',
    contentId: 'content-1',
    contentRevisionId: revisionId,
    status: 'ready',
    packageItems: [{
      variantId: `variant-${platform}`,
      variantVersionId: versionId,
      productionTaskId: null,
      platform,
      title: 'Same publish package title',
      body: 'Body',
      reviewStatus: 'approved',
      manualChecklist: [],
      media: []
    }],
    resolvedFileVersionIdsByVariant: { [`variant-${platform}`]: [`file-${versionId}`] },
    createdAt: t1,
    updatedAt: t1
  };
}

function audit(id: string, action: string, metadata: Record<string, unknown>, at = t2): LegacyPublishAuditRecord {
  return { id, action, entityId: id.replace(/^audit-/, ''), metadata, createdAt: at };
}

function job(input: Partial<LegacyPublishJobRecord> & Pick<LegacyPublishJobRecord, 'id' | 'publishPackageId' | 'platform'>): LegacyPublishJobRecord {
  return {
    id: input.id,
    workspaceId: 'workspace-1',
    publishPackageId: input.publishPackageId,
    channelId: input.channelId ?? `channel-${input.platform}`,
    platform: input.platform,
    targetAccount: input.targetAccount ?? `Account ${input.platform}`,
    provider: input.provider ?? 'manual_handoff',
    status: input.status ?? 'scheduled',
    rootJobId: input.rootJobId ?? null,
    retryOfJobId: input.retryOfJobId ?? null,
    failureReason: input.failureReason ?? null,
    releaseUrl: input.releaseUrl ?? null,
    externalId: input.externalId ?? null,
    publishedAt: input.publishedAt ?? null,
    createdAt: input.createdAt ?? t1,
    updatedAt: input.updatedAt ?? t2,
    channel: input.channel === undefined ? {
      id: input.channelId ?? `channel-${input.platform}`,
      platform: input.platform ?? 'unknown',
      accountName: input.targetAccount ?? `Account ${input.platform}`,
      accountHandle: null
    } : input.channel,
    auditEvents: input.auditEvents ?? [],
    metricSnapshots: input.metricSnapshots ?? []
  };
}

const douyinSnapshot = snapshot('package-douyin', 'douyin');
const xhsSnapshot = snapshot('package-xhs', 'xiaohongshu');
const douyinJob = job({
  id: 'job-douyin', publishPackageId: douyinSnapshot.id, platform: 'douyin', status: 'published',
  releaseUrl: 'https://www.douyin.com/video/123', publishedAt: t2,
  auditEvents: [audit('audit-job-douyin', 'publish_handoff.recorded', { evidenceSource: 'operator_reported' })]
});
const xhsJob = job({ id: 'job-xhs', publishPackageId: xhsSnapshot.id, platform: 'xiaohongshu', status: 'publishing' });
const divergent = deriveChannelPosts({
  workspaceId: 'workspace-1', contentId: 'content-1', packages: [xhsSnapshot, douyinSnapshot], jobs: [xhsJob, douyinJob]
});
assert.equal(divergent.channelPosts.find((post) => post.channel.platform === 'douyin')?.state, 'published');
assert.equal(divergent.channelPosts.find((post) => post.channel.platform === 'xiaohongshu')?.state, 'publishing');

const mockJob = job({
  id: 'job-mock', publishPackageId: douyinSnapshot.id, platform: 'douyin', provider: 'controlled_mock_provider',
  status: 'published', publishedAt: t2, releaseUrl: 'https://maxsocial.local/mock/1'
});
const mockResult = derivePublications({ workspaceId: 'workspace-1', packages: [douyinSnapshot], jobs: [mockJob] });
assert.equal(mockResult.publications.length, 0);
assert.equal(mockResult.warnings[0]?.code, 'RECEIPT_EVIDENCE_MISSING');

const manualResult = derivePublications({ workspaceId: 'workspace-1', packages: [douyinSnapshot], jobs: [douyinJob] });
assert.equal(manualResult.publications[0]?.receiptSource, 'operator_reported');
assert.equal(manualResult.publications[0]?.versionPins.contentVersionId, 'package-douyin-version');

const liveJob = job({
  id: 'job-live', publishPackageId: douyinSnapshot.id, platform: 'douyin', provider: 'douyin_adapter', status: 'published',
  externalId: 'external-1', publishedAt: t2,
  auditEvents: [audit('audit-job-live', 'publish_job.external_delivery_live_run', {
    dryRun: false, realDeliveryReady: true, deliveryStatus: 'published'
  })]
});
assert.equal(derivePublications({ workspaceId: 'workspace-1', packages: [douyinSnapshot], jobs: [liveJob] }).publications[0]?.receiptSource, 'adapter');

for (const action of ['publish_job.external_delivery_dry_run', 'publish_job.external_delivery_mock_run', 'publish_job.external_delivery_safe_skip']) {
  const unsafe = job({
    id: `job-${action}`, publishPackageId: douyinSnapshot.id, platform: 'douyin', provider: 'controlled_mock_provider',
    status: 'published', externalId: 'fake', publishedAt: t2,
    auditEvents: [audit(`audit-job-${action}`, action, { dryRun: true, realDeliveryReady: false, deliveryStatus: 'published' })]
  });
  assert.equal(derivePublications({ workspaceId: 'workspace-1', packages: [douyinSnapshot], jobs: [unsafe] }).publications.length, 0);
}

const failed = job({
  id: 'job-root', publishPackageId: douyinSnapshot.id, platform: 'douyin', status: 'failed', failureReason: 'network', updatedAt: t2
});
const retry = job({
  id: 'job-retry', publishPackageId: douyinSnapshot.id, platform: 'douyin', status: 'published', rootJobId: failed.id,
  retryOfJobId: failed.id, releaseUrl: 'https://www.douyin.com/video/retry', publishedAt: t3, createdAt: t2, updatedAt: t3,
  auditEvents: [audit('audit-job-retry', 'publish_handoff.recorded', { evidenceSource: 'operator_reported' }, t3)]
});
const retryResult = deriveChannelPosts({ workspaceId: 'workspace-1', contentId: 'content-1', packages: [douyinSnapshot], jobs: [retry, failed] });
assert.equal(retryResult.attempts.length, 2);
assert.equal(retryResult.attempts.find((attempt) => attempt.id === retry.id)?.rootAttemptId, failed.id);
assert.equal(retryResult.publications[0]?.sourceAttemptId, retry.id);

const oldSnapshot = snapshot('package-old', 'douyin', 'version-old', 'revision-old');
const newSnapshot = { ...snapshot('package-new', 'douyin', 'version-new', 'revision-new'), createdAt: t2, updatedAt: t2 };
const oldJob = job({
  id: 'job-old', publishPackageId: oldSnapshot.id, platform: 'douyin', status: 'published',
  releaseUrl: 'https://www.douyin.com/video/old', publishedAt: t1,
  auditEvents: [audit('audit-job-old', 'publish_handoff.recorded', { evidenceSource: 'operator_reported' }, t1)],
  metricSnapshots: [{ id: 'metric-old', publishJobId: 'job-old', snapshotAt: t2 }]
});
const newJob = job({
  id: 'job-new', publishPackageId: newSnapshot.id, platform: 'douyin', status: 'published',
  releaseUrl: 'https://www.douyin.com/video/new', publishedAt: t3, createdAt: t2, updatedAt: t3,
  auditEvents: [audit('audit-job-new', 'publish_handoff.recorded', { evidenceSource: 'operator_reported' }, t3)]
});
const republish = deriveChannelPosts({ workspaceId: 'workspace-1', contentId: 'content-1', packages: [newSnapshot, oldSnapshot], jobs: [newJob, oldJob] });
assert.equal(republish.publications.length, 2);
assert.equal(republish.publications.find((publication) => publication.sourceAttemptId === oldJob.id)?.metrics.snapshotCount, 1);
assert.equal(republish.publications.find((publication) => publication.sourceAttemptId === newJob.id)?.metrics.snapshotCount, 0);
assert.equal(republish.channelPosts.length, 1, 'Stable variant and channel IDs group republish history without using titles.');
assert.equal(republish.channelPosts[0]?.publication?.sourceAttemptId, newJob.id);

const unattemptedSnapshot = { ...snapshot('package-unattempted', 'douyin', 'version-unattempted', 'revision-new'), createdAt: t3, updatedAt: t3 };
const unattemptedRepublish = deriveChannelPosts({
  workspaceId: 'workspace-1', contentId: 'content-1', packages: [unattemptedSnapshot, oldSnapshot], jobs: [oldJob]
});
assert.equal(unattemptedRepublish.channelPosts.length, 1, 'A newer unattempted snapshot must not duplicate the stable existing channel.');
assert.equal(unattemptedRepublish.channelPosts[0]?.selected.contentVersionId, 'version-unattempted');
assert.equal(unattemptedRepublish.channelPosts[0]?.publication?.sourceAttemptId, oldJob.id, 'Historical publication remains attached while new copy awaits another attempt.');

const invalid = { ...snapshot('package-invalid', 'douyin'), packageItems: { title: 'Same publish package title' } };
const invalidResult = deriveChannelPosts({ workspaceId: 'workspace-1', contentId: 'content-1', packages: [invalid], jobs: [] });
assert.equal(invalidResult.channelPosts.length, 0);
assert.equal(invalidResult.warnings[0]?.code, 'RELEASE_SNAPSHOT_INVALID');

const unresolved = { ...snapshot('package-unresolved', 'douyin'), contentRevisionId: null };
const unresolvedJob = job({
  id: 'job-unresolved', publishPackageId: unresolved.id, platform: 'douyin', status: 'published', externalId: 'external', publishedAt: t2,
  auditEvents: [audit('audit-job-unresolved', 'publish_handoff.recorded', { evidenceSource: 'operator_reported' })]
});
assert.equal(derivePublications({ workspaceId: 'workspace-1', packages: [unresolved], jobs: [unresolvedJob] }).warnings[0]?.code, 'VERSION_PINS_UNRESOLVED');

console.log('project publishing projector tests passed');
const heldSnapshot = { ...snapshot('package-held', 'youtube'), status: 'draft' };
const heldProjection = deriveChannelPosts({ workspaceId: 'workspace-1', contentId: 'content-1', packages: [heldSnapshot],
  jobs: [job({ id: 'held-job', publishPackageId: heldSnapshot.id, platform: 'youtube', provider: 'project_release_hold', status: 'scheduled' })] });
assert.equal(heldProjection.channelPosts[0]?.state, 'draft');
assert.equal(heldProjection.publications.length, 0);
