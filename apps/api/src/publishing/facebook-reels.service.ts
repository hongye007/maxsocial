import { BadGatewayException, BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { probeVideo } from '../creator-projects/project-library.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { decryptCreationKey, encryptCreationKey } from '../system-settings/creation-channel-connection.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { FacebookGraphError, FacebookReelsApi, facebookConfig, facebookPageIdSchema } from './facebook-reels-api.js';

const roles = ['owner', 'admin', 'operator'] as const;
const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const itemSchema = z.object({
  platform: z.literal('facebook_page'), channelId: z.string(), title: z.string(), body: z.string(),
  media: z.tuple([z.object({ id: z.uuid(), contentType: z.literal('video/mp4'), byteSize: z.number().int().positive().max(64 * 1024 * 1024), sha256: z.string().regex(/^[a-f0-9]{64}$/u) })])
});
const pendingPages = z.array(z.object({ id: facebookPageIdSchema, name: z.string(), token: z.string() }));
const include = { channel: { include: { facebookPageConnection: true } }, publishPackage: true, facebookReel: true } as const;

@Injectable()
export class FacebookReelsService {
  private readonly facebook = new FacebookReelsApi();

  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService) {}

  async authorize(userId: string, workspaceId: string, channelId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    await this.requireChannel(workspaceId, channelId);
    const config = facebookConfig();
    const state = randomBytes(32).toString('base64url');
    const stateHash = hash(state);
    await this.db.$transaction([
      this.db.facebookPageAuthAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
      this.db.facebookPageAuthAttempt.create({ data: { stateHash, channelId, userId, expiresAt: new Date(Date.now() + 10 * 60_000) } })
    ]);
    const url = new URL(`https://www.facebook.com/${config.version}/dialog/oauth`);
    url.search = new URLSearchParams({
      client_id: config.appId, redirect_uri: config.redirect, state, response_type: 'code',
      scope: 'pages_show_list,pages_read_engagement,pages_manage_posts'
    }).toString();
    return { url: url.href, attemptId: stateHash };
  }

  async completeAuthorization(state: string, code: string) {
    if (!/^[\w-]{43}$/u.test(state) || !code || code.length > 4096) throw new BadRequestException('Invalid Facebook authorization.');
    const stateHash = hash(state);
    const claim = await this.db.facebookPageAuthAttempt.updateMany({
      where: { stateHash, claimedAt: null, expiresAt: { gt: new Date() } }, data: { claimedAt: new Date() }
    });
    if (!claim.count) throw new ConflictException('Facebook authorization expired or was already used.');
    const attempt = await this.db.facebookPageAuthAttempt.findUniqueOrThrow({ where: { stateHash }, include: { channel: true } });
    await this.access.requireRole(attempt.userId, attempt.channel.workspaceId, [...roles]);
    await this.requireChannel(attempt.channel.workspaceId, attempt.channelId);
    try {
      const pages = await this.facebook.getPages(code);
      await this.db.facebookPageAuthAttempt.update({ where: { stateHash }, data: {
        pages: pages.map((page) => ({ id: page.id, name: page.name, token: encryptCreationKey(page.access_token) }))
      } });
    } catch (error) {
      throw this.providerError(error);
    }
  }

  async listPages(userId: string, workspaceId: string, channelId: string, attemptId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const attempt = await this.requireAttempt(userId, workspaceId, channelId, attemptId);
    const pages = attempt.pages === null ? null : pendingPages.parse(attempt.pages);
    return { ready: pages !== null, pages: pages?.map(({ id, name }) => ({ id, name })) ?? [] };
  }

  async connectPage(userId: string, workspaceId: string, channelId: string, attemptId: string, pageId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const attempt = await this.requireAttempt(userId, workspaceId, channelId, attemptId);
    const page = pendingPages.safeParse(attempt.pages).data?.find((entry) => entry.id === pageId);
    if (!page) throw new BadRequestException('Select a Page from this Facebook authorization.');
    try {
      const verified = await this.facebook.page(decryptCreationKey(page.token));
      if (verified.id !== page.id) throw new ConflictException('The Page token belongs to a different Facebook Page.');
      await this.db.$transaction(async (tx) => {
        const claim = await tx.facebookPageAuthAttempt.deleteMany({
          where: { stateHash: attemptId, channelId, userId, expiresAt: { gt: new Date() } }
        });
        if (!claim.count) throw new ConflictException('This Facebook authorization expired or was already used.');
        const locked = await tx.channel.updateMany({
          where: { id: channelId, workspaceId, platform: 'facebook_page', authStatus: { not: 'disabled' } },
          data: { updatedAt: new Date() }
        });
        if (!locked.count) throw new NotFoundException('Facebook Page publishing account not found.');
        const existing = await tx.facebookPageConnection.findUnique({ where: { channelId } });
        if (existing && existing.pageId !== page.id) throw new ConflictException('Reconnect the originally authorized Page or use another publishing account.');
        await tx.facebookPageConnection.upsert({
          where: { channelId }, create: { channelId, pageId: page.id, accessToken: page.token }, update: { accessToken: page.token }
        });
        await tx.channel.update({ where: { id: channelId }, data: {
          accountName: verified.name, accountHandle: page.id, authStatus: 'connected', connectionMode: 'oauth', publishingMode: 'automatic', issue: null,
          credential: { upsert: {
            create: { status: 'connected', secretStatus: 'configured', lastRefreshStatus: 'succeeded', secretLastUpdatedAt: new Date() },
            update: { status: 'connected', secretStatus: 'configured', lastRefreshStatus: 'succeeded', secretLastUpdatedAt: new Date(), lastRefreshMessage: null }
          } }
        } });
        await tx.auditEvent.create({ data: {
          workspaceId, actorUserId: userId, action: 'facebook.page_connected', entityType: 'Channel', entityId: channelId, metadata: { pageId: page.id }
        } });
      });
      return { id: page.id, name: verified.name };
    } catch (error) {
      throw this.providerError(error);
    }
  }

  async publish(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const job = await this.requireJob(workspaceId, jobId);
    if (job.publishPackage.status !== 'ready' || !['scheduled', 'publishing', 'published'].includes(job.status)) {
      throw new ConflictException('The Facebook Reel task is not ready.');
    }
    if (job.status === 'published') return this.summary(job);
    return this.withLease(jobId, 240_000, async (leaseId) => {
      let current = await this.requireJob(workspaceId, jobId);
      const connection = this.connection(current);
      const token = decryptCreationKey(connection.accessToken);
      const item = z.array(z.unknown()).parse(current.publishPackage.packageItems)
        .map((raw) => itemSchema.safeParse(raw)).find((result) => result.success)?.data;
      if (!item || item.channelId !== current.channelId) throw new BadRequestException('Facebook Reels requires a single MP4.');
      if (current.publishPackage.status !== 'ready' || !['scheduled', 'publishing'].includes(current.status)) return this.summary(current);
      const page = await this.facebook.page(token);
      if (page.id !== connection.pageId) throw new ConflictException('The connected Page does not match the publishing account.');

      let videoId = current.externalId;
      if (videoId && ['finishing', 'processing', 'transferring'].includes(current.facebookReel?.phase ?? '')) {
        return this.reconcile(userId, workspaceId, current, leaseId, token);
      }
      const asset = item.media[0];
      if (!videoId || current.facebookReel?.phase === 'initialized') {
        const path = managedArtifactPath(workspaceId, asset.id);
        const bytes = await readFile(path);
        if (bytes.length !== asset.byteSize || hash(bytes) !== asset.sha256) throw new ConflictException('The confirmed Reel bytes do not match the publishing package.');
        const video = await probeVideo(path);
        if (video.width < 540 || video.height < 960 || video.width * 16 !== video.height * 9 || video.duration < 4 || video.duration > 60) {
          throw new BadRequestException('Phase one supports 9:16 Facebook Reels at 540 × 960 or higher, from 4 to 60 seconds.');
        }
        await this.audit(userId, workspaceId, jobId, 'facebook.reel_confirmed', { pageId: page.id, sha256: asset.sha256 });
        if (!videoId) {
          const started = await this.facebook.start(token);
          videoId = started.id;
          await this.db.$transaction([
            this.db.facebookReel.update({ where: { jobId, leaseId }, data: { phase: 'initialized', uploadUrl: started.url } }),
            this.db.publishJob.update({ where: { id: jobId }, data: { externalId: videoId, status: 'publishing' } })
          ]);
          current = await this.requireJob(workspaceId, jobId);
        }
        const url = current.facebookReel?.uploadUrl;
        if (!url) throw new ConflictException('The existing Facebook upload session is unavailable.');
        await this.db.facebookReel.update({ where: { jobId, leaseId }, data: { phase: 'transferring' } });
        await this.facebook.transfer(token, videoId, url, new Uint8Array(bytes));
        await this.db.facebookReel.update({ where: { jobId, leaseId }, data: { phase: 'uploaded', uploadUrl: null } });
      }
      if (!videoId) throw new ConflictException('Facebook has not returned a video ID.');
      const stage = await this.db.facebookReel.updateMany({ where: { jobId, leaseId, phase: 'uploaded' }, data: { phase: 'finishing' } });
      if (!stage.count) throw new ConflictException('Check the Facebook Reel result before continuing.');
      await this.audit(userId, workspaceId, jobId, 'facebook.reel_finish_requested', { videoId });
      await this.facebook.publish(token, videoId, item);
      await this.db.facebookReel.update({ where: { jobId, leaseId }, data: { phase: 'processing' } });
      return this.summary(await this.requireJob(workspaceId, jobId));
    }, job.channel?.facebookPageConnection);
  }

  async check(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireRole(userId, workspaceId, [...roles]);
    const job = await this.requireJob(workspaceId, jobId);
    if (!job.externalId || ['published', 'failed'].includes(job.status)) return this.summary(job);
    return this.withLease(jobId, 60_000, async (leaseId) => {
      const current = await this.requireJob(workspaceId, jobId);
      if (['published', 'failed'].includes(current.status)) return this.summary(current);
      return this.reconcile(userId, workspaceId, current, leaseId, decryptCreationKey(this.connection(current).accessToken));
    }, job.channel?.facebookPageConnection);
  }

  private async reconcile(userId: string, workspaceId: string, job: Awaited<ReturnType<FacebookReelsService['requireJob']>>, leaseId: string, token: string) {
    if (!job.externalId) return this.summary(job);
    const video = await this.facebook.status(token, job.externalId);
    if (video.id !== job.externalId) throw new ConflictException('Facebook returned a different Reel.');
    const status = video.status;
    const failed = [status.video_status, status.uploading_phase?.status, status.processing_phase?.status, status.publishing_phase?.status]
      .some((value) => value && ['error', 'failed', 'expired', 'upload_failed'].includes(value));
    const complete = !failed && status.video_status === 'ready' && status.publishing_phase?.status === 'complete'
      && status.publishing_phase.publish_status?.toLowerCase() === 'published';
    let phase = job.facebookReel?.phase ?? 'ready';
    if (failed || complete) phase = failed ? 'failed' : 'complete';
    else if (phase === 'transferring' && status.uploading_phase?.status === 'complete') phase = 'uploaded';
    await this.db.$transaction(async (tx) => {
      await tx.facebookReel.update({ where: { jobId: job.id, leaseId }, data: {
        phase, ...(phase === 'uploaded' || complete || failed ? { uploadUrl: null } : {})
      } });
      if (complete || failed) await tx.publishJob.update({ where: { id: job.id }, data: {
        status: complete ? 'published' : 'failed',
        releaseUrl: complete ? reelLink(video.permalink_url, video.id) : null,
        publishedAt: complete ? new Date() : null,
        failureReason: failed ? 'Facebook could not publish this Reel.' : null
      } });
      if (phase !== job.facebookReel?.phase) await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'facebook.reel_checked', entityType: 'PublishJob', entityId: job.id,
        metadata: { phase, videoId: video.id }
      } });
    });
    return this.summary(await this.requireJob(workspaceId, job.id));
  }

  private async withLease<T>(jobId: string, duration: number, execute: (leaseId: string) => Promise<T>, connection?: { channelId: string; accessToken: string } | null) {
    await this.db.facebookReel.createMany({ data: { jobId }, skipDuplicates: true });
    const leaseId = randomUUID();
    const result = await this.db.facebookReel.updateMany({
      where: { jobId, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
      data: { leaseId, leaseUntil: new Date(Date.now() + duration) }
    });
    if (!result.count) throw new ConflictException('A Facebook Reel operation is already running.');
    try {
      return await execute(leaseId);
    } catch (error) {
      if (connection && error instanceof FacebookGraphError && error.code === 190) {
        await this.db.channel.updateMany({
          where: { id: connection.channelId, facebookPageConnection: { accessToken: connection.accessToken }, authStatus: 'connected' },
          data: { authStatus: 'reconnect_required' }
        });
        throw new ConflictException('Facebook Page authorization expired. Reconnect the Page in Settings.');
      }
      throw this.providerError(error);
    } finally {
      await this.db.facebookReel.updateMany({ where: { jobId, leaseId }, data: { leaseId: null, leaseUntil: null } });
    }
  }

  private async requireAttempt(userId: string, workspaceId: string, channelId: string, attemptId: string) {
    const attempt = await this.db.facebookPageAuthAttempt.findFirst({
      where: { stateHash: attemptId, channelId, userId, expiresAt: { gt: new Date() }, channel: { workspaceId, platform: 'facebook_page' } }
    });
    if (!attempt) throw new NotFoundException('Facebook Page authorization expired or was not found.');
    return attempt;
  }

  private async requireChannel(workspaceId: string, channelId: string) {
    const channel = await this.db.channel.findFirst({ where: { id: channelId, workspaceId, platform: 'facebook_page', authStatus: { not: 'disabled' } } });
    if (!channel) throw new NotFoundException('Facebook Page publishing account not found.');
    return channel;
  }

  private async requireJob(workspaceId: string, jobId: string) {
    const job = await this.db.publishJob.findFirst({
      where: { id: jobId, workspaceId, platform: 'facebook_page', provider: 'external_api_pending', publishPackage: { projectId: null } }, include
    });
    if (!job) throw new NotFoundException('Facebook Reel task not found.');
    return job;
  }

  private connection(job: Awaited<ReturnType<FacebookReelsService['requireJob']>>) {
    const connection = job.channel?.facebookPageConnection;
    if (!connection || job.channel?.authStatus !== 'connected') throw new ConflictException('Connect the Facebook Page publishing account in Settings.');
    return connection;
  }

  private summary(job: Awaited<ReturnType<FacebookReelsService['requireJob']>>) {
    return { id: job.id, status: job.status, phase: job.facebookReel?.phase ?? 'ready', externalId: job.externalId, releaseUrl: job.releaseUrl };
  }

  private audit(userId: string, workspaceId: string, jobId: string, action: string, metadata: Record<string, string>) {
    return this.db.auditEvent.create({ data: { workspaceId, actorUserId: userId, action, entityType: 'PublishJob', entityId: jobId, metadata } });
  }

  private providerError(error: unknown) {
    if (error instanceof HttpException) return error;
    if (error instanceof FacebookGraphError) return new BadGatewayException(error.message);
    return new BadGatewayException('Facebook did not confirm the operation. Check the Reel result before trying again.');
  }
}

function reelLink(value: string | null | undefined, id: string) {
  const url = value ? URL.parse(value, 'https://www.facebook.com') : null;
  return url && url.origin === 'https://www.facebook.com' && !url.username && !url.password
    ? url.href : `https://www.facebook.com/reel/${id}`;
}
