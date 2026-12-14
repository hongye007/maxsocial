import { Prisma } from '@maxsocial/db';
import { buildCreativeFeedbackProfile, type CreativeFeedbackEntry } from '@maxsocial/shared';

type Db = Pick<Prisma.TransactionClient, 'agentConversationMessage' | 'agentTask'>;
const windowDays = 90;

/**
 * Builds the workspace's recurring review feedback from existing records: human change requests on
 * videos and narration, editorial review findings, and script-check errors. Nothing new is stored.
 */
export async function readCreativeFeedbackProfile(db: Db, workspaceId: string, language: 'zh' | 'en') {
  const since = new Date(Date.now() - windowDays * 86_400_000);
  const [requests, renders, drafts] = await Promise.all([
    db.agentConversationMessage.findMany({
      where: { workspaceId, role: 'user', createdAt: { gte: since },
        OR: [{ metadata: { path: ['videoReview'], not: Prisma.AnyNull } }, { metadata: { path: ['voiceReview'], not: Prisma.AnyNull } }] },
      orderBy: { createdAt: 'desc' }, take: 200, select: { content: true, createdAt: true }
    }),
    db.agentTask.findMany({
      where: { workspaceId, kind: 'render', status: 'completed', createdAt: { gte: since }, result: { path: ['editorialReview'], not: Prisma.AnyNull } },
      orderBy: { createdAt: 'desc' }, take: 100, select: { result: true, createdAt: true }
    }),
    db.agentTask.findMany({
      where: { workspaceId, kind: 'project_copilot', status: 'completed', createdAt: { gte: since }, result: { path: ['draftReview'], not: Prisma.AnyNull } },
      orderBy: { createdAt: 'desc' }, take: 100, select: { result: true, createdAt: true }
    })
  ]);
  const entries: CreativeFeedbackEntry[] = [
    ...requests.map(message => ({ source: 'human' as const, text: message.content, at: message.createdAt.toISOString() })),
    ...renders.flatMap(task => ((task.result as { editorialReview?: { findings?: Array<{ category?: string }> } } | null)?.editorialReview?.findings ?? [])
      .flatMap(finding => typeof finding.category === 'string' ? [{ source: 'editorial' as const, category: finding.category, at: task.createdAt.toISOString() }] : [])),
    ...drafts.flatMap(task => ((task.result as { draftReview?: { issues?: Array<{ code?: string; severity?: string }> } } | null)?.draftReview?.issues ?? [])
      .flatMap(issue => issue.severity === 'error' && typeof issue.code === 'string' ? [{ source: 'script_check' as const, code: issue.code, at: task.createdAt.toISOString() }] : []))
  ];
  return buildCreativeFeedbackProfile(entries, { windowDays, language });
}
