import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { approvedNarration, fullNarration } from './approved-narration.js';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { canonicalDigest } from './creator-contract.js';
import { conversationHistoryScope, conversationMessageOrder } from './project-conversation-history.js';
import { conversationVoiceReviews } from './conversation-voice-review.js';

export const alignmentCapability = 'conversation_alignment_v1';
export type AlignmentInput = {
  voiceVersionId: string; sampleVersionId: string; subtitleVersionId: string; voiceMessageId: string;
  providerTiming?: Array<{ start: number; end: number }>;
  sources: Array<{ versionId: string; sha256: string; byteSize: number; filename: string; kind: 'video' | 'audio' | 'subtitles' }>;
};

export async function queueConversationAlignment(tx: Prisma.TransactionClient, userId: string, workspaceId: string, projectId: string, versionId: string) {
  const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
  if (!locked.count) throw new NotFoundException('当前项目不可用。');
  const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: { headRevision: true } });
  if (!project.headRevision || project.headRevisionId !== project.confirmedRevisionId) throw new ConflictException('请先确认当前创作简报。');
  const meta = project.stageMetadata as { primaryConversationId?: string; conversationVideoVersionId?: string };
  const conversation = await tx.agentConversation.findFirst({ where: { id: meta.primaryConversationId, workspaceId, projectId } });
  if (!conversation) throw new NotFoundException('找不到当前项目对话。');
  const scope = await conversationHistoryScope(tx, workspaceId, projectId, conversation);
  const messages = await tx.agentConversationMessage.findMany({ where: scope, orderBy: conversationMessageOrder, take: 100 });
  const voice = messages.find(m => (m.metadata as { voicePreview?: { versionId?: string } } | null)?.voicePreview?.versionId === versionId);
  // A completed job is reusable even after its resulting video becomes the current sample.
  const previous = await tx.agentTask.findFirst({ where: { workspaceId, projectId, conversationId: conversation.id, projectRevisionId: project.headRevisionId,
    input: { path: ['conversationAlignment', 'voiceVersionId'], equals: versionId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  if (previous && ['pending', 'claimed', 'running', 'cancel_requested', 'completed'].includes(previous.status)) return { taskId: previous.id, status: previous.status };
  if (!voice || conversationVoiceReviews(messages, meta.conversationVideoVersionId).get(voice.id) !== 'approved') throw new ConflictException('请先通过当前完整配音，再生成新版视频。');
  const refs = await tx.fileReference.findMany({ where: { workspaceId, projectId, role: 'library_upload',
    file: { originProjectId: projectId, state: 'active' }, version: { storageObject: { state: 'committed' } } }, include: { version: true } });
  const audio = refs.find(r => r.versionId === versionId)?.version;
  const provenance = audio?.provenance as { importKind?: string; sampleVersionId?: string; sourceVersionId?: string; sourceKind?: string; checklistMessageId?: string } | undefined;
  if (provenance?.importKind !== 'narration_full' || provenance.sampleVersionId !== meta.conversationVideoVersionId) throw new ConflictException('只能使用与当前样片对应的完整配音。');
  const video = refs.find(r => r.versionId === provenance.sampleVersionId)?.version;
  const subtitle = refs.find(r => r.versionId === provenance.sourceVersionId)?.version;
  if (!audio || !video || !subtitle || audio.contentType !== 'audio/mpeg' || video.contentType !== 'video/mp4' || !/\.srt$/i.test(subtitle.filename)) throw new ConflictException('配音、样片或同名 SRT 已不可用。请导入与已审口播一致的同名 SRT，再重新生成配音。');
  if (provenance.sourceKind === 'approved_narration') {
    const script = await approvedNarration(tx, workspaceId, projectId, conversation, project.headRevision.id);
    if (!script || script.messageId !== provenance.checklistMessageId) {
      throw new ConflictException('已审口播已变化，请重新生成配音。');
    }
    const object = await tx.storageObject.findUniqueOrThrow({ where: { id: subtitle.storageObjectId } });
    const bytes = await readFile(managedArtifactPath(workspaceId, object.key)).catch(() => null);
    if (!bytes || createHash('sha256').update(bytes).digest('hex') !== subtitle.sha256) {
      throw new ConflictException('无法读取样片 SRT，请重新导入字幕。');
    }
    const normalized = (text: string) => text.normalize('NFKC').replace(/\s+/gu, '');
    if (normalized(fullNarration(bytes.toString('utf8'))) !== normalized(script.text)) {
      throw new ConflictException('样片 SRT 与已审口播不一致。请导入使用已审口播的同名 SRT，再重新生成配音和视频。');
    }
  }
  const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, status: 'online', disabledAt: null,
    lastHeartbeatAt: { gt: new Date(Date.now() - 120000) } }, orderBy: { lastHeartbeatAt: 'desc' } });
  const runtime = runtimes.find(r => Array.isArray(r.capabilities) && r.capabilities.includes(alignmentCapability));
  if (!runtime) throw new ConflictException('请连接支持字幕对齐的 Mac Runtime（需要 FFmpeg 和本地 Whisper base 模型）。');
  const subtitleObject = await tx.storageObject.findUniqueOrThrow({ where: { id: subtitle.storageObjectId } });
  const subtitleBytes = await readFile(managedArtifactPath(workspaceId, subtitleObject.key)).catch(() => null);
  const exactCaptionText = subtitleBytes && createHash('sha256').update(subtitleBytes).digest('hex') === subtitle.sha256
    ? fullNarration(subtitleBytes.toString('utf8')) : null;
  const voiceTextHash = (audio.provenance as { sourceTextSha256?: string } | null)?.sourceTextSha256;
  const providerTiming = exactCaptionText && createHash('sha256').update(exactCaptionText).digest('hex') === voiceTextHash
    ? (audio.media as { narrationTiming?: AlignmentInput['providerTiming'] } | null)?.narrationTiming : undefined;
  const input: AlignmentInput = { ...(providerTiming ? { providerTiming } : {}), voiceVersionId: versionId, sampleVersionId: video.id, subtitleVersionId: subtitle.id, voiceMessageId: voice.id,
    sources: [[video, 'video'], [audio, 'audio'], [subtitle, 'subtitles']].map(([v, kind]) => {
      const version = v as typeof video;
      if (version.byteSize > 200 * 1024 * 1024) throw new ConflictException('对齐输入文件超过 200 MB。');
      return { versionId: version.id, sha256: version.sha256, byteSize: version.byteSize, filename: version.filename, kind: kind as AlignmentInput['sources'][number]['kind'] };
    }) };
  const planDigest = canonicalDigest({ input, revisionId: project.headRevisionId });
  const grant = await tx.capabilityGrant.create({ data: { workspaceId, projectId, subjectUserId: userId, runtimeId: runtime.id, planDigest,
    resources: { alignment: input as unknown as Prisma.InputJsonObject, externalSend: false, paidCalls: false }, expiresAt: new Date(Date.now() + 3600000) } });
  const task = await tx.agentTask.create({ data: { workspaceId, projectId, conversationId: conversation.id, kind: 'render',
    projectRevisionId: project.headRevisionId, inputDigest: planDigest, capabilityGrantId: grant.id,
    input: { targetRuntimeId: runtime.id, conversationAlignment: input as unknown as Prisma.InputJsonObject } } });
  for (const source of [video, audio, subtitle]) await tx.fileReference.create({ data: { workspaceId, projectId,
    fileId: source.fileId, versionId: source.id, role: 'library_alignment_input:' + task.id, ownerKind: 'project', ownerKey: 'project:' + projectId, mode: 'pinned' } });
  await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'creator_project.alignment_started', entityType: 'AgentTask', entityId: task.id,
    metadata: { projectId, voiceVersionId: versionId, sampleVersionId: video.id, subtitleVersionId: subtitle.id, externalSend: false, paidCalls: false } } });
  return { taskId: task.id, status: task.status };
}

export async function publishConversationAlignment(tx: Prisma.TransactionClient, task: { id: string; workspaceId: string; projectId: string | null; conversationId: string | null; projectRevisionId: string | null; input: Prisma.JsonValue }) {
  const input = (task.input as { conversationAlignment?: AlignmentInput }).conversationAlignment;
  if (!input || !task.projectId || !task.conversationId) return;
  // Serialize publication with review feedback and revision changes.
  await tx.contentProject.update({ where: { id: task.projectId }, data: { updatedAt: new Date() } });
  const project = await tx.contentProject.findUniqueOrThrow({ where: { id: task.projectId } });
  const metadata = project.stageMetadata as Prisma.InputJsonObject;
  const files = await tx.fileVersion.findMany({ where: { taskId: task.id, workspaceId: task.workspaceId }, include: { file: true } });
  const video = files.find(v => v.file.outputRole === 'final_video');
  const subtitle = files.find(v => v.file.outputRole === 'subtitles');
  if (!video || !subtitle) throw new ConflictException('新版视频和字幕尚未完整保存。');
  const conversation = await tx.agentConversation.findUniqueOrThrow({ where: { id: task.conversationId } });
  const scope = await conversationHistoryScope(tx, task.workspaceId, task.projectId, conversation);
  const messages = await tx.agentConversationMessage.findMany({ where: scope, orderBy: conversationMessageOrder, take: 100 });
  const current = metadata.primaryConversationId === task.conversationId && metadata.conversationVideoVersionId === input.sampleVersionId
    && project.headRevisionId === task.projectRevisionId && project.status !== 'archived'
    && conversationVoiceReviews(messages, input.sampleVersionId).get(input.voiceMessageId) === 'approved';
  if (current) {
    for (const version of [video, subtitle]) await tx.fileReference.create({ data: { workspaceId: task.workspaceId, projectId: task.projectId,
      fileId: version.fileId, versionId: version.id, role: 'library_upload', ownerKey: 'project:' + task.projectId, mode: 'pinned' } });
    await tx.contentProject.update({ where: { id: task.projectId }, data: { stageMetadata: { ...metadata,
      conversationVideoVersionId: video.id, conversationVideoAddedAt: new Date().toISOString(), conversationVideoReview: null } } });
  }
  await tx.agentConversationMessage.create({ data: { workspaceId: task.workspaceId, conversationId: task.conversationId, taskId: task.id, role: 'assistant',
    content: current ? '已按通过的完整配音重新对齐字幕与画面，新版视频已加入对话，等待审阅。' : '字幕与音画对齐已完成；制作期间项目或配音发生变化，结果已保存为历史产物，未替换当前样片。',
    metadata: { automated: true, alignmentResult: { taskId: task.id, versionId: video.id, voiceVersionId: input.voiceVersionId, current } } } });
}
