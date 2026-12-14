import { ConflictException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

type Brief = { objective?: string; constraints?: string[]; successSignal?: string };
type Media = { width: number; height: number; duration: number; audio: boolean; subtitles: boolean };

export function releaseVideoIssues(brief: Brief, media: Media) {
  const requirements = [...(brief.constraints ?? []), brief.successSignal ?? '', brief.objective ?? ''].join('\n');
  const issues: string[] = [];
  const duration = requirements.match(/(\d+(?:\.\d+)?)\s*(?:秒|s\b)?\s*[-–—~～至到]\s*(\d+(?:\.\d+)?)\s*(?:秒|s\b|seconds?\b)/i);
  if (duration) {
    const minSec = Number(duration[1]);
    const maxSec = Number(duration[2]);
    // Ignore sub-clip hook phrases like "前 3-5 秒" when evaluating full video length, and allow +/-15% or 2s tolerance
    if (maxSec >= 8 && (media.duration < Math.max(1, minSec - Math.max(2, minSec * 0.15)) || media.duration > maxSec + Math.max(2, maxSec * 0.15))) {
      issues.push(`成片 ${media.duration.toFixed(2)} 秒，超出简报目标范围 ${duration[1]}–${duration[2]} 秒`);
    }
  }
  const ratio = requirements.match(/\b(9\s*[:：]\s*16|16\s*[:：]\s*9|1\s*[:：]\s*1|4\s*[:：]\s*5)\b/);
  if (ratio) {
    const [width, height] = ratio[1].split(/[:：]/).map(Number);
    if (Math.abs(media.width / media.height / (width / height) - 1) > 0.04) {
      issues.push(`成片画幅 ${media.width}×${media.height}，简报要求 ${width}:${height}`);
    }
  } else if (/竖屏|portrait|vertical/i.test(requirements) && !/横屏|landscape/i.test(requirements) && media.width >= media.height) {
    issues.push('简报要求竖屏成片');
  }
  if (/口播|旁白|narration|voiceover/i.test(requirements) && !/(?:无|不加|不要|无需)(?:口播|旁白|人声)/i.test(requirements) && !media.audio) {
    issues.push('成片缺少音轨');
  }
  return issues;
}

export async function checkReleaseVideo(path: string, brief: Brief) {
  const { stdout } = await promisify(execFile)('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
    { timeout: 15_000, maxBuffer: 1024 * 1024 }).catch(() => { throw new ConflictException('无法读取成片技术信息，请检查 MP4 或 FFprobe。'); });
  const { streams, format } = JSON.parse(stdout) as {
    streams: Array<{ codec_type: string; width?: number; height?: number; disposition?: { attached_pic?: number }; side_data_list?: Array<{ rotation?: number }> }>;
    format: { duration?: string };
  };
  const video = streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  const duration = Number(format.duration);
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0) throw new ConflictException('成片缺少有效视频轨或时长。');
  const rotated = video.side_data_list?.some(side => Math.abs((side.rotation ?? 0) % 180) === 90);
  return releaseVideoIssues(brief, { width: rotated ? video.height : video.width, height: rotated ? video.width : video.height,
    duration, audio: streams.some(stream => stream.codec_type === 'audio'), subtitles: streams.some(stream => stream.codec_type === 'subtitle') });
}

export async function checkReleaseMaterials(db: import('@maxsocial/db').Prisma.TransactionClient, workspaceId: string,
  projectId: string, revisionId: string, conversationId: string | undefined) {
  if (!conversationId) return [];
  const messages = await db.agentConversationMessage.findMany({
    where: { workspaceId, conversationId, OR: [
      { role: 'user', content: { startsWith: '[production-material-search] ' }, metadata: { path: ['baseRevisionId'], equals: revisionId } },
      { role: 'system', metadata: { path: ['eventKind'], equals: 'material_choice' } }
    ] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100
  });
  const request = messages.find(message => message.role === 'user');
  if (!request) return [];
  const task = await db.agentTask.findFirst({ where: { workspaceId, projectId, conversationId, kind: 'project_copilot',
    status: 'completed', input: { path: ['messageId'], equals: request.id } }, select: { id: true } });
  const reply = task && await db.agentConversationMessage.findFirst({ where: { workspaceId, conversationId, taskId: task.id, role: 'assistant' } });
  if (!reply) return ['逐镜头素材清单尚未完成'];
  const parse = (value: string): unknown => {
    const cleaned = value.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, '');
    try { return JSON.parse(cleaned); } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) { try { return JSON.parse(match[0]); } catch { return null; } }
      return null;
    }
  };
  const plan = parse(reply.content) as { items?: Array<{ id: string; shot: string; type: string; method: string }> } | null;
  if (!Array.isArray(plan?.items)) return [];
  const choices = messages.filter(message => message.role === 'system').map(message => parse(message.content))
    .filter((choice): choice is { requestId: string; needId: string; action: string; fileVersionId?: string; fileVersionIds?: string[] } =>
      !!choice && typeof choice === 'object' && 'requestId' in choice && choice.requestId === request.id);
  const pending = [];
  for (const need of plan.items) {
    if (!need || !['photo', 'illustration', 'screenshot', 'screen_recording', 'motion'].includes(need.type)) continue;
    const choice = choices.find(candidate => candidate.needId === need.id);
    if (need.method === 'search' && choice?.action !== 'user' && choice?.action !== 'provided') continue;
    const ids = choice?.fileVersionIds ?? (choice?.fileVersionId ? [choice.fileVersionId] : []);
    if (choice?.action !== 'provided' || !ids.length || !await db.fileReference.findFirst({
      where: { workspaceId, projectId, versionId: { in: ids }, file: { state: 'active', kind: { in: ['image', 'video'] } },
        version: { storageObject: { state: 'committed' } } }, select: { id: true }
    })) pending.push(need.shot);
  }
  return pending.length ? [`缺少已关联的必需画面素材（${[...new Set(pending)].join('、')}）`] : [];
}
