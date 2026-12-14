import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { conversationHistoryScope, conversationMessageOrder } from './project-conversation-history.js';

export async function approvedNarration(db: Prisma.TransactionClient, workspaceId: string, projectId: string,
  conversation: { id: string; metadata: Prisma.JsonValue }, revisionId: string) {
  const scope = await conversationHistoryScope(db, workspaceId, projectId, conversation);
  const snapshot = await db.agentConversationMessage.findFirst({
    where: { ...scope, role: 'system', AND: [
      { metadata: { path: ['eventKind'], equals: 'checklist_confirmed' } },
      { metadata: { path: ['baseRevisionId'], equals: revisionId } }
    ] },
    orderBy: conversationMessageOrder
  });
  if (!snapshot) return null;
  let text: string;
  try {
    const { items } = JSON.parse(snapshot.content) as { items: Array<{ id?: string; title: string; body: string }> };
    text = items.filter(item => item.id
      ? /^(opening|main(?:-[1-8])?|ending)$/.test(item.id)
      : /^(开场口播|正文(?: \d+)?|结尾|Opening narration|Main section|Main \d+|Closing)$/i.test(item.title))
      .map(item => item.body.trim()).filter(Boolean).join(' ');
  } catch {
    throw new ConflictException('已审制作清单无法读取，请重新确认口播。');
  }
  if ([...text].length > 5000) throw new ConflictException('已审口播超过单次合成的 5000 字限制。');
  return text ? { text, messageId: snapshot.id } : null;
}

export function fullNarration(srt: string) {
  const cues = srt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n[\t ]*\n+/);
  const lines = cues.map(cue => {
    const [index, time, ...body] = cue.split('\n');
    const line = body.map(part => part.trim()).join(' ').trim();
    if (!/^\d+$/.test(index.trim()) || !/^\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(time ?? '') || !line) {
      throw new BadRequestException('样片字幕有无效段落，请修正 SRT 后重新合成。');
    }
    return line;
  });
  const text = lines.join(' ');
  if ([...text].length > 5000) throw new BadRequestException('这份口播超过单次合成的 5000 字限制。');
  return text;
}
