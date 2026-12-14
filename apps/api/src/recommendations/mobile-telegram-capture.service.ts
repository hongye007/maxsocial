import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException
} from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { inferInspirationAutoTags, inferInspirationIntent } from '@maxsocial/shared';
import type { ExternalMediaPlatform } from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { decryptCreationKey, encryptCreationKey } from '../system-settings/creation-channel-connection.js';
import {
  detectPlatformFromUrl,
  extractHashtags,
  extractUrlFromShareText
} from './media-capture.parsers.js';
import { MediaCaptureService } from './media-capture.service.js';

export type MobileCaptureSource = 'mobile_shortcut' | 'telegram_bot';

export type MobileCaptureInput = {
  text: string;
  note?: string;
  workspaceId?: string;
  actorUserId?: string;
  source?: MobileCaptureSource;
  notifyTelegram?: boolean;
  replyChatId?: string;
  replyToMessageId?: number;
};

export type PersonalMobileCaptureTokenRecord = {
  workspaceId: string;
  token: string;
  maskedToken: string;
  createdAt: string;
  rotatedAt: string;
  lastUsedAt: string | null;
};

type StoredPersonalCaptureToken = {
  encryptedToken: string;
  tokenHash: string;
  ownerUserId: string;
  createdAt: string;
  rotatedAt: string;
  lastUsedAt?: string | null;
};

const personalCaptureTokenSettingKey = 'mobile_capture.personal_token';
const personalCaptureTokenPrefix = 'msc_';

export type MobileCaptureResult = {
  ok: true;
  source: MobileCaptureSource;
  workspaceId: string;
  created: boolean;
  parseMode: 'media_capture' | 'fallback_url';
  platform: ExternalMediaPlatform | 'web';
  sourceUrl: string;
  title: string;
  authorName: string | null;
  inspirationItemId: string;
  parseWarning: string | null;
  telegramNotified: boolean;
  telegramError: string | null;
};

export type TelegramInboundMessage = {
  updateId: number;
  chatId: string;
  text: string;
  messageId?: number;
};

const telegramBotTokenEnv = 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
const telegramBotUsernameEnv = 'MAXSOCIAL_TELEGRAM_BOT_USERNAME';
const telegramRealSendEnv = 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED';
const telegramLiveChatIdEnv = 'MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID';
const telegramCaptureEnabledEnv = 'MAXSOCIAL_TELEGRAM_CAPTURE_ENABLED';
const telegramCaptureChatIdsEnv = 'MAXSOCIAL_TELEGRAM_CAPTURE_CHAT_IDS';
const telegramCaptureWorkspaceIdEnv = 'MAXSOCIAL_TELEGRAM_CAPTURE_WORKSPACE_ID';
const mobileCaptureSecretEnv = 'MAXSOCIAL_MOBILE_CAPTURE_SECRET';

const defaultPollIntervalMs = 3_000;
const telegramRequestTimeoutMs = 10_000;

export function parseAllowedChatIds(rawChatIds?: string, fallbackChatId?: string): Set<string> {
  const result = new Set<string>();
  const combined = [rawChatIds ?? '', fallbackChatId ?? ''].join(',');
  for (const part of combined.split(',')) {
    const trimmed = part.trim();
    if (trimmed) result.add(trimmed);
  }
  return result;
}

export function timingSafeEqualSecret(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function isTelegramControlCommand(text: string): 'connect' | 'start' | 'help' | null {
  const trimmed = text.trim();
  if (/^\/connect(?:@\w+)?(?:\s|$)/i.test(trimmed)) return 'connect';
  if (/^\/start(?:@\w+)?(?:\s|$)/i.test(trimmed)) return 'start';
  if (/^\/help(?:@\w+)?(?:\s|$)/i.test(trimmed)) return 'help';
  return null;
}

export function extractCaptureTextFromTelegramUpdate(
  update: Record<string, unknown>
): TelegramInboundMessage | null {
  const updateId = typeof update.update_id === 'number' ? update.update_id : null;
  if (updateId === null) return null;

  const rawMessage =
    isRecord(update.message)
      ? update.message
      : isRecord(update.channel_post)
        ? update.channel_post
        : null;
  if (!rawMessage) return null;

  const from = isRecord(rawMessage.from) ? rawMessage.from : null;
  if (from?.is_bot === true) return null;

  const chat = isRecord(rawMessage.chat) ? rawMessage.chat : null;
  const chatIdValue = chat?.id;
  if (typeof chatIdValue !== 'number' && typeof chatIdValue !== 'string') return null;

  const text =
    typeof rawMessage.text === 'string' && rawMessage.text.trim()
      ? rawMessage.text.trim()
      : typeof rawMessage.caption === 'string' && rawMessage.caption.trim()
        ? rawMessage.caption.trim()
        : '';
  if (!text) return null;

  const messageId = typeof rawMessage.message_id === 'number' ? rawMessage.message_id : undefined;
  return {
    updateId,
    chatId: String(chatIdValue),
    text,
    messageId
  };
}

export function formatTelegramCaptureReply(result: MobileCaptureResult): string {
  const header = result.created
    ? '✅ 已入库 MaxSocial 灵感库'
    : '♻️ 该链接已在 MaxSocial 灵感库中（已去重）';
  const lines = [
    header,
    `平台：${formatPlatformName(result.platform)}`,
    `标题：${result.title}`
  ];
  if (result.authorName) {
    lines.push(`作者：${result.authorName}`);
  }
  lines.push(`链接：${result.sourceUrl}`);
  if (result.parseWarning) {
    lines.push(`说明：${result.parseWarning}`);
  }
  return lines.join('\n');
}

@Injectable()
export class MobileTelegramCaptureService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MobileTelegramCaptureService.name);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private polling = false;
  private pollerInitialized = false;
  private lastUpdateId: number | undefined;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MediaCaptureService) private readonly mediaCaptureService: MediaCaptureService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  onModuleInit() {
    if (process.env[telegramCaptureEnabledEnv] !== 'true') {
      return;
    }
    if (!process.env[telegramBotTokenEnv]?.trim()) {
      this.logger.warn(
        `${telegramCaptureEnabledEnv}=true but ${telegramBotTokenEnv} is missing; Telegram capture poller not started.`
      );
      return;
    }
    this.stopped = false;
    this.logger.log('Starting Telegram inbound capture poller.');
    this.scheduleNextPoll(500);
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  verifyCaptureSecret(providedSecret: string | undefined): boolean {
    const expected = process.env[mobileCaptureSecretEnv]?.trim() ?? '';
    if (!expected || !providedSecret?.trim()) {
      return false;
    }
    return timingSafeEqualSecret(expected, providedSecret.trim());
  }

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  private maskToken(rawToken: string): string {
    if (rawToken.length <= 12) return `${rawToken.slice(0, 4)}••••`;
    return `${rawToken.slice(0, 8)}••••••••••••${rawToken.slice(-4)}`;
  }

  private async issuePersonalToken(
    userId: string,
    workspaceId: string,
    existingCreatedAt?: string
  ): Promise<PersonalMobileCaptureTokenRecord> {
    const rawToken = `${personalCaptureTokenPrefix}${randomBytes(24).toString('base64url')}`;
    const now = new Date().toISOString();
    const createdAt = existingCreatedAt ?? now;
    const payload: StoredPersonalCaptureToken = {
      encryptedToken: encryptCreationKey(rawToken),
      tokenHash: this.hashToken(rawToken),
      ownerUserId: userId,
      createdAt,
      rotatedAt: now,
      lastUsedAt: null
    };
    const scope = `workspace:${workspaceId}`;
    await this.prisma.systemSetting.upsert({
      where: { workspaceId_key: { workspaceId, key: personalCaptureTokenSettingKey } },
      create: {
        workspaceId,
        scope,
        key: personalCaptureTokenSettingKey,
        value: payload as unknown as Prisma.InputJsonObject
      },
      update: {
        scope,
        value: payload as unknown as Prisma.InputJsonObject
      }
    });
    return {
      workspaceId,
      token: rawToken,
      maskedToken: this.maskToken(rawToken),
      createdAt,
      rotatedAt: now,
      lastUsedAt: null
    };
  }

  async getOrCreatePersonalToken(userId: string, workspaceId: string): Promise<PersonalMobileCaptureTokenRecord> {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const existing = await this.prisma.systemSetting.findUnique({
      where: { workspaceId_key: { workspaceId, key: personalCaptureTokenSettingKey } }
    });
    const stored = isRecord(existing?.value) ? (existing.value as unknown as StoredPersonalCaptureToken) : null;
    if (stored?.encryptedToken && stored?.tokenHash) {
      try {
        const rawToken = decryptCreationKey(stored.encryptedToken);
        if (rawToken.startsWith(personalCaptureTokenPrefix)) {
          return {
            workspaceId,
            token: rawToken,
            maskedToken: this.maskToken(rawToken),
            createdAt: stored.createdAt || new Date().toISOString(),
            rotatedAt: stored.rotatedAt || stored.createdAt || new Date().toISOString(),
            lastUsedAt: stored.lastUsedAt ?? null
          };
        }
      } catch {
        // Re-issue if encryption key rotated or value corrupted.
      }
    }
    return this.issuePersonalToken(userId, workspaceId);
  }

  async rotatePersonalToken(userId: string, workspaceId: string): Promise<PersonalMobileCaptureTokenRecord> {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const existing = await this.prisma.systemSetting.findUnique({
      where: { workspaceId_key: { workspaceId, key: personalCaptureTokenSettingKey } }
    });
    const stored = isRecord(existing?.value) ? (existing.value as unknown as StoredPersonalCaptureToken) : null;
    const rotated = await this.issuePersonalToken(userId, workspaceId, stored?.createdAt);
    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'mobile_capture.token_rotated',
        entityType: 'SystemSetting',
        entityId: personalCaptureTokenSettingKey,
        metadata: { rotatedAt: rotated.rotatedAt }
      }
    }).catch(() => undefined);
    return rotated;
  }

  async resolveCaptureSecret(
    providedSecret: string | undefined
  ): Promise<
    | { kind: 'personal'; workspaceId: string; actorUserId: string }
    | { kind: 'global' }
    | null
  > {
    const trimmed = providedSecret?.trim() ?? '';
    if (!trimmed) return null;

    if (trimmed.startsWith(personalCaptureTokenPrefix)) {
      const candidateHash = this.hashToken(trimmed);
      const rows = await this.prisma.systemSetting.findMany({
        where: { key: personalCaptureTokenSettingKey },
        select: { id: true, workspaceId: true, value: true }
      });
      for (const row of rows) {
        const stored = isRecord(row.value) ? (row.value as unknown as StoredPersonalCaptureToken) : null;
        if (row.workspaceId && stored?.tokenHash && timingSafeEqualSecret(stored.tokenHash, candidateHash)) {
          const nextValue: StoredPersonalCaptureToken = {
            ...stored,
            lastUsedAt: new Date().toISOString()
          };
          void this.prisma.systemSetting
            .update({
              where: { id: row.id },
              data: { value: nextValue as unknown as Prisma.InputJsonObject }
            })
            .catch(() => undefined);
          return {
            kind: 'personal',
            workspaceId: row.workspaceId,
            actorUserId: stored.ownerUserId
          };
        }
      }
      return null;
    }

    if (this.verifyCaptureSecret(trimmed)) {
      return { kind: 'global' };
    }
    return null;
  }

  getStatus() {
    const allowedChats = parseAllowedChatIds(
      process.env[telegramCaptureChatIdsEnv],
      process.env[telegramLiveChatIdEnv]
    );
    return {
      ok: true,
      mobileCaptureConfigured: Boolean(process.env[mobileCaptureSecretEnv]?.trim()),
      telegramRealSendEnabled: process.env[telegramRealSendEnv] === 'true',
      telegramBotConfigured: Boolean(process.env[telegramBotTokenEnv]?.trim()),
      telegramBotUsername: process.env[telegramBotUsernameEnv]?.trim().replace(/^@/, '') || null,
      telegramCapturePollerEnabled: process.env[telegramCaptureEnabledEnv] === 'true',
      allowedChatCount: allowedChats.size,
      configuredWorkspaceId: process.env[telegramCaptureWorkspaceIdEnv]?.trim() || null
    };
  }

  async capture(input: MobileCaptureInput): Promise<MobileCaptureResult> {
    const rawText = input.text.trim();
    const extractedUrl = extractUrlFromShareText(rawText);
    if (!extractedUrl) {
      throw new BadRequestException('未在内容中识别到有效链接（需要包含 http:// 或 https://）。');
    }

    const source: MobileCaptureSource = input.source ?? 'mobile_shortcut';
    const target =
      input.workspaceId && input.actorUserId
        ? { workspaceId: input.workspaceId, actorUserId: input.actorUserId }
        : await this.resolveCaptureTarget(input.workspaceId);
    const detected = detectPlatformFromUrl(extractedUrl);

    let result: Omit<MobileCaptureResult, 'telegramNotified' | 'telegramError'>;

    if (detected) {
      try {
        const parsed = await this.mediaCaptureService.parseRawMedia(rawText);
        const description = input.note?.trim()
          ? `${parsed.description}\n\n[备注] ${input.note.trim()}`
          : parsed.description;
        const saved = await this.mediaCaptureService.saveAsInspiration(target.actorUserId, {
          workspaceId: target.workspaceId,
          platform: parsed.platform,
          externalId: parsed.externalId ?? undefined,
          sourceUrl: parsed.sourceUrl,
          title: parsed.title,
          description,
          hashtags: parsed.hashtags,
          authorName: parsed.authorName ?? undefined,
          coverUrl: parsed.coverUrl ?? undefined,
          videoUrl: parsed.videoUrl ?? undefined,
          durationSeconds: parsed.durationSeconds ?? undefined,
          metrics: parsed.metrics
        });
        result = {
          ok: true,
          source,
          workspaceId: target.workspaceId,
          created: saved.created,
          parseMode: 'media_capture',
          platform: parsed.platform,
          sourceUrl: parsed.sourceUrl,
          title: saved.inspirationItem.title,
          authorName: parsed.authorName,
          inspirationItemId: saved.inspirationItem.id,
          parseWarning: parsed.limitations[0] ?? null
        };
      } catch (caught) {
        const reason = caught instanceof Error ? caught.message : '上游页面暂时无法解析';
        const fallback = await this.saveFallbackUrlInspiration({
          workspaceId: target.workspaceId,
          actorUserId: target.actorUserId,
          source,
          platform: detected.platform,
          sourceUrl: detected.url.toString(),
          rawText,
          note: input.note,
          parseWarning: `原链接已保存（自动解析降级：${reason}）`
        });
        result = fallback;
      }
    } else {
      result = await this.saveFallbackUrlInspiration({
        workspaceId: target.workspaceId,
        actorUserId: target.actorUserId,
        source,
        platform: 'web',
        sourceUrl: extractedUrl,
        rawText,
        note: input.note,
        parseWarning: null
      });
    }

    let telegramNotified = false;
    let telegramError: string | null = null;
    const shouldNotify = input.notifyTelegram !== false;

    if (shouldNotify) {
      const replyChatId = input.replyChatId?.trim() || process.env[telegramLiveChatIdEnv]?.trim();
      if (replyChatId) {
        const replyText = formatTelegramCaptureReply({
          ...result,
          telegramNotified: false,
          telegramError: null
        });
        const sendOutcome = await this.sendTelegramMessage(replyChatId, replyText, input.replyToMessageId);
        telegramNotified = sendOutcome.ok;
        telegramError = sendOutcome.ok ? null : sendOutcome.error;
      }
    }

    return {
      ...result,
      telegramNotified,
      telegramError
    };
  }

  private async saveFallbackUrlInspiration(params: {
    workspaceId: string;
    actorUserId: string;
    source: MobileCaptureSource;
    platform: ExternalMediaPlatform | 'web';
    sourceUrl: string;
    rawText: string;
    note?: string;
    parseWarning: string | null;
  }): Promise<Omit<MobileCaptureResult, 'telegramNotified' | 'telegramError'>> {
    const existing = await this.prisma.inspirationItem.findFirst({
      where: {
        workspaceId: params.workspaceId,
        sourceUrl: params.sourceUrl,
        archivedAt: null
      }
    });
    if (existing) {
      return {
        ok: true,
        source: params.source,
        workspaceId: params.workspaceId,
        created: false,
        parseMode: 'fallback_url',
        platform: params.platform,
        sourceUrl: params.sourceUrl,
        title: existing.title,
        authorName: existing.authorName ?? null,
        inspirationItemId: existing.id,
        parseWarning: params.parseWarning
      };
    }

    const hashtags = extractHashtags(params.rawText);
    const cleanedTitle = deriveFallbackTitle(params.rawText, params.sourceUrl, params.platform);
    const content = params.note?.trim()
      ? `${params.rawText}\n\n[备注] ${params.note.trim()}`
      : params.rawText;
    const baseTags = Array.from(
      new Set([
        'mobile-capture',
        params.source === 'telegram_bot' ? 'telegram-bot' : 'mobile-shortcut',
        params.platform,
        ...hashtags.map((tag) => tag.replace(/^#/, '').slice(0, 40)).filter(Boolean)
      ])
    ).slice(0, 12);

    const resolvedIntent = inferInspirationIntent({
      title: cleanedTitle,
      content,
      tags: baseTags,
      platform: params.platform
    });

    const tags = inferInspirationAutoTags({
      title: cleanedTitle,
      content,
      tags: baseTags,
      platform: params.platform,
      sourceUrl: params.sourceUrl,
      intent: resolvedIntent
    });

    const inspirationItem = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: params.workspaceId,
        sourceType: 'url',
        sourceUrl: params.sourceUrl,
        platform: params.platform === 'web' || params.platform === 'kuaishou' ? undefined : params.platform,
        title: cleanedTitle.slice(0, 200),
        content: content.slice(0, 5000),
        hook: hashtags.length > 0 ? hashtags.map((t) => `#${t}`).join(' ').slice(0, 500) : undefined,
        category: `${formatPlatformName(params.platform)}快捷收藏`,
        topic: hashtags[0]?.slice(0, 120) ?? '手机快捷收藏',
        tags,
        metricsSnapshot: {
          source: params.source,
          intent: resolvedIntent,
          platform: params.platform,
          fallback: true,
          parseWarning: params.parseWarning
        } as Prisma.InputJsonObject
      }
    });

    this.mediaCaptureService.scheduleAutoThumbnailExtraction(params.workspaceId, inspirationItem.id);

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: params.workspaceId,
        actorUserId: params.actorUserId,
        action: 'mobile_capture.saved',
        entityType: 'InspirationItem',
        entityId: inspirationItem.id,
        metadata: {
          source: params.source,
          platform: params.platform,
          sourceUrl: params.sourceUrl,
          fallback: true
        }
      }
    });

    return {
      ok: true,
      source: params.source,
      workspaceId: params.workspaceId,
      created: true,
      parseMode: 'fallback_url',
      platform: params.platform,
      sourceUrl: params.sourceUrl,
      title: inspirationItem.title,
      authorName: null,
      inspirationItemId: inspirationItem.id,
      parseWarning: params.parseWarning
    };
  }

  private async resolveCaptureTarget(requestedWorkspaceId?: string) {
    const preferredWorkspaceId =
      requestedWorkspaceId?.trim() || process.env[telegramCaptureWorkspaceIdEnv]?.trim() || undefined;

    const member = await this.prisma.workspaceMember.findFirst({
      where: {
        ...(preferredWorkspaceId ? { workspaceId: preferredWorkspaceId } : {}),
        disabledAt: null,
        role: { in: ['owner', 'admin', 'editor', 'operator'] }
      },
      orderBy: { createdAt: 'asc' }
    });

    if (!member) {
      throw new ServiceUnavailableException(
        preferredWorkspaceId
          ? `未找到目标工作区 ${preferredWorkspaceId} 的有效成员，无法入库。`
          : '系统中尚无可用工作区，请先登录 MaxSocial 创建工作区。'
      );
    }

    return {
      workspaceId: member.workspaceId,
      actorUserId: member.userId
    };
  }

  async sendTelegramMessage(
    chatId: string,
    text: string,
    replyToMessageId?: number
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (process.env[telegramRealSendEnv] !== 'true') {
      return { ok: false, error: `${telegramRealSendEnv} is not enabled` };
    }
    const token = process.env[telegramBotTokenEnv]?.trim();
    if (!token) {
      return { ok: false, error: `${telegramBotTokenEnv} is not configured` };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), telegramRequestTimeoutMs);
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: false,
          ...(typeof replyToMessageId === 'number' ? { reply_to_message_id: replyToMessageId } : {})
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        return { ok: false, error: `HTTP ${response.status}: ${bodyText.slice(0, 160)}` };
      }
      return { ok: true };
    } catch (caught) {
      return { ok: false, error: caught instanceof Error ? caught.message : 'Telegram request failed' };
    } finally {
      clearTimeout(timeout);
    }
  }

  private scheduleNextPoll(delayMs: number) {
    if (this.stopped) return;
    this.pollTimer = setTimeout(() => {
      void this.pollOnce();
    }, delayMs);
  }

  private telegramConflictLogged = false;

  private async pollOnce() {
    if (this.stopped || this.polling) return;
    const token = process.env[telegramBotTokenEnv]?.trim();
    if (!token) return;

    this.polling = true;
    try {
      const offset = typeof this.lastUpdateId === 'number' ? this.lastUpdateId + 1 : undefined;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), telegramRequestTimeoutMs);
      let updates: Array<Record<string, unknown>> = [];
      try {
        const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...(offset === undefined ? {} : { offset }),
            timeout: 0,
            allowed_updates: ['message', 'channel_post']
          }),
          signal: controller.signal
        });
        if (!response.ok) {
          if (response.status === 409) {
            if (!this.telegramConflictLogged) {
              this.telegramConflictLogged = true;
              this.logger.warn('Telegram getUpdates returned HTTP 409 (another poller/webhook is active); suppressing repeated warnings.');
            }
          } else {
            this.logger.warn(`Telegram getUpdates returned HTTP ${response.status}`);
          }
          return;
        }
        this.telegramConflictLogged = false;
        const json = (await response.json()) as { ok?: boolean; result?: unknown };
        if (json.ok !== true || !Array.isArray(json.result)) return;
        updates = json.result.filter(isRecord);
      } finally {
        clearTimeout(timeout);
      }

      if (!this.pollerInitialized) {
        this.pollerInitialized = true;
        for (const update of updates) {
          const id = typeof update.update_id === 'number' ? update.update_id : null;
          if (id !== null) {
            this.lastUpdateId = Math.max(this.lastUpdateId ?? id, id);
          }
        }
        return;
      }

      const allowedChatIds = parseAllowedChatIds(
        process.env[telegramCaptureChatIdsEnv],
        process.env[telegramLiveChatIdEnv]
      );

      for (const update of updates) {
        const inbound = extractCaptureTextFromTelegramUpdate(update);
        const updateId = typeof update.update_id === 'number' ? update.update_id : null;

        if (inbound && isTelegramControlCommand(inbound.text) === 'connect') {
          // Leave /connect commands untouched for workspace channel-connect polling.
          continue;
        }

        if (updateId !== null) {
          this.lastUpdateId = Math.max(this.lastUpdateId ?? updateId, updateId);
        }
        if (!inbound) continue;

        if (allowedChatIds.size > 0 && !allowedChatIds.has(inbound.chatId)) {
          continue;
        }

        const command = isTelegramControlCommand(inbound.text);
        if (command === 'start' || command === 'help') {
          await this.sendTelegramMessage(
            inbound.chatId,
            '👋 MaxSocial 灵感采集 Bot 已就绪！\n直接发送或转发抖音 / TikTok / YouTube / 小红书或任意网页链接给我，我会帮你自动解析并入库到 MaxSocial 灵感库。',
            inbound.messageId
          );
          continue;
        }

        if (!extractUrlFromShareText(inbound.text)) {
          continue;
        }

        try {
          await this.capture({
            text: inbound.text,
            source: 'telegram_bot',
            notifyTelegram: true,
            replyChatId: inbound.chatId,
            replyToMessageId: inbound.messageId
          });
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : '入库失败';
          this.logger.warn(`Telegram capture failed for update ${inbound.updateId}: ${message}`);
          await this.sendTelegramMessage(
            inbound.chatId,
            `❌ 入库失败：${message}`,
            inbound.messageId
          );
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      this.logger.warn(`Telegram capture poll error: ${message}`);
    } finally {
      this.polling = false;
      this.scheduleNextPoll(defaultPollIntervalMs);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function formatPlatformName(platform: ExternalMediaPlatform | 'web'): string {
  if (platform === 'douyin') return '抖音';
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'xiaohongshu') return '小红书';
  if (platform === 'wechat_channels') return '视频号';
  if (platform === 'kuaishou') return '快手';
  return '网页';
}

function deriveFallbackTitle(rawText: string, sourceUrl: string, platform: ExternalMediaPlatform | 'web'): string {
  const withoutUrl = rawText
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutUrl.length >= 4) {
    return withoutUrl.slice(0, 140);
  }
  try {
    const parsed = new URL(sourceUrl);
    return `${formatPlatformName(platform)}链接 (${parsed.hostname})`;
  } catch {
    return `${formatPlatformName(platform)}快捷收藏`;
  }
}
