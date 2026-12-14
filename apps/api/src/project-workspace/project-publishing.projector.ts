import type {
  ChannelPostView,
  ProjectCompatibilityInfo,
  PublicationView,
  PublishAttemptView
} from '@maxsocial/shared';

import { handoffItemsSchema } from '../publishing/manual-handoff.js';

export type LegacyReleaseSnapshotRecord = {
  id: string;
  workspaceId: string;
  contentId: string;
  contentRevisionId: string | null;
  status: string;
  packageItems: unknown;
  resolvedFileVersionIdsByVariant?: Record<string, string[]>;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export type LegacyPublishAuditRecord = {
  id: string;
  action: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: Date | string;
};

export type LegacyPublishMetricRecord = {
  id: string;
  publishJobId: string;
  snapshotAt: Date | string;
};

export type LegacyPublishJobRecord = {
  id: string;
  workspaceId: string;
  publishPackageId: string;
  channelId: string | null;
  platform: string | null;
  targetAccount: string | null;
  provider: string;
  status: string;
  rootJobId: string | null;
  retryOfJobId: string | null;
  failureReason: string | null;
  releaseUrl: string | null;
  externalId: string | null;
  publishedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  channel: {
    id: string;
    platform: string;
    accountName: string;
    accountHandle: string | null;
  } | null;
  auditEvents: LegacyPublishAuditRecord[];
  metricSnapshots: LegacyPublishMetricRecord[];
};

export type LegacyValidationRecord = {
  variantId: string;
  status: string;
  issues: unknown;
  validatedAt: Date | string;
};

export type PublishingProjectionWarning = {
  code: string;
  message: string;
  sourceId: string;
};

export type PublicationProjection = {
  publications: PublicationView[];
  warnings: PublishingProjectionWarning[];
};

export type ChannelPostProjection = {
  channelPosts: ChannelPostView[];
  publications: PublicationView[];
  attempts: PublishAttemptView[];
  warnings: PublishingProjectionWarning[];
};

type ParsedReleaseItem = {
  snapshot: LegacyReleaseSnapshotRecord;
  variantId: string;
  platform: string;
  contentVersionId: string | null;
  fileVersionIds: string[];
};

function derivePublishAttempts(jobs: LegacyPublishJobRecord[]): PublishAttemptView[] {
  return stableJobs(jobs).map((job) => ({
    id: job.id,
    rootAttemptId: job.rootJobId ?? job.retryOfJobId ?? job.id,
    retryOfAttemptId: job.retryOfJobId,
    provider: job.provider,
    status: attemptStatus(job.status),
    progress: stableAudits(job.auditEvents).slice(-100).map((event) => ({
      step: event.action,
      status: progressStatus(event.action),
      at: toIso(event.createdAt)
    })),
    failure: job.failureReason ? { code: 'PUBLISH_ATTEMPT_FAILED', message: job.failureReason } : null,
    startedAt: ['publishing', 'published', 'failed'].includes(job.status) ? toIso(job.createdAt) : null,
    completedAt: ['published', 'failed', 'cancelled'].includes(job.status) ? toIso(job.updatedAt) : null
  }));
}

export function derivePublications(input: {
  workspaceId: string;
  packages: LegacyReleaseSnapshotRecord[];
  jobs: LegacyPublishJobRecord[];
}): PublicationProjection {
  const warnings: PublishingProjectionWarning[] = [];
  const packageMap = new Map(input.packages.map((snapshot) => [snapshot.id, snapshot]));
  const publications: PublicationView[] = [];

  for (const job of stableJobs(input.jobs)) {
    if (job.workspaceId !== input.workspaceId) {
      warnings.push(warning('WORKSPACE_SCOPE_VIOLATION', 'Publish job crosses the requested workspace boundary.', job.id));
      continue;
    }
    if (job.status !== 'published') continue;

    const snapshot = packageMap.get(job.publishPackageId);
    if (!snapshot || snapshot.workspaceId !== input.workspaceId) {
      warnings.push(warning('RELEASE_SNAPSHOT_MISSING', 'Published attempt has no in-scope ReleaseSnapshot.', job.id));
      continue;
    }

    const itemResult = releaseItemForJob(snapshot, job);
    if (!itemResult.item) {
      warnings.push(warning(itemResult.code, itemResult.message, snapshot.id));
      continue;
    }
    const item = itemResult.item;
    if (!snapshot.contentRevisionId || !item.contentVersionId) {
      warnings.push(warning('VERSION_PINS_UNRESOLVED', 'Publication requires exact ContentRevision and ContentVersion pins.', job.id));
      continue;
    }
    if (!job.publishedAt || (!validHttpsUrl(job.releaseUrl) && !nonEmpty(job.externalId))) {
      warnings.push(warning('RECEIPT_REQUIRED', 'Published status without a valid platform receipt is only an attempt.', job.id));
      continue;
    }

    const receiptSource = verifiedReceiptSource(job);
    if (!receiptSource) {
      warnings.push(warning('RECEIPT_EVIDENCE_MISSING', 'A valid receipt requires operator-reported or live adapter audit evidence.', job.id));
      continue;
    }

    const metrics = [...job.metricSnapshots].sort((left, right) => compareDateThenId(left.snapshotAt, left.id, right.snapshotAt, right.id));
    const latestMetric = metrics.at(-1) ?? null;
    publications.push({
      id: `publication:${job.id}`,
      sourceAttemptId: job.id,
      receiptSource,
      releaseUrl: validHttpsUrl(job.releaseUrl) ? job.releaseUrl : null,
      externalId: nonEmpty(job.externalId) ? job.externalId : null,
      publishedAt: toIso(job.publishedAt),
      versionPins: {
        contentRevisionId: snapshot.contentRevisionId,
        contentVersionId: item.contentVersionId,
        fileVersionIds: item.fileVersionIds,
        releaseSnapshotId: snapshot.id
      },
      metrics: {
        latestSnapshotId: latestMetric?.id ?? null,
        latestSnapshotAt: latestMetric ? toIso(latestMetric.snapshotAt) : null,
        snapshotCount: metrics.length,
        href: `/workspaces/${input.workspaceId}/publish-jobs/${job.id}/metrics`
      }
    });
  }

  return { publications: publications.sort((left, right) => left.publishedAt.localeCompare(right.publishedAt) || left.id.localeCompare(right.id)), warnings };
}

export function deriveChannelPosts(input: {
  workspaceId: string;
  contentId: string;
  packages: LegacyReleaseSnapshotRecord[];
  jobs: LegacyPublishJobRecord[];
  validations?: LegacyValidationRecord[];
}): ChannelPostProjection {
  const packages = input.packages.filter((snapshot) => snapshot.contentId === input.contentId);
  const jobs = input.jobs.filter((job) => packages.some((snapshot) => snapshot.id === job.publishPackageId));
  const attempts = derivePublishAttempts(jobs);
  const publicationProjection = derivePublications({ workspaceId: input.workspaceId, packages, jobs });
  const attemptMap = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const publicationMap = new Map(publicationProjection.publications.map((publication) => [publication.sourceAttemptId, publication]));
  const warnings = [...publicationProjection.warnings];
  const groups = new Map<string, { item: ParsedReleaseItem; jobs: LegacyPublishJobRecord[]; compatibility: ProjectCompatibilityInfo }>();

  for (const snapshot of [...packages].sort((left, right) => compareDateThenId(left.createdAt, left.id, right.createdAt, right.id))) {
    const parsed = parseReleaseItems(snapshot);
    if (!parsed.items.length) warnings.push(warning(parsed.code, parsed.message, snapshot.id));
    for (const item of parsed.items) {
      const matchingJobs = stableJobs(jobs.filter((job) => job.publishPackageId === snapshot.id && jobPlatform(job) === item.platform));
      if (!matchingJobs.length) addGroup(groups, `snapshot:${snapshot.id}:${item.variantId}`, item, [], compatibility('derived', [snapshot.id]));
      for (const job of matchingJobs) {
        const stableChannelId = job.channelId ?? job.channel?.id ?? null;
        const root = job.rootJobId ?? job.retryOfJobId ?? job.id;
        const key = stableChannelId
          ? `channel:${stableChannelId}:variant:${item.variantId}`
          : `attempt-lineage:${root}:variant:${item.variantId}`;
        const provenance = stableChannelId
          ? compatibility('derived', [snapshot.id, job.id])
          : compatibility('ambiguous', [snapshot.id, job.id], 'CHANNEL_ID_MISSING', 'A stable ChannelPost identity requires a channel ID.');
        addGroup(groups, key, item, [job], provenance);
      }
    }
  }

  for (const [key, group] of [...groups]) {
    if (!key.startsWith('snapshot:')) continue;
    const candidates = [...groups.entries()].filter(([candidateKey, candidate]) =>
      !candidateKey.startsWith('snapshot:')
      && candidate.item.variantId === group.item.variantId
      && candidate.item.platform === group.item.platform
    );
    if (candidates.length !== 1) continue;
    const [candidateKey] = candidates[0]!;
    addGroup(groups, candidateKey, group.item, [], group.compatibility);
    groups.delete(key);
  }

  const validations = input.validations ?? [];
  const channelPosts = [...groups.entries()].map(([key, group]) => {
    const orderedJobs = stableJobs(group.jobs);
    const latestJob = orderedJobs.at(-1) ?? null;
    const latestAttempt = latestJob ? attemptMap.get(latestJob.id) ?? null : null;
    const publications = orderedJobs.flatMap((job) => publicationMap.get(job.id) ?? []);
    const publication = publications.at(-1) ?? null;
    const validation = latestValidation(validations, group.item.variantId);
    const channel = latestJob?.channel ?? null;
    return {
      id: `channel-post:${key}`,
      contentId: input.contentId,
      channel: {
        id: latestJob?.channelId ?? channel?.id ?? null,
        platform: group.item.platform,
        accountName: channel?.accountName ?? latestJob?.targetAccount ?? null,
        accountHandle: channel?.accountHandle ?? null
      },
      contentType: 'unknown',
      state: channelPostState(latestJob, publication),
      selected: {
        contentRevisionId: group.item.snapshot.contentRevisionId ?? `unresolved:${group.item.snapshot.id}`,
        contentVariantId: group.item.variantId,
        contentVersionId: group.item.contentVersionId,
        fileVersionIds: group.item.fileVersionIds
      },
      validation: validationView(validation),
      latestAttempt,
      publication,
      attemptCount: orderedJobs.length,
      historyHref: `/workspaces/${input.workspaceId}/contents/${input.contentId}/channel-posts/${encodeURIComponent(key)}/history`,
      compatibility: group.compatibility
    } satisfies ChannelPostView;
  }).sort((left, right) => left.id.localeCompare(right.id));

  return { channelPosts, publications: publicationProjection.publications, attempts, warnings };
}

function parseReleaseItems(snapshot: LegacyReleaseSnapshotRecord): { items: ParsedReleaseItem[]; code: string; message: string } {
  const parsed = handoffItemsSchema.safeParse(snapshot.packageItems);
  if (!parsed.success) return { items: [], code: 'RELEASE_SNAPSHOT_INVALID', message: 'ReleaseSnapshot packageItems failed schema validation.' };
  const items = parsed.data.flatMap((item) => {
    if (!item.variantId || !item.platform) return [];
    return [{
      snapshot,
      variantId: item.variantId,
      platform: item.platform,
      contentVersionId: item.variantVersionId ?? null,
      fileVersionIds: [...new Set(snapshot.resolvedFileVersionIdsByVariant?.[item.variantId] ?? [])].sort()
    }];
  });
  return { items, code: 'RELEASE_SNAPSHOT_EMPTY', message: 'ReleaseSnapshot contains no usable platform items.' };
}

function releaseItemForJob(snapshot: LegacyReleaseSnapshotRecord, job: LegacyPublishJobRecord) {
  const parsed = parseReleaseItems(snapshot);
  if (!parsed.items.length) return { item: null, code: parsed.code, message: parsed.message };
  const matches = parsed.items.filter((item) => item.platform === jobPlatform(job));
  if (matches.length !== 1) return { item: null, code: 'RELEASE_ITEM_AMBIGUOUS', message: 'Publish attempt must resolve to exactly one platform item.' };
  return { item: matches[0], code: '', message: '' };
}

function verifiedReceiptSource(job: LegacyPublishJobRecord): PublicationView['receiptSource'] | null {
  for (const event of stableAudits(job.auditEvents).reverse()) {
    if (event.entityId !== job.id) continue;
    const metadata = record(event.metadata);
    if (job.provider === 'manual_handoff' && event.action === 'publish_handoff.recorded' && metadata?.evidenceSource === 'operator_reported') {
      return 'operator_reported';
    }
    if (event.action === 'publish_job.external_delivery_live_run' && metadata?.dryRun === false && metadata.realDeliveryReady === true && metadata.deliveryStatus === 'published') {
      return 'adapter';
    }
  }
  return null;
}

function addGroup(
  groups: Map<string, { item: ParsedReleaseItem; jobs: LegacyPublishJobRecord[]; compatibility: ProjectCompatibilityInfo }>,
  key: string,
  item: ParsedReleaseItem,
  jobs: LegacyPublishJobRecord[],
  provenance: ProjectCompatibilityInfo
) {
  const current = groups.get(key);
  if (!current) groups.set(key, { item, jobs, compatibility: provenance });
  else {
    current.item = laterItem(current.item, item);
    current.jobs.push(...jobs);
    current.compatibility.sourceEntityIds = [...new Set([...current.compatibility.sourceEntityIds, ...provenance.sourceEntityIds])].sort();
    current.compatibility.warnings = [...current.compatibility.warnings, ...provenance.warnings];
    if (provenance.mode === 'ambiguous') current.compatibility.mode = 'ambiguous';
  }
}

function laterItem(left: ParsedReleaseItem, right: ParsedReleaseItem): ParsedReleaseItem {
  return compareDateThenId(left.snapshot.createdAt, left.snapshot.id, right.snapshot.createdAt, right.snapshot.id) <= 0 ? right : left;
}

function latestValidation(validations: LegacyValidationRecord[], variantId: string) {
  return validations.filter((item) => item.variantId === variantId)
    .sort((left, right) => compareDateThenId(left.validatedAt, left.variantId, right.validatedAt, right.variantId)).at(-1) ?? null;
}

function validationView(validation: LegacyValidationRecord | null): ChannelPostView['validation'] {
  if (!validation) return { status: 'not_run' as const, issues: [], validatedAt: null };
  const issues = Array.isArray(validation.issues) ? validation.issues.flatMap((issue) => {
    const value = record(issue);
    return value && typeof value.message === 'string' ? [{
      field: typeof value.field === 'string' && value.field ? value.field : 'content',
      code: typeof value.code === 'string' && value.code ? value.code : 'VALIDATION_ISSUE',
      message: value.message
    }] : [];
  }) : [];
  const status: ChannelPostView['validation']['status'] = validation.status === 'passed'
    ? 'passed'
    : validation.status === 'blocked'
      ? 'blocked'
      : 'stale';
  return { status, issues, validatedAt: toIso(validation.validatedAt) };
}

function channelPostState(job: LegacyPublishJobRecord | null, publication: PublicationView | null): ChannelPostView['state'] {
  if (job?.provider === 'project_release_hold') return 'draft';
  if (publication) return 'published';
  if (!job) return 'ready';
  if (job.status === 'scheduled') return 'ready';
  if (job.status === 'publishing') return 'publishing';
  if (job.status === 'failed' || job.status === 'published') return 'failed';
  if (job.status === 'cancelled') return 'archived';
  return 'draft';
}

function attemptStatus(status: string): PublishAttemptView['status'] {
  return ['scheduled', 'publishing', 'published', 'failed', 'cancelled'].includes(status)
    ? status as PublishAttemptView['status']
    : 'failed';
}

function progressStatus(action: string) {
  if (action.includes('failed') || action.includes('safe_skip')) return 'failed';
  if (action.includes('recorded') || action.includes('live_run')) return 'completed';
  return 'observed';
}

function compatibility(
  mode: ProjectCompatibilityInfo['mode'],
  sourceEntityIds: string[],
  warningCode?: string,
  warningMessage?: string
): ProjectCompatibilityInfo {
  return {
    mode,
    sourceEntityType: 'PublishPackage/PublishJob',
    sourceEntityIds: [...new Set(sourceEntityIds)].sort(),
    warnings: warningCode && warningMessage ? [{ code: warningCode, message: warningMessage }] : []
  };
}

function warning(code: string, message: string, sourceId: string): PublishingProjectionWarning {
  return { code, message, sourceId };
}

function jobPlatform(job: LegacyPublishJobRecord): string | null {
  return job.channel?.platform ?? job.platform;
}

function stableJobs(jobs: LegacyPublishJobRecord[]) {
  return [...jobs].sort((left, right) => compareDateThenId(left.createdAt, left.id, right.createdAt, right.id));
}

function stableAudits(events: LegacyPublishAuditRecord[]) {
  return [...events].sort((left, right) => compareDateThenId(left.createdAt, left.id, right.createdAt, right.id));
}

function compareDateThenId(leftDate: Date | string, leftId: string, rightDate: Date | string, rightId: string) {
  return toIso(leftDate).localeCompare(toIso(rightDate)) || leftId.localeCompare(rightId);
}

function validHttpsUrl(value: string | null): value is string {
  if (!value) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function nonEmpty(value: string | null): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
