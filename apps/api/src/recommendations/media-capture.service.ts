import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException
} from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '@maxsocial/db';
import {
  inferInspirationAutoTags,
  inferInspirationIntent,
  type ExternalMediaPlatform,
  type InspirationSmartThumbnail,
  type ParseExternalMediaInput,
  type SaveExternalMediaInput
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { extractKeyframesFromVideo } from './inspiration-thumbnail.util.js';
import {
  classifyInspirationByVision,
  isPlaceholderInspirationTitle
} from './inspiration-vision-tagger.js';
import {
  detectPlatformFromUrl,
  extractDouyinVideoId,
  extractHashtags,
  extractKuaishouPhotoId,
  extractUrlFromShareText,
  extractWechatChannelsId,
  extractYouTubeVideoId,
  isAllowedMediaDownloadUrl,
  isDouyinNoteUrl,
  parseDouyinShareHtml,
  parseKuaishouShareHtml,
  parseOpenGraphHtml,
  parseXiaohongshuHtml,
  parseYouTubeMetadata,
  type ParsedExternalMedia
} from './media-capture.parsers.js';

const mobileUserAgent =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const desktopUserAgent =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const fetchTimeoutMs = 10_000;
const tokenTtlMs = 15 * 60_000;
const maxDownloadBytes = 100 * 1024 * 1024;

type DownloadTokenEntry = {
  workspaceId: string;
  targetUrl: string;
  filename: string;
  kind: 'video' | 'cover';
  referer: string;
  cacheKey?: string;
  forceRefresh?: boolean;
  expiresAt: number;
};

export type ExternalMediaCaptureResponse = ParsedExternalMedia & {
  coverDownloadToken: string | null;
  videoDownloadToken: string | null;
  capturedAt: string;
};

@Injectable()
export class MediaCaptureService {
  private readonly downloadTokens = new Map<string, DownloadTokenEntry>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async parse(
    userId: string,
    workspaceId: string,
    input: ParseExternalMediaInput
  ): Promise<ExternalMediaCaptureResponse> {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const parsed = await this.parseRawMedia(input.rawInput);
    return this.attachDownloadTokens(workspaceId, parsed);
  }

  async parseRawMedia(rawInput: string): Promise<ParsedExternalMedia> {
    const extractedUrl = extractUrlFromShareText(rawInput);
    if (!extractedUrl) {
      throw new BadRequestException('未在输入内容中识别到有效的链接，请粘贴抖音分享口令或短视频链接。');
    }

    const detected = detectPlatformFromUrl(extractedUrl);
    if (!detected) {
      throw new BadRequestException('当前支持解析抖音、TikTok、YouTube、小红书的公开链接。');
    }

    return this.resolvePlatformMedia(detected.platform, detected.url);
  }

  async prepareInspirationMedia(
    userId: string,
    workspaceId: string,
    itemId: string,
    forceRefresh = false
  ): Promise<ExternalMediaCaptureResponse> {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const item = await this.prisma.inspirationItem.findFirst({
      where: { id: itemId, workspaceId }
    });
    if (!item) {
      throw new NotFoundException('未找到该收藏条目。');
    }

    const rawInput = item.sourceUrl?.trim() || extractUrlFromShareText(item.content) || '';
    if (!rawInput) {
      throw new BadRequestException('该收藏条目不包含可解析的视频或网页链接。');
    }

    const snapshot =
      item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : {};
    const cachedVideoUrl = typeof snapshot.videoUrl === 'string' && snapshot.videoUrl.trim() ? snapshot.videoUrl.trim() : null;
    const cachedCoverUrl = typeof snapshot.coverUrl === 'string' && snapshot.coverUrl.trim() ? snapshot.coverUrl.trim() : null;
    const detected = detectPlatformFromUrl(rawInput);

    if (!forceRefresh && (cachedVideoUrl || cachedCoverUrl) && detected) {
      const parsed: ParsedExternalMedia = {
        platform: detected.platform,
        externalId: typeof snapshot.externalId === 'string' ? snapshot.externalId : null,
        sourceUrl: item.sourceUrl ?? rawInput,
        title: item.title,
        description: item.content,
        hashtags: Array.isArray(snapshot.hashtags)
          ? snapshot.hashtags.filter((t): t is string => typeof t === 'string')
          : extractHashtags(item.content),
        authorName: item.authorName ?? null,
        coverUrl: cachedCoverUrl,
        videoUrl: cachedVideoUrl,
        durationSeconds: typeof snapshot.durationSeconds === 'number' ? snapshot.durationSeconds : null,
        metrics: {},
        limitations: []
      };
      return this.attachDownloadTokens(workspaceId, parsed, { itemId: item.id, forceRefresh: false });
    }

    const parsed = await this.parseRawMedia(rawInput);
    const nextSnapshot: Prisma.InputJsonObject = {
      ...snapshot,
      source: typeof snapshot.source === 'string' ? snapshot.source : 'media_capture',
      platform: parsed.platform,
      externalId: parsed.externalId ?? null,
      coverUrl: parsed.coverUrl ?? cachedCoverUrl ?? null,
      videoUrl: parsed.videoUrl ?? cachedVideoUrl ?? null,
      ...(parsed.livePhotos?.length ? { livePhotos: parsed.livePhotos } : {}),
      durationSeconds: parsed.durationSeconds ?? null,
      hashtags: parsed.hashtags
    };

    await this.prisma.inspirationItem.update({
      where: { id: item.id },
      data: {
        authorName: item.authorName ?? parsed.authorName ?? undefined,
        metricsSnapshot: nextSnapshot
      }
    });

    return this.attachDownloadTokens(workspaceId, {
      ...parsed,
      coverUrl: parsed.coverUrl ?? cachedCoverUrl,
      videoUrl: parsed.videoUrl ?? cachedVideoUrl
    }, { itemId: item.id, forceRefresh });
  }

  private attachDownloadTokens(
    workspaceId: string,
    parsed: ParsedExternalMedia,
    options?: { itemId?: string; forceRefresh?: boolean }
  ): ExternalMediaCaptureResponse {
    this.pruneExpiredTokens();

    const safeBase = sanitizeFilename(parsed.title || parsed.externalId || parsed.platform);
    const referer = platformReferer(parsed.platform);

    const coverDownloadToken = parsed.coverUrl && isAllowedMediaDownloadUrl(parsed.coverUrl)
      ? this.issueDownloadToken({
          workspaceId,
          targetUrl: parsed.coverUrl,
          filename: `${safeBase}-cover.jpg`,
          kind: 'cover',
          referer,
          cacheKey: options?.itemId ? `media-capture-${options.itemId}-cover` : undefined,
          forceRefresh: options?.forceRefresh
        })
      : null;

    const videoDownloadToken = parsed.videoUrl && isAllowedMediaDownloadUrl(parsed.videoUrl)
      ? this.issueDownloadToken({
          workspaceId,
          targetUrl: parsed.videoUrl,
          filename: `${safeBase}.mp4`,
          kind: 'video',
          referer,
          cacheKey: options?.itemId ? `media-capture-${options.itemId}-video` : undefined,
          forceRefresh: options?.forceRefresh
        })
      : null;

    return {
      ...parsed,
      coverDownloadToken,
      videoDownloadToken,
      capturedAt: new Date().toISOString()
    };
  }

  async streamDownload(
    userId: string,
    workspaceId: string,
    token: string,
    res: Response,
    inline: boolean
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    this.pruneExpiredTokens();

    const entry = this.downloadTokens.get(token);
    if (!entry || entry.workspaceId !== workspaceId || entry.expiresAt <= Date.now()) {
      throw new NotFoundException('下载链接已过期或无效，请重新解析原链接。');
    }
    if (!isAllowedMediaDownloadUrl(entry.targetUrl)) {
      throw new BadRequestException('目标媒体地址不符合安全策略。');
    }

    const cacheFile = entry.cacheKey ? managedArtifactPath(workspaceId, entry.cacheKey) : null;
    if (cacheFile && !entry.forceRefresh) {
      const cachedBytes = await readFile(cacheFile).catch(() => null);
      if (cachedBytes && cachedBytes.byteLength > 0) {
        const contentType = entry.kind === 'video' ? 'video/mp4' : 'image/jpeg';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('X-MaxSocial-Cache', 'HIT');
        res.setHeader(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(entry.filename)}`
        );
        res.setHeader('Content-Length', String(cachedBytes.byteLength));
        res.end(cachedBytes);
        return;
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      const upstream = await fetch(entry.targetUrl, {
        headers: {
          'User-Agent': entry.kind === 'video' ? mobileUserAgent : desktopUserAgent,
          Referer: entry.referer
        },
        redirect: 'follow',
        signal: controller.signal
      });
      if (!upstream.ok || !upstream.body) {
        throw new ServiceUnavailableException(`无法下载源媒体文件（HTTP ${upstream.status}）。`);
      }

      const contentLengthHeader = upstream.headers.get('content-length');
      const contentLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : 0;
      if (contentLength > maxDownloadBytes) {
        throw new BadRequestException('媒体文件超过 100MB 限制，暂不支持代理下载。');
      }

      const rawContentType = (upstream.headers.get('content-type') || '').split(';', 1)[0]?.trim().toLowerCase() || '';
      const safeContentType = rawContentType.startsWith('video/') || rawContentType.startsWith('image/') || rawContentType.startsWith('audio/')
        ? rawContentType
        : (entry.kind === 'video' ? 'video/mp4' : 'image/jpeg');
      res.setHeader('Content-Type', safeContentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(entry.filename)}`
      );
      if (contentLength > 0) {
        res.setHeader('Content-Length', String(contentLength));
      }

      const reader = upstream.body.getReader();
      let written = 0;
      const chunks: Buffer[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        written += value.byteLength;
        if (written > maxDownloadBytes) {
          res.destroy();
          return;
        }
        const buf = Buffer.from(value);
        if (cacheFile) chunks.push(buf);
        res.write(buf);
      }
      res.end();
      if (cacheFile && written > 0) {
        void mkdir(dirname(cacheFile), { recursive: true })
          .then(() => writeFile(cacheFile, Buffer.concat(chunks)))
          .catch(() => {});
      }
    } catch (caught) {
      if (caught instanceof BadRequestException || caught instanceof NotFoundException || caught instanceof ServiceUnavailableException) {
        throw caught;
      }
      throw new ServiceUnavailableException('媒体下载超时或上游拒绝连接，请稍后重试。');
    } finally {
      clearTimeout(timeout);
    }
  }

  async saveAsInspiration(userId: string, input: SaveExternalMediaInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.inspirationItem.findFirst({
      where: { workspaceId: input.workspaceId, sourceUrl: input.sourceUrl, archivedAt: null }
    });
    if (existing) {
      return { provider: 'media_capture_import' as const, created: false, inspirationItem: existing };
    }

    const baseTags = Array.from(
      new Set([
        'media-capture',
        input.platform,
        ...input.hashtags.map((tag) => tag.replace(/^#/, '').slice(0, 40)).filter(Boolean)
      ])
    ).slice(0, 12);

    const resolvedIntent = inferInspirationIntent({
      explicitIntent: input.intent,
      title: input.inspirationTitle ?? input.title,
      content: input.description || input.title,
      tags: baseTags,
      platform: input.platform
    });

    const tags = inferInspirationAutoTags({
      title: input.inspirationTitle ?? input.title,
      content: input.description || input.title,
      tags: baseTags,
      platform: input.platform,
      sourceUrl: input.sourceUrl,
      intent: resolvedIntent
    });

    const inspirationItem = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: input.workspaceId,
        sourceType: 'url',
        sourceUrl: input.sourceUrl,
        platform: input.platform === 'kuaishou' ? undefined : input.platform,
        authorName: input.authorName ?? undefined,
        title: (input.inspirationTitle ?? input.title).slice(0, 200),
        content: (input.description || input.title).slice(0, 5000),
        hook: input.hashtags.length > 0 ? input.hashtags.map((t) => `#${t}`).join(' ').slice(0, 500) : undefined,
        category: `${platformLabel(input.platform)}解析素材`,
        topic: input.hashtags[0]?.slice(0, 120) ?? '外部参考视频',
        tags,
        metricsSnapshot: {
          source: 'media_capture',
          intent: resolvedIntent,
          platform: input.platform,
          externalId: input.externalId ?? null,
          coverUrl: input.coverUrl ?? null,
          videoUrl: input.videoUrl ?? null,
          durationSeconds: input.durationSeconds ?? null,
          hashtags: input.hashtags,
          ...(input.metrics ?? {})
        } as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'media_capture.saved',
        entityType: 'InspirationItem',
        entityId: inspirationItem.id,
        metadata: {
          platform: input.platform,
          sourceUrl: input.sourceUrl,
          intent: resolvedIntent,
          hasVideoUrl: Boolean(input.videoUrl)
        }
      }
    });

    // Non-blocking background smart keyframe extraction for newly captured media
    if (input.videoUrl || input.coverUrl) {
      this.scheduleAutoThumbnailExtraction(input.workspaceId, inspirationItem.id);
    }

    return { provider: 'media_capture_import' as const, created: true, inspirationItem };
  }

  scheduleAutoThumbnailExtraction(workspaceId: string, itemId: string) {
    void this.extractInspirationThumbnailInternal(workspaceId, itemId, false).catch(() => {});
  }

  async extractInspirationThumbnail(
    userId: string,
    workspaceId: string,
    itemId: string,
    force = false
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.extractInspirationThumbnailInternal(workspaceId, itemId, force);
  }

  async uploadInspirationThumbnails(
    userId: string,
    workspaceId: string,
    itemId: string,
    input: {
      selectedIndex: number;
      candidates: Array<{
        index: number;
        timestampMs: number;
        score: number;
        width?: number;
        height?: number;
        dataBase64: string;
      }>;
    }
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const item = await this.prisma.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
    if (!item) throw new NotFoundException('未找到该收藏条目。');

    if (!input.candidates.length || input.candidates.length > 8) {
      throw new BadRequestException('候选帧数量须在 1 到 8 张之间。');
    }

    const savedCandidates: InspirationSmartThumbnail['candidates'] = [];
    for (const cand of input.candidates) {
      const cleaned = cand.dataBase64.replace(/^data:image\/\w+;base64,/, '');
      const bytes = Buffer.from(cleaned, 'base64');
      if (bytes.byteLength === 0 || bytes.byteLength > 600 * 1024) {
        throw new BadRequestException('单张缩略图须在 600KB 以内。');
      }
      const candPath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-c${cand.index}`);
      await mkdir(dirname(candPath), { recursive: true });
      await writeFile(candPath, bytes);
      savedCandidates.push({
        index: cand.index,
        timestampMs: cand.timestampMs,
        score: cand.score,
        width: cand.width,
        height: cand.height
      });
    }

    const chosen = savedCandidates.find((c) => c.index === input.selectedIndex) ?? savedCandidates[0]!;
    const activePath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-active`);
    const chosenPath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-c${chosen.index}`);
    await mkdir(dirname(activePath), { recursive: true });
    await copyFile(chosenPath, activePath);

    const snapshot =
      item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : {};

    const smartThumbnail: InspirationSmartThumbnail = {
      status: 'ready',
      selectedIndex: chosen.index,
      selectedTimestampMs: chosen.timestampMs,
      source: 'auto_smart',
      updatedAt: new Date().toISOString(),
      candidates: savedCandidates
    };

    const nextSnapshot: Record<string, unknown> = {
      ...snapshot,
      smartThumbnail
    };
    let nextTags = item.tags;
    let nextTitle = item.title;

    // Vision auto-classification & tagging on first keyframe upload
    if (!snapshot.visionTaggedAt) {
      const chosenBytes = await readFile(chosenPath).catch(() => null);
      if (chosenBytes && chosenBytes.byteLength > 0) {
        const vision = await classifyInspirationByVision({
          db: this.prisma,
          workspaceId,
          imageBytes: chosenBytes,
          currentTitle: item.title
        }).catch(() => null);
        if (vision) {
          nextSnapshot.intent = vision.intent;
          nextSnapshot.visionTaggedAt = new Date().toISOString();
          nextSnapshot.visionModel = vision.model;
          const cleanedOld = item.tags.filter((t) => t !== '选题素材');
          nextTags = inferInspirationAutoTags({
            title: vision.summaryTitle ?? item.title,
            content: item.content,
            tags: [...cleanedOld, ...vision.tags],
            platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null),
            sourceUrl: item.sourceUrl,
            intent: vision.intent
          });
          if (vision.summaryTitle && isPlaceholderInspirationTitle(item.title)) {
            nextSnapshot.originalTitle = item.title;
            nextTitle = vision.summaryTitle;
          }
        }
      }
    }

    return this.prisma.inspirationItem.update({
      where: { id: itemId },
      data: {
        title: nextTitle,
        tags: nextTags,
        metricsSnapshot: nextSnapshot as Prisma.InputJsonObject
      }
    });
  }

  async uploadInspirationVideoCache(
    userId: string,
    workspaceId: string,
    itemId: string,
    videoBytes: Buffer
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    if (!videoBytes || videoBytes.byteLength === 0 || videoBytes.byteLength > maxDownloadBytes) {
      throw new BadRequestException('视频文件大小须在 1B 至 100MB 之间。');
    }

    const item = await this.prisma.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
    if (!item) throw new NotFoundException('未找到该收藏条目。');

    const videoCachePath = managedArtifactPath(workspaceId, `media-capture-${itemId}-video`);
    await mkdir(dirname(videoCachePath), { recursive: true });
    await writeFile(videoCachePath, videoBytes);

    const snapshot =
      item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : {};
    const intent = inferInspirationIntent({
      explicitIntent: snapshot.intent,
      title: item.title,
      content: item.content,
      tags: item.tags,
      category: item.category,
      platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null)
    });

    const candidatePaths = Array.from({ length: 6 }, (_, i) =>
      managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-c${i}`)
    );
    const extracted = await extractKeyframesFromVideo({
      videoPath: videoCachePath,
      candidatePaths,
      intent
    });

    const activePath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-active`);
    await mkdir(dirname(activePath), { recursive: true });
    await copyFile(candidatePaths[extracted.selectedIndex]!, activePath);

    const smartThumbnail: InspirationSmartThumbnail = {
      status: 'ready',
      selectedIndex: extracted.selectedIndex,
      selectedTimestampMs: extracted.selectedTimestampMs,
      source: 'auto_smart',
      updatedAt: new Date().toISOString(),
      candidates: extracted.candidates
    };

    const nextSnapshot: Record<string, unknown> = {
      ...snapshot,
      intent,
      videoCached: true,
      videoCachedBytes: videoBytes.byteLength,
      videoCachedAt: new Date().toISOString(),
      smartThumbnail
    };
    let nextTags = item.tags;
    let nextTitle = item.title;

    const chosenBytes = await readFile(activePath).catch(() => null);
    if (chosenBytes && chosenBytes.byteLength > 0) {
      const vision = await classifyInspirationByVision({
        db: this.prisma,
        workspaceId,
        imageBytes: chosenBytes,
        currentTitle: item.title
      }).catch(() => null);
      if (vision) {
        nextSnapshot.intent = vision.intent;
        nextSnapshot.visionTaggedAt = new Date().toISOString();
        nextSnapshot.visionModel = vision.model;
        const cleanedOld = item.tags.filter((t) => t !== '选题素材');
        nextTags = inferInspirationAutoTags({
          title: vision.summaryTitle ?? item.title,
          content: item.content,
          tags: [...cleanedOld, ...vision.tags],
          platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null),
          sourceUrl: item.sourceUrl,
          intent: vision.intent
        });
        if (vision.summaryTitle && isPlaceholderInspirationTitle(item.title)) {
          nextSnapshot.originalTitle = item.title;
          nextTitle = vision.summaryTitle;
        }
      }
    }

    return this.prisma.inspirationItem.update({
      where: { id: itemId },
      data: {
        title: nextTitle,
        tags: nextTags,
        metricsSnapshot: nextSnapshot as Prisma.InputJsonObject
      }
    });
  }

  async selectInspirationThumbnail(
    userId: string,
    workspaceId: string,
    itemId: string,
    candidateIndex: number
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const item = await this.prisma.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
    if (!item) throw new NotFoundException('未找到该收藏条目。');

    const candidatePath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-c${candidateIndex}`);
    const candidateExists = await stat(candidatePath).then((s) => s.size > 0).catch(() => false);
    if (!candidateExists) {
      throw new NotFoundException('未找到指定候选帧，请先重新抽取关键帧。');
    }

    const activePath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-active`);
    await mkdir(dirname(activePath), { recursive: true });
    await copyFile(candidatePath, activePath);

    const snapshot =
      item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : {};
    const prev = snapshot.smartThumbnail as InspirationSmartThumbnail | undefined;
    const candidates = Array.isArray(prev?.candidates) ? prev.candidates : [];
    const chosen = candidates.find((c) => c.index === candidateIndex);

    const nextThumb: InspirationSmartThumbnail = {
      status: 'ready',
      selectedIndex: candidateIndex,
      selectedTimestampMs: chosen?.timestampMs ?? null,
      source: 'manual',
      updatedAt: new Date().toISOString(),
      candidates
    };

    const updated = await this.prisma.inspirationItem.update({
      where: { id: itemId },
      data: {
        metricsSnapshot: {
          ...snapshot,
          smartThumbnail: nextThumb
        } as Prisma.InputJsonObject
      }
    });

    return updated;
  }

  async streamInspirationThumbnail(
    userId: string,
    workspaceId: string,
    itemId: string,
    res: Response,
    candidateIndex?: number
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const item = await this.prisma.inspirationItem.findFirst({
      where: { id: itemId, workspaceId },
      select: { id: true }
    });
    if (!item) throw new NotFoundException('未找到该收藏条目。');

    const artifactKey =
      typeof candidateIndex === 'number' && Number.isInteger(candidateIndex) && candidateIndex >= 0
        ? `inspiration-thumb-${itemId}-c${candidateIndex}`
        : `inspiration-thumb-${itemId}-active`;
    const filePath = managedArtifactPath(workspaceId, artifactKey);
    const bytes = await readFile(filePath).catch(() => null);
    if (!bytes || bytes.byteLength === 0) {
      throw new NotFoundException('该条目尚未生成缩略图。');
    }

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Length', String(bytes.byteLength));
    res.end(bytes);
  }

  private async extractInspirationThumbnailInternal(
    workspaceId: string,
    itemId: string,
    force: boolean
  ) {
    const item = await this.prisma.inspirationItem.findFirst({ where: { id: itemId, workspaceId } });
    if (!item) throw new NotFoundException('未找到该收藏条目。');

    const snapshot =
      item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : {};
    const intent = inferInspirationIntent({
      explicitIntent: snapshot.intent,
      title: item.title,
      content: item.content,
      tags: item.tags,
      category: item.category,
      platform: item.platform ?? (typeof snapshot.platform === 'string' ? snapshot.platform : null)
    });

    const activePath = managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-active`);
    if (!force) {
      const existingThumb = snapshot.smartThumbnail as InspirationSmartThumbnail | undefined;
      const activeReady = await stat(activePath).then((s) => s.size > 0).catch(() => false);
      if (activeReady && existingThumb?.status === 'ready') {
        return item;
      }
    }

    let videoUrl = typeof snapshot.videoUrl === 'string' && snapshot.videoUrl.trim() ? snapshot.videoUrl.trim() : null;
    let coverUrl = typeof snapshot.coverUrl === 'string' && snapshot.coverUrl.trim() ? snapshot.coverUrl.trim() : null;
    const rawLink = item.sourceUrl?.trim() || extractUrlFromShareText(item.content) || '';
    const detected = rawLink ? detectPlatformFromUrl(rawLink) : null;
    const referer = detected ? platformReferer(detected.platform) : 'https://www.google.com/';

    if ((!videoUrl || force) && rawLink && detected) {
      try {
        const parsed = await this.parseRawMedia(rawLink);
        videoUrl = parsed.videoUrl ?? videoUrl;
        coverUrl = parsed.coverUrl ?? coverUrl;
      } catch {
        // Proceed with cached URLs if upstream re-parse fails
      }
    }

    const videoCachePath = managedArtifactPath(workspaceId, `media-capture-${itemId}-video`);
    let hasLocalVideo = await stat(videoCachePath).then((s) => s.size > 0).catch(() => false);

    if (!hasLocalVideo && videoUrl && isAllowedMediaDownloadUrl(videoUrl)) {
      const downloaded = await this.downloadToCacheFile(videoUrl, videoCachePath, mobileUserAgent, referer);
      hasLocalVideo = downloaded;
    }

    if (hasLocalVideo) {
      const candidatePaths = Array.from({ length: 6 }, (_, i) =>
        managedArtifactPath(workspaceId, `inspiration-thumb-${itemId}-c${i}`)
      );
      try {
        const extracted = await extractKeyframesFromVideo({
          videoPath: videoCachePath,
          candidatePaths,
          intent
        });
        await mkdir(dirname(activePath), { recursive: true });
        await copyFile(candidatePaths[extracted.selectedIndex]!, activePath);

        const smartThumbnail: InspirationSmartThumbnail = {
          status: 'ready',
          selectedIndex: extracted.selectedIndex,
          selectedTimestampMs: extracted.selectedTimestampMs,
          source: 'auto_smart',
          updatedAt: new Date().toISOString(),
          candidates: extracted.candidates
        };

        const nextSnapshot: Record<string, unknown> = {
          ...snapshot,
          intent,
          videoUrl,
          coverUrl,
          smartThumbnail
        };
        const { title: nextTitle, tags: nextTags } = await this.enrichWithVision(
          workspaceId,
          item,
          nextSnapshot,
          activePath,
          force
        );

        return this.prisma.inspirationItem.update({
          where: { id: itemId },
          data: {
            title: nextTitle,
            tags: nextTags,
            metricsSnapshot: nextSnapshot as Prisma.InputJsonObject
          }
        });
      } catch {
        // Fall through to coverUrl fallback if ffmpeg extraction fails
      }
    }

    if (coverUrl && isAllowedMediaDownloadUrl(coverUrl)) {
      const downloadedCover = await this.downloadToCacheFile(coverUrl, activePath, desktopUserAgent, referer);
      if (downloadedCover) {
        const smartThumbnail: InspirationSmartThumbnail = {
          status: 'cover_fallback',
          selectedIndex: 0,
          selectedTimestampMs: null,
          source: 'auto_cover',
          updatedAt: new Date().toISOString(),
          candidates: []
        };
        const nextSnapshot: Record<string, unknown> = {
          ...snapshot,
          intent,
          videoUrl,
          coverUrl,
          smartThumbnail
        };
        const { title: nextTitle, tags: nextTags } = await this.enrichWithVision(
          workspaceId,
          item,
          nextSnapshot,
          activePath,
          force
        );
        return this.prisma.inspirationItem.update({
          where: { id: itemId },
          data: {
            title: nextTitle,
            tags: nextTags,
            metricsSnapshot: nextSnapshot as Prisma.InputJsonObject
          }
        });
      }
    }

    throw new ServiceUnavailableException('暂未能获取视频或封面文件，请先尝试“预览播放”缓存视频后再抽取关键帧。');
  }

  private async enrichWithVision(
    workspaceId: string,
    item: { title: string; content: string; tags: string[]; platform: string | null; sourceUrl: string | null },
    nextSnapshot: Record<string, unknown>,
    imagePath: string,
    force = false
  ): Promise<{ title: string; tags: string[]; classified: boolean }> {
    if (!force && nextSnapshot.visionTaggedAt) {
      return { title: item.title, tags: item.tags, classified: false };
    }
    const imageBytes = await readFile(imagePath).catch(() => null);
    if (!imageBytes || imageBytes.byteLength === 0) {
      return { title: item.title, tags: item.tags, classified: false };
    }
    const vision = await classifyInspirationByVision({
      db: this.prisma,
      workspaceId,
      imageBytes,
      currentTitle: item.title
    }).catch(() => null);
    if (!vision) {
      return { title: item.title, tags: item.tags, classified: false };
    }
    nextSnapshot.intent = vision.intent;
    nextSnapshot.visionTaggedAt = new Date().toISOString();
    nextSnapshot.visionModel = vision.model;
    const cleanedOld = item.tags.filter((t) => t !== '选题素材');
    const nextTags = inferInspirationAutoTags({
      title: vision.summaryTitle ?? item.title,
      content: item.content,
      tags: [...cleanedOld, ...vision.tags],
      platform: item.platform ?? (typeof nextSnapshot.platform === 'string' ? nextSnapshot.platform : null),
      sourceUrl: item.sourceUrl,
      intent: vision.intent
    });
    let nextTitle = item.title;
    if (vision.summaryTitle && isPlaceholderInspirationTitle(item.title)) {
      nextSnapshot.originalTitle = item.title;
      nextTitle = vision.summaryTitle;
    }
    return { title: nextTitle, tags: nextTags, classified: true };
  }

  /**
   * Batch auto-classifies active inspiration items that have not been vision-tagged yet,
   * using their cached thumbnail (or downloading their coverUrl if missing).
   */
  async reclassifyUntaggedInspirations(
    userId: string,
    workspaceId: string,
    limit = 20
  ): Promise<{ scanned: number; classified: number; remaining: number }> {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const maxItems = Math.max(1, Math.min(50, Math.trunc(limit) || 20));
    const items = await this.prisma.inspirationItem.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: { capturedAt: 'desc' },
      take: 500
    });

    const untagged = items.filter((item) => {
      const snap =
        item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
          ? (item.metricsSnapshot as Record<string, unknown>)
          : {};
      return !snap.visionTaggedAt;
    });

    const batch = untagged.slice(0, maxItems);
    let classified = 0;
    for (const item of batch) {
      const snapshot =
        item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
          ? ({ ...(item.metricsSnapshot as Record<string, unknown>) })
          : {};
      const activePath = managedArtifactPath(workspaceId, `inspiration-thumb-${item.id}-active`);
      let hasImage = await stat(activePath).then((s) => s.size > 0).catch(() => false);
      if (!hasImage) {
        const coverUrl = typeof snapshot.coverUrl === 'string' && snapshot.coverUrl.trim() ? snapshot.coverUrl.trim() : null;
        if (coverUrl && isAllowedMediaDownloadUrl(coverUrl)) {
          const detected = detectPlatformFromUrl(item.sourceUrl ?? coverUrl);
          const referer = detected ? platformReferer(detected.platform) : 'https://www.google.com/';
          hasImage = await this.downloadToCacheFile(coverUrl, activePath, desktopUserAgent, referer);
        }
      }
      if (!hasImage) continue;

      const result = await this.enrichWithVision(workspaceId, item, snapshot, activePath, false);
      if (result.classified) {
        await this.prisma.inspirationItem.update({
          where: { id: item.id },
          data: {
            title: result.title,
            tags: result.tags,
            metricsSnapshot: snapshot as Prisma.InputJsonObject
          }
        });
        classified += 1;
      }
    }

    return {
      scanned: batch.length,
      classified,
      remaining: Math.max(0, untagged.length - batch.length)
    };
  }

  private async downloadToCacheFile(
    targetUrl: string,
    destPath: string,
    userAgent: string,
    referer: string
  ): Promise<boolean> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(targetUrl, {
        headers: { 'User-Agent': userAgent, Referer: referer },
        redirect: 'follow',
        signal: controller.signal
      });
      if (!res.ok || !res.body) return false;
      const contentLen = Number.parseInt(res.headers.get('content-length') || '0', 10);
      if (contentLen > maxDownloadBytes) return false;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > maxDownloadBytes) return false;
      await mkdir(dirname(destPath), { recursive: true });
      await writeFile(destPath, buf);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async resolvePlatformMedia(
    platform: ExternalMediaPlatform,
    initialUrl: URL
  ): Promise<ParsedExternalMedia> {
    if (platform === 'douyin') {
      return this.resolveDouyin(initialUrl);
    }
    if (platform === 'youtube') {
      return this.resolveYouTube(initialUrl);
    }
    if (platform === 'tiktok') {
      return this.resolveTikTok(initialUrl);
    }
    if (platform === 'wechat_channels') {
      return this.resolveWechatChannels(initialUrl);
    }
    if (platform === 'kuaishou') {
      return this.resolveKuaishou(initialUrl);
    }
    return this.resolveXiaohongshu(initialUrl);
  }

  private async resolveDouyin(initialUrl: URL): Promise<ParsedExternalMedia> {
    const customResolver = process.env.DOUYIN_RESOLVER_API_URL?.trim();
    if (customResolver) {
      try {
        const resolverUrl = new URL(customResolver);
        resolverUrl.searchParams.set('url', initialUrl.toString());
        const apiKey = process.env.DOUYIN_RESOLVER_API_KEY?.trim();
        const json = await fetchJson(resolverUrl.toString(), apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined);
        const mapped = mapCustomResolverPayload('douyin', json, initialUrl.toString());
        if (mapped) return mapped;
      } catch {
        // Fallback to direct share page resolution below.
      }
    }

    const finalUrl = await resolveRedirectUrl(initialUrl.toString(), mobileUserAgent);
    const detectedFinal = detectPlatformFromUrl(finalUrl);
    const targetUrl = detectedFinal ? detectedFinal.url : initialUrl;
    const videoId = extractDouyinVideoId(targetUrl);
    const noteFirst = isDouyinNoteUrl(targetUrl) || isDouyinNoteUrl(initialUrl);
    const candidateShareUrls = videoId
      ? (noteFirst
          ? [`https://www.iesdouyin.com/share/note/${videoId}/`, `https://www.iesdouyin.com/share/video/${videoId}/`]
          : [`https://www.iesdouyin.com/share/video/${videoId}/`, `https://www.iesdouyin.com/share/note/${videoId}/`])
      : [targetUrl.toString()];
    const shareUrl = candidateShareUrls[0]!;

    let fallbackParsed: ParsedExternalMedia | null = null;
    for (const candidateUrl of candidateShareUrls) {
      try {
        const html = await fetchText(candidateUrl, {
          'User-Agent': mobileUserAgent,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9'
        });
        const parsed = parseDouyinShareHtml(html, candidateUrl, videoId);
        if (parsed?.videoUrl) return parsed;
        if (parsed && !fallbackParsed) fallbackParsed = parsed;
      } catch {
        // Try next candidate or fall back below.
      }
    }
    if (fallbackParsed) return fallbackParsed;

    return {
      platform: 'douyin',
      externalId: videoId,
      sourceUrl: shareUrl,
      title: videoId ? `抖音视频 ${videoId}` : '抖音短视频',
      description: '抖音公开分享页当前返回了风控拦截，未能提取正文与无水印流。可配置 DOUYIN_RESOLVER_API_URL 接入稳定解析服务，或先保存链接到灵感库。',
      hashtags: [],
      authorName: null,
      coverUrl: null,
      videoUrl: null,
      durationSeconds: null,
      metrics: {},
      limitations: ['抖音风控拦截了本次直接抓取，建议配置商业解析 API（DOUYIN_RESOLVER_API_URL）以获得稳定的无水印视频和完整数据。']
    };
  }

  private async resolveYouTube(initialUrl: URL): Promise<ParsedExternalMedia> {
    const videoId = extractYouTubeVideoId(initialUrl);
    const canonicalUrl = videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : initialUrl.toString();

    const [oembed, watchHtml] = await Promise.all([
      fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`).catch(() => null),
      fetchText(canonicalUrl, { 'User-Agent': desktopUserAgent, 'Accept-Language': 'zh-CN,en;q=0.9' }).catch(() => null)
    ]);

    if (!oembed && !watchHtml) {
      throw new ServiceUnavailableException('无法访问 YouTube 视频页面，请检查网络连接或链接有效性。');
    }
    return parseYouTubeMetadata(oembed, watchHtml, canonicalUrl, videoId);
  }

  private async resolveTikTok(initialUrl: URL): Promise<ParsedExternalMedia> {
    const finalUrl = await resolveRedirectUrl(initialUrl.toString(), desktopUserAgent);
    const canonicalUrl = detectPlatformFromUrl(finalUrl)?.url.toString() ?? initialUrl.toString();

    const oembed = await fetchJson(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`
    ).catch(() => null);

    const record = oembed && typeof oembed === 'object' ? (oembed as Record<string, unknown>) : null;
    if (record && typeof record.title === 'string') {
      const title = record.title.trim();
      const authorName = typeof record.author_name === 'string' ? record.author_name.trim() : null;
      const coverUrl = typeof record.thumbnail_url === 'string' ? record.thumbnail_url.trim() : null;
      return {
        platform: 'tiktok',
        externalId: canonicalUrl.match(/\/video\/(\d+)/)?.[1] ?? null,
        sourceUrl: canonicalUrl,
        title: title.slice(0, 200) || 'TikTok 视频',
        description: title,
        hashtags: extractHashtags(title),
        authorName,
        coverUrl,
        videoUrl: null,
        durationSeconds: null,
        metrics: {},
        limitations: ['已通过 TikTok 官方 oEmbed 提取标题、话题、作者与高清封面；无水印原视频流需配置第三方解析服务。']
      };
    }

    const html = await fetchText(canonicalUrl, { 'User-Agent': desktopUserAgent }).catch(() => '');
    const og = html ? parseOpenGraphHtml(html, 'tiktok', canonicalUrl, null) : null;
    if (og) return og;

    throw new ServiceUnavailableException('无法解析该 TikTok 链接，请确认链接公开可访问。');
  }

  private async resolveXiaohongshu(initialUrl: URL): Promise<ParsedExternalMedia> {
    const finalUrl = await resolveRedirectUrl(initialUrl.toString(), desktopUserAgent);
    const canonicalUrl = detectPlatformFromUrl(finalUrl)?.url.toString() ?? initialUrl.toString();
    const noteId = canonicalUrl.match(/\/(?:explore|discovery\/item)\/([a-zA-Z0-9]+)/)?.[1] ?? null;

    const html = await fetchText(canonicalUrl, {
      'User-Agent': desktopUserAgent,
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }).catch(() => '');

    const parsed = html ? parseXiaohongshuHtml(html, canonicalUrl, noteId) : null;
    if (parsed) return parsed;

    return {
      platform: 'xiaohongshu',
      externalId: noteId,
      sourceUrl: canonicalUrl,
      title: noteId ? `小红书笔记 ${noteId}` : '小红书笔记',
      description: '小红书公开页触发了登录/风控限制，未能提取完整正文，可直接保存链接到灵感库。',
      hashtags: [],
      authorName: null,
      coverUrl: null,
      videoUrl: null,
      durationSeconds: null,
      metrics: {},
      limitations: ['小红书页面存在登录墙限制，未配置商业解析 API 时仅能保存链接来源。']
    };
  }

  private async resolveWechatChannels(initialUrl: URL): Promise<ParsedExternalMedia> {
    const finalUrl = await resolveRedirectUrl(initialUrl.toString(), mobileUserAgent);
    const detectedFinal = detectPlatformFromUrl(finalUrl);
    const targetUrl = detectedFinal ? detectedFinal.url : initialUrl;
    const canonicalUrl = targetUrl.toString();
    const externalId = extractWechatChannelsId(targetUrl) ?? extractWechatChannelsId(initialUrl);

    const html = await fetchText(canonicalUrl, {
      'User-Agent': mobileUserAgent,
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }).catch(() => '');

    const og = html ? parseOpenGraphHtml(html, 'wechat_channels', canonicalUrl, externalId) : null;
    if (og) return og;

    return {
      platform: 'wechat_channels',
      externalId,
      sourceUrl: canonicalUrl,
      title: externalId ? `微信视频号 ${externalId}` : '微信视频号',
      description: '微信视频号分享页受微信客户端环境限制，公开网页未能直接暴露视频流，已保存链接到灵感库，可在桌面端尝试嗅探或前往微信打开。',
      hashtags: [],
      authorName: null,
      coverUrl: null,
      videoUrl: null,
      durationSeconds: null,
      metrics: {},
      limitations: ['微信视频号分享页默认要求在微信内打开，公开抓取仅能保留链接与基础信息。']
    };
  }

  private async resolveKuaishou(initialUrl: URL): Promise<ParsedExternalMedia> {
    const finalUrl = await resolveRedirectUrl(initialUrl.toString(), mobileUserAgent);
    const detectedFinal = detectPlatformFromUrl(finalUrl);
    const targetUrl = detectedFinal ? detectedFinal.url : initialUrl;
    const canonicalUrl = targetUrl.toString();
    const photoId = extractKuaishouPhotoId(targetUrl) ?? extractKuaishouPhotoId(initialUrl);

    const html = await fetchText(canonicalUrl, {
      'User-Agent': mobileUserAgent,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }).catch(() => '');

    const parsed = html ? parseKuaishouShareHtml(html, canonicalUrl, photoId) : null;
    if (parsed) return parsed;

    return {
      platform: 'kuaishou',
      externalId: photoId,
      sourceUrl: canonicalUrl,
      title: photoId ? `快手视频 ${photoId}` : '快手短视频',
      description: '快手公开分享页当前返回了风控/验证限制，未能提取完整正文与视频流，已保存链接到灵感库，可在桌面端打开嗅探。',
      hashtags: [],
      authorName: null,
      coverUrl: null,
      videoUrl: null,
      durationSeconds: null,
      metrics: {},
      limitations: ['快手页面触发了风控拦截，可直接保存链接后在桌面端进行预览嗅探。']
    };
  }

  private issueDownloadToken(entry: Omit<DownloadTokenEntry, 'expiresAt'>): string {
    const token = randomBytes(18).toString('base64url');
    this.downloadTokens.set(token, { ...entry, expiresAt: Date.now() + tokenTtlMs });
    return token;
  }

  private pruneExpiredTokens() {
    const now = Date.now();
    for (const [key, entry] of this.downloadTokens) {
      if (entry.expiresAt <= now) {
        this.downloadTokens.delete(key);
      }
    }
  }
}

function mapCustomResolverPayload(
  platform: ExternalMediaPlatform,
  payload: unknown,
  fallbackUrl: string
): ParsedExternalMedia | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
  const title = typeof data.title === 'string' ? data.title.trim() : typeof data.desc === 'string' ? data.desc.trim() : '';
  if (!title) return null;
  const description = typeof data.description === 'string' ? data.description.trim() : typeof data.desc === 'string' ? data.desc.trim() : title;
  const videoUrl = typeof data.videoUrl === 'string' ? data.videoUrl.trim() : typeof data.video_url === 'string' ? data.video_url.trim() : null;
  const coverUrl = typeof data.coverUrl === 'string' ? data.coverUrl.trim() : typeof data.cover === 'string' ? data.cover.trim() : null;
  const authorName = typeof data.authorName === 'string' ? data.authorName.trim() : typeof data.author === 'string' ? data.author.trim() : null;
  const rawTags = Array.isArray(data.hashtags) ? data.hashtags.filter((t): t is string => typeof t === 'string') : [];
  return {
    platform,
    externalId: typeof data.id === 'string' ? data.id : null,
    sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : fallbackUrl,
    title: title.slice(0, 300),
    description: description.slice(0, 5000),
    hashtags: Array.from(new Set([...rawTags, ...extractHashtags(`${title}\n${description}`)])).slice(0, 20),
    authorName,
    coverUrl,
    videoUrl,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : null,
    metrics: {},
    limitations: []
  };
}

function platformReferer(platform: ExternalMediaPlatform): string {
  if (platform === 'douyin') return 'https://www.douyin.com/';
  if (platform === 'tiktok') return 'https://www.tiktok.com/';
  if (platform === 'youtube') return 'https://www.youtube.com/';
  if (platform === 'wechat_channels') return 'https://channels.weixin.qq.com/';
  if (platform === 'kuaishou') return 'https://www.kuaishou.com/';
  return 'https://www.xiaohongshu.com/';
}

function platformLabel(platform: ExternalMediaPlatform): string {
  if (platform === 'douyin') return '抖音';
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'wechat_channels') return '视频号';
  if (platform === 'kuaishou') return '快手';
  return '小红书';
}

function sanitizeFilename(input: string): string {
  const cleaned = input.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  return cleaned || 'media';
}

async function resolveRedirectUrl(url: string, userAgent: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), fetchTimeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': userAgent },
      signal: controller.signal
    });
    return response.url || url;
  } catch {
    return url;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchText(url: string, headers: Record<string, string>): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), fetchTimeoutMs);
  try {
    const response = await fetch(url, { headers, redirect: 'follow', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url: string, headers?: Record<string, string>): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), fetchTimeoutMs);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...(headers ?? {}) },
      redirect: 'follow',
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
