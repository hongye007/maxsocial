import type { Prisma } from '@maxsocial/db';
import { interactiveShowcase, mixedSourceEvidenceCapability, mixedSourcePinnedNarrationCapability, mixedSourceMaterialRevisionCapability, type MixedSourceMaterialRevision, mixedSourceMaterialPolicy, mixedSourceRecipe } from '@maxsocial/shared';
import { canonicalDigest } from './creator-contract.js';

export const mixedSourceSelection = { recipeId: mixedSourceRecipe, recipeVersion: '1.0.0', materialPolicy: mixedSourceMaterialPolicy.id };

export async function findMixedSourceRuntime(tx: Prisma.TransactionClient, workspaceId: string, requiresPinnedNarration = false, requiresMaterialRevision = false) {
  const runtimes = await tx.agentRuntime.findMany({
    where: { workspaceId, status: 'online', disabledAt: null, lastHeartbeatAt: { gt: new Date(Date.now() - 120_000) } },
    orderBy: { lastHeartbeatAt: 'desc' }
  });
  return runtimes.find(value => Array.isArray(value.capabilities) && value.capabilities.includes(requiresMaterialRevision ? mixedSourceMaterialRevisionCapability : requiresPinnedNarration ? mixedSourcePinnedNarrationCapability : mixedSourceEvidenceCapability));
}

export async function queueMixedSource(tx: Prisma.TransactionClient, workspaceId: string, projectId: string, userId: string,
  revisionId: string, conversationId: string, runtimeId: string, selection: typeof mixedSourceSelection & { skillId: string; skillRevision: string; editorialDigest: string; scriptDigest: string; scriptSections?: string[]; templateId: string; templateVersion: string },
  routing: { taskId: string; model: string; reason: string; steps: string[] }, materialRevision?: MixedSourceMaterialRevision) {
  const input = { targetRuntimeId: runtimeId, mixedSource: selection, routing, ...(materialRevision ? { materialRevision } : {}) };
  const planDigest = canonicalDigest({ revisionId, projectId, input });
  const grant = await tx.capabilityGrant.create({ data: {
    workspaceId, projectId, subjectUserId: userId, runtimeId, planDigest,
    resources: { ...input, externalSend: false, paidCalls: true, providers: ['elevenlabs'] },
    expiresAt: new Date(Date.now() + 3_600_000)
  } });
  const task = await tx.agentTask.create({ data: {
    workspaceId, projectId, conversationId, projectRevisionId: revisionId, kind: 'render',
    capabilityGrantId: grant.id, inputDigest: planDigest, input
  } });
  await tx.auditEvent.create({ data: {
    workspaceId, actorUserId: userId, action: 'creator_project.mixed_source_started', entityType: 'AgentTask',
    entityId: task.id, metadata: { projectId, revisionId, sources: interactiveShowcase.map(source => source.url), requestedProvider: 'elevenlabs', selection, routing }
  } });
  return task;
}
