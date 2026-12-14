import { createHash } from 'node:crypto';

import { handoffItemsSchema } from '../publishing/manual-handoff.js';
import {
  derivePublications,
  type LegacyPublishJobRecord,
  type LegacyReleaseSnapshotRecord
} from './project-publishing.projector.js';

export type InventoryClassification = 'mapped' | 'ambiguous' | 'orphaned';

export type MigrationInventoryJob = {
  publishJobId: string;
  channelId: string | null;
  platform: string | null;
  rootJobId: string;
  retryOfJobId: string | null;
  classification: InventoryClassification;
  reasonCodes: string[];
};

export type MigrationInventoryEntry = {
  publishPackageId: string;
  contentProjectId: string;
  variantVersionIds: string[];
  fileVersionIds: string[];
  publishJobIds: string[];
  channelIds: string[];
  rootJobIds: string[];
  classification: InventoryClassification;
  reasonCodes: string[];
  jobs: MigrationInventoryJob[];
};

export type MigrationInventoryReport = {
  schemaVersion: 'maxsocial.project-workspace-migration-inventory.v1';
  workspaceId: string;
  generatedAt: string;
  inputDigest: string;
  summary: {
    packageCount: number;
    packages: Record<InventoryClassification, number>;
    jobCount: number;
    jobs: Record<InventoryClassification, number>;
  };
  packages: MigrationInventoryEntry[];
  unattachedJobs: MigrationInventoryJob[];
};

export function createMigrationInventory(input: {
  workspaceId: string;
  packages: LegacyReleaseSnapshotRecord[];
  jobs: LegacyPublishJobRecord[];
  generatedAt?: Date | string;
}): MigrationInventoryReport {
  const orderedPackages = [...input.packages].sort((left, right) => left.id.localeCompare(right.id));
  const orderedJobs = [...input.jobs].sort((left, right) => left.id.localeCompare(right.id));
  const packageIds = new Set(orderedPackages.map((item) => item.id));
  const jobIds = new Set(orderedJobs.map((item) => item.id));
  const entries = orderedPackages.map((snapshot) => inventoryPackage(input.workspaceId, snapshot, orderedJobs, jobIds));
  const unattachedJobs = orderedJobs.filter((job) => !packageIds.has(job.publishPackageId)).map((job) => inventoryJob({
    workspaceId: input.workspaceId,
    job,
    snapshot: null,
    jobIds
  }));
  const allJobs = [...entries.flatMap((entry) => entry.jobs), ...unattachedJobs];
  const digestInput = {
    workspaceId: input.workspaceId,
    packages: entries,
    unattachedJobs
  };
  return {
    schemaVersion: 'maxsocial.project-workspace-migration-inventory.v1',
    workspaceId: input.workspaceId,
    generatedAt: toIso(input.generatedAt ?? new Date()),
    inputDigest: stableDigest(digestInput),
    summary: {
      packageCount: entries.length,
      packages: counts(entries),
      jobCount: allJobs.length,
      jobs: counts(allJobs)
    },
    packages: entries,
    unattachedJobs
  };
}

export function migrationInventoryMarkdown(report: MigrationInventoryReport): string {
  const lines = [
    '# Project Workspace Migration Inventory',
    '',
    `- Schema: \`${report.schemaVersion}\``,
    `- Workspace: \`${report.workspaceId}\``,
    `- Generated: ${report.generatedAt}`,
    `- Input digest: \`${report.inputDigest}\``,
    `- Packages: ${report.summary.packageCount} (mapped ${report.summary.packages.mapped}, ambiguous ${report.summary.packages.ambiguous}, orphaned ${report.summary.packages.orphaned})`,
    `- Jobs: ${report.summary.jobCount} (mapped ${report.summary.jobs.mapped}, ambiguous ${report.summary.jobs.ambiguous}, orphaned ${report.summary.jobs.orphaned})`,
    '',
    '| Package | Content | Classification | Jobs | Channels | Reasons |',
    '| --- | --- | --- | ---: | --- | --- |'
  ];
  for (const entry of report.packages) {
    lines.push(`| \`${entry.publishPackageId}\` | \`${entry.contentProjectId}\` | ${entry.classification} | ${entry.publishJobIds.length} | ${entry.channelIds.map((id) => `\`${id}\``).join(', ') || '—'} | ${entry.reasonCodes.join(', ') || '—'} |`);
  }
  if (report.unattachedJobs.length) {
    lines.push('', '## Unattached Jobs', '', '| Job | Classification | Reasons |', '| --- | --- | --- |');
    for (const job of report.unattachedJobs) lines.push(`| \`${job.publishJobId}\` | ${job.classification} | ${job.reasonCodes.join(', ')} |`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function inventoryPackage(
  workspaceId: string,
  snapshot: LegacyReleaseSnapshotRecord,
  allJobs: LegacyPublishJobRecord[],
  jobIds: Set<string>
): MigrationInventoryEntry {
  const reasons = new Set<string>();
  if (snapshot.workspaceId !== workspaceId) reasons.add('WORKSPACE_SCOPE_VIOLATION');
  if (!snapshot.contentId) reasons.add('CONTENT_PROJECT_ID_MISSING');
  if (!snapshot.contentRevisionId) reasons.add('CONTENT_REVISION_PIN_MISSING');
  const parsed = handoffItemsSchema.safeParse(snapshot.packageItems);
  if (!parsed.success || !parsed.data.length) reasons.add('PACKAGE_ITEMS_INVALID');
  const variantVersionIds = parsed.success
    ? [...new Set(parsed.data.flatMap((item) => item.variantVersionId ?? []))].sort()
    : [];
  if (parsed.success && parsed.data.some((item) => !item.variantVersionId)) reasons.add('CONTENT_VERSION_PIN_MISSING');
  const duplicateTargets = parsed.success
    ? parsed.data.some((item, index, items) => items.findIndex((candidate) => candidate.platform === item.platform) !== index)
    : false;
  if (duplicateTargets) reasons.add('PLATFORM_ITEM_AMBIGUOUS');
  const fileVersionIds = [...new Set(Object.values(snapshot.resolvedFileVersionIdsByVariant ?? {}).flat())].sort();
  const jobs = allJobs.filter((job) => job.publishPackageId === snapshot.id)
    .map((job) => inventoryJob({ workspaceId, job, snapshot, jobIds }));
  for (const job of jobs) {
    if (job.classification !== 'mapped') job.reasonCodes.forEach((reason) => reasons.add(reason));
  }
  return {
    publishPackageId: snapshot.id,
    contentProjectId: snapshot.contentId,
    variantVersionIds,
    fileVersionIds,
    publishJobIds: jobs.map((job) => job.publishJobId),
    channelIds: [...new Set(jobs.flatMap((job) => job.channelId ?? []))].sort(),
    rootJobIds: [...new Set(jobs.map((job) => job.rootJobId))].sort(),
    classification: classify(reasons),
    reasonCodes: [...reasons].sort(),
    jobs
  };
}

function inventoryJob(input: {
  workspaceId: string;
  job: LegacyPublishJobRecord;
  snapshot: LegacyReleaseSnapshotRecord | null;
  jobIds: Set<string>;
}): MigrationInventoryJob {
  const reasons = new Set<string>();
  const { job, snapshot } = input;
  if (job.workspaceId !== input.workspaceId) reasons.add('WORKSPACE_SCOPE_VIOLATION');
  if (!snapshot) reasons.add('PUBLISH_PACKAGE_MISSING');
  if (!job.channelId) reasons.add('CHANNEL_ID_MISSING');
  if (!job.channel?.platform && !job.platform) reasons.add('PLATFORM_MISSING');
  if (job.retryOfJobId && !input.jobIds.has(job.retryOfJobId)) reasons.add('RETRY_PARENT_MISSING');
  if (job.rootJobId && !input.jobIds.has(job.rootJobId)) reasons.add('RETRY_ROOT_MISSING');
  if (snapshot) {
    const parsed = handoffItemsSchema.safeParse(snapshot.packageItems);
    const platform = job.channel?.platform ?? job.platform;
    if (!parsed.success || parsed.data.filter((item) => item.platform === platform).length !== 1) reasons.add('RELEASE_ITEM_UNRESOLVED');
    if (job.status === 'published') {
      const result = derivePublications({ workspaceId: input.workspaceId, packages: [snapshot], jobs: [job] });
      if (!result.publications.length) result.warnings.forEach((warning) => reasons.add(warning.code));
    }
  }
  return {
    publishJobId: job.id,
    channelId: job.channelId,
    platform: job.channel?.platform ?? job.platform,
    rootJobId: job.rootJobId ?? job.retryOfJobId ?? job.id,
    retryOfJobId: job.retryOfJobId,
    classification: classify(reasons),
    reasonCodes: [...reasons].sort()
  };
}

function classify(reasons: Set<string>): InventoryClassification {
  const orphanReasons = new Set([
    'WORKSPACE_SCOPE_VIOLATION',
    'CONTENT_PROJECT_ID_MISSING',
    'CONTENT_REVISION_PIN_MISSING',
    'CONTENT_VERSION_PIN_MISSING',
    'PACKAGE_ITEMS_INVALID',
    'PUBLISH_PACKAGE_MISSING',
    'RETRY_PARENT_MISSING',
    'RETRY_ROOT_MISSING',
    'VERSION_PINS_UNRESOLVED',
    'RELEASE_SNAPSHOT_MISSING'
  ]);
  if ([...reasons].some((reason) => orphanReasons.has(reason))) return 'orphaned';
  return reasons.size ? 'ambiguous' : 'mapped';
}

function counts(items: Array<{ classification: InventoryClassification }>): Record<InventoryClassification, number> {
  return {
    mapped: items.filter((item) => item.classification === 'mapped').length,
    ambiguous: items.filter((item) => item.classification === 'ambiguous').length,
    orphaned: items.filter((item) => item.classification === 'orphaned').length
  };
}

function stableDigest(value: unknown) {
  const canonical = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(canonical);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => [key, canonical(child)]));
    return item;
  };
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

function toIso(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
