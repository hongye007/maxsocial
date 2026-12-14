import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';

type Tx = Prisma.TransactionClient;
type Conversation = { id: string; metadata: Prisma.JsonValue };

export const conversationMessageOrder = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.AgentConversationMessageOrderByWithRelationInput[];

export function conversationFork(conversation: Conversation) {
  const metadata = conversation.metadata as { fork?: { rootId: string; parentId: string; beforeMessageId: string } } | null;
  return metadata?.fork;
}

export function editableProjectMessage(message: { role: string; content: string; metadata: Prisma.JsonValue }, userId: string) {
  const metadata = message.metadata as { actorUserId?: string; automated?: boolean; videoReview?: unknown; voiceReview?: unknown; attachmentIds?: string[]; attachments?: unknown[] } | null;
  return message.role === 'user' && metadata?.actorUserId === userId && !metadata.automated && !metadata.videoReview && !metadata.voiceReview
    && !metadata.attachmentIds?.length && !metadata.attachments?.length && message.content.length <= 20000
    && !/^(?:\[(?:production-|clarification-review)|请根据当前作品和最新对话制作第一版制作清单|Draft the first production checklist for the current project)/i.test(message.content);
}

export async function conversationHistoryScope(db: Tx, workspaceId: string, projectId: string, conversation: Conversation) {
  const segments: Prisma.AgentConversationMessageWhereInput[] = [{ conversationId: conversation.id }];
  const visited = new Set([conversation.id]);
  let fork = conversationFork(conversation);
  while (fork) {
    if (visited.has(fork.parentId)) throw new ConflictException('Invalid conversation history.');
    visited.add(fork.parentId);
    const parent = await db.agentConversation.findFirst({
      where: { id: fork.parentId, workspaceId, projectId }, select: { id: true, metadata: true }
    });
    const anchor = parent && await db.agentConversationMessage.findFirst({
      where: { id: fork.beforeMessageId, workspaceId, conversationId: parent.id }, select: { id: true, createdAt: true }
    });
    if (!parent || !anchor) throw new ConflictException('Conversation history is unavailable.');
    segments.push({ conversationId: parent.id, OR: [
      { createdAt: { lt: anchor.createdAt } },
      { createdAt: anchor.createdAt, id: { lt: anchor.id } }
    ] });
    fork = conversationFork(parent);
  }
  return { workspaceId, OR: segments } satisfies Prisma.AgentConversationMessageWhereInput;
}
