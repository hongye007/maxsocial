import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { PrismaService } from '../../prisma.service.js';
import { managedArtifactPath } from '../../projects/managed-artifacts.js';
import { creatorContractVersion, writeProjectRevision } from '../creator-contract.js';
import { reusableRole } from '../workspace-media.js';

/**
 * 「直接发布」: create a lightweight work (source = tool_library) that is already FINALIZED (定稿 v1).
 * See docs/02-domain/work-release-handoff.md D6. The work has a confirmed revision, an approved
 * final_video asset + file version, and finalized* fields pointing at them, so the publishing center
 * can create release targets straight away.
 */
export interface FinalizedToolWorkInput {
  userId: string;
  workspaceId: string;
  title: string;
  description?: string;
  kindLabel: string;
  toolKind: string;
  toolJobId: string;
  filename: string;
  contentType: string;
  bytes: Buffer;
  outputMeta: Record<string, unknown> | null;
  params: Record<string, unknown>;
}

export interface FinalizedToolWorkResult {
  projectId: string;
  title: string;
  assetId: string;
  revisionId: string;
  fileVersionId: string;
  finalRefId: string;
  finalizedAt: Date;
}

export function toolPublishingUrl(projectId: string): string {
  return `/publishing?workId=${encodeURIComponent(projectId)}`;
}

export async function createFinalizedToolWork(
  prisma: PrismaService,
  input: FinalizedToolWorkInput
): Promise<FinalizedToolWorkResult> {
  const { userId, workspaceId, title, kindLabel, bytes, filename } = input;
  const description = input.description?.trim() || '';

  // Write bytes before the transaction; orphaned files on rollback are harmless managed artifacts.
  const storageKey = randomUUID();
  const fileDiskPath = managedArtifactPath(workspaceId, storageKey);
  await mkdir(dirname(fileDiskPath), { recursive: true });
  await writeFile(fileDiskPath, bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  return prisma.$transaction(async (tx) => {
    const latestProjectWithVariants = await tx.contentProject.findFirst({
      where: { workspaceId, status: { not: 'archived' }, variants: { some: {} } },
      orderBy: { updatedAt: 'desc' },
      select: { variants: { select: { platform: true }, orderBy: { createdAt: 'asc' } } }
    });
    let defaultPlatforms = Array.from(new Set((latestProjectWithVariants?.variants ?? []).map((v) => v.platform)));
    if (defaultPlatforms.length === 0) {
      const activeChannels = await tx.channel.findMany({
        where: { workspaceId, authStatus: { not: 'disabled' } },
        select: { platform: true },
        orderBy: { createdAt: 'asc' }
      });
      defaultPlatforms = Array.from(new Set(activeChannels.map((c) => c.platform)));
    }
    if (defaultPlatforms.length === 0) defaultPlatforms = ['tiktok'];

    const topic = await tx.topic.create({
      data: {
        workspaceId,
        title,
        angle: description || `由工具库「${kindLabel}」生成的成片视频`,
        sourceType: 'manual',
        targetPlatforms: defaultPlatforms,
        status: 'planning'
      }
    });

    const baseMetadata = {
      contractVersion: creatorContractVersion,
      source: 'tool_library',
      toolKind: input.toolKind,
      toolJobId: input.toolJobId,
      outputMeta: (input.outputMeta ?? null) as never
    };

    const project = await tx.contentProject.create({
      data: {
        workspaceId,
        topicId: topic.id,
        title,
        brief: description || `由工具库「${kindLabel}」生成（任务 ${input.toolJobId}）`,
        status: 'approved',
        currentStage: 'final',
        generation: 1,
        stageMetadata: baseMetadata
      }
    });

    const briefPlatforms = defaultPlatforms.filter(
      (platform): platform is 'youtube' | 'tiktok' => platform === 'youtube' || platform === 'tiktok'
    );

    const revision = await writeProjectRevision(
      tx,
      userId,
      project.id,
      workspaceId,
      1,
      null,
      {
        topic: title,
        objective: description || `发布工具库「${kindLabel}」生成的成片视频`,
        audience: '短视频与社交媒体观众',
        angle: `工具库「${kindLabel}」直出成片`,
        coreArgument: `由工具库「${kindLabel}」生成，已定稿，直接进入发布中心`,
        format: 'short_video',
        platforms: briefPlatforms.length > 0 ? briefPlatforms : ['tiktok'],
        language: 'zh-CN',
        constraints: [],
        successSignal: '完成多平台发布',
        resourceNeeds: [],
        outline: [`导入工具库「${kindLabel}」成片`, '定稿 v1', '在发布中心选择平台'],
        openQuestions: []
      },
      [],
      [],
      'Created from Tool Library (finalized)'
    );

    const now = new Date();
    await tx.projectRevision.update({
      where: { id: revision.id },
      data: { confirmedAt: now, confirmedById: userId }
    });

    const asset = await tx.asset.create({
      data: {
        workspaceId,
        projectId: project.id,
        source: 'tool_library',
        kind: 'video',
        filename,
        contentType: input.contentType,
        byteSize: bytes.length,
        storageMode: 'managed_artifact',
        role: 'final_video',
        reviewStatus: 'approved',
        reviewedById: userId,
        reviewedAt: now,
        metadata: {
          toolKind: input.toolKind,
          toolJobId: input.toolJobId,
          outputMeta: (input.outputMeta ?? null) as never,
          params: input.params as never
        }
      }
    });
    const artifactPath = managedArtifactPath(workspaceId, asset.id);
    await mkdir(dirname(artifactPath), { recursive: true });
    await writeFile(artifactPath, bytes);
    await tx.asset.update({ where: { id: asset.id }, data: { storageUrl: `maxsocial-artifact://${asset.id}` } });

    const storageObj = await tx.storageObject.create({
      data: { workspaceId, backend: 'creator_upload', key: storageKey, sha256, byteSize: bytes.length }
    });
    const projectFile = await tx.file.create({
      data: { workspaceId, originProjectId: project.id, outputRole: 'final_video', kind: 'video', defaultName: filename }
    });
    const fileVersion = await tx.fileVersion.create({
      data: {
        workspaceId,
        fileId: projectFile.id,
        ordinal: 1,
        storageObjectId: storageObj.id,
        projectRevisionId: revision.id,
        filename,
        contentType: input.contentType,
        byteSize: bytes.length,
        sha256,
        media: (input.outputMeta ?? {}) as never,
        provenance: {
          kind: 'user_upload',
          origin: 'tool_library',
          toolKind: input.toolKind,
          toolJobId: input.toolJobId,
          mediaCategory: 'footage',
          actorUserId: userId
        },
        productionDigest: revision.productionDigest
      }
    });
    await tx.file.update({ where: { id: projectFile.id }, data: { headVersionId: fileVersion.id } });

    const finalRef = await tx.fileReference.create({
      data: {
        workspaceId,
        projectId: project.id,
        fileId: projectFile.id,
        versionId: fileVersion.id,
        role: 'final_video',
        ownerKey: `project:${project.id}`,
        mode: 'pinned'
      }
    });
    for (const role of ['library_upload', reusableRole]) {
      await tx.fileReference.create({
        data: {
          workspaceId,
          projectId: project.id,
          fileId: projectFile.id,
          versionId: fileVersion.id,
          role,
          ownerKey: `project:${project.id}`,
          mode: 'pinned'
        }
      });
    }

    await tx.contentProject.update({
      where: { id: project.id },
      data: {
        headRevisionId: revision.id,
        confirmedRevisionId: revision.id,
        finalizedAt: now,
        finalizedVersion: 1,
        finalizedVideoVersionId: fileVersion.id,
        finalizedRevisionId: revision.id,
        stageMetadata: {
          ...baseMetadata,
          conversationVideoVersionId: fileVersion.id,
          conversationVideoAddedAt: now.toISOString(),
          conversationVideoReview: null
        }
      }
    });

    return {
      projectId: project.id,
      title: project.title,
      assetId: asset.id,
      revisionId: revision.id,
      fileVersionId: fileVersion.id,
      finalRefId: finalRef.id,
      finalizedAt: now
    };
  }, { maxWait: 10_000, timeout: 30_000 });
}
