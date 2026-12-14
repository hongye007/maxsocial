import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';

/**
 * 定稿 (docs/02-domain/work-release-handoff.md D1/D5).
 * Finalizing freezes the approved master video as version N of the work. Creation is complete at this point;
 * publishing consumes the finalized master. Re-finalizing the same video is idempotent.
 */
export async function finalizeWork(tx: Prisma.TransactionClient, input: {
  workspaceId: string;
  projectId: string;
  userId: string;
  videoVersionId: string;
  source: 'production_review' | 'conversation_release' | 'tool_library';
}) {
  const project = await tx.contentProject.findFirst({ where: { id: input.projectId, workspaceId: input.workspaceId } });
  if (!project) throw new NotFoundException('Content project not found.');
  if (project.status === 'archived') throw new ConflictException('Restore the work before finalizing it.');
  const sameMaster = Boolean(project.finalizedAt) && project.finalizedVideoVersionId === input.videoVersionId && !project.revisionRequestedAt;
  if (sameMaster) return { finalizedVersion: project.finalizedVersion, replayed: true };
  const finalizedVersion = project.finalizedVersion + 1;
  await tx.contentProject.update({
    where: { id: project.id },
    data: {
      status: 'approved',
      finalizedAt: new Date(),
      finalizedVersion,
      finalizedVideoVersionId: input.videoVersionId,
      finalizedRevisionId: project.confirmedRevisionId ?? project.headRevisionId,
      revisionRequestedAt: null,
      revisionRequestNote: null,
      revisionRequestSource: Prisma.DbNull
    }
  });
  await tx.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorUserId: input.userId,
      action: 'work.finalized',
      entityType: 'ContentProject',
      entityId: project.id,
      metadata: {
        finalizedVersion,
        previousVersion: project.finalizedVersion || null,
        videoVersionId: input.videoVersionId,
        revisionId: project.confirmedRevisionId ?? project.headRevisionId,
        source: input.source,
        resolvedRevisionRequest: project.revisionRequestedAt ? project.revisionRequestNote : null
      }
    }
  });
  return { finalizedVersion, replayed: false };
}

/** Revoking approval of the finalized master returns the work to creation (keeps the version counter as history). */
export async function unfinalizeWorkIfMaster(tx: Prisma.TransactionClient, input: { workspaceId: string; projectId: string; userId: string; videoVersionId: string; reason: string }) {
  const project = await tx.contentProject.findFirst({ where: { id: input.projectId, workspaceId: input.workspaceId } });
  if (!project?.finalizedAt || project.finalizedVideoVersionId !== input.videoVersionId) return false;
  await tx.contentProject.update({ where: { id: project.id }, data: { finalizedAt: null, finalizedVideoVersionId: null, status: 'reviewing' } });
  await tx.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorUserId: input.userId,
      action: 'work.unfinalized',
      entityType: 'ContentProject',
      entityId: project.id,
      metadata: { finalizedVersion: project.finalizedVersion, videoVersionId: input.videoVersionId, reason: input.reason }
    }
  });
  return true;
}

/**
 * "要求修改成片": the only way back from publishing to creation. Published targets keep their evidence;
 * the work shows 修改中 until a new master is finalized (vN+1) or the request is withdrawn.
 */
export async function requestWorkRevision(tx: Prisma.TransactionClient, input: { workspaceId: string; projectId: string; userId: string; note: string; platform?: string | null }) {
  const project = await tx.contentProject.findFirst({ where: { id: input.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } } });
  if (!project) throw new NotFoundException('Content project not found.');
  if (!project.finalizedAt) throw new ConflictException({ code: 'WORK_NOT_FINALIZED', message: '作品尚未定稿，直接在作品创作中修改即可。' });
  if (project.revisionRequestedAt) throw new ConflictException({ code: 'REVISION_ALREADY_REQUESTED', message: '作品已在修改中。' });
  const now = new Date();
  const source = { platform: input.platform ?? null, actorUserId: input.userId, fromVersion: project.finalizedVersion };
  await tx.contentProject.update({
    where: { id: project.id },
    data: { status: 'editing', revisionRequestedAt: now, revisionRequestNote: input.note, revisionRequestSource: source }
  });
  const meta = (project.stageMetadata ?? {}) as { primaryConversationId?: string };
  if (meta.primaryConversationId) {
    await tx.agentConversationMessage.create({
      data: {
        workspaceId: input.workspaceId,
        conversationId: meta.primaryConversationId,
        role: 'system',
        content: `发布中心要求修改成片（当前定稿 v${project.finalizedVersion}${input.platform ? `，来自 ${input.platform}` : ''}）：${input.note}`,
        metadata: { automated: true, revisionRequest: { note: input.note, platform: input.platform ?? null, fromVersion: project.finalizedVersion } }
      }
    });
  }
  await tx.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorUserId: input.userId,
      action: 'work.revision_requested',
      entityType: 'ContentProject',
      entityId: project.id,
      metadata: { note: input.note, platform: input.platform ?? null, fromVersion: project.finalizedVersion }
    }
  });
  return { revisionRequestedAt: now.toISOString(), fromVersion: project.finalizedVersion };
}

export async function withdrawWorkRevision(tx: Prisma.TransactionClient, input: { workspaceId: string; projectId: string; userId: string }) {
  const project = await tx.contentProject.findFirst({ where: { id: input.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } } });
  if (!project) throw new NotFoundException('Content project not found.');
  if (!project.revisionRequestedAt) return { withdrawn: false };
  await tx.contentProject.update({
    where: { id: project.id },
    data: { status: project.finalizedAt ? 'approved' : 'reviewing', revisionRequestedAt: null, revisionRequestNote: null, revisionRequestSource: Prisma.DbNull }
  });
  await tx.auditEvent.create({
    data: { workspaceId: input.workspaceId, actorUserId: input.userId, action: 'work.revision_withdrawn', entityType: 'ContentProject', entityId: project.id, metadata: { note: project.revisionRequestNote } }
  });
  return { withdrawn: true };
}
