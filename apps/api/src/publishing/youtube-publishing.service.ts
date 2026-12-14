import {
  BadGatewayException, BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { diagnoseExternalPublish } from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { decryptCreationKey, encryptCreationKey } from '../system-settings/creation-channel-connection.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { YouTubeApi, YouTubeResponseError, readYouTubeOAuthConfig, youtubeScopes } from './youtube-api.js';
import { lockYouTubeOAuth, readWorkspaceYouTubeOAuth, requireWorkspaceYouTubeOAuth, youtubeOAuthSettingKey, youtubeRedirectUri } from './youtube-oauth-settings.js';

const roles = ['owner', 'admin', 'operator'] as const;
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const itemSchema = z.object({
  platform: z.literal('youtube'), channelId: z.string(), title: z.string().trim().min(1),
  body: z.string(),
  media: z.tuple([z.object({
    id: z.uuid(), contentType: z.literal('video/mp4'), byteSize: z.number().int().positive().max(64 * 1024 * 1024),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u)
  })]),
  options: z.object({ visibility: z.enum(['private', 'unlisted', 'public']), madeForKids: z.boolean() })
});
const include = { channel: { include: { youtubeConnection: true } }, publishPackage: true, youtubeUpload: true } as const;

@Injectable()
export class YouTubePublishingService {
  private readonly youtube = new YouTubeApi();
  private readonly logger = new Logger(YouTubePublishingService.name);

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService
  ) {}

  async oauthSettings(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const setting = await readWorkspaceYouTubeOAuth(this.db, workspaceId);
    const envConfig = readYouTubeOAuthConfig();
    return {
      configured: Boolean(setting || envConfig),
      source: setting ? 'workspace' : envConfig ? 'server' : null,
      clientId: setting?.clientId ?? null,
      redirectUri: youtubeRedirectUri()
    };
  }

  async saveOAuthSettings(userId: string, workspaceId: string, input: { clientId: string; clientSecret: string }) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin']);
    await this.db.$transaction(async (tx) => {
      await lockYouTubeOAuth(tx, workspaceId);
      const current = await readWorkspaceYouTubeOAuth(tx, workspaceId);
      const currentClientId = current?.clientId ?? readYouTubeOAuthConfig()?.client_id;
      if (currentClientId !== input.clientId) {
        const channel = { workspaceId, platform: 'youtube' } as const;
        const [connection, attempt] = await Promise.all([
          tx.youTubeConnection.findFirst({ where: { channel } }),
          tx.youTubeAuthAttempt.findFirst({ where: { channel, expiresAt: { gt: new Date() } } })
        ]);
        if (connection || attempt) {
          throw new ConflictException('YOUTUBE_OAUTH_CLIENT_IN_USE');
        }
      }
      const key = youtubeOAuthSettingKey;
      const value = { clientId: input.clientId, clientSecret: encryptCreationKey(input.clientSecret) };
      const setting = await tx.systemSetting.upsert({
        where: { workspaceId_key: { workspaceId, key } },
        create: { workspaceId, key, scope: `workspace:${workspaceId}`, value },
        update: { value }
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'youtube.oauth_settings_updated',
        entityType: 'SystemSetting', entityId: setting.id
      } });
    });
    return this.oauthSettings(userId, workspaceId);
  }

  async authorize(userId: string, workspaceId: string, channelId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const channel = await this.db.channel.findFirst({ where: { id: channelId, workspaceId, platform: 'youtube', authStatus: { not: 'disabled' } } });
    if (!channel) throw new NotFoundException('YouTube publishing account not found.');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const config = await this.db.$transaction(async (tx) => {
      await lockYouTubeOAuth(tx, workspaceId);
      const config = await requireWorkspaceYouTubeOAuth(tx, workspaceId);
      await tx.youTubeAuthAttempt.deleteMany({ where: { expiresAt: { lt: new Date() }, channel: { workspaceId } } });
      await tx.youTubeAuthAttempt.create({ data: {
        stateHash: hash(state), channelId, userId,
        verifier: encryptCreationKey(verifier), expiresAt: new Date(Date.now() + 10 * 60_000)
      } });
      return config;
    });
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: config.client_id, redirect_uri: config.redirect_uri, state,
      scope: youtubeScopes.join(' '), response_type: 'code', access_type: 'offline', prompt: 'consent',
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
    }).toString();
    return { url: url.href };
  }

  async completeAuthorization(state: string, code: string) {
    if (!/^[\w-]{43}$/u.test(state) || !code || code.length > 4096) throw new BadRequestException('Invalid YouTube authorization.');
    const stateHash = hash(state);
    const claim = await this.db.youTubeAuthAttempt.updateMany({
      where: { stateHash, claimedAt: null, expiresAt: { gt: new Date() } }, data: { claimedAt: new Date() }
    });
    if (!claim.count) throw new ConflictException('YouTube authorization expired or was already used.');
    const attempt = await this.db.youTubeAuthAttempt.findUniqueOrThrow({ where: { stateHash }, include: { channel: true } });
    const { channel, userId } = attempt;
    const workspaceId = channel.workspaceId;
    await this.access.requireRole(userId, workspaceId, [...roles]);
    try {
      const config = await requireWorkspaceYouTubeOAuth(this.db, workspaceId);
      const token = await this.youtube.token({
        code, grant_type: 'authorization_code', code_verifier: decryptCreationKey(attempt.verifier)
      }, config);
      const remote = await this.youtube.channel(token.access_token);
      await this.db.$transaction(async (tx) => {
        await lockYouTubeOAuth(tx, workspaceId);
        const currentConfig = await requireWorkspaceYouTubeOAuth(tx, workspaceId);
        if (currentConfig.client_id !== config.client_id || currentConfig.redirect_uri !== config.redirect_uri) {
          throw new ConflictException('YouTube OAuth configuration changed. Connect the account again.');
        }
        const current = await tx.channel.updateMany({
          where: { id: channel.id, workspaceId, platform: 'youtube', authStatus: { not: 'disabled' } },
          data: { updatedAt: new Date() }
        });
        if (!current.count) throw new NotFoundException('YouTube publishing account not found.');
        const existing = await tx.youTubeConnection.findUnique({ where: { channelId: channel.id } });
        if (existing && existing.youtubeChannelId !== remote.id) {
          throw new ConflictException('Reconnect the originally authorized YouTube channel. Use a separate publishing account for another channel.');
        }
        const refreshToken = token.refresh_token ? encryptCreationKey(token.refresh_token) : existing?.refreshToken;
        if (!refreshToken) throw new BadRequestException('Google did not grant offline access. Connect the account again.');
        await tx.youTubeConnection.upsert({
          where: { channelId: channel.id }, update: { refreshToken },
          create: { channelId: channel.id, youtubeChannelId: remote.id, refreshToken }
        });
        await tx.channel.update({
          where: { id: channel.id },
          data: {
            accountName: remote.title, accountHandle: remote.id, connectionMode: 'oauth',
            authStatus: 'connected', publishingMode: 'automatic', issue: null,
            credential: { upsert: {
              create: { status: 'connected', secretStatus: 'configured', lastRefreshStatus: 'succeeded', secretLastUpdatedAt: new Date() },
              update: { status: 'connected', secretStatus: 'configured', lastRefreshStatus: 'succeeded', secretLastUpdatedAt: new Date(), lastRefreshMessage: null }
            } }
          }
        });
        await tx.auditEvent.create({ data: {
          workspaceId, actorUserId: userId, action: 'youtube.channel_connected', entityType: 'Channel', entityId: channel.id,
          metadata: { youtubeChannelId: remote.id }
        } });
      });
    } finally {
      await this.db.youTubeAuthAttempt.deleteMany({ where: { stateHash } });
    }
  }

  async upload(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const job = await this.getJob(workspaceId, jobId);
    if (job.externalId) return this.readStatus(userId, workspaceId, jobId);
    if (job.publishPackage.status !== 'ready' || !['scheduled', 'publishing'].includes(job.status)) {
      throw new ConflictException('The YouTube task is not ready to upload.');
    }
    const values = z.array(z.unknown()).parse(job.publishPackage.packageItems);
    const item = values.map((value) => itemSchema.safeParse(value)).find((value) => value.success)?.data;
    if (!item || item.channelId !== job.channelId) throw new BadRequestException('YouTube requires one MP4 and a title.');
    const blocked = diagnoseExternalPublish('youtube', item).find(({ state }) => state === 'blocked');
    if (blocked) throw new BadRequestException(`YouTube ${blocked.field} is ${blocked.actual} ${blocked.unit}. Reduce it to ${blocked.max} or less.`);
    const connection = job.channel?.youtubeConnection;
    if (!connection || job.channel?.authStatus !== 'connected') throw new ConflictException('Connect the YouTube publishing account in Settings.');
    const asset = item.media[0];

    await this.db.youTubeUpload.createMany({ data: { jobId }, skipDuplicates: true });
    const leaseId = randomUUID();
    const lease = await this.db.youTubeUpload.updateMany({
      where: { jobId, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
      data: { leaseId, leaseUntil: new Date(Date.now() + 5 * 60_000) }
    });
    if (!lease.count) throw new ConflictException('A YouTube upload or result check is already running.');
    try {
      const current = await this.getJob(workspaceId, jobId);
      if (current.externalId || current.youtubeUpload?.phase === 'unknown') return this.summary(current);
      const bytes = await readFile(managedArtifactPath(workspaceId, asset.id));
      if (bytes.length !== asset.byteSize || hash(bytes) !== asset.sha256) throw new ConflictException('The confirmed video bytes do not match the publishing package.');
      const token = await this.accessToken(workspaceId, connection);
      const remote = await this.youtube.channel(token);
      if (remote.id !== connection.youtubeChannelId) throw new ConflictException('The authorized YouTube channel no longer matches the publishing account.');
      await this.db.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'youtube.upload_confirmed', entityType: 'PublishJob', entityId: jobId,
        metadata: { youtubeChannelId: remote.id, visibility: item.options.visibility, sha256: asset.sha256 }
      } });

      const savedSession = current.youtubeUpload?.sessionUrl;
      const url = savedSession ? decryptCreationKey(savedSession) : await this.youtube.startUpload(token, bytes.length, {
        snippet: { title: item.title, description: item.body, categoryId: '22' },
        status: { privacyStatus: item.options.visibility, selfDeclaredMadeForKids: item.options.madeForKids }
      });
      await this.db.$transaction([
        this.db.youTubeUpload.update({ where: { jobId, leaseId }, data: { sessionUrl: encryptCreationKey(url), phase: 'uploading' } }),
        this.db.publishJob.update({ where: { id: jobId }, data: { status: 'publishing' } })
      ]);
      const initial = savedSession ? await this.youtube.putUpload(token, url, bytes.length) : { kind: 'incomplete' as const, offset: 0 };
      const result = initial.kind === 'incomplete'
        ? await this.youtube.putUpload(token, url, bytes.length, { bytes: new Uint8Array(bytes.subarray(initial.offset)), start: initial.offset })
        : initial;
      await this.saveUploadResult(workspaceId, userId, jobId, leaseId, result);
      return this.summary(await this.getJob(workspaceId, jobId));
    } catch (error) {
      throw this.providerError(error);
    } finally {
      await this.release(jobId, leaseId);
    }
  }

  async readStatus(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    let job = await this.getJob(workspaceId, jobId);
    if (!job.youtubeUpload || ['published', 'failed'].includes(job.status)) return this.summary(job);
    const connection = job.channel?.youtubeConnection;
    if (!connection || job.channel?.authStatus !== 'connected') throw new ConflictException('Reconnect the YouTube publishing account in Settings.');
    const leaseId = randomUUID();
    const lease = await this.db.youTubeUpload.updateMany({
      where: { jobId, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
      data: { leaseId, leaseUntil: new Date(Date.now() + 90_000) }
    });
    if (!lease.count) return this.summary(job);
    try {
      job = await this.getJob(workspaceId, jobId);
      if (['published', 'failed'].includes(job.status)) return this.summary(job);
      const token = await this.accessToken(workspaceId, connection);
      if (!job.externalId && job.youtubeUpload?.sessionUrl && job.youtubeUpload.phase !== 'unknown') {
        const raw = z.array(z.unknown()).parse(job.publishPackage.packageItems);
        const item = raw.map((value) => itemSchema.safeParse(value)).find((value) => value.success)?.data;
        if (!item) throw new ConflictException('The YouTube package is invalid.');
        const result = await this.youtube.putUpload(token, decryptCreationKey(job.youtubeUpload.sessionUrl), item.media[0].byteSize);
        await this.saveUploadResult(workspaceId, userId, jobId, leaseId, result);
        job = await this.getJob(workspaceId, jobId);
      }
      if (!job.externalId) return this.summary(job);
      const video = await this.youtube.video(token, job.externalId);
      if (!video) return this.summary(job);
      if (video.snippet.channelId !== connection.youtubeChannelId) throw new ConflictException('YouTube returned a video for a different channel.');
      const raw = z.array(z.unknown()).parse(job.publishPackage.packageItems);
      const item = raw.map((value) => itemSchema.safeParse(value)).find((value) => value.success)?.data;
      const failed = ['failed', 'rejected', 'deleted'].includes(video.status.uploadStatus)
        || ['failed', 'terminated'].includes(video.processingDetails?.processingStatus ?? '');
      const processed = video.status.uploadStatus === 'processed' || video.processingDetails?.processingStatus === 'succeeded';
      const visibility = video.status.privacyStatus;
      const done = processed && visibility === item?.options.visibility && !failed;
      const phase = failed ? 'failed' : done ? 'complete' : processed ? 'visibility_mismatch' : 'processing';
      await this.db.$transaction(async (tx) => {
        await tx.youTubeUpload.update({ where: { jobId, leaseId }, data: { phase, visibility } });
        if (done || failed) {
          await tx.publishJob.update({ where: { id: jobId }, data: {
            status: done ? 'published' : 'failed',
            publishedAt: done ? new Date() : null,
            releaseUrl: done ? `https://www.youtube.com/watch?v=${job.externalId}` : null,
            failureReason: failed ? 'YouTube rejected or could not process this upload.' : null
          } });
        }
        if (done || failed || job.youtubeUpload?.phase !== phase) await tx.auditEvent.create({ data: {
          workspaceId, actorUserId: userId, action: 'youtube.result_checked', entityType: 'PublishJob', entityId: jobId,
          metadata: { phase, visibility, videoId: job.externalId }
        } });
      });
      return this.summary(await this.getJob(workspaceId, jobId));
    } catch (error) {
      throw this.providerError(error);
    } finally {
      await this.release(jobId, leaseId);
    }
  }

  private getJob(workspaceId: string, jobId: string) {
    return this.db.publishJob.findFirstOrThrow({
      where: { id: jobId, workspaceId, platform: 'youtube', provider: 'external_api_pending', publishPackage: { projectId: null } },
      include
    }).catch((error: unknown) => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
        throw new NotFoundException('YouTube publishing task not found.');
      }
      throw error;
    });
  }

  private async accessToken(workspaceId: string, connection: { channelId: string; refreshToken: string }) {
    const config = await requireWorkspaceYouTubeOAuth(this.db, workspaceId);
    try {
      return (await this.youtube.token({ grant_type: 'refresh_token', refresh_token: decryptCreationKey(connection.refreshToken) }, config)).access_token;
    } catch (error) {
      if (error instanceof YouTubeResponseError && [400, 401].includes(error.status)) {
        await this.db.channel.updateMany({
          where: { id: connection.channelId, youtubeConnection: { refreshToken: connection.refreshToken }, authStatus: 'connected' },
          data: { authStatus: 'reconnect_required' }
        });
        throw new ConflictException('YouTube authorization expired. Reconnect the publishing account.');
      }
      throw error;
    }
  }

  private summary(job: Awaited<ReturnType<YouTubePublishingService['getJob']>>) {
    return {
      id: job.id, status: job.status, phase: job.youtubeUpload?.phase ?? 'ready',
      visibility: job.youtubeUpload?.visibility ?? null, externalId: job.externalId, releaseUrl: job.releaseUrl
    };
  }

  private async saveUploadResult(workspaceId: string, userId: string, jobId: string, leaseId: string, result: Awaited<ReturnType<YouTubeApi['putUpload']>>) {
    const phase = result.kind === 'uploaded' ? 'processing' : result.kind === 'unknown' ? 'unknown' : 'resume_required';
    await this.db.$transaction(async (tx) => {
      await tx.youTubeUpload.update({
        where: { jobId, leaseId },
        data: { phase, ...(result.kind === 'uploaded' ? { sessionUrl: null } : {}) }
      });
      if (result.kind === 'uploaded') {
        await tx.publishJob.update({ where: { id: jobId }, data: { externalId: result.id, status: 'publishing' } });
        await tx.auditEvent.create({ data: {
          workspaceId, actorUserId: userId, action: 'youtube.upload_accepted', entityType: 'PublishJob', entityId: jobId,
          metadata: { videoId: result.id }
        } });
      }
    });
  }

  private release(jobId: string, leaseId: string) {
    return this.db.youTubeUpload.updateMany({ where: { jobId, leaseId }, data: { leaseId: null, leaseUntil: null } });
  }

  private providerError(error: unknown) {
    if (error instanceof HttpException) return error;
    if (error instanceof YouTubeResponseError) return new BadGatewayException(error.message);
    const cause = error instanceof Error ? error.cause : null;
    const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null;
    const safeCode = typeof code === 'string' && /^[A-Z0-9_]{1,64}$/u.test(code) ? code : undefined;
    this.logger.warn({
      event: 'youtube_delivery_unconfirmed',
      type: error instanceof Error ? error.constructor.name : typeof error,
      ...(safeCode ? { code: safeCode } : {})
    });
    return new BadGatewayException('YouTube did not confirm the operation. Check the task status before trying again.');
  }
}
