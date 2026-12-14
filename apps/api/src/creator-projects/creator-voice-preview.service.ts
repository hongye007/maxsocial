import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PrismaService } from '../prisma.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { resolveElevenLabsVoice, synthesizeNarration } from '../system-settings/elevenlabs-voice.js';
import { approvedNarration, fullNarration } from './approved-narration.js';
import { CreatorProjectService } from './creator-project.service.js';

export function isVoicePreviewRequest(content: string) {
  const command = content.trim().replace(/\s+/gu, '');
  return /^(?:\/试听|\/voice-preview|(?:请)?(?:先)?用(?:默认(?:的)?(?:配音(?:工具)?|ElevenLabs)|ElevenLabs)[，,]?(?:(?:把|用)现有口播)?生成(?:一小段|一段)?(?:配音)?(?:给我)?试听)[。！!]?$/iu.test(command);
}

export function isFullNarrationRequest(content: string) {
  const command = content.trim().replace(/\s+/gu, '');
  return /^(?:\/(?:配音(?:字幕)?|narrate(?:-srt)?)|(?:请|帮我)?(?:直接|继续|现在)?(?:(?:使用|用|采用)默认(?:的)?(?:音色|配音配置)(?:给(?:这版|样片|现有口播|整篇口播))?(?:生成|合成)?(?:整篇|完整|全篇)?配音|(?:生成|合成)(?:整篇|完整|全篇)(?:口播)?配音))[。！!]?$/u.test(command);
}

function openingNarration(srt: string) {
  const cues = srt.replace(/^\uFEFF/, '').replace(/\r/g, '').trim().split(/\n{2,}/);
  let excerpt = '';
  for (const cue of cues) {
    const [index, time, ...lines] = cue.split('\n');
    if (!/^\d+$/.test(index) || !/^\d{2}:\d{2}:\d{2}[,.]\d{3} --> /.test(time ?? '')) break;
    const line = lines.join(' ').trim();
    if (!line || [...excerpt, ...line].length > 100) break;
    excerpt += (excerpt ? ' ' : '') + line;
    if ([...excerpt].length >= 45) break;
  }
  if (!excerpt) throw new BadRequestException('找不到适合试听的开场口播。请检查样片字幕。');
  return excerpt;
}

@Injectable()
export class CreatorVoicePreviewService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService,
    @Inject(CreatorProjectService) private readonly creator: CreatorProjectService) {}

  async run(userId: string, workspaceId: string, projectId: string, key: string, input: { content: string; clientMessageId: string; edit?: { messageId: string; conversationId: string } }, mode: 'preview' | 'full' = 'preview') {
    const full = mode === 'full';
    const label = full ? '完整配音' : '配音试听';
    const attemptId = randomUUID();
    const reservation = await this.creator.command(userId, workspaceId, (full ? 'conversation.narration:' : 'conversation.voice_preview:') + projectId, key, input, async tx => {
      const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new NotFoundException('当前项目不可用。');
      const project = await tx.contentProject.findFirst({
        where: { id: projectId, workspaceId, status: { not: 'archived' } },
        select: { stageMetadata: true, confirmedRevisionId: true, headRevision: { select: { id: true, brief: true } } }
      });
      if (!project?.headRevision) throw new NotFoundException('当前项目不可用。');
      const metadata = project.stageMetadata as { primaryConversationId?: string; conversationVideoVersionId?: string } | null;
      if (!metadata?.primaryConversationId || !metadata.conversationVideoVersionId) throw new BadRequestException('请先把要配音的样片加入项目对话。');
      const conversation = input.edit ? await this.creator.forkForMessageEdit(tx, userId, workspaceId, projectId, input.edit) : await tx.agentConversation.findFirst({ where: { id: metadata.primaryConversationId, workspaceId, projectId }, select: { id: true, metadata: true } });
      if (!conversation) throw new NotFoundException('项目对话不可用。');
      const scope = { workspaceId, projectId, role: 'library_upload', file: { originProjectId: projectId, state: 'active' } } as const;
      const target = await tx.fileReference.findFirst({ where: { ...scope, versionId: metadata.conversationVideoVersionId,
        version: { contentType: 'video/mp4', storageObject: { state: 'committed' } } }, include: { version: true } });
      if (!target) throw new NotFoundException('找不到当前样片版本。');
      const narration = full && project.confirmedRevisionId === project.headRevision.id
        ? await approvedNarration(tx, workspaceId, projectId, conversation, project.headRevision.id) : null;
      const explicitSubtitle = /^\/(?:配音字幕|narrate-srt)$/i.test(input.content.trim());
      if (full && !narration && !explicitSubtitle) {
        throw new ConflictException('请先确认当前制作清单中的口播。若要明确使用样片同名 SRT，请发送 /配音字幕。');
      }
      const script = explicitSubtitle ? null : narration;
      const subtitleFilename = target.version.filename.replace(/\.mp4$/i, '.srt');
      const subtitles = await tx.fileReference.findMany({ where: { ...scope,
        version: { filename: subtitleFilename, projectRevisionId: target.version.projectRevisionId,
          byteSize: { lte: 128 * 1024 }, storageObject: { state: 'committed', backend: 'creator_upload' } } },
        include: { version: { include: { storageObject: true } } }, take: 2 });
      if (!script && subtitles.length !== 1) throw new BadRequestException('请在项目文件中为该样片保留一份同名 SRT 字幕。');
      const subtitle = subtitles.length === 1 ? subtitles[0].version : null;
      const message = await tx.agentConversationMessage.create({ data: { workspaceId, conversationId: conversation.id, role: 'user',
        clientMessageId: input.clientMessageId, content: input.content, metadata: { actorUserId: userId, voicePreviewRequested: true } } });
      const language = (project.headRevision.brief as { language?: string }).language?.slice(0, 2).toLowerCase();
      return { attemptId, conversationId: conversation.id, messageId: message.id, sampleVersionId: target.version.id,
        sampleFilename: target.version.filename, sourceVersionId: subtitle?.id ?? null, sourceStorageKey: subtitle?.storageObject.key ?? null,
        sourceSha256: subtitle?.sha256 ?? null, script, languageCode: language && /^[a-z]{2}$/.test(language) ? language : 'zh' };
    }) as { attemptId: string; conversationId: string; messageId: string; sampleVersionId: string; sampleFilename: string;
      sourceVersionId: string | null; sourceStorageKey: string | null; sourceSha256: string | null; script?: { text: string; messageId: string } | null; languageCode: string };

    const receipt = { messageId: reservation.messageId, conversationId: reservation.conversationId };
    if (reservation.attemptId !== attemptId) {
      const reply = await this.db.agentConversationMessage.findFirst({
        where: { workspaceId, conversationId: reservation.conversationId, role: 'assistant',
          metadata: { path: ['replyToMessageId'], equals: reservation.messageId } },
        select: { metadata: true }
      });
      const result = reply?.metadata as { voicePreview?: unknown; voicePreviewFailure?: string } | undefined;
      if (result?.voicePreview) return { ...receipt, status: 'completed' as const, preview: result.voicePreview };
      if (reply) return { ...receipt, status: 'failed' as const, reason: result?.voicePreviewFailure ?? label + '生成失败。' };
      return { ...receipt, status: 'pending' as const };
    }

    const storageKey = randomUUID();
    const path = managedArtifactPath(workspaceId, storageKey);
    let storageAttempted = false;
    let phase: 'source' | 'provider' | 'storage' = 'source';
    try {
      const config = await resolveElevenLabsVoice(this.db, workspaceId);
      if (!config) throw new BadRequestException('请先在 AI 工具设置中配置 ElevenLabs 的凭证和模型，并选为默认配音服务。');
      let text = reservation.script?.text;
      if (!text) {
        if (!reservation.sourceStorageKey) throw new ConflictException('样片字幕不可用。');
        const bytes = await readFile(managedArtifactPath(workspaceId, reservation.sourceStorageKey));
        if (createHash('sha256').update(bytes).digest('hex') !== reservation.sourceSha256) throw new ConflictException('样片字幕校验失败。');
        text = (full ? fullNarration : openingNarration)(bytes.toString('utf8'));
      }
      phase = 'provider';
      const generated = await synthesizeNarration(config, text, reservation.languageCode, mode);
      phase = 'storage';
      const sha256 = createHash('sha256').update(generated.bytes).digest('hex');
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      storageAttempted = true;
      await writeFile(path, generated.bytes, { mode: 0o600, flag: 'wx', flush: true });
      const preview = await this.db.$transaction(async tx => {
        const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
        if (!locked.count) throw new NotFoundException('当前项目不可用。');
        const target = await tx.fileVersion.findFirstOrThrow({ where: { id: reservation.sampleVersionId, workspaceId,
          file: { originProjectId: projectId, state: 'active' }, references: { some: { projectId, workspaceId, role: 'library_upload' } } } });
        const filename = reservation.sampleFilename.replace(/\.mp4$/i, '').slice(0, 128) + (full ? '-narration.mp3' : '-voice-preview.mp3');
        const provenance = { kind: 'user_upload', importKind: full ? 'narration_full' : 'narration_preview', ...generated.provenance, sampleVersionId: target.id,
          sourceVersionId: reservation.sourceVersionId, sourceKind: reservation.script ? 'approved_narration' : 'sample_srt',
          ...(reservation.script ? { checklistMessageId: reservation.script.messageId } : {}), sourceTextSha256: createHash('sha256').update(text).digest('hex'),
          inputCharacters: [...text].length, actorUserId: userId };
        const file = await tx.file.create({ data: { workspaceId, originProjectId: projectId, outputRole: 'library_' + storageKey, kind: 'audio', defaultName: filename } });
        const object = await tx.storageObject.create({ data: { workspaceId, backend: 'creator_upload', key: storageKey, sha256, byteSize: generated.bytes.length } });
        const version = await tx.fileVersion.create({ data: { workspaceId, fileId: file.id, ordinal: 1, storageObjectId: object.id,
          projectRevisionId: target.projectRevisionId, productionDigest: target.productionDigest, filename, contentType: 'audio/mpeg',
          byteSize: generated.bytes.length, sha256, media: generated.timing ? { narrationTiming: generated.timing } : {}, provenance } });
        await tx.file.update({ where: { id: file.id }, data: { headVersionId: version.id } });
        const reference = await tx.fileReference.create({ data: { workspaceId, projectId, fileId: file.id, versionId: version.id,
          role: 'library_upload', ownerKey: 'project:' + projectId } });
        const voicePreview = { fileId: file.id, versionId: version.id, referenceId: reference.id, filename,
          sampleFilename: reservation.sampleFilename, ...provenance };
        await tx.agentConversationMessage.create({ data: { workspaceId, conversationId: reservation.conversationId, role: 'assistant',
          content: `已用 ${generated.provenance.voiceName} 生成${full ? '完整配音' : '开场配音试听'}。`,
          metadata: { automated: true, voicePreview, replyToMessageId: reservation.messageId } } });
        await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: full ? 'creator_project.narration_generated' : 'creator_project.voice_preview_generated',
          entityType: 'FileVersion', entityId: target.id, metadata: { ...provenance, previewVersionId: version.id, projectId } } });
        return voicePreview;
      });
      return { ...receipt, status: 'completed' as const, preview };
    } catch (error) {
      if (storageAttempted) await unlink(path).catch(() => undefined);
      const safeCode = error instanceof Error && /^(?:elevenlabs_[a-z_]+|http_\d{3}|no_premade_voice|invalid_audio)$/.test(error.message) ? error.message : null;
      const reason = error instanceof BadRequestException || error instanceof ConflictException ? error.message :
        safeCode ? `ElevenLabs 返回 ${safeCode}。` : phase === 'storage' ? 'ElevenLabs 已返回音频，但项目保存失败。'
          : phase === 'source' ? '读取样片字幕失败。' : 'ElevenLabs 请求失败。';
      await this.db.agentConversationMessage.create({ data: { workspaceId, conversationId: reservation.conversationId, role: 'assistant',
        content: `${label}生成失败。 ${reason}`, metadata: { automated: true, replyToMessageId: reservation.messageId, voicePreviewFailure: reason } } });
      return { ...receipt, status: 'failed' as const, reason };
    }
  }
}
