import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Prisma } from '@maxsocial/db';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import {
  ensureS3Bucket,
  getS3Object,
  headS3Object,
  listS3Objects,
  putS3Object,
  resolveWorkspaceS3Config,
  type S3StorageConfig
} from '../system-settings/s3-storage.js';

type SnapshotPayload = {
  schemaVersion: 'maxsocial.publish-sync.v1';
  snapshotId: string;
  workspaceId: string;
  createdAt: string;
  customChannelDefinitions: Array<{
    id: string;
    channelId: string | null;
    slug: string;
    name: string;
    description: string | null;
    deliveryProtocol: string;
    version: number;
    formatSpec: unknown;
    deliveryConfig: unknown;
    status: string;
  }>;
  channels: Array<{
    id: string;
    platform: string;
    accountName: string;
    accountHandle: string | null;
    connectionMode: string;
    authStatus: string;
    publishingMode: string;
    capabilities: unknown;
    settings: unknown;
  }>;
  externalPublishAssets: Array<{
    id: string;
    userId: string;
    filename: string;
    contentType: string;
    byteSize: number;
    sha256: string;
    videoMetadata: unknown;
    shared: boolean;
    cloudStorageKey: string;
  }>;
  externalPublishDrafts: Array<{
    userId: string;
    revision: number;
    draft: unknown;
  }>;
  publishPackages: Array<{
    id: string;
    projectId: string | null;
    externalAuthorId: string | null;
    externalDraftRevision: number | null;
    title: string;
    status: string;
    summary: string | null;
    packageItems: unknown;
    checklist: unknown;
    archivedAt: string | null;
    archiveReason: string | null;
    archivePreviousStatus: string | null;
    createdAt: string;
  }>;
  publishJobs: Array<{
    id: string;
    publishPackageId: string;
    channelId: string | null;
    platform: string | null;
    targetAccount: string | null;
    nativeUrl: string | null;
    status: string;
    provider: string;
    scheduledFor: string;
    failureReason: string | null;
    releaseUrl: string | null;
    externalId: string | null;
    manualChecklist: unknown;
    manualNote: string | null;
    publishedAt: string | null;
    createdAt: string;
  }>;
};

type SnapshotEnvelope = {
  schemaVersion: 'maxsocial.publish-sync.v1';
  manifestSha256: string;
  payload: SnapshotPayload;
};

function objectCloudKey(workspaceId: string, sha256: string, assetId: string): string {
  const prefix = /^[a-f0-9]{2}/i.test(sha256) ? sha256.slice(0, 2).toLowerCase() : '00';
  return `workspaces/${workspaceId}/objects/${prefix}/${assetId}`;
}

function latestSnapshotKey(workspaceId: string): string {
  return `workspaces/${workspaceId}/publish-sync/latest.json`;
}

function snapshotArchiveKey(workspaceId: string, snapshotId: string, iso: string): string {
  const stamp = iso.replace(/[:-]|\.\d{3}/g, '');
  return `workspaces/${workspaceId}/publish-sync/snapshots/${stamp}--${snapshotId}.json`;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function hydrateExternalAssetIfMissing(
  prisma: PrismaService,
  workspaceId: string,
  asset: { id: string; sha256: string; byteSize: number; cloudStorageKey?: string | null }
): Promise<boolean> {
  const localPath = managedArtifactPath(workspaceId, asset.id);
  if (await fileExists(localPath)) return true;

  const s3 = await resolveWorkspaceS3Config(prisma, workspaceId);
  if (!s3) return false;
  const key = asset.cloudStorageKey || objectCloudKey(workspaceId, asset.sha256, asset.id);
  try {
    const { body } = await getS3Object(s3, key);
    const actualSha = createHash('sha256').update(body).digest('hex');
    if (actualSha !== asset.sha256 || body.length !== asset.byteSize) {
      throw new Error('cloud_asset_checksum_mismatch');
    }
    await mkdir(dirname(localPath), { recursive: true, mode: 0o700 });
    await writeFile(localPath, body, { mode: 0o600, flush: true });
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class PublishCloudSyncService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService
  ) {}

  private async requireS3(workspaceId: string): Promise<S3StorageConfig> {
    const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId);
    if (!s3) {
      throw new BadRequestException('Cloud object storage (R2 or S3/MinIO) is not configured for this workspace.');
    }
    return s3;
  }

  async getStatus(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId);
    const [assets, packagesCount, jobsCount, customChannelsCount, snapshots] = await Promise.all([
      this.prisma.externalPublishAsset.findMany({
        where: { workspaceId },
        select: { id: true, byteSize: true, sha256: true, cloudStorageKey: true, cloudSyncedAt: true }
      }),
      this.prisma.publishPackage.count({ where: { workspaceId } }),
      this.prisma.publishJob.count({ where: { workspaceId } }),
      this.prisma.customChannelDefinition.count({ where: { workspaceId, status: 'active' } }),
      this.prisma.publishCloudSnapshot.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 10
      })
    ]);

    let localPresentCount = 0;
    let localBytes = 0;
    let syncedCount = 0;
    let syncedBytes = 0;
    let cloudOnlyCount = 0;
    let unsyncedLocalCount = 0;

    for (const asset of assets) {
      const present = await fileExists(managedArtifactPath(workspaceId, asset.id));
      const synced = Boolean(asset.cloudStorageKey && asset.cloudSyncedAt);
      if (present) {
        localPresentCount++;
        localBytes += asset.byteSize;
      }
      if (synced) {
        syncedCount++;
        syncedBytes += asset.byteSize;
      }
      if (synced && !present) cloudOnlyCount++;
      if (!synced && present) unsyncedLocalCount++;
    }

    let remoteLatest: { snapshotKey: string; createdAt?: string; manifestSha256?: string } | null = null;
    let remoteSnapshots: Array<{ key: string; size: number; lastModified?: string }> = [];
    if (s3) {
      try {
        const latestObj = await getS3Object(s3, latestSnapshotKey(workspaceId));
        const parsed = JSON.parse(latestObj.body.toString('utf8')) as {
          snapshotKey?: string;
          createdAt?: string;
          manifestSha256?: string;
        };
        if (parsed.snapshotKey) {
          remoteLatest = {
            snapshotKey: parsed.snapshotKey,
            createdAt: parsed.createdAt,
            manifestSha256: parsed.manifestSha256
          };
        }
        remoteSnapshots = (await listS3Objects(s3, `workspaces/${workspaceId}/publish-sync/snapshots/`, 20))
          .sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''));
      } catch {
        // Cloud bucket may not have any snapshots yet
      }
    }

    return {
      cloudConfigured: Boolean(s3),
      cloudProvider: s3?.provider ?? null,
      cloudBucket: s3?.bucket ?? null,
      counts: {
        assetsTotal: assets.length,
        assetsSynced: syncedCount,
        assetsLocalPresent: localPresentCount,
        assetsCloudOnly: cloudOnlyCount,
        assetsUnsyncedLocal: unsyncedLocalCount,
        localBytes,
        syncedBytes,
        packages: packagesCount,
        jobs: jobsCount,
        customChannels: customChannelsCount
      },
      remoteLatest,
      remoteSnapshots,
      recentSnapshots: snapshots.map((item) => ({
        id: item.id,
        provider: item.provider,
        bucket: item.bucket,
        snapshotKey: item.snapshotKey,
        manifestSha256: item.manifestSha256,
        packageCount: item.packageCount,
        jobCount: item.jobCount,
        assetCount: item.assetCount,
        customChannelCount: item.customChannelCount,
        totalBytes: item.totalBytes,
        createdAt: item.createdAt.toISOString()
      }))
    };
  }

  async pushToCloud(userId: string, workspaceId: string) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const s3 = await this.requireS3(workspaceId);
    await ensureS3Bucket(s3);

    const assets = await this.prisma.externalPublishAsset.findMany({ where: { workspaceId } });
    let uploadedAssets = 0;
    let totalAssetBytes = 0;
    const syncedAssetRecords: SnapshotPayload['externalPublishAssets'] = [];

    for (const asset of assets) {
      const key = asset.cloudStorageKey || objectCloudKey(workspaceId, asset.sha256, asset.id);
      const localPath = managedArtifactPath(workspaceId, asset.id);
      let alreadyInCloud = false;
      if (asset.cloudStorageKey && asset.cloudSyncedAt) {
        const head = await headS3Object(s3, key).catch(() => ({ exists: false }));
        alreadyInCloud = head.exists;
      }

      if (!alreadyInCloud) {
        if (!(await fileExists(localPath))) {
          throw new BadRequestException(`Local asset ${asset.filename} (${asset.id}) is missing and not yet in cloud storage.`);
        }
        const bytes = await readFile(localPath);
        const actualSha = createHash('sha256').update(bytes).digest('hex');
        if (actualSha !== asset.sha256) {
          throw new BadRequestException(`Checksum mismatch for local asset ${asset.filename}.`);
        }
        await putS3Object(s3, key, bytes, asset.contentType);
        await this.prisma.externalPublishAsset.update({
          where: { id: asset.id },
          data: { cloudStorageKey: key, cloudSyncedAt: new Date() }
        });
        uploadedAssets++;
      }

      totalAssetBytes += asset.byteSize;
      syncedAssetRecords.push({
        id: asset.id,
        userId: asset.userId,
        filename: asset.filename,
        contentType: asset.contentType,
        byteSize: asset.byteSize,
        sha256: asset.sha256,
        videoMetadata: asset.videoMetadata,
        shared: asset.shared,
        cloudStorageKey: key
      });
    }

    const [customChannelDefinitions, channels, drafts, packages, jobs] = await Promise.all([
      this.prisma.customChannelDefinition.findMany({ where: { workspaceId } }),
      this.prisma.channel.findMany({ where: { workspaceId } }),
      this.prisma.externalPublishDraft.findMany({ where: { workspaceId } }),
      this.prisma.publishPackage.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.publishJob.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } })
    ]);

    const snapshotId = randomUUID();
    const createdAt = new Date().toISOString();
    const payload: SnapshotPayload = {
      schemaVersion: 'maxsocial.publish-sync.v1',
      snapshotId,
      workspaceId,
      createdAt,
      customChannelDefinitions: customChannelDefinitions.map((def) => ({
        id: def.id,
        channelId: def.channelId,
        slug: def.slug,
        name: def.name,
        description: def.description,
        deliveryProtocol: def.deliveryProtocol,
        version: def.version,
        formatSpec: def.formatSpec,
        deliveryConfig: def.deliveryConfig,
        status: def.status
      })),
      channels: channels.map((ch) => ({
        id: ch.id,
        platform: ch.platform,
        accountName: ch.accountName,
        accountHandle: ch.accountHandle,
        connectionMode: ch.connectionMode,
        authStatus: ch.authStatus,
        publishingMode: ch.publishingMode,
        capabilities: ch.capabilities,
        settings: ch.settings
      })),
      externalPublishAssets: syncedAssetRecords,
      externalPublishDrafts: drafts.map((d) => ({
        userId: d.userId,
        revision: d.revision,
        draft: d.draft
      })),
      publishPackages: packages.map((pkg) => ({
        id: pkg.id,
        projectId: pkg.projectId,
        externalAuthorId: pkg.externalAuthorId,
        externalDraftRevision: pkg.externalDraftRevision,
        title: pkg.title,
        status: pkg.status,
        summary: pkg.summary,
        packageItems: pkg.packageItems,
        checklist: pkg.checklist,
        archivedAt: pkg.archivedAt ? pkg.archivedAt.toISOString() : null,
        archiveReason: pkg.archiveReason,
        archivePreviousStatus: pkg.archivePreviousStatus,
        createdAt: pkg.createdAt.toISOString()
      })),
      publishJobs: jobs.map((job) => ({
        id: job.id,
        publishPackageId: job.publishPackageId,
        channelId: job.channelId,
        platform: job.platform,
        targetAccount: job.targetAccount,
        nativeUrl: job.nativeUrl,
        status: job.status,
        provider: job.provider,
        scheduledFor: job.scheduledFor.toISOString(),
        failureReason: job.failureReason,
        releaseUrl: job.releaseUrl,
        externalId: job.externalId,
        manualChecklist: job.manualChecklist,
        manualNote: job.manualNote,
        publishedAt: job.publishedAt ? job.publishedAt.toISOString() : null,
        createdAt: job.createdAt.toISOString()
      }))
    };

    const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
    const manifestSha256 = createHash('sha256').update(payloadBytes).digest('hex');
    const envelope: SnapshotEnvelope = {
      schemaVersion: 'maxsocial.publish-sync.v1',
      manifestSha256,
      payload
    };
    const envelopeBytes = Buffer.from(JSON.stringify(envelope, null, 2), 'utf8');
    const archiveKey = snapshotArchiveKey(workspaceId, snapshotId, createdAt);

    await putS3Object(s3, archiveKey, envelopeBytes, 'application/json');
    const latestPointer = Buffer.from(
      JSON.stringify({ snapshotId, snapshotKey: archiveKey, manifestSha256, createdAt }, null, 2),
      'utf8'
    );
    await putS3Object(s3, latestSnapshotKey(workspaceId), latestPointer, 'application/json');

    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.publishCloudSnapshot.create({
        data: {
          id: snapshotId,
          workspaceId,
          provider: s3.provider,
          bucket: s3.bucket,
          snapshotKey: archiveKey,
          manifestSha256,
          packageCount: packages.length,
          jobCount: jobs.length,
          assetCount: syncedAssetRecords.length,
          customChannelCount: customChannelDefinitions.length,
          totalBytes: totalAssetBytes + envelopeBytes.length,
          actorUserId: userId
        }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'publishing.cloud_sync_pushed',
          entityType: 'PublishCloudSnapshot',
          entityId: created.id,
          metadata: {
            provider: s3.provider,
            bucket: s3.bucket,
            snapshotKey: archiveKey,
            manifestSha256,
            uploadedAssets,
            packageCount: packages.length,
            jobCount: jobs.length
          }
        }
      });
      return created;
    });

    return {
      snapshotId: record.id,
      snapshotKey: archiveKey,
      manifestSha256,
      uploadedAssets,
      assetCount: syncedAssetRecords.length,
      packageCount: packages.length,
      jobCount: jobs.length,
      customChannelCount: customChannelDefinitions.length,
      totalBytes: record.totalBytes,
      createdAt
    };
  }

  async clearLocalCache(userId: string, workspaceId: string) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin']);
    const s3 = await this.requireS3(workspaceId);
    const assets = await this.prisma.externalPublishAsset.findMany({ where: { workspaceId } });

    let clearedCount = 0;
    let freedBytes = 0;
    let protectedCount = 0;

    for (const asset of assets) {
      const localPath = managedArtifactPath(workspaceId, asset.id);
      if (!(await fileExists(localPath))) continue;
      if (!asset.cloudStorageKey || !asset.cloudSyncedAt) {
        protectedCount++;
        continue;
      }
      const head = await headS3Object(s3, asset.cloudStorageKey).catch(() => ({ exists: false }));
      if (!head.exists) {
        protectedCount++;
        continue;
      }
      const fileStat = await stat(localPath).catch(() => null);
      await rm(localPath, { force: true });
      clearedCount++;
      freedBytes += fileStat?.size ?? asset.byteSize;
    }

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publishing.cloud_local_cache_cleared',
        entityType: 'Workspace',
        entityId: workspaceId,
        metadata: { clearedCount, freedBytes, protectedCount }
      }
    });

    return { clearedCount, freedBytes, protectedCount };
  }

  async restoreFromCloud(userId: string, workspaceId: string, requestedSnapshotKey?: string) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin']);
    const s3 = await this.requireS3(workspaceId);

    let snapshotKey = requestedSnapshotKey?.trim();
    if (!snapshotKey) {
      let latestObj: { body: Buffer };
      try {
        latestObj = await getS3Object(s3, latestSnapshotKey(workspaceId));
      } catch {
        throw new BadRequestException('No cloud publishing snapshot found for this workspace.');
      }
      const pointer = JSON.parse(latestObj.body.toString('utf8')) as { snapshotKey?: string };
      if (!pointer.snapshotKey) {
        throw new BadRequestException('Cloud latest snapshot pointer is invalid.');
      }
      snapshotKey = pointer.snapshotKey;
    }

    if (!snapshotKey.startsWith(`workspaces/${workspaceId}/publish-sync/snapshots/`)) {
      throw new BadRequestException('Snapshot key does not belong to this workspace.');
    }

    const snapshotObj = await getS3Object(s3, snapshotKey);
    const envelope = JSON.parse(snapshotObj.body.toString('utf8')) as SnapshotEnvelope;
    if (envelope.schemaVersion !== 'maxsocial.publish-sync.v1' || !envelope.payload) {
      throw new BadRequestException('Unsupported cloud snapshot format.');
    }

    const expectedSha = createHash('sha256')
      .update(Buffer.from(JSON.stringify(envelope.payload), 'utf8'))
      .digest('hex');
    if (expectedSha !== envelope.manifestSha256) {
      throw new BadRequestException('Cloud snapshot checksum verification failed.');
    }
    if (envelope.payload.workspaceId !== workspaceId) {
      throw new BadRequestException('Snapshot workspace mismatch.');
    }

    const payload = envelope.payload;

    // 1. Restore missing binary assets from cloud and verify sha256
    let restoredBinaries = 0;
    for (const asset of payload.externalPublishAssets) {
      const localPath = managedArtifactPath(workspaceId, asset.id);
      if (await fileExists(localPath)) continue;
      const { body } = await getS3Object(s3, asset.cloudStorageKey);
      const actualSha = createHash('sha256').update(body).digest('hex');
      if (actualSha !== asset.sha256 || body.length !== asset.byteSize) {
        throw new BadRequestException(`Cloud asset checksum verification failed for ${asset.filename}.`);
      }
      await mkdir(dirname(localPath), { recursive: true, mode: 0o700 });
      await writeFile(localPath, body, { mode: 0o600, flush: true });
      restoredBinaries++;
    }

    // 2. Idempotently restore metadata into PostgreSQL
    const counts = await this.prisma.$transaction(async (tx) => {
      let channelsRestored = 0;
      let customChannelsRestored = 0;
      let assetsRestored = 0;
      let draftsRestored = 0;
      let packagesRestored = 0;
      let jobsRestored = 0;

      for (const ch of payload.channels) {
        await tx.channel.upsert({
          where: { id: ch.id },
          create: {
            id: ch.id,
            workspaceId,
            platform: ch.platform as Prisma.ChannelCreateInput['platform'],
            accountName: ch.accountName,
            accountHandle: ch.accountHandle,
            connectionMode: ch.connectionMode as Prisma.ChannelCreateInput['connectionMode'],
            authStatus: ch.authStatus as Prisma.ChannelCreateInput['authStatus'],
            publishingMode: ch.publishingMode as Prisma.ChannelCreateInput['publishingMode'],
            capabilities: (ch.capabilities ?? {}) as Prisma.InputJsonValue,
            settings: (ch.settings ?? {}) as Prisma.InputJsonValue
          },
          update: {
            accountName: ch.accountName,
            accountHandle: ch.accountHandle,
            capabilities: (ch.capabilities ?? {}) as Prisma.InputJsonValue,
            settings: (ch.settings ?? {}) as Prisma.InputJsonValue
          }
        });
        channelsRestored++;
      }

      for (const def of payload.customChannelDefinitions) {
        await tx.customChannelDefinition.upsert({
          where: { workspaceId_slug: { workspaceId, slug: def.slug } },
          create: {
            id: def.id,
            workspaceId,
            channelId: def.channelId,
            slug: def.slug,
            name: def.name,
            description: def.description,
            deliveryProtocol: def.deliveryProtocol,
            version: def.version,
            formatSpec: def.formatSpec as Prisma.InputJsonValue,
            deliveryConfig: def.deliveryConfig as Prisma.InputJsonValue,
            status: def.status,
            createdByUserId: userId
          },
          update: {
            channelId: def.channelId,
            name: def.name,
            description: def.description,
            deliveryProtocol: def.deliveryProtocol,
            version: def.version,
            formatSpec: def.formatSpec as Prisma.InputJsonValue,
            deliveryConfig: def.deliveryConfig as Prisma.InputJsonValue,
            status: def.status
          }
        });
        customChannelsRestored++;
      }

      for (const asset of payload.externalPublishAssets) {
        const ownerExists = await tx.user.findUnique({ where: { id: asset.userId }, select: { id: true } });
        const ownerId = ownerExists ? asset.userId : userId;
        await tx.externalPublishAsset.upsert({
          where: { id: asset.id },
          create: {
            id: asset.id,
            workspaceId,
            userId: ownerId,
            filename: asset.filename,
            contentType: asset.contentType,
            byteSize: asset.byteSize,
            sha256: asset.sha256,
            videoMetadata: (asset.videoMetadata ?? undefined) as Prisma.InputJsonValue | undefined,
            shared: asset.shared,
            cloudStorageKey: asset.cloudStorageKey,
            cloudSyncedAt: new Date()
          },
          update: {
            cloudStorageKey: asset.cloudStorageKey,
            cloudSyncedAt: new Date()
          }
        });
        assetsRestored++;
      }

      for (const draft of payload.externalPublishDrafts) {
        const ownerExists = await tx.user.findUnique({ where: { id: draft.userId }, select: { id: true } });
        const ownerId = ownerExists ? draft.userId : userId;
        await tx.externalPublishDraft.upsert({
          where: { workspaceId_userId: { workspaceId, userId: ownerId } },
          create: {
            workspaceId,
            userId: ownerId,
            revision: draft.revision,
            draft: draft.draft as Prisma.InputJsonValue
          },
          update: {
            revision: draft.revision,
            draft: draft.draft as Prisma.InputJsonValue
          }
        });
        draftsRestored++;
      }

      for (const pkg of payload.publishPackages) {
        let projectId: string | null = pkg.projectId;
        if (projectId) {
          const exists = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId }, select: { id: true } });
          if (!exists) projectId = null;
        }
        await tx.publishPackage.upsert({
          where: { id: pkg.id },
          create: {
            id: pkg.id,
            workspaceId,
            projectId,
            externalAuthorId: pkg.externalAuthorId,
            externalDraftRevision: pkg.externalDraftRevision,
            title: pkg.title,
            status: pkg.status as Prisma.PublishPackageCreateInput['status'],
            summary: pkg.summary,
            packageItems: (pkg.packageItems ?? []) as Prisma.InputJsonValue,
            checklist: (pkg.checklist ?? []) as Prisma.InputJsonValue,
            archivedAt: pkg.archivedAt ? new Date(pkg.archivedAt) : null,
            archiveReason: pkg.archiveReason,
            archivePreviousStatus: pkg.archivePreviousStatus
          },
          update: {
            title: pkg.title,
            status: pkg.status as Prisma.PublishPackageUpdateInput['status'],
            summary: pkg.summary,
            packageItems: (pkg.packageItems ?? []) as Prisma.InputJsonValue,
            checklist: (pkg.checklist ?? []) as Prisma.InputJsonValue,
            archivedAt: pkg.archivedAt ? new Date(pkg.archivedAt) : null,
            archiveReason: pkg.archiveReason,
            archivePreviousStatus: pkg.archivePreviousStatus
          }
        });
        packagesRestored++;
      }

      for (const job of payload.publishJobs) {
        await tx.publishJob.upsert({
          where: { id: job.id },
          create: {
            id: job.id,
            workspaceId,
            publishPackageId: job.publishPackageId,
            channelId: job.channelId,
            platform: job.platform,
            targetAccount: job.targetAccount,
            nativeUrl: job.nativeUrl,
            status: job.status as Prisma.PublishJobCreateInput['status'],
            provider: job.provider,
            scheduledFor: new Date(job.scheduledFor),
            failureReason: job.failureReason,
            releaseUrl: job.releaseUrl,
            externalId: job.externalId,
            manualChecklist: (job.manualChecklist ?? undefined) as Prisma.InputJsonValue | undefined,
            manualNote: job.manualNote,
            publishedAt: job.publishedAt ? new Date(job.publishedAt) : null
          },
          update: {
            status: job.status as Prisma.PublishJobUpdateInput['status'],
            failureReason: job.failureReason,
            releaseUrl: job.releaseUrl,
            externalId: job.externalId,
            manualNote: job.manualNote,
            publishedAt: job.publishedAt ? new Date(job.publishedAt) : null
          }
        });
        jobsRestored++;
      }

      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'publishing.cloud_sync_restored',
          entityType: 'PublishCloudSnapshot',
          entityId: payload.snapshotId,
          metadata: {
            snapshotKey,
            manifestSha256: envelope.manifestSha256,
            restoredBinaries,
            channelsRestored,
            customChannelsRestored,
            assetsRestored,
            draftsRestored,
            packagesRestored,
            jobsRestored
          }
        }
      });

      return {
        channelsRestored,
        customChannelsRestored,
        assetsRestored,
        draftsRestored,
        packagesRestored,
        jobsRestored
      };
    });

    return {
      snapshotId: payload.snapshotId,
      snapshotKey,
      manifestSha256: envelope.manifestSha256,
      restoredBinaries,
      ...counts
    };
  }
}
