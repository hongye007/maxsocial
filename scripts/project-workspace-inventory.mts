import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { PrismaClient } from '../packages/db/src/index.js';
import { handoffItemsSchema } from '../apps/api/src/publishing/manual-handoff.js';
import {
  createMigrationInventory,
  migrationInventoryMarkdown
} from '../apps/api/src/project-workspace/project-migration-inventory.js';
import type {
  LegacyPublishAuditRecord,
  LegacyPublishJobRecord,
  LegacyReleaseSnapshotRecord
} from '../apps/api/src/project-workspace/project-publishing.projector.js';

const options = parseArguments(process.argv.slice(2));
const db = new PrismaClient();

try {
  // This command deliberately exposes only bounded findMany calls. It performs no mutation or raw SQL.
  const packages = await db.publishPackage.findMany({
    where: { workspaceId: options.workspaceId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: options.maxRecords + 1
  });
  assertWithinLimit('PublishPackage', packages, options.maxRecords);

  const parsedItems = packages.map((item) => ({ id: item.id, result: handoffItemsSchema.safeParse(item.packageItems) }));
  const productionTaskIds = [...new Set(parsedItems.flatMap((item) => item.result.success
    ? item.result.data.flatMap((entry) => entry.productionTaskId ?? [])
    : []))];
  const assetIds = [...new Set(parsedItems.flatMap((item) => item.result.success
    ? item.result.data.flatMap((entry) => entry.media.map((media) => media.assetId))
    : []))];
  assertIdLimit('production task', productionTaskIds, options.maxRecords);
  assertIdLimit('asset', assetIds, options.maxRecords);

  const [jobs, pinTasks, assets] = await Promise.all([
    db.publishJob.findMany({
      where: { workspaceId: options.workspaceId, publishPackageId: { in: packages.map((item) => item.id) } },
      include: {
        channel: true,
        metricSnapshots: { orderBy: [{ snapshotAt: 'asc' }, { id: 'asc' }], take: options.maxMetricsPerJob }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: options.maxRecords + 1
    }),
    db.agentTask.findMany({
      where: { workspaceId: options.workspaceId, id: { in: productionTaskIds } },
      select: { id: true, projectId: true, projectRevisionId: true },
      take: options.maxRecords + 1
    }),
    db.asset.findMany({
      where: { workspaceId: options.workspaceId, id: { in: assetIds } },
      select: { id: true, projectId: true, agentArtifact: { select: { fileVersion: { select: { id: true } } } } },
      take: options.maxRecords + 1
    })
  ]);
  assertWithinLimit('PublishJob', jobs, options.maxRecords);
  assertWithinLimit('AgentTask pin', pinTasks, options.maxRecords);
  assertWithinLimit('Asset pin', assets, options.maxRecords);

  const auditEvents = await db.auditEvent.findMany({
    where: {
      workspaceId: options.workspaceId,
      entityType: 'PublishJob',
      entityId: { in: jobs.map((job) => job.id) },
      action: { in: [
        'publish_handoff.recorded',
        'publish_job.external_delivery_dry_run',
        'publish_job.external_delivery_mock_run',
        'publish_job.external_delivery_live_run',
        'publish_job.external_delivery_safe_skip'
      ] }
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: options.maxRecords + 1
  });
  assertWithinLimit('AuditEvent', auditEvents, options.maxRecords);

  const taskMap = new Map(pinTasks.map((task) => [task.id, task]));
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const releaseSnapshots: LegacyReleaseSnapshotRecord[] = packages.map((item) => {
    const parsed = parsedItems.find((candidate) => candidate.id === item.id)?.result;
    const projectTasks = parsed?.success ? parsed.data.flatMap((entry) => {
      if (!entry.productionTaskId) return [];
      const task = taskMap.get(entry.productionTaskId);
      return task?.projectId === item.projectId ? [task] : [];
    }) : [];
    const revisionIds = [...new Set(projectTasks.flatMap((task) => task.projectRevisionId ?? []))];
    const filePins = parsed?.success ? Object.fromEntries(parsed.data.map((entry) => [
      entry.variantId,
      [...new Set(entry.media.flatMap((media) => {
        const asset = assetMap.get(media.assetId);
        return asset?.projectId === item.projectId ? asset.agentArtifact?.fileVersion?.id ?? [] : [];
      }))].sort()
    ])) : {};
    return {
      id: item.id,
      workspaceId: item.workspaceId,
      contentId: item.projectId,
      contentRevisionId: revisionIds.length === 1 ? revisionIds[0] ?? null : null,
      status: item.status,
      packageItems: item.packageItems,
      resolvedFileVersionIdsByVariant: filePins,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    };
  });
  const publishJobs: LegacyPublishJobRecord[] = jobs.map((job) => ({
    id: job.id,
    workspaceId: job.workspaceId,
    publishPackageId: job.publishPackageId,
    channelId: job.channelId,
    platform: job.platform,
    targetAccount: job.targetAccount,
    provider: job.provider,
    status: job.status,
    rootJobId: job.rootJobId,
    retryOfJobId: job.retryOfJobId,
    failureReason: job.failureReason,
    releaseUrl: job.releaseUrl,
    externalId: job.externalId,
    publishedAt: job.publishedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    channel: job.channel ? {
      id: job.channel.id,
      platform: job.channel.platform,
      accountName: job.channel.accountName,
      accountHandle: job.channel.accountHandle
    } : null,
    auditEvents: auditEvents.filter((event) => event.entityId === job.id).map((event): LegacyPublishAuditRecord => ({
      id: event.id,
      action: event.action,
      entityId: event.entityId,
      metadata: event.metadata,
      createdAt: event.createdAt
    })),
    metricSnapshots: job.metricSnapshots.map((metric) => ({ id: metric.id, publishJobId: metric.publishJobId, snapshotAt: metric.snapshotAt }))
  }));
  const report = createMigrationInventory({
    workspaceId: options.workspaceId,
    packages: releaseSnapshots,
    jobs: publishJobs
  });
  const outputDirectory = resolve(options.outputDirectory);
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(resolve(outputDirectory, 'project-workspace-migration-inventory.json'), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' }),
    writeFile(resolve(outputDirectory, 'project-workspace-migration-inventory.md'), migrationInventoryMarkdown(report), { flag: 'wx' })
  ]);
  console.log(JSON.stringify({
    outputDirectory,
    workspaceId: options.workspaceId,
    summary: report.summary,
    inputDigest: report.inputDigest
  }, null, 2));
} finally {
  await db.$disconnect();
}

function parseArguments(args: string[]) {
  const value = (name: string) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const workspaceId = value('--workspace-id');
  const outputDirectory = value('--output-dir');
  const maxRecords = Number(value('--max-records') ?? '10000');
  const maxMetricsPerJob = Number(value('--max-metrics-per-job') ?? '1000');
  if (!workspaceId || !outputDirectory) throw new Error('Usage: --workspace-id <id> --output-dir <new-or-empty-directory> [--max-records 10000]');
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 100000) throw new Error('--max-records must be between 1 and 100000.');
  if (!Number.isSafeInteger(maxMetricsPerJob) || maxMetricsPerJob < 1 || maxMetricsPerJob > 10000) throw new Error('--max-metrics-per-job must be between 1 and 10000.');
  return { workspaceId, outputDirectory, maxRecords, maxMetricsPerJob };
}

function assertWithinLimit(name: string, records: unknown[], maximum: number) {
  if (records.length > maximum) throw new Error(`${name} inventory exceeds --max-records; rerun with an explicitly reviewed higher bound.`);
}

function assertIdLimit(name: string, ids: string[], maximum: number) {
  if (ids.length > maximum) throw new Error(`${name} pin inventory exceeds --max-records.`);
}
