import { Prisma } from '@maxsocial/db';
import { githubResearchTarget, publicWebsiteTarget, websiteResearchSkill, repositoryMatchesProjectName, type CreatorIntake, type ProjectResearchResult, type ProjectVideoResearchRequest } from '@maxsocial/shared';
import { canonicalDigest, writeProjectRevision } from './creator-contract.js';

type ResearchTask = { id: string; projectId: string | null; workspaceId: string; conversationId: string | null; input: Prisma.JsonValue };

export async function saveProjectResearch(tx: Prisma.TransactionClient, task: ResearchTask, research: ProjectResearchResult) {
  const input = task.input as Prisma.JsonObject;
  const request = input.projectVideoResearch as ProjectVideoResearchRequest | undefined;
  if (!task.projectId || !task.conversationId || !request?.actorUserId || !research.sources.length) return;
  const website = research.website;
  const validWebsite = website && website.taskId === task.id && website.workspaceId === task.workspaceId &&
    request.websiteSkill?.sha256 === websiteResearchSkill.sha256 && website.skill.sha256 === request.websiteSkill.sha256;
  const sources = research.sources.filter(source => 'title' in source
    ? Boolean(validWebsite && request.websiteUrls?.includes(source.requestedUrl) && publicWebsiteTarget(source.url) &&
      new URL(source.url).origin === new URL(source.requestedUrl).origin)
    : (request.urls.includes(source.requestedUrl) ||
      (!request.urls.length && request.inferIntent && research.subject && repositoryMatchesProjectName(research.subject, source.requestedUrl)))
    && githubResearchTarget(source.url)?.repository.toLowerCase() === githubResearchTarget(source.requestedUrl)?.repository.toLowerCase());
  if (!sources.length) return;

  const lock = await tx.contentProject.updateMany({ where: { id: task.projectId, workspaceId: task.workspaceId,
    headRevisionId: String(input.baseRevisionId), status: { not: 'archived' },
    stageMetadata: { path: ['primaryConversationId'], equals: task.conversationId } }, data: { updatedAt: new Date() } });
  if (!lock.count) return;
  const actor = await tx.workspaceMember.findFirst({ where: { userId: request.actorUserId, workspaceId: task.workspaceId,
    role: { in: ['owner', 'admin', 'editor', 'operator'] }, disabledAt: null } });
  if (!actor) return;
  const revision = await tx.projectRevision.findUniqueOrThrow({ where: { id: String(input.baseRevisionId) } });
  const previous = await tx.projectSource.findMany({ where: { workspaceId: task.workspaceId, projectId: task.projectId,
    id: { in: revision.sourceIds as string[] } } });
  const pending = sources.filter(source => !previous.some(row => {
    const snapshot = row.snapshot as { url?: string; content?: string };
    return snapshot.url === source.url && snapshot.content === source.content;
  }));
  if (!pending.length) return;
  const captured = await Promise.all(pending.map(source => {
    const snapshot = { title: 'title' in source ? source.title : githubResearchTarget(source.url)!.repository.split('/').at(-1)! + ' · README',
      url: source.url, platform: 'title' in source ? 'website' : 'github', content: source.content, capturedAt: source.capturedAt, method: source.method,
      ...('title' in source && validWebsite ? { researchSkill: website.skill, researchTaskId: task.id,
        facts: website.facts.filter(fact => fact.source === source.url), evidence: website.assets.filter(asset => asset.document === source.url) } : {}) };
    const snapshotDigest = canonicalDigest(snapshot);
    return tx.projectSource.upsert({ where: { projectId_snapshotDigest: { projectId: task.projectId!, snapshotDigest } },
      update: {}, create: { workspaceId: task.workspaceId, projectId: task.projectId!, snapshot, snapshotDigest, createdById: actor.userId } });
  }));
  const pinned = [...previous.filter(row => !pending.some(source => source.url === (row.snapshot as { url?: string }).url)), ...captured];
  const updated = await writeProjectRevision(tx, actor.userId, task.projectId, task.workspaceId, revision.ordinal + 1, revision.id,
    revision.brief as CreatorIntake['briefDraft'], pinned.map(row => row.id), pinned.map(row => row.snapshotDigest),
    'Captured official evidence for the current request', revision.skillSelection as Prisma.InputJsonValue | null);
  await tx.contentProject.update({ where: { id: task.projectId }, data: { headRevisionId: updated.id, generation: { increment: 1 } } });
  await tx.agentTask.update({ where: { id: task.id }, data: { input: { ...input, baseRevisionId: updated.id } } });
  await tx.auditEvent.create({ data: { workspaceId: task.workspaceId, actorUserId: actor.userId, action: 'creator_project.sources_collected',
    entityType: 'ContentProject', entityId: task.projectId, metadata: { taskId: task.id, revisionId: updated.id, sourceIds: captured.map(row => row.id) } } });
}
