import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { auditHistoryWhere } from './audit-history.js';
import type { AuditHistoryFilters } from '@maxsocial/shared';
import { checkReleaseMaterials, checkReleaseVideo } from '../creator-projects/release-video-check.js';
import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { buildOfflineBundle, fileDigest, offlineExportDirectory } from './offline-bundle.js';
import { productionArtifactSchema } from '@maxsocial/shared';
import { workReviewSnapshot, packageCopyMatches, packageSnapshotMatches } from './work-review.js';
import { conversationReleaseHold, isConversationReleasePackage } from '../creator-projects/conversation-release.js';
import { stableRequestDigest } from '../local-runtime/task-leases.js';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  PrepareManualHandoffInput,
  RecordManualHandoffInput,
  ChannelConnectionMode,
  ChannelPlatform,
  ChannelPublishingMode,
  ClearNotificationEmailSuppressionInput,
  CreatePublishJobInput,
  CreatePublishMetricSnapshotInput,
  CreatePublishPackageInput,
  SaveExternalPublishDraft,
  MarkNotificationsReadInput,
  ProcessNotificationDeliveriesInput,
  RecordNotificationDeliveryProviderEventInput,
  RetryPublishJobInput,
  RunPublishJobExternalDeliveryInput,
  UpdateNotificationDeliveryProviderInput,
  UpdateNotificationPreferenceInput,
  UpdatePublishJobInput,
  ValidateContentVariantsInput
} from '@maxsocial/shared';

import { checkExternalPublishContent, diagnoseExternalPublish, externalPublishVideoSchema, externalPublishHashtags, formatExternalPublishBody, externalPublishDraftSchema, externalPublishPlatformSchema, externalPublishRequirements, requiredPublishPlatforms, isWorkReleaseComplete } from '@maxsocial/shared';
import { getDraftAssets, openExternalAsset, uploadExternalAsset } from './external-publishing-assets.js';
import { handoffItemsSchema, isBrowserHandoffEvidence, nativeHandoffUrl, manualHandoffNextStatus } from './manual-handoff.js';

import {
  NotificationDeliveryService,
  notificationRoutingRules
} from '../notifications/notification-delivery.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { fileDependencyDigest } from '../creator-projects/creator-files.js';
import {
  contentVersionContentDigest,
  contentVersionDependencyDigest,
  type ManagedCreatorBrief
} from '../projects/creator-release-compat.js';
import {
  getChannelProvider,
  listChannelProviderExecutionQueue,
  listChannelProviders
} from '../channels/channel-provider.registry.js';

type VariantForPublishing = Prisma.ContentVariantGetPayload<{
  include: { project: true };
}>;

type ValidationResult = {
  status: 'passed' | 'warning' | 'blocked';
  checklist: Array<{ key: string; label: string; passed: boolean }>;
  issues: Array<{ severity: 'warning' | 'blocked'; message: string }>;
};

type PlatformPublishRule = {
  displayName: string;
  maxTitleLength?: number;
  maxBodyLength?: number;
  minBodyLength?: number;
  requiredBodyIncludes?: Array<{ value: string; message: string }>;
  warningWhenMissing?: Array<{ value: string; message: string }>;
  manualChecklist: string[];
};

type ProviderResponseCategory =
  | 'not_attempted'
  | 'mock_delivered'
  | 'delivered'
  | 'credential_missing'
  | 'validation'
  | 'rollout_disabled'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'provider_error'
  | 'unknown';

type ProviderResponseObservation = {
  category: ProviderResponseCategory;
  retryable: boolean;
  statusCode?: number;
  errorCode?: string;
  retryAfterSeconds?: number;
  message?: string;
};

type IncomingWebhookAdapter = {
  platform: 'slack' | 'discord';
  name: string;
  credentialSettingKey: string;
  rolloutGateEnv: string;
  releasePathSegment: string;
  successResponse: 'slack_ok' | 'http_2xx';
};

type RealDeliveryRolloutSpec = {
  platform: 'telegram' | 'slack' | 'discord';
  name: string;
  credentialSettingKey: string;
  oauthAppEnv?: Array<{ key: string; label: string; secret: boolean }>;
  rolloutGateEnv: string;
};

type ProviderPayloadPlan = {
  kind: string;
  endpointHint: string;
  requiredFields: string[];
  optionalFields: string[];
  mediaPolicy: string;
  preview: {
    itemCount: number;
    titleBytes: number;
    bodyBytes: number;
    textBytes: number;
    hasMedia: boolean;
  };
  notes: string[];
};

const platformPublishRules: Record<ChannelPlatform, PlatformPublishRule> = {
  telegram: {
    displayName: 'Telegram',
    manualChecklist: [
      'Confirm Telegram channel or group identity.',
      'Check links, mentions, and line breaks in Telegram preview.'
    ]
  },
  youtube: {
    displayName: 'YouTube',
    maxTitleLength: 100,
    manualChecklist: [
      'Confirm this is a YouTube video, Short, or community post handoff.',
      'Attach thumbnail or video asset before publishing.'
    ]
  },
  instagram: {
    displayName: 'Instagram',
    maxBodyLength: 2200,
    warningWhenMissing: [{ value: '#', message: 'Instagram captions usually need hashtags for discovery.' }],
    manualChecklist: [
      'Attach final image, carousel, Reel, or Story asset.',
      'Check caption line breaks, hashtags, and account tags in Instagram preview.'
    ]
  },
  facebook: {
    displayName: 'Facebook',
    manualChecklist: [
      'Choose Page, Group, or profile destination before handoff.',
      'Check link preview, media attachment, and audience setting.'
    ]
  },
  facebook_page: {
    displayName: 'Facebook Page',
    manualChecklist: [
      'Confirm Facebook Page role and destination before handoff.',
      'Check media, link preview, audience, and comment settings.'
    ]
  },
  threads: {
    displayName: 'Threads',
    maxBodyLength: 500,
    manualChecklist: [
      'Confirm whether this should be a single post or thread.',
      'Keep the opening line self-contained for Threads feed preview.'
    ]
  },
  linkedin: {
    displayName: 'LinkedIn',
    maxBodyLength: 3000,
    manualChecklist: [
      'Confirm personal profile or Company Page destination.',
      'Review link preview, mentions, and professional tone before posting.'
    ]
  },
  linkedin_page: {
    displayName: 'LinkedIn Page',
    maxBodyLength: 3000,
    manualChecklist: [
      'Confirm LinkedIn Page admin access and target organization.',
      'Review link preview, mentions, document/video attachment, and compliance tone.'
    ]
  },
  reddit: {
    displayName: 'Reddit',
    maxTitleLength: 300,
    manualChecklist: [
      'Select subreddit and confirm community rules before posting.',
      'Choose text, link, image, or video post type in Reddit.'
    ]
  },
  mastodon: {
    displayName: 'Mastodon',
    maxBodyLength: 500,
    manualChecklist: [
      'Confirm server-specific character limits and visibility.',
      'Add content warning when the post needs one.'
    ]
  },
  bluesky: {
    displayName: 'Bluesky',
    maxBodyLength: 300,
    manualChecklist: [
      'Check Bluesky handle mentions and link card preview.',
      'Keep the opening sentence concise for feed scanning.'
    ]
  },
  pinterest: {
    displayName: 'Pinterest',
    warningWhenMissing: [{ value: 'http', message: 'Pinterest pins should include a destination URL when possible.' }],
    manualChecklist: [
      'Attach final vertical image or pin creative.',
      'Confirm board, destination URL, and keyword-rich description.'
    ]
  },
  tiktok: {
    displayName: 'TikTok',
    maxBodyLength: 2200,
    warningWhenMissing: [{ value: '#', message: 'TikTok captions usually need hashtags for discovery.' }],
    manualChecklist: [
      'Attach final short video asset.',
      'Check cover frame, caption, hashtags, and sound usage in TikTok.'
    ]
  },
  wordpress: {
    displayName: 'WordPress',
    minBodyLength: 300,
    manualChecklist: [
      'Confirm category, slug, excerpt, and featured image.',
      'Preview headings and links in WordPress before publishing.'
    ]
  },
  medium: {
    displayName: 'Medium',
    minBodyLength: 300,
    manualChecklist: [
      'Confirm publication, tags, canonical link, and subtitle.',
      'Preview headings, embeds, and call to action in Medium.'
    ]
  },
  google_business: {
    displayName: 'Google Business Profile',
    maxBodyLength: 1500,
    manualChecklist: [
      'Confirm business location, update type, CTA, and destination URL.',
      'Check local policy, opening hours context, and attached image before publishing.'
    ]
  },
  dribbble: {
    displayName: 'Dribbble',
    warningWhenMissing: [{ value: '#', message: 'Dribbble shots should include tags or topic markers.' }],
    manualChecklist: [
      'Attach final shot creative and confirm project link.',
      'Review tags, description, and visual preview in Dribbble.'
    ]
  },
  slack: {
    displayName: 'Slack',
    manualChecklist: [
      'Confirm workspace channel and audience before handoff.',
      'Check role mentions, links, and attachment previews in Slack.'
    ]
  },
  discord: {
    displayName: 'Discord',
    manualChecklist: [
      'Confirm server channel and moderation rules before handoff.',
      'Check role mentions, links, embeds, and attachment previews in Discord.'
    ]
  },
  lemmy: {
    displayName: 'Lemmy',
    maxTitleLength: 300,
    manualChecklist: [
      'Select community and confirm instance-specific rules.',
      'Choose text or link post type and review title/body preview.'
    ]
  },
  farcaster: {
    displayName: 'Farcaster',
    maxBodyLength: 320,
    manualChecklist: [
      'Confirm Farcaster profile or channel context.',
      'Check embeds, frames, mentions, and opening line in the target client.'
    ]
  },
  warpcast: {
    displayName: 'Warpcast',
    maxBodyLength: 320,
    manualChecklist: [
      'Confirm whether this should be a cast or thread.',
      'Check embeds, channel context, and opening line before publishing.'
    ]
  },
  nostr: {
    displayName: 'Nostr',
    manualChecklist: [
      'Confirm relay/client context and key custody boundary.',
      'Check media links and thread structure before handoff.'
    ]
  },
  vk: {
    displayName: 'VK',
    manualChecklist: [
      'Confirm profile or community destination.',
      'Check media attachment, link preview, and audience setting in VK.'
    ]
  },
  devto: {
    displayName: 'DEV.to',
    minBodyLength: 300,
    manualChecklist: [
      'Confirm tags, cover image, canonical URL, and organization destination.',
      'Preview Markdown, code blocks, and call to action in DEV.to.'
    ]
  },
  hashnode: {
    displayName: 'Hashnode',
    minBodyLength: 300,
    manualChecklist: [
      'Confirm publication, slug, tags, cover image, and canonical URL.',
      'Preview Markdown, SEO metadata, and call to action in Hashnode.'
    ]
  },
  whop: {
    displayName: 'Whop',
    manualChecklist: [
      'Confirm community destination and member audience.',
      'Review commercial claims, links, and attachment preview before handoff.'
    ]
  },
  kick: {
    displayName: 'Kick',
    manualChecklist: [
      'Confirm stream timing, title, category, thumbnail, and CTA.',
      'Check channel moderation and announcement destination before handoff.'
    ]
  },
  mewe: {
    displayName: 'MeWe',
    manualChecklist: [
      'Confirm profile or group destination and audience.',
      'Check media attachment, link preview, and group rules before posting.'
    ]
  },
  twitch: {
    displayName: 'Twitch',
    manualChecklist: [
      'Confirm stream timing, category, title, thumbnail, and CTA.',
      'Check channel moderation and announcement destination before handoff.'
    ]
  },
  listmonk: {
    displayName: 'Listmonk',
    minBodyLength: 100,
    manualChecklist: [
      'Confirm list segment, sender identity, subject, and unsubscribe footer.',
      'Check consent/suppression lists and HTML/text preview before sending.'
    ]
  },
  skool: {
    displayName: 'Skool',
    manualChecklist: [
      'Confirm community destination and course/member context.',
      'Check links, attachment preview, and member audience before handoff.'
    ]
  },
  moltbook: {
    displayName: 'Moltbook',
    warningWhenMissing: [{ value: '#', message: 'Moltbook posts should include tags or a clear submolt context.' }],
    manualChecklist: [
      'Confirm the target submolt and agent/community audience.',
      'Check link preview, tags, and opening context before publishing to Moltbook.'
    ]
  },
  xiaohongshu: {
    displayName: 'Xiaohongshu',
    warningWhenMissing: [{ value: '#', message: 'Xiaohongshu drafts should include topic tags.' }],
    manualChecklist: [
      'Attach final cover image and image carousel.',
      'Check topic tags, emojis, and Xiaohongshu note layout.'
    ]
  },
  douyin: {
    displayName: 'Douyin',
    maxBodyLength: 2200,
    warningWhenMissing: [{ value: '#', message: 'Douyin captions usually need topic tags.' }],
    manualChecklist: [
      'Attach final short video asset.',
      'Check cover frame, caption, topics, and music rights in Douyin.'
    ]
  },
  wechat_official: {
    displayName: 'WeChat Official Account',
    minBodyLength: 300,
    manualChecklist: [
      'Confirm article cover, author, summary, and original/source settings.',
      'Preview mobile typography and links in WeChat editor.'
    ]
  },
  wechat_channels: {
    displayName: 'WeChat Channels',
    maxBodyLength: 1000,
    warningWhenMissing: [{ value: '#', message: 'WeChat Channels videos usually benefit from topic tags.' }],
    manualChecklist: [
      'Attach final short video and cover image.',
      'Check topic tags, location, and original declaration in WeChat Channels Studio.'
    ]
  },
  bilibili: {
    displayName: 'Bilibili',
    maxTitleLength: 80,
    warningWhenMissing: [{ value: '#', message: 'Bilibili submissions usually need tags or topic markers.' }],
    manualChecklist: [
      'Attach video asset, cover image, partition, and tags.',
      'Check title, intro, topic tags, and copyright/source settings.'
    ]
  },
  x: {
    displayName: 'X',
    maxBodyLength: 280,
    manualChecklist: [
      'Confirm whether this should be a single post or thread.',
      'Check mentions, links, and media preview before posting to X.'
    ]
  },
  custom: {
    displayName: 'Custom Channel',
    manualChecklist: [
      'Validate content against the custom channel format specification.',
      'Confirm rendered output and delivery target before publishing.'
    ]
  }
};

import {
  browserVisionDiagnoseInputSchema,
  runBrowserVisionDiagnosis,
  type BrowserVisionDiagnoseInput
} from './browser-vision-diagnose.js';

@Injectable()
export class PublishingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService,
    @Inject(NotificationDeliveryService)
    private readonly notificationDelivery: NotificationDeliveryService
  ) {}

  async validateVariants(userId: string, input: ValidateContentVariantsInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const variants = await this.prisma.contentVariant.findMany({
      where: {
        workspaceId: input.workspaceId,
        id: { in: input.variantIds }
      },
      include: { project: true },
      orderBy: { createdAt: 'asc' }
    });

    assertAllFound(input.variantIds, variants.map((variant) => variant.id), 'Content variant');

    const validations = await this.prisma.$transaction(
      variants.map((variant) => {
        const result = validateVariant(variant);
        return this.prisma.contentValidation.create({
          data: {
            workspaceId: input.workspaceId,
            variantId: variant.id,
            platform: variant.platform,
            status: result.status,
            checklist: result.checklist,
            issues: result.issues
          }
        });
      })
    );

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'content_validation.completed',
        entityType: 'ContentValidation',
        metadata: {
          variantCount: validations.length,
          blockedCount: validations.filter((validation) => validation.status === 'blocked').length
        }
      }
    });

    await this.createNotification({
      workspaceId: input.workspaceId,
      userId,
      type: 'content_validation.completed',
      title: 'Content validation completed',
      body: `${validations.length} variant(s) checked for package readiness.`,
      entityType: 'ContentValidation',
      metadata: { validationIds: validations.map((validation) => validation.id) }
    });

    return validations;
  }

  private async reviewState(tx: Prisma.TransactionClient, workspaceId: string, projectId: string, selectedIds?: string[]) {
    const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId }, include: {
      topic: true, variants: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }, assets: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }, agentTasks: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }
    } });
    if (!project) throw new NotFoundException('Content project not found.');
    const snapshot = workReviewSnapshot(project, selectedIds);
    const variants = selectedIds ? project.variants.filter((variant) => selectedIds.includes(variant.id)) : project.variants.filter((variant) => snapshot.variants.some((item) => item.id === variant.id));
    const validations = variants.map((variant) => ({ variantId: variant.id, ...validateVariant({ ...variant, project }) }));
    const blockers = [...snapshot.blockers, ...validations.filter((item) => item.status === 'blocked').map((item) => ({ code: 'validation_blocked', id: item.variantId }))];
    return { project, variants, validations, snapshot: { ...snapshot, blockers, ready: blockers.length === 0, digest: stableRequestDigest({ snapshot: snapshot.digest, validations }) } };
  }
  async getWorkReview(userId: string, workspaceId: string, projectId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.prisma.$transaction(async (tx) => {
      const { snapshot } = await this.reviewState(tx, workspaceId, projectId);
      const prior = await tx.auditEvent.findFirst({ where: { workspaceId, action: 'publish_package.created', AND: [{ metadata: { path: ['projectId'], equals: projectId } }, { metadata: { path: ['reviewDigest'], equals: snapshot.digest } }] }, orderBy: { createdAt: 'desc' } });
      const prepared = prior?.entityId ? await tx.publishPackage.findFirst({ where: { id: prior.entityId, workspaceId, status: 'ready' } }) : null;
      const { eligibleAssets: _assets, ...view } = snapshot;
      void _assets;
      return { ...view, canReview: ['owner', 'admin', 'editor', 'operator'].includes(membership.role), preparedPackageId: prepared?.id ?? null };
    });
  }
  async getExternalDraft(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const record = await this.prisma.externalPublishDraft.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { draft: true, revision: true, updatedAt: true }
    });
    if (!record) return { record: null };
    const draft = externalPublishDraftSchema.parse(record.draft);
    const assets = await getDraftAssets(this.prisma, workspaceId, userId, draft.assetIds, draft.coverAssetId, 'preview');
    return { record: { ...record, draft, ...assets } };
  }

  async uploadExternalDraftAsset(userId: string, workspaceId: string, file?: { originalname: string; buffer: Buffer }) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return uploadExternalAsset(this.prisma, workspaceId, userId, file);
  }

  async getExternalAsset(userId: string, workspaceId: string, assetId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return openExternalAsset(this.prisma, workspaceId, userId, assetId);
  }

  async listExternalPackages(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.prisma.publishPackage.findMany({
      where: { workspaceId, projectId: null, status: { not: 'archived' } },
      include: { jobs: { include: { youtubeUpload: { select: { phase: true, visibility: true } }, facebookReel: { select: { phase: true } } }, orderBy: { createdAt: 'asc' } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30
    });
  }

  async confirmExternalDraft(userId: string, workspaceId: string, revision: number) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    return this.prisma.$transaction(async (tx) => {
      // Serializes confirmation against draft edits and other confirmations.
      await tx.$queryRaw`SELECT "revision" FROM "ExternalPublishDraft" WHERE "workspaceId" = ${workspaceId} AND "userId" = ${userId} FOR UPDATE`;
      const source = { workspaceId, externalAuthorId: userId, externalDraftRevision: revision };
      const previous = await tx.publishPackage.findUnique({
        where: { workspaceId_externalAuthorId_externalDraftRevision: source }, include: publishPackageInclude
      });
      if (previous) return previous;
      const record = await tx.externalPublishDraft.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
      if (!record || record.revision !== revision) throw new ConflictException('Save the current publishing draft before confirming.');
      const draft = externalPublishDraftSchema.parse(record.draft);
      const { media, cover } = await getDraftAssets(tx, workspaceId, userId, draft.assetIds, draft.coverAssetId, 'confirm');
      const kind = !media.length ? 'text' : media[0].contentType === 'video/mp4' ? 'video' : 'images';
      const hashtags = externalPublishHashtags(draft.hashtags);
      const selected = externalPublishPlatformSchema.options.filter((platform) => draft.targets[platform]);
      if (!selected.length) throw new BadRequestException('Select at least one publishing target.');
      const channels = await tx.channel.findMany({ where: {
        workspaceId, id: { in: selected.map((platform) => draft.targets[platform]!.channelId) },
        authStatus: { not: 'disabled' }
      } });
      const jobs: Prisma.PublishJobCreateWithoutPublishPackageInput[] = [];
      const items = selected.map((platform) => {
        const target = draft.targets[platform]!;
        const channel = channels.find((entry) => entry.id === target.channelId && entry.platform === platform);
        const delivery = externalPublishRequirements[platform].delivery;
        if (!channel || (delivery === 'api' && channel.authStatus === 'reconnect_required')) {
          throw new BadRequestException(`${platform}: select an available publishing account.`);
        }
        const title = draft.title.trim();
        const copy = (target.body ?? draft.body).trim();
        const issues = checkExternalPublishContent(platform, { kind, title, body: copy, hashtags });
        if (issues.length) throw new BadRequestException(`${platform}: invalid or missing ${issues.join(', ')}.`);
        const body = formatExternalPublishBody(copy, hashtags);
        const diagnostics = diagnoseExternalPublish(platform, {
          title, body,
          ...(kind === 'video' ? { video: { bytes: media[0].byteSize, metadata: externalPublishVideoSchema.safeParse(media[0].videoMetadata).data } } : {})
        });
        const blocked = diagnostics.filter(({ state }) => state === 'blocked');
        if (blocked.length) throw new BadRequestException(blocked.map(({ field, actual, max, unit }) =>
          `${platform}: ${field} is ${actual} ${unit}. Reduce it to ${max} or less.`).join(' '));
        if (platform === 'youtube' && !target.madeForKids) throw new BadRequestException('YouTube: specify whether the video is made for kids.');
        jobs.push({
          workspace: { connect: { id: workspaceId } }, channel: { connect: { id: channel.id } },
          platform, targetAccount: channel.accountHandle || channel.accountName,
          nativeUrl: delivery === 'browser' ? nativeHandoffUrl(platform, null) : null,
          provider: delivery === 'browser' ? 'external_browser_handoff' : 'external_api_pending',
          status: 'scheduled', scheduledFor: new Date()
        });
        return {
          platform, channelId: channel.id, account: channel.accountHandle || channel.accountName,
          title, body,
          media, ...(cover ? { cover } : {}),
          options: platform === 'youtube' ? { visibility: target.visibility, madeForKids: target.madeForKids === 'yes' } : {},
          delivery, schemaVersion: 1
        };
      });
      const pkg = await tx.publishPackage.create({
        data: {
          ...source, title: draft.title.trim() || media[0]?.filename || draft.body.trim().slice(0, 80) || selected.join(', '),
          status: 'ready', packageItems: items, checklist: [], jobs: { create: jobs }
        },
        include: publishPackageInclude
      });
      await tx.externalPublishAsset.updateMany({
        where: { workspaceId, userId, id: { in: [...draft.assetIds, ...(draft.coverAssetId ? [draft.coverAssetId] : [])] } },
        data: { shared: true }
      });
      await tx.auditEvent.createMany({ data: [
        { workspaceId, actorUserId: userId, action: 'external_publish.confirmed', entityType: 'PublishPackage', entityId: pkg.id, metadata: { revision, platforms: selected } },
        ...pkg.jobs.map((job) => ({ workspaceId, actorUserId: userId, action: 'publish_job.scheduled', entityType: 'PublishJob', entityId: job.id, metadata: { publishPackageId: pkg.id, platform: job.platform, provider: job.provider } }))
      ] });
      return pkg;
    });
  }

  async saveExternalDraft(userId: string, workspaceId: string, input: SaveExternalPublishDraft) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    await getDraftAssets(this.prisma, workspaceId, userId, input.draft.assetIds, input.draft.coverAssetId);
    const targets = Object.entries(input.draft.targets).filter(([, target]) => target.channelId);
    const channelIds = [...new Set(targets.map(([, target]) => target.channelId))];
    if (channelIds.length) {
      const channels = await this.prisma.channel.findMany({
        where: { workspaceId, id: { in: channelIds } },
        select: { id: true, platform: true }
      });
      if (targets.some(([platform, target]) => !channels.some((channel) => channel.id === target.channelId && channel.platform === platform))) {
        throw new BadRequestException('A publishing account does not belong to this workspace and platform.');
      }
    }

    const identity = { workspaceId, userId };
    const result = input.revision === 0
      ? await this.prisma.externalPublishDraft.createMany({
          data: { ...identity, draft: input.draft }, skipDuplicates: true
        })
      : await this.prisma.externalPublishDraft.updateMany({
          where: { ...identity, revision: input.revision },
          data: { draft: input.draft, revision: { increment: 1 } }
        });
    if (!result.count) throw new ConflictException('The publishing draft changed. Reload it before saving.');
    return { revision: input.revision + 1 };
  }

  async createPublishPackage(userId: string, input: CreatePublishPackageInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const requestDigest = stableRequestDigest(input);
    const result = await this.prisma.$transaction(async (tx) => {
      const lock = await tx.contentProject.updateMany({ where: { id: input.projectId, workspaceId: input.workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Active content project not found.');
      if (input.requestKey) {
        const previous = await tx.auditEvent.findFirst({ where: { workspaceId: input.workspaceId, action: 'publish_package.created', AND: [{ metadata: { path: ['projectId'], equals: input.projectId } }, { metadata: { path: ['requestKey'], equals: input.requestKey } }] } });
        if (previous) {
          if ((previous.metadata as Record<string, unknown>)?.requestDigest !== requestDigest) throw new ConflictException('Package request key reused with changed input.');
          return { pkg: await tx.publishPackage.findUniqueOrThrow({ where: { id: previous.entityId! }, include: publishPackageInclude }), replayed: true };
        }
      }
      const { project, variants, validations, snapshot } = await this.reviewState(tx, input.workspaceId, input.projectId, input.variantIds);
      assertAllFound(input.variantIds, variants.map((variant) => variant.id), 'Content variant');
      const managedPins = project.headRevisionId
        ? await requireManagedReleasePins(tx, input.workspaceId, project, variants, snapshot.final?.id ?? null)
        : null;
      if (managedPins && !snapshot.ready) throw new ConflictException('Managed release requires the current approved final and each platform copy selected for this package.');
      if (input.reviewDigest && (snapshot.digest !== input.reviewDigest || !snapshot.ready)) throw new ConflictException('Review changed or is incomplete. Reload the current production and copy before preparing a package.');
      const packageItems = variants.map((variant) => ({ ...createPackageItem(variant, validations.find((item) => item.variantId === variant.id), snapshot.eligibleAssets), variantVersionId: variant.currentVersionId, productionTaskId: snapshot.task?.id ?? null }));
      const missingMediaCount = packageItems.filter((item) => item.mediaStatus === 'missing' && isMediaRequiredPlatform(item.platform)).length;
      const blockedCount = validations.filter((item) => item.status === 'blocked').length;
      const pkg = await tx.publishPackage.create({ data: { workspaceId: input.workspaceId, projectId: project.id, title: managedPins ? project.title : `${project.title} publish package`,
        status: !snapshot.ready || missingMediaCount > 0 ? 'draft' : 'ready', summary: `${packageItems.length} platform variant(s) prepared for manual publishing.`,
        packageItems: packageItems as unknown as Prisma.InputJsonValue, checklist: createPackageChecklist(variants, blockedCount, packageItems) as Prisma.InputJsonValue }, include: publishPackageInclude });
      // A finalized (approved) work stays finalized: creating a package is a publishing action, not a creative regression.
      if (project.status !== 'approved') await tx.contentProject.update({ where: { id: project.id }, data: { status: 'reviewing' } });
      await tx.auditEvent.create({ data: { workspaceId: input.workspaceId, actorUserId: userId, action: 'publish_package.created', entityType: 'PublishPackage', entityId: pkg.id,
        metadata: { projectId: project.id, variantCount: packageItems.length, missingMediaCount, reviewDigest: snapshot.digest, requestKey: input.requestKey ?? null, requestDigest, productionTaskId: snapshot.task?.id ?? null, contentRevisionId: managedPins?.contentRevisionId ?? null, resolvedFileVersionIdsByVariant: managedPins?.resolvedFileVersionIdsByVariant ?? null, variantVersions: variants.map((variant) => ({ id: variant.id, versionId: variant.currentVersionId })) } } });
      return { pkg, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
    if (!result.replayed) await this.createNotification({ workspaceId: input.workspaceId, userId, type: 'publish_package.created', title: 'Publish package created', body: `${result.pkg.title} is ${result.pkg.status}.`, entityType: 'PublishPackage', entityId: result.pkg.id });
    return result.pkg;
  }

  async listPublishPackages(userId: string, workspaceId: string, includeArchived = false) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.publishPackage.findMany({
      where: {
        workspaceId,
        projectId: { not: null },
        ...(includeArchived ? {} : { status: { not: 'archived' } })
      },
      include: publishPackageInclude,
      orderBy: { createdAt: 'desc' },
      take: 30
    });
  }

  async archivePublishPackage(userId: string, workspaceId: string, packageId: string, input: { reason?: string }) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const publishPackage = await this.prisma.publishPackage.findFirst({
      where: { id: packageId, workspaceId },
      include: publishPackageInclude
    });
    if (!publishPackage) {
      throw new NotFoundException('Publish package not found.');
    }
    if (publishPackage.status === 'archived') {
      throw new BadRequestException('Publish package is already archived.');
    }
    const activeJob = publishPackage.jobs.find((job) => job.status === 'scheduled' || job.status === 'publishing');
    if (activeJob) {
      throw new BadRequestException('Cancel active publish jobs before archiving this package.');
    }

    const archived = await this.prisma.publishPackage.update({
      where: { id: packageId },
      data: {
        status: 'archived',
        archivedAt: new Date(),
        archiveReason: input.reason?.trim() || null,
        archivePreviousStatus: publishPackage.status
      },
      include: publishPackageInclude
    });
    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publish_package.archived',
        entityType: 'PublishPackage',
        entityId: packageId,
        metadata: { reason: input.reason?.trim() || null, previousStatus: publishPackage.status }
      }
    });
    await this.createNotification({
      workspaceId,
      userId,
      type: 'publish_package.archived',
      title: '发布包已归档',
      body: `${publishPackage.title} 已移入归档。`,
      entityType: 'PublishPackage',
      entityId: packageId
    });
    return archived;
  }

  async restorePublishPackage(userId: string, workspaceId: string, packageId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const publishPackage = await this.prisma.publishPackage.findFirst({
      where: { id: packageId, workspaceId },
      include: publishPackageInclude
    });
    if (!publishPackage) {
      throw new NotFoundException('Publish package not found.');
    }
    if (publishPackage.status !== 'archived') {
      throw new BadRequestException('Only archived publish packages can be restored.');
    }
    const restoredStatus = publishPackage.archivePreviousStatus === 'ready' ? 'ready' : 'draft';
    const restored = await this.prisma.publishPackage.update({
      where: { id: packageId },
      data: { status: restoredStatus, archivedAt: null, archiveReason: null, archivePreviousStatus: null },
      include: publishPackageInclude
    });
    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publish_package.restored',
        entityType: 'PublishPackage',
        entityId: packageId,
        metadata: { restoredStatus }
      }
    });
    await this.createNotification({
      workspaceId,
      userId,
      type: 'publish_package.restored',
      title: '发布包已恢复',
      body: `${publishPackage.title} 已恢复到发布包列表。`,
      entityType: 'PublishPackage',
      entityId: packageId
    });
    return restored;
  }

  async getPublishPackage(userId: string, workspaceId: string, packageId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const publishPackage = await this.prisma.publishPackage.findFirst({
      where: { id: packageId, workspaceId },
      include: publishPackageInclude
    });

    if (!publishPackage) {
      throw new NotFoundException('Publish package not found.');
    }

    return publishPackage;
  }

  async createOfflineHandoff(userId: string, workspaceId: string, packageId: string, requestKey: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    let createdExportId: string | null = null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serialize request keys across packages within the workspace.
        await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
        const scope = await tx.publishPackage.findFirst({ where: { id: packageId, workspaceId }, select: { projectId: true } });
        if (!scope?.projectId) throw new NotFoundException('Project publish package not found.');
        const projectId = scope.projectId;
        await tx.contentProject.update({ where: { id: projectId }, data: { updatedAt: new Date() } });
        const pkg = await tx.publishPackage.update({ where: { id: packageId }, data: { updatedAt: new Date() }, include: { jobs: true } });
        const previous = await tx.auditEvent.findFirst({ where: { workspaceId, action: 'offline_handoff.exported', metadata: { path: ['requestKey'], equals: requestKey } } });
        if (previous) {
          const record = offlineExportRecord.parse(previous.metadata);
          if (record.packageId !== packageId) throw new ConflictException('Export request key belongs to another package.');
          return record;
        }
        const parsed = handoffItemsSchema.safeParse(pkg.packageItems);
        const { project, snapshot } = await this.reviewState(tx, workspaceId, projectId, parsed.success ? parsed.data.map((item) => item.variantId) : undefined);
        if (pkg.status !== 'ready' || !parsed.success || !packageSnapshotMatches(parsed.data, snapshot)) throw new ConflictException('Export requires the current reviewed package.');
        const final = project.assets.find((asset) => asset.id === snapshot.final?.id);
        if (!final?.agentTaskId) throw new ConflictException('Current downloadable final is required.');
        const assets = project.assets.filter((asset) => asset.agentTaskId === final.agentTaskId && (asset.id === final.id || ['script', 'sources', 'qa_report'].includes(asset.role)));
        for (const role of ['script', 'sources', 'qa_report']) if (!assets.some((asset) => asset.role === role)) throw new ConflictException(`Missing production evidence: ${role}.`);
        const sources = [];
        for (const asset of assets) {
          const production = productionArtifactSchema.safeParse(readOfflineObject(asset.metadata)?.production);
          const artifact = asset.agentArtifactId ? await tx.agentArtifact.findFirst({ where: { id: asset.agentArtifactId, workspaceId, taskId: asset.agentTaskId! } }) : null;
          if (!production.success || !artifact || asset.storageMode !== 'managed_artifact' || artifact.storageUrl !== `maxsocial-artifact://${artifact.id}`) throw new ConflictException('Managed production evidence is unavailable.');
          const path = asset.role === 'final_video' ? `media/${asset.id}/final.mp4` : `evidence/${asset.id}/${asset.role}.${asset.role === 'script' ? 'md' : 'json'}`;
          sources.push({ path, artifactId: artifact.id, byteSize: asset.byteSize, sha256: production.data.sha256 });
        }
        const text: Record<string, string> = {};
        for (const item of parsed.data) {
          text[`platforms/${item.platform}/title.txt`] = item.title;
          text[`platforms/${item.platform}/body.txt`] = item.body;
          text[`platforms/${item.platform}/handoff.json`] = JSON.stringify({ platform: item.platform, variantId: item.variantId, versionId: item.variantVersionId, productionTaskId: item.productionTaskId, manualChecklist: item.manualChecklist, jobs: pkg.jobs.filter((job) => job.platform === item.platform).map((job) => ({ id: job.id, provider: job.provider, channelId: job.channelId, targetAccount: job.targetAccount, status: job.status, failureReason: job.failureReason, manualNote: job.manualNote, releaseUrl: job.releaseUrl, externalId: job.externalId, rootJobId: job.rootJobId, retryOfJobId: job.retryOfJobId })) }, null, 2) + '\n';
        }
        const entityIds = [pkg.id, project.id, ...project.variants.map((variant) => variant.id), ...assets.map((asset) => asset.id)];
        const audits = await tx.auditEvent.findMany({ where: { workspaceId, entityId: { in: entityIds }, OR: [{ action: { contains: 'review' } }, { action: { startsWith: 'publish_package.' } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, action: true, entityId: true, actorUserId: true, createdAt: true, metadata: true } });
        const approvalHistory = audits.map(({ metadata, ...event }) => { const detail = readOfflineObject(metadata); return { ...event, status: detail?.status, versionId: detail?.versionId, previousStatus: detail?.previousStatus, note: detail?.reviewNote ?? detail?.note }; });
        const exportId = randomUUID(); createdExportId = exportId;
        const archive = await buildOfflineBundle(workspaceId, exportId, {
          workspaceId, projectId: project.id, packageId: pkg.id, title: pkg.title, exportedAt: new Date().toISOString(), reviewDigest: snapshot.digest,
          businessReleaseComplete: isWorkReleaseComplete(pkg.jobs, snapshot.requiredPlatforms), publicationAuthorization: false,
          requiredPlatforms: snapshot.requiredPlatforms, currentProductionTaskId: final.agentTaskId,
          assets: assets.map((asset) => ({ id: asset.id, artifactId: asset.agentArtifactId, taskId: asset.agentTaskId, role: asset.role, reviewStatus: asset.reviewStatus, reviewedById: asset.reviewedById, reviewedAt: asset.reviewedAt, reviewNote: asset.reviewNote, recipeId: asset.recipeId, recipeVersion: asset.recipeVersion, lineage: readOfflineObject(asset.metadata)?.lineage ?? null })),
          variants: snapshot.variants,
          tasks: project.agentTasks.map((task) => ({ id: task.id, supersedesTaskId: readOfflineObject(task.input)?.supersedesTaskId ?? null, kind: task.kind, status: task.status, rootTaskId: task.rootTaskId, retryOfTaskId: task.retryOfTaskId, retryMode: task.retryMode, attempt: task.attempt, failureCode: task.failureCode, createdAt: task.createdAt, completedAt: task.completedAt })), approvalHistory
        }, sources, text);
        const record = { ...archive, requestKey, packageId: pkg.id, projectId: project.id };
        await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'offline_handoff.exported', entityType: 'OfflineHandoffExport', entityId: exportId, metadata: record } });
        return record;
      }, { timeout: 120000 });
    } catch (error) {
      if (createdExportId) await rm(offlineExportDirectory(workspaceId, createdExportId), { recursive: true, force: true });
      if (error instanceof Error && (error.message.includes('artifact') || error.message.includes('ENOENT'))) throw new ConflictException('Export blocked: managed evidence is missing or corrupt.');
      throw error;
    }
  }

  async readOfflineHandoff(userId: string, workspaceId: string, exportId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const audit = await this.prisma.auditEvent.findFirst({ where: { workspaceId, action: 'offline_handoff.exported', entityId: exportId } });
    if (!audit) throw new NotFoundException('Offline export not found.');
    const record = offlineExportRecord.parse(audit.metadata), path = join(offlineExportDirectory(workspaceId, exportId), 'handoff.tar');
    const digest = await fileDigest(path).catch(() => null);
    if (!digest || digest.sha256 !== record.sha256 || digest.byteSize !== record.byteSize) throw new ConflictException('Offline export bytes are unavailable or corrupt. Re-export with a new request key.');
    return { record, stream: createReadStream(path) };
  }

  async getManualHandoff(userId: string, workspaceId: string, packageId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    const pkg = await this.prisma.publishPackage.findFirst({ where: { id: packageId, workspaceId }, include: {
      project: { include: { topic: true } }, jobs: { include: { channel: true }, orderBy: { createdAt: 'asc' } }
    } });
    if (!pkg?.project || !pkg.projectId) throw new NotFoundException('Project publish package not found.');
    const projectId = pkg.projectId;
    const channels = await this.prisma.channel.findMany({ where: { workspaceId, authStatus: { not: 'disabled' } },
      select: { id: true, platform: true, accountName: true, accountHandle: true, settings: true } });
    const parsed = handoffItemsSchema.safeParse(pkg.packageItems);
    const current = await this.prisma.$transaction((tx) => this.reviewState(tx, workspaceId, projectId, parsed.success ? parsed.data.map((item) => item.variantId) : undefined));
    const snapshotCurrent = parsed.success && packageSnapshotMatches(parsed.data, current.snapshot);
    const platforms = pkg.project.headRevisionId && parsed.success
      ? [...new Set(parsed.data.map((item) => item.platform))]
      : requiredPublishPlatforms(pkg.packageItems, pkg.project.topic.targetPlatforms);
    const exports = await this.prisma.auditEvent.findMany({ where: { workspaceId, action: 'offline_handoff.exported', metadata: { path: ['packageId'], equals: packageId } }, orderBy: { createdAt: 'desc' }, take: 20 });
    return { offlineExports: exports.map((event) => ({ ...offlineExportRecord.parse(event.metadata), createdAt: event.createdAt })), snapshotCurrent, packageId: pkg.id, projectId: pkg.projectId, packageStatus: pkg.status,
      canManage: ['owner', 'admin', 'editor', 'operator'].includes(membership.role) && pkg.project.status !== 'archived',
      complete: isWorkReleaseComplete(pkg.jobs, platforms),
      targets: platforms.map((platform) => ({ platform,
        item: parsed.success ? parsed.data.find((item) => item.platform === platform) ?? null : null,
        job: pkg.jobs.find((job) => job.provider === 'manual_handoff' && job.platform === platform) ?? null,
        channels: channels.filter((channel) => channel.platform === platform).map((channel) => ({ id: channel.id, accountName: channel.accountName, accountHandle: channel.accountHandle, nativeUrl: nativeHandoffUrl(platform, channel.settings) }))
      })) };
  }

  async prepareManualHandoff(userId: string, workspaceId: string, packageId: string, input: PrepareManualHandoffInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    await this.prisma.$transaction(async (tx) => {
      const scope = await tx.publishPackage.findFirst({ where: { id: packageId, workspaceId }, select: { projectId: true } });
      if (!scope?.projectId) throw new NotFoundException('Project publish package not found.');
      await tx.contentProject.update({ where: { id: scope.projectId }, data: { updatedAt: new Date() } });
      const locked = await tx.publishPackage.updateMany({ where: { id: packageId, workspaceId, status: 'ready' }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new BadRequestException('A ready publish package is required.');
      const pkg = await tx.publishPackage.findUniqueOrThrow({ where: { id: packageId }, include: { project: { include: { topic: true } }, jobs: true } });
      if (!pkg.project || !pkg.projectId) throw new NotFoundException('Project publish package not found.');
      if (pkg.project.status === 'archived') throw new BadRequestException('Restore the work before preparing handoff.');
      const items = handoffItemsSchema.safeParse(pkg.packageItems);
      if (!items.success) throw new BadRequestException('Invalid package snapshot.');
      const current = await this.reviewState(tx, workspaceId, pkg.projectId, items.success ? items.data.map((item) => item.variantId) : undefined);
      if (!current.snapshot.ready) throw new ConflictException('Current work is not fully reviewed. Prepare a new package after review.');
      const platforms = pkg.project.headRevisionId && items.success
        ? [...new Set(items.data.map((item) => item.platform))]
        : requiredPublishPlatforms(pkg.packageItems, pkg.project.topic.targetPlatforms);
      if (
        new Set(input.targets.map((target) => target.platform)).size !== input.targets.length ||
        input.targets.some((target) => !platforms.includes(target.platform))
      ) {
        throw new BadRequestException('Choose one valid account for each channel being prepared.');
      }
      for (const target of input.targets) {
        const item = items.data.find((entry) => entry.platform === target.platform);
        if (!item || item.reviewStatus !== 'approved') throw new BadRequestException('Every target needs approved platform copy in this package.');
        const variant = await tx.contentVariant.findFirst({ where: { id: item.variantId, workspaceId, projectId: pkg.projectId, status: 'approved' } });
        if (!variant || !current.snapshot.variants.some((entry) => entry.id === item.variantId) || !packageCopyMatches(item, variant)) throw new BadRequestException('Platform copy version no longer matches this package. Prepare a new reviewed package.');
        if (['youtube', 'tiktok', 'douyin', 'bilibili'].includes(target.platform) && !item.media.length) throw new BadRequestException('Video target requires approved final media.');
        for (const media of item.media) {
          const asset = await tx.asset.findFirst({ where: { id: media.assetId, workspaceId, projectId: pkg.projectId, role: 'final_video', reviewStatus: 'approved', storageMode: { in: ['managed_artifact', 'creator_upload'] } } });
          if (!asset || (current.snapshot.task && asset.agentTaskId !== current.snapshot.task.id) || (['youtube', 'tiktok', 'douyin', 'bilibili'].includes(target.platform) && asset.id !== current.snapshot.final?.id)) throw new BadRequestException('Package media is not the current approved downloadable final.');
        }
        const channel = await tx.channel.findFirst({ where: { id: target.channelId, workspaceId, authStatus: { not: 'disabled' } } });
        if (!channel || channel.platform !== target.platform) throw new BadRequestException('Target account must belong to this workspace and platform.');
        const existing = pkg.jobs.find((job) => job.provider === 'manual_handoff' && job.platform === target.platform);
        if (existing) {
          if (existing.channelId !== channel.id) throw new ConflictException('Existing handoff account is immutable. Create a new package for another destination.');
          continue;
        }
        const nativeUrl = nativeHandoffUrl(target.platform, channel.settings);
        if (!nativeUrl) throw new BadRequestException('Configure an HTTPS native destination for this account.');
        const job = await tx.publishJob.create({ data: { workspaceId, publishPackageId: pkg.id, channelId: channel.id,
          platform: target.platform, targetAccount: `${channel.accountName}${channel.accountHandle ? ` (${channel.accountHandle})` : ''}`,
          nativeUrl, provider: 'manual_handoff', status: 'scheduled', scheduledFor: new Date(),
          manualChecklist: item.manualChecklist, manualNote: 'Manual handoff only. No adapter invocation.' } });
        await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'publish_handoff.prepared', entityType: 'PublishJob', entityId: job.id,
          metadata: { projectId: pkg.projectId, packageId, platform: target.platform, channelId: channel.id, externalDelivery: false } } });
      }
      await tx.contentProject.update({ where: { id: pkg.projectId }, data: { currentStage: 'release' } });
    });
    return this.getManualHandoff(userId, workspaceId, packageId);
  }

  async recordManualHandoff(userId: string, workspaceId: string, jobId: string, input: RecordManualHandoffInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    let changed = true;
    const job = await this.prisma.$transaction(async (tx) => {
      const scope = await tx.publishJob.findFirst({
        where: { id: jobId, workspaceId, provider: { in: ['manual_handoff', 'external_browser_handoff'] } },
        select: { provider: true, publishPackage: { select: { projectId: true } } }
      });
      if (!scope) throw new NotFoundException('Manual handoff job not found.');
      const projectId = scope.publishPackage.projectId;
      if (scope.provider === 'manual_handoff' && !projectId) throw new NotFoundException('Project handoff job not found.');
      if (projectId) await tx.contentProject.update({ where: { id: projectId }, data: { updatedAt: new Date() } });
      const locked = await tx.publishJob.updateMany({ where: { id: jobId, workspaceId, provider: scope.provider }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new NotFoundException('Manual handoff job not found.');
      const existing = await tx.publishJob.findUniqueOrThrow({ where: { id: jobId }, include: { publishPackage: { include: { project: true } } } });
      if (input.action === 'cancel' && existing.status === 'cancelled') { changed = false; return tx.publishJob.findUniqueOrThrow({ where: { id: jobId }, include: publishJobInclude }); }
      if (input.action !== 'cancel' && (existing.publishPackage.status !== 'ready' || existing.publishPackage.project?.status === 'archived')) throw new BadRequestException('Work and package must be active and ready.');
      if (scope.provider === 'external_browser_handoff' && input.action === 'start') {
        const channel = existing.channelId ? await tx.channel.findFirst({ where: {
          id: existing.channelId, workspaceId, authStatus: { not: 'disabled' }
        } }) : null;
        if (!channel || channel.platform !== existing.platform) throw new ConflictException('The publishing account is unavailable.');
      }
      if (scope.provider === 'external_browser_handoff' && input.action === 'published'
        && !isBrowserHandoffEvidence(existing.platform, input.releaseUrl)) {
        throw new BadRequestException('Enter an HTTPS work link from the selected platform.');
      }
      if (input.action === 'start' && projectId) {
        const items = handoffItemsSchema.safeParse(existing.publishPackage.packageItems);
        const { snapshot } = await this.reviewState(tx, workspaceId, projectId, items.success ? items.data.map((item) => item.variantId) : undefined);
        if (!items.success || !packageSnapshotMatches(items.data, snapshot)) throw new ConflictException('Package snapshot is no longer current. Prepare a new reviewed package before handoff.');
      }
      const status = manualHandoffNextStatus(existing.status, input.action);
      if (!status) throw new ConflictException('Invalid manual handoff transition. Cancellation requires a waiting or failed job; published evidence cannot be cancelled.');
      const updated = await tx.publishJob.update({ where: { id: existing.id }, data: {
        status, manualNote: input.note, failureReason: input.action === 'failed' ? input.failureReason : null,
        releaseUrl: input.action === 'published' ? input.releaseUrl : existing.releaseUrl,
        externalId: input.action === 'published' ? input.externalId ?? existing.externalId : existing.externalId,
        publishedAt: input.action === 'published' ? existing.publishedAt ?? new Date() : existing.publishedAt
      }, include: publishJobInclude });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'publish_handoff.recorded', entityType: 'PublishJob', entityId: existing.id,
        metadata: { packageId: existing.publishPackageId, platform: existing.platform, previousStatus: existing.status, status,
          note: input.note, failureReason: updated.failureReason, releaseUrl: updated.releaseUrl, externalId: updated.externalId, evidenceSource: 'operator_reported', externalDelivery: false } } });
      return updated;
    });
    if (changed) await this.createNotification({ workspaceId, userId, type: `publish_handoff.${job.status}`, title: 'Manual handoff updated',
      body: `${job.platform}: ${job.status} (operator-reported; no external delivery).`, entityType: 'PublishJob', entityId: job.id });
    return job;
  }

  async createPublishJob(userId: string, input: CreatePublishJobInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    const publishPackage = await this.prisma.publishPackage.findFirst({
      where: {
        id: input.publishPackageId,
        workspaceId: input.workspaceId
      }
    });

    if (!publishPackage) {
      throw new NotFoundException('Publish package not found.');
    }

    if (!publishPackage.projectId) throw new BadRequestException('External publishing tasks are created by confirming the draft.');
    if (isConversationReleasePackage(publishPackage.checklist)) throw new BadRequestException('This package is held for review. Prepare a reviewed release before creating delivery jobs.');

    if (input.channelId) {
      const channel = await this.prisma.channel.findFirst({
        where: { id: input.channelId, workspaceId: input.workspaceId }
      });
      if (!channel) {
        throw new NotFoundException('Channel not found.');
      }
    }

    const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : new Date();
    const shouldFail = publishPackage.status !== 'ready';
    const job = await this.prisma.publishJob.create({
      data: {
        workspaceId: input.workspaceId,
        publishPackageId: publishPackage.id,
        channelId: input.channelId,
        provider: input.runImmediately ? 'controlled_mock_provider' : 'manual_package',
        scheduledFor,
        status: input.runImmediately ? (shouldFail ? 'failed' : 'published') : 'scheduled',
        failureReason:
          input.runImmediately && shouldFail
            ? 'Publish package is not ready because validation has blocking issues.'
            : null,
        manualChecklist: input.runImmediately
          ? undefined
          : (createManualJobChecklist(publishPackage.packageItems) as unknown as Prisma.InputJsonValue),
        manualNote: input.runImmediately
          ? null
          : 'Prepare platform copy, media, account access, and post-release URL before publishing.',
        publishedAt: input.runImmediately && !shouldFail ? new Date() : null
      },
      include: publishJobInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: input.runImmediately ? 'publish_job.mock_published' : 'publish_job.scheduled',
        entityType: 'PublishJob',
        entityId: job.id,
        metadata: { publishPackageId: publishPackage.id, status: job.status }
      }
    });

    await this.createNotification({
      workspaceId: input.workspaceId,
      userId,
      type: input.runImmediately ? `publish_job.${job.status}` : 'publish_job.scheduled',
      title: input.runImmediately ? 'Publish job completed' : 'Publish job scheduled',
      body: input.runImmediately
        ? `Controlled mock provider finished with status ${job.status}.`
        : `Manual package job is scheduled for ${scheduledFor.toISOString()}.`,
      entityType: 'PublishJob',
      entityId: job.id,
      metadata: { publishPackageId: publishPackage.id, status: job.status }
    });

    return job;
  }

  async listPublishJobs(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.publishJob.findMany({
      where: { workspaceId },
      include: publishJobInclude,
      orderBy: { scheduledFor: 'desc' },
      take: 30
    });
  }

  async listPublishMetricSnapshots(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.publishMetricSnapshot.findMany({
      where: { workspaceId },
      include: {
        publishJob: {
          include: publishJobInclude
        }
      },
      orderBy: { snapshotAt: 'desc' },
      // Analytics needs every checkpoint observation, not just the newest few.
      take: 2000
    });
  }

  async getPublishMetricsSummary(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    // One latest cumulative observation per job; a global row cap would silently drop older jobs.
    const snapshots = await this.prisma.publishMetricSnapshot.findMany({
      where: { workspaceId, snapshotAt: { lte: new Date() } },
      include: {
        publishJob: {
          include: publishJobInclude
        }
      },
      orderBy: [{ publishJobId: 'asc' }, { snapshotAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      distinct: ['publishJobId'],
      take: 1000
    });

    const latestByJob = new Map<string, (typeof snapshots)[number]>();
    for (const snapshot of snapshots) {
      if (!latestByJob.has(snapshot.publishJobId)) {
        latestByJob.set(snapshot.publishJobId, snapshot);
      }
    }

    const latestSnapshots = [...latestByJob.values()];
    const totals = latestSnapshots.reduce(
      (accumulator, snapshot) => ({
        impressions: accumulator.impressions + snapshot.impressions,
        engagements: accumulator.engagements + snapshot.engagements,
        clicks: accumulator.clicks + snapshot.clicks,
        shares: accumulator.shares + snapshot.shares,
        comments: accumulator.comments + snapshot.comments,
        saves: accumulator.saves + snapshot.saves
      }),
      { impressions: 0, engagements: 0, clicks: 0, shares: 0, comments: 0, saves: 0 }
    );
    const engagementRate =
      totals.impressions > 0 ? Number((totals.engagements / totals.impressions).toFixed(4)) : 0;

    return {
      provider: 'manual_publish_metrics',
      source: 'latest_snapshot_per_publish_job',
      snapshotCount: snapshots.length,
      trackedJobCount: latestSnapshots.length,
      totals,
      engagementRate,
      variantComparisons: createVariantMetricComparisons(latestSnapshots).slice(0, 12),
      topJobs: latestSnapshots
        .sort((left, right) => right.engagements - left.engagements)
        .slice(0, 5)
    };
  }

  async createPublishMetricSnapshot(
    userId: string,
    workspaceId: string,
    jobId: string,
    input: CreatePublishMetricSnapshotInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    if (input.workspaceId !== workspaceId || input.publishJobId !== jobId) {
      throw new BadRequestException('Metric snapshot workspace and publish job must match the route.');
    }

    const job = await this.prisma.publishJob.findFirst({
      where: { id: jobId, workspaceId },
      include: publishJobInclude
    });

    if (!job) {
      throw new NotFoundException('Publish job not found.');
    }

    if (!['published', 'failed'].includes(job.status)) {
      throw new BadRequestException('Only terminal publish jobs can receive metric snapshots.');
    }

    if (!job.releaseUrl && !job.externalId) {
      throw new BadRequestException('Release URL or external ID is required before recording metrics.');
    }

    // Observations are cumulative and compared by age since publication, so their time must be plausible.
    const observedAt = input.snapshotAt ? new Date(input.snapshotAt) : new Date();
    if (observedAt.getTime() > Date.now() + 5 * 60 * 1000) {
      throw new BadRequestException('Metric observation time cannot be in the future.');
    }
    if (job.publishedAt && observedAt.getTime() < job.publishedAt.getTime()) {
      throw new BadRequestException('Metric observation time cannot be earlier than the publication time.');
    }

    const snapshot = await this.prisma.publishMetricSnapshot.create({
      data: {
        workspaceId,
        publishJobId: job.id,
        impressions: input.impressions,
        engagements: input.engagements,
        clicks: input.clicks,
        shares: input.shares,
        comments: input.comments,
        saves: input.saves,
        source: input.source,
        note: input.note?.trim() || null,
        snapshotAt: observedAt
      },
      include: {
        publishJob: {
          include: publishJobInclude
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publish_metrics.snapshot_created',
        entityType: 'PublishMetricSnapshot',
        entityId: snapshot.id,
        metadata: {
          publishJobId: job.id,
          source: snapshot.source,
          impressions: snapshot.impressions,
          engagements: snapshot.engagements,
          clicks: snapshot.clicks
        }
      }
    });

    await this.createNotification({
      workspaceId,
      userId,
      type: 'publish_metrics.snapshot_created',
      title: 'Publish metrics recorded',
      body: `${job.publishPackage.title} now has a manual performance snapshot.`,
      entityType: 'PublishMetricSnapshot',
      entityId: snapshot.id,
      metadata: { publishJobId: job.id, impressions: snapshot.impressions, engagements: snapshot.engagements }
    });

    return snapshot;
  }

  async getPublishingCalendar(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const windowStart = new Date();
    windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(windowStart);
    windowEnd.setDate(windowEnd.getDate() + 30);

    const jobs = await this.prisma.publishJob.findMany({
      where: {
        workspaceId,
        provider: { not: conversationReleaseHold },
        scheduledFor: {
          gte: windowStart,
          lt: windowEnd
        }
      },
      include: publishJobInclude,
      orderBy: { scheduledFor: 'asc' }
    });

    const days = new Map<string, { date: string; scheduled: number; published: number; failed: number; cancelled: number; jobs: typeof jobs }>();
    for (const job of jobs) {
      const date = job.scheduledFor.toISOString().slice(0, 10);
      const day =
        days.get(date) ??
        {
          date,
          scheduled: 0,
          published: 0,
          failed: 0,
          cancelled: 0,
          jobs: []
        };

      if (job.status === 'scheduled') {
        day.scheduled += 1;
      } else if (job.status === 'published') {
        day.published += 1;
      } else if (job.status === 'failed') {
        day.failed += 1;
      } else if (job.status === 'cancelled') {
        day.cancelled += 1;
      }

      day.jobs.push(job);
      days.set(date, day);
    }

    return {
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      days: [...days.values()]
    };
  }

  async getPublishingChannelHealth(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const [channels, recentJobs] = await Promise.all([
      this.prisma.channel.findMany({
        where: { workspaceId },
        include: {
          credential: true,
          virtualTeam: { include: { roles: true } }
        },
        orderBy: { createdAt: 'asc' }
      }),
      this.prisma.publishJob.findMany({
        where: {
          workspaceId,
          channelId: { not: null }
        },
        orderBy: { createdAt: 'desc' },
        take: 80
      })
    ]);

    const jobsByChannelId = new Map<string, typeof recentJobs>();
    for (const job of recentJobs) {
      if (!job.channelId) {
        continue;
      }

      jobsByChannelId.set(job.channelId, [...(jobsByChannelId.get(job.channelId) ?? []), job]);
    }

    const channelsHealth = channels.map((channel) =>
      createChannelHealth(channel, jobsByChannelId.get(channel.id) ?? [])
    );
    const totals = channelsHealth.reduce(
      (summary, channel) => {
        summary[channel.status] += 1;
        if (channel.blocking) {
          summary.blocking += 1;
        }
        return summary;
      },
      {
        ready: 0,
        manual_ready: 0,
        needs_reconnect: 0,
        disabled: 0,
        attention: 0,
        blocking: 0
      }
    );

    return {
      totals,
      channels: channelsHealth
    };
  }

  async listPublishingAdapterChecks(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.publishingAdapterCheck.findMany({
      where: { workspaceId },
      include: { channel: true },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }

  async runPublishingAdapterChecks(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const channels = await this.prisma.channel.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'asc' }
    });
    const channelPlatformIds = new Set(channels.map((channel) => channel.platform));
    const checks = channels.map((channel) => createPublishingAdapterCheckInput(workspaceId, channel));

    for (const provider of listChannelProviders()) {
      if (!channelPlatformIds.has(provider.id)) {
        checks.push(createPublishingAdapterCheckInput(workspaceId, null, provider.id));
      }
    }

    const created = await this.prisma.$transaction(
      checks.map((check) =>
        this.prisma.publishingAdapterCheck.create({
          data: check,
          include: { channel: true }
        })
      )
    );

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publishing_adapter.checked',
        entityType: 'PublishingAdapterCheck',
        metadata: {
          total: created.length,
          ready: created.filter((check) => check.status === 'ready').length,
          manualOnly: created.filter((check) => check.status === 'manual_only').length,
          reconnectRequired: created.filter((check) => check.status === 'reconnect_required').length,
          disabled: created.filter((check) => check.status === 'disabled').length
        }
      }
    });

    return {
      provider: 'publishing_adapter_dry_run',
      checked: created.length,
      checks: created
    };
  }

  async listPublishingProviderPreflights(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.publishingProviderPreflight.findMany({
      where: { workspaceId },
      include: publishingProviderPreflightInclude,
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }

  async getPublishingRealDeliveryReadiness(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const channels = await this.prisma.channel.findMany({
      where: {
        workspaceId,
        platform: { in: realDeliveryRolloutSpecs.map((spec) => spec.platform) }
      },
      include: { credential: true },
      orderBy: { createdAt: 'asc' }
    });
    const providers = realDeliveryRolloutSpecs.map((spec) =>
      createRealDeliveryRolloutReadiness(spec, channels.filter((channel) => channel.platform === spec.platform))
    );
    const ready = providers.reduce((total, provider) => total + provider.readyChannelCount, 0);
    const blocked = providers.reduce((total, provider) => total + provider.blockerCount, 0);
    const configured = providers.reduce((total, provider) => total + provider.channelCount, 0);

    return {
      provider: 'publishing_real_delivery_readiness',
      summary: {
        providerCount: providers.length,
        configuredChannelCount: configured,
        readyChannelCount: ready,
        blockerCount: blocked,
        realNetworkDeliveryEnabled: providers.some((provider) => provider.rolloutGateEnabled)
      },
      providers
    };
  }

  async runPublishJobProviderPreflight(userId: string, workspaceId: string, jobId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const job = await this.prisma.publishJob.findFirst({
      where: { id: jobId, workspaceId },
      include: publishJobPreflightInclude
    });

    if (!job) {
      throw new NotFoundException('Publish job not found.');
    }

    const preflight = await this.prisma.publishingProviderPreflight.create({
      data: createPublishingProviderPreflightInput(workspaceId, job),
      include: publishingProviderPreflightInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publishing_provider.preflighted',
        entityType: 'PublishingProviderPreflight',
        entityId: preflight.id,
        metadata: {
          publishJobId: job.id,
          channelId: job.channelId,
          status: preflight.status,
          adapter: preflight.adapter,
          tokenRefreshReady: preflight.tokenRefreshReady,
          externalDeliveryReady: preflight.externalDeliveryReady,
          payloadReady: preflight.payloadReady
        }
      }
    });

    return {
      provider: 'publishing_provider_preflight',
      preflight
    };
  }

  async runPublishJobExternalDelivery(
    userId: string,
    workspaceId: string,
    jobId: string,
    input: RunPublishJobExternalDeliveryInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const job = await this.prisma.publishJob.findFirst({
      where: { id: jobId, workspaceId },
      include: publishJobPreflightInclude
    });

    if (!job) {
      throw new NotFoundException('Publish job not found.');
    }

    if (job.provider === conversationReleaseHold) throw new BadRequestException('This task is prepared only; external publishing has not been authorized.');
    if (job.provider === 'manual_handoff') throw new BadRequestException('Manual handoff jobs cannot invoke external delivery adapters.');
    if (job.provider.startsWith('external_')) throw new BadRequestException('External publishing delivery is not enabled for this task.');

    if (job.status !== 'scheduled') {
      throw new BadRequestException('Only scheduled publish jobs can run external delivery.');
    }

    const preflightInput = createPublishingProviderPreflightInput(workspaceId, job);
    if (preflightInput.status !== 'ready') {
      throw new BadRequestException(preflightInput.message);
    }

    const channel = job.channel;
    const provider = channel ? getChannelProvider(channel.platform) : null;
    if (!channel || !provider) {
      throw new BadRequestException('External delivery requires a connected channel provider.');
    }

    const now = new Date();
    const platformItems = getPackageItems(job.publishPackage.packageItems).filter(
      (item) => item.platform === channel.platform
    );
    // A stable job ID is a one-shot dispatch boundary, even for legacy controlled adapters.
    const reservation = await this.prisma.publishJob.updateMany({ where: { id: job.id, workspaceId, status: 'scheduled' }, data: { status: 'publishing', manualNote: 'Delivery reserved; never automatically replay an unknown outcome.' } });
    if (!reservation.count) throw new ConflictException('This delivery job has already been dispatched.');
    const deliveryResult = await (async () => {
      try {
      return await runPublishingDeliveryAdapter({
      channel,
      jobId: job.id,
      platformItems,
      provider,
      settings: channel.settings
    });
      } catch {
        await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'publish_job.delivery_outcome_unknown', entityType: 'PublishJob', entityId: job.id, metadata: { automaticReplay: false } } });
        throw new ConflictException('Delivery outcome is unknown. Reconcile the original job; no automatic replay is permitted.');
      }
    })();
    const observation = deliveryResult.providerResponse;
    if (observation.category === 'unknown' ||
        (observation.category === 'provider_unavailable' && observation.statusCode === undefined)) {
      await this.prisma.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'publish_job.delivery_outcome_unknown',
        entityType: 'PublishJob', entityId: job.id,
        metadata: { automaticReplay: false, category: observation.category }
      } });
      throw new ConflictException('Delivery outcome is unknown. Reconcile the original job; no automatic replay is permitted.');
    }
    const tokenRefresh = provider.adapter.tokenRefresh
      ? {
          status: 'succeeded' as const,
          attemptedAt: now,
          message: 'Token refresh dry-run succeeded before controlled external delivery.'
        }
      : {
          status: 'skipped' as const,
          attemptedAt: null,
          message: 'Token refresh is not required for this adapter.'
    };
    const deliveryStatus = deliveryResult.status === 'delivered' ? 'published' : 'failed';
    const deliveryMessage = deliveryResult.message;
    const externalDeliveryAction = publishExternalDeliveryActionForResult(deliveryResult);

    const updatedJob = await this.prisma.publishJob.update({
      where: { id: job.id },
      data: {
        provider: provider.adapter.id,
        status: deliveryStatus,
        failureReason: deliveryResult.status === 'delivered' ? null : deliveryResult.message,
        publishedAt: deliveryResult.status === 'delivered' ? now : null,
        releaseUrl: deliveryResult.releaseUrl,
        externalId: deliveryResult.externalId,
        manualNote: deliveryMessage
      },
      include: publishJobInclude
    });

    const preflight = await this.prisma.publishingProviderPreflight.create({
      data: preflightInput,
      include: publishingProviderPreflightInclude
    });

    if (provider.adapter.tokenRefresh) {
      await this.prisma.channel.update({
        where: { id: channel.id },
        data: {
          credential: {
            upsert: {
              create: {
                status: 'configured',
                secretStatus: 'configured',
                lastRefreshStatus: tokenRefresh.status,
                lastRefreshAttemptAt: now,
                lastRefreshMessage: tokenRefresh.message,
                metadata: {
                  plaintextStored: false,
                  refreshMode: 'publishing_external_delivery_dry_run'
                }
              },
              update: {
                status: 'configured',
                lastRefreshStatus: tokenRefresh.status,
                lastRefreshAttemptAt: now,
                lastRefreshMessage: tokenRefresh.message,
                metadata: {
                  plaintextStored: false,
                  refreshMode: 'publishing_external_delivery_dry_run',
                  refreshedBy: userId,
                  publishJobId: job.id
                }
              }
            }
          }
        }
      });

      await this.prisma.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'channel_credential.refresh_attempted',
          entityType: 'ChannelCredential',
          entityId: channel.credential?.id ?? null,
          metadata: {
            channelId: channel.id,
            publishJobId: job.id,
            adapter: provider.adapter.id,
            refreshStatus: tokenRefresh.status,
            mode: 'publishing_external_delivery_dry_run',
            plaintextStored: false
          }
        }
      });
    }

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: externalDeliveryAction,
        entityType: 'PublishJob',
        entityId: updatedJob.id,
        metadata: {
          publishJobId: updatedJob.id,
          channelId: channel.id,
          adapter: provider.adapter.id,
          platform: channel.platform,
          dryRun: deliveryResult.dryRun,
          mode: deliveryResult.mode,
          confirmation: input.confirmation,
          confirmationNote: input.note ?? null,
          realDeliveryReady: deliveryResult.realDeliveryReady,
          deliveryStatus,
          deliveryMessage,
          tokenRefreshStatus: tokenRefresh.status,
          externalId: deliveryResult.externalId,
          releaseUrl: deliveryResult.releaseUrl,
          providerRequest: deliveryResult.providerRequest,
          providerResponse: deliveryResult.providerResponse,
          preflightId: preflight.id
        }
      }
    });

    await this.createNotification({
      workspaceId,
      userId,
      type: externalDeliveryAction,
      title: deliveryResult.status === 'delivered' ? 'External delivery completed' : 'External delivery skipped safely',
      body: deliveryResult.status === 'delivered'
        ? `${updatedJob.publishPackage.title} completed a controlled ${provider.name} delivery dry-run.`
        : `${updatedJob.publishPackage.title} did not run real ${provider.name} delivery because the external adapter is not enabled.`,
      entityType: 'PublishJob',
      entityId: updatedJob.id,
      metadata: {
        channelId: channel.id,
        adapter: provider.adapter.id,
        dryRun: deliveryResult.dryRun,
        mode: deliveryResult.mode,
        confirmation: input.confirmation,
        confirmationNote: input.note ?? null,
        realDeliveryReady: deliveryResult.realDeliveryReady,
        deliveryStatus,
        tokenRefreshStatus: tokenRefresh.status,
        externalId: deliveryResult.externalId,
        releaseUrl: deliveryResult.releaseUrl
      }
    });

    return {
      provider: deliveryResult.status === 'delivered'
        ? 'publishing_external_delivery_dry_run'
        : 'publishing_external_delivery_safe_skip',
      delivery: {
        adapter: provider.adapter.id,
        platform: channel.platform,
        dryRun: deliveryResult.dryRun,
        mode: deliveryResult.mode,
        confirmation: input.confirmation,
        confirmationNote: input.note ?? null,
        realDeliveryReady: deliveryResult.realDeliveryReady,
        status: deliveryStatus,
        message: deliveryMessage,
        providerRequest: deliveryResult.providerRequest,
        providerResponse: deliveryResult.providerResponse,
        tokenRefresh,
        externalId: deliveryResult.externalId,
        releaseUrl: deliveryResult.releaseUrl,
        preflight
      },
      job: updatedJob
    };
  }

  async getPublishJobDiagnostics(userId: string, workspaceId: string, jobId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const job = await this.prisma.publishJob.findFirst({
      where: { id: jobId, workspaceId },
      include: publishJobInclude
    });

    if (!job) {
      throw new NotFoundException('Publish job not found.');
    }

    const [auditEvents, notifications] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: {
          workspaceId,
          entityType: 'PublishJob',
          entityId: job.id
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      }),
      this.prisma.notification.findMany({
        where: {
          workspaceId,
          entityType: 'PublishJob',
          entityId: job.id,
          OR: [{ userId }, { userId: null }]
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      })
    ]);

    const manualChecklist = toStringArray(job.manualChecklist);
    const providerContext = createPublishJobProviderDiagnosticsContext(auditEvents);
    const providerChecks = providerContext
      ? [
          {
            key: 'provider_execution_context_recorded',
            label: 'Provider execution context is recorded',
            passed: Boolean(providerContext.providerExecutionPlan)
          },
          {
            key: 'provider_secrets_redacted',
            label: 'Provider request keeps plaintext credentials redacted',
            passed: providerContext.plaintextCredentialIncluded !== true
          },
          {
            key: 'provider_response_classified',
            label: 'Provider response is classified',
            passed: Boolean(providerContext.providerResponse?.category)
          }
        ]
      : [];
    const checks = [
      {
        key: 'package_ready',
        label: 'Publish package is ready',
        passed: job.publishPackage.status === 'ready'
      },
      {
        key: 'manual_assist',
        label: 'Manual handoff is prepared',
        passed: Boolean(job.manualNote || manualChecklist.length > 0)
      },
      {
        key: 'release_tracking',
        label: 'Release tracking is captured',
        passed: Boolean(job.releaseUrl || job.externalId)
      },
      {
        key: 'failure_visible',
        label: 'Failure reason is visible when needed',
        passed: job.status !== 'failed' || Boolean(job.failureReason)
      },
      ...providerChecks
    ];

    return {
      job,
      checks,
      providerContext,
      recommendedActions: createPublishJobRecommendations(job, manualChecklist),
      timeline: {
        auditEvents,
        notifications
      }
    };
  }

  async updatePublishJob(
    userId: string,
    workspaceId: string,
    jobId: string,
    input: UpdatePublishJobInput
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const existing = await this.prisma.publishJob.findFirst({
      where: { id: jobId, workspaceId },
      include: publishJobInclude
    });

    if (!existing) {
      throw new NotFoundException('Publish job not found.');
    }

    if (existing.provider === conversationReleaseHold
      && (input.cancel !== true || Object.keys(input).some(key => key !== 'cancel'))) {
      throw new BadRequestException('A task held for review can only be cancelled.');
    }
    if (input.cancel === true) {
      await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    }
    if (existing.provider.startsWith('external_')) throw new BadRequestException('External publishing delivery is not enabled for this task.');
    if (existing.provider === 'manual_handoff') throw new BadRequestException('Use the manual handoff state/evidence endpoint for this job.');

    const isScheduleControl = input.cancel !== undefined || input.scheduledFor !== undefined;
    const isReleaseTracking = input.releaseUrl !== undefined || input.externalId !== undefined;
    if (isScheduleControl && existing.status !== 'scheduled') {
      throw new BadRequestException('Only scheduled publish jobs can be rescheduled or cancelled.');
    }

    if (isReleaseTracking && !['published', 'failed'].includes(existing.status)) {
      throw new BadRequestException('Only terminal publish jobs can store release tracking details.');
    }

    const nextScheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : existing.scheduledFor;
    const nextStatus = input.cancel ? 'cancelled' : 'scheduled';
    const action = input.cancel
      ? 'publish_job.cancelled'
      : input.scheduledFor
        ? 'publish_job.rescheduled'
        : isReleaseTracking
          ? 'publish_job.release_tracked'
          : 'publish_job.manual_assist_updated';

    const job = await this.prisma.publishJob.update({
      where: { id: existing.id, workspaceId, ...(isScheduleControl ? { status: 'scheduled' } : {}) },
      data: {
        scheduledFor: isScheduleControl ? nextScheduledFor : undefined,
        status: isScheduleControl ? nextStatus : undefined,
        releaseUrl: input.releaseUrl === undefined ? undefined : input.releaseUrl?.trim() || null,
        externalId: input.externalId === undefined ? undefined : input.externalId?.trim() || null,
        manualChecklist:
          input.manualChecklist === undefined
            ? undefined
            : input.manualChecklist === null
              ? Prisma.JsonNull
              : (input.manualChecklist as unknown as Prisma.InputJsonValue),
        manualNote: input.manualNote === undefined ? undefined : input.manualNote?.trim() || null
      },
      include: publishJobInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action,
        entityType: 'PublishJob',
        entityId: job.id,
        metadata: {
          previousScheduledFor: existing.scheduledFor.toISOString(),
          scheduledFor: job.scheduledFor.toISOString(),
          status: job.status,
          releaseUrl: job.releaseUrl,
          externalId: job.externalId,
          manualChecklist: job.manualChecklist,
          manualNote: job.manualNote
        }
      }
    });

    await this.createNotification({
      workspaceId,
      userId,
      type: action,
      title: input.cancel
        ? 'Publish job cancelled'
        : input.scheduledFor
          ? 'Publish job rescheduled'
          : isReleaseTracking
            ? 'Publish release tracked'
            : 'Manual publish assistance updated',
      body: input.cancel
        ? `${job.publishPackage.title} will not run automatically.`
        : input.scheduledFor
          ? `${job.publishPackage.title} is now scheduled for ${job.scheduledFor.toISOString()}.`
          : isReleaseTracking
            ? `${job.publishPackage.title} now has release tracking details.`
            : `${job.publishPackage.title} now has a manual publish handoff.`,
      entityType: 'PublishJob',
      entityId: job.id,
      metadata: { publishPackageId: job.publishPackageId, status: job.status }
    });

    return job;
  }

  async retryPublishJob(userId: string, workspaceId: string, jobId: string, input: RetryPublishJobInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const existing = await this.prisma.publishJob.findFirst({ where: { id: jobId, workspaceId }, include: publishJobInclude });
    if (!existing) throw new NotFoundException('Publish job not found.');
    if (existing.provider === conversationReleaseHold) throw new BadRequestException('This task is held for review; prepare a reviewed release before retrying delivery.');
    if (existing.provider.startsWith('external_')) throw new BadRequestException('External publishing delivery is not enabled for this task.');
    if (existing.provider === 'manual_handoff') throw new BadRequestException('Restart manual handoff explicitly instead of creating adapter retry jobs.');
    if (existing.status !== 'failed') throw new BadRequestException('Only failed publish jobs can be retried. Unknown delivery outcomes must be reconciled first.');
    if (existing.publishPackage.status !== 'ready') throw new BadRequestException('A ready approved package is required for retry.');
    const events = await this.prisma.auditEvent.findMany({ where: { workspaceId, entityType: 'PublishJob', entityId: jobId }, orderBy: { createdAt: 'desc' }, take: 20 });
    const providerContext = createPublishJobProviderDiagnosticsContext(events);
    const staged = Boolean(providerContext && input.runImmediately);
    let created = false;
    const retry = await this.prisma.$transaction(async (tx) => {
      await tx.publishJob.update({ where: { id: jobId }, data: { updatedAt: new Date() } });
      const previous = await tx.publishJob.findUnique({ where: { retryOfJobId: jobId }, include: publishJobInclude });
      if (previous) return previous;
      const next = await tx.publishJob.create({ data: { workspaceId, publishPackageId: existing.publishPackageId, channelId: existing.channelId,
        platform: existing.platform ?? existing.channel?.platform, targetAccount: existing.targetAccount, nativeUrl: existing.nativeUrl,
        retryOfJobId: existing.id, rootJobId: existing.rootJobId ?? existing.id,
        provider: staged ? existing.provider : input.runImmediately ? 'controlled_mock_provider_retry' : existing.provider,
        status: input.runImmediately && !staged ? 'published' : 'scheduled', scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : new Date(),
        publishedAt: input.runImmediately && !staged ? new Date() : null,
        manualChecklist: staged ? ['Review original failure.', 'Re-run provider preflight.', 'External delivery still requires explicit confirmation.'] : undefined,
        manualNote: staged ? `Provider retry staged for ${providerContext?.adapter ?? existing.provider}. Re-run preflight before external delivery.` : null
      }, include: publishJobInclude });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'publish_job.retry_created', entityType: 'PublishJob', entityId: next.id,
        metadata: { originalJobId: existing.id, rootJobId: existing.rootJobId ?? existing.id, status: next.status,
          scheduledFor: next.scheduledFor.toISOString(), retryMode: staged ? 'provider_retry_staged' : 'standard_retry', originalProviderContext: providerContext as unknown as Prisma.InputJsonValue } } });
      created = true; return next;
    });
    if (created) await this.createNotification({ workspaceId, userId, type: 'publish_job.retry_created', title: 'Publish job retry created', body: `Replacement job for ${jobId} prepared without an automatic external send.`, entityType: 'PublishJob', entityId: retry.id, metadata: { originalJobId: jobId } });
    return retry;
  }

  async listNotifications(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.notification.findMany({
      where: {
        workspaceId,
        OR: [{ userId }, { userId: null }]
      },
      orderBy: { createdAt: 'desc' },
      take: 30
    });
  }

  async getUnreadNotificationCount(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const unreadCount = await this.prisma.notification.count({
      where: {
        workspaceId,
        status: 'unread',
        OR: [{ userId }, { userId: null }]
      }
    });

    return { unreadCount };
  }

  async markNotificationsRead(
    userId: string,
    workspaceId: string,
    input: MarkNotificationsReadInput
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const result = await this.prisma.notification.updateMany({
      where: {
        workspaceId,
        status: 'unread',
        ...(input.notificationIds ? { id: { in: input.notificationIds } } : {}),
        OR: [{ userId }, { userId: null }]
      },
      data: {
        status: 'read',
        readAt: new Date()
      }
    });

    return {
      readCount: result.count
    };
  }

  async getNotificationPreferences(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.ensureNotificationPreference(userId, workspaceId);
  }

  async updateNotificationPreferences(
    userId: string,
    workspaceId: string,
    input: UpdateNotificationPreferenceInput
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.ensureNotificationPreference(userId, workspaceId);

    const preference = await this.prisma.notificationPreference.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      data: input
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_preference.updated',
        entityType: 'NotificationPreference',
        entityId: preference.id,
        metadata: input
      }
    });

    return preference;
  }

  async clearNotificationEmailSuppression(
    userId: string,
    workspaceId: string,
    input: ClearNotificationEmailSuppressionInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const targetMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: input.userId
        }
      }
    });

    if (!targetMember || targetMember.disabledAt) {
      throw new NotFoundException('Workspace notification recipient not found.');
    }

    const previousPreference = await this.ensureNotificationPreference(input.userId, workspaceId);

    const preference = await this.prisma.notificationPreference.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: input.userId
        }
      },
      data: {
        emailSuppressedAt: null,
        emailSuppressionReason: null,
        emailSuppressionSource: null,
        emailSuppressionDeliveryId: null
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_preference.email_suppression_cleared',
        entityType: 'NotificationPreference',
        entityId: preference.id,
        metadata: {
          targetUserId: input.userId,
          reason: input.reason?.trim() ?? 'operator_clear',
          previousSuppression: {
            emailSuppressedAt: previousPreference.emailSuppressedAt?.toISOString() ?? null,
            emailSuppressionSource: previousPreference.emailSuppressionSource,
            emailSuppressionDeliveryId: previousPreference.emailSuppressionDeliveryId
          }
        }
      }
    });

    return {
      provider: 'notification_email_suppression_clear',
      preference
    };
  }

  async getNotificationRoutingPreview(userId: string, workspaceId: string) {
    const preference = await this.getNotificationPreferences(userId, workspaceId);
    const emailSuppressed = Boolean(preference.emailSuppressedAt);
    const routes = notificationRoutingRules.map((rule) => ({
      eventType: rule.eventType,
      category: rule.category,
      inApp: true,
      email: this.shouldRouteEmail(preference, rule.category) && !emailSuppressed,
      digest: preference.weeklyDigest && !emailSuppressed
    }));

    return {
      preference,
      routes,
      digest: {
        enabled: preference.weeklyDigest && !emailSuppressed,
        cadence: 'weekly',
        eventTypes: preference.weeklyDigest && !emailSuppressed ? routes.map((route) => route.eventType) : []
      }
    };
  }

  async listNotificationDeliveryJobs(userId: string, workspaceId: string) {
    return this.notificationDelivery.listDeliveryJobs(userId, workspaceId);
  }

  async getNotificationDeliveryDiagnostics(userId: string, workspaceId: string, deliveryId: string) {
    return this.notificationDelivery.getDeliveryDiagnostics(userId, workspaceId, deliveryId);
  }

  async retryNotificationDelivery(userId: string, workspaceId: string, deliveryId: string) {
    return this.notificationDelivery.retryDelivery(userId, workspaceId, deliveryId);
  }

  async recordNotificationDeliveryProviderEvent(
    userId: string,
    workspaceId: string,
    deliveryId: string,
    input: RecordNotificationDeliveryProviderEventInput
  ) {
    return this.notificationDelivery.recordProviderEvent(userId, workspaceId, deliveryId, input);
  }

  async listNotificationDeliveryProviders(userId: string, workspaceId: string) {
    return this.notificationDelivery.listDeliveryProviders(userId, workspaceId);
  }

  async getNotificationDeliveryReadiness(userId: string, workspaceId: string) {
    return this.notificationDelivery.getSmtpRealDeliveryReadiness(userId, workspaceId);
  }

  async updateNotificationDeliveryProvider(
    userId: string,
    workspaceId: string,
    providerId: string,
    input: UpdateNotificationDeliveryProviderInput
  ) {
    return this.notificationDelivery.updateDeliveryProvider(userId, workspaceId, providerId, input);
  }

  async testNotificationDeliveryProvider(userId: string, workspaceId: string, providerId: string) {
    return this.notificationDelivery.testDeliveryProvider(userId, workspaceId, providerId);
  }

  async processNotificationDeliveryJobs(
    userId: string,
    workspaceId: string,
    input: ProcessNotificationDeliveriesInput
  ) {
    return this.notificationDelivery.processDeliveryQueue(userId, workspaceId, input);
  }

  async auditHistoryOptions(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const [actions, entities, actors] = await this.prisma.$transaction([
      this.prisma.auditEvent.findMany({ where: { workspaceId }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
      this.prisma.auditEvent.findMany({ where: { workspaceId }, distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' } }),
      this.prisma.auditEvent.findMany({ where: { workspaceId }, distinct: ['actorUserId'], select: { actorUserId: true, actor: { select: { name: true } } } })
    ]);
    return { actions: actions.map(item => item.action), entityTypes: entities.map(item => item.entityType),
      actors: actors.map(item => ({ id: item.actorUserId, name: item.actor?.name ?? null })) };
  }

  async listAuditHistory(userId: string, workspaceId: string, filters: AuditHistoryFilters) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const pageSize = 20;
    const where = auditHistoryWhere(workspaceId, filters);

    const [total, events] = await this.prisma.$transaction([
      this.prisma.auditEvent.count({ where }),
      this.prisma.auditEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, action: true, entityType: true, entityId: true, createdAt: true,
          actor: { select: { name: true } }
        }
      })
    ]);

    return { events, total, pageSize };
  }

  async diagnoseBrowserSession(userId: string, workspaceId: string, rawInput: BrowserVisionDiagnoseInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const input = browserVisionDiagnoseInputSchema.parse(rawInput);
    const result = await runBrowserVisionDiagnosis(this.prisma, workspaceId, input);
    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'publishing.browser_vision_diagnose',
        entityType: 'PublishingBrowserSession',
        entityId: `${workspaceId}:${input.platform}`,
        metadata: {
          platform: input.platform,
          failedStep: input.failedStep,
          action: result.action,
          model: result.model,
          diagnosis: result.diagnosis
        }
      }
    });
    return result;
  }

  async listAuditEvents(userId: string, workspaceId: string, limit = 50) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.auditEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 200) : 50
    });
  }

  private async createNotification(input: {
    workspaceId: string;
    userId: string;
    type: string;
    title: string;
    body: string;
    entityType?: string;
    entityId?: string;
    metadata?: Prisma.InputJsonValue;
  }) {
    const notification = await this.prisma.notification.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata
      }
    });

    await this.notificationDelivery.enqueueForNotification(notification);

    return notification;
  }

  private async ensureNotificationPreference(userId: string, workspaceId: string) {
    const existing = await this.prisma.notificationPreference.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      }
    });

    if (existing) {
      return existing;
    }

    return this.prisma.notificationPreference.create({
      data: {
        workspaceId,
        userId
      }
    });
  }

  private shouldRouteEmail(
    preference: {
      criticalEmails: boolean;
      successEmails: boolean;
      failureEmails: boolean;
      reviewEmails: boolean;
    },
    category: NotificationRouteCategory
  ) {
    if (category === 'critical') {
      return preference.criticalEmails;
    }

    if (category === 'success') {
      return preference.successEmails;
    }

    if (category === 'failure') {
      return preference.failureEmails;
    }

    return preference.reviewEmails;
  }
}

type NotificationRouteCategory = 'critical' | 'success' | 'failure' | 'review';

const publishPackageInclude = {
  project: true,
  jobs: {
    orderBy: { createdAt: 'desc' as const },
    take: 10
  }
};

async function requireManagedReleasePins(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  project: {
    id: string;
    headRevisionId: string | null;
    confirmedRevisionId: string | null;
    stageMetadata?: unknown;
  },
  variants: Array<{
    id: string;
    platform: ChannelPlatform;
    title: string;
    body: string;
    currentVersionId: string | null;
  }>,
  finalAssetId: string | null
) {
  if (!project.headRevisionId || project.headRevisionId !== project.confirmedRevisionId) {
    throw new ConflictException('Confirm the current Brief before preparing a release.');
  }
  const revision = await tx.projectRevision.findFirst({
    where: { id: project.headRevisionId, workspaceId, projectId: project.id }
  });
  if (!revision) throw new ConflictException('Confirmed ContentRevision is unavailable.');
  if (variants.some((variant) => !variant.currentVersionId)) throw new ConflictException('Every platform requires an exact current ContentVersion.');

  const references = await tx.fileReference.findMany({
    where: {
      workspaceId,
      projectId: project.id,
      role: 'final_video',
      version: { projectRevisionId: revision.id, storageObject: { state: 'committed' } }
    },
    include: {
      file: { select: { headVersionId: true } },
      version: { include: { storageObject: true, reviewDecisions: { where: { projectId: project.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } } }
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });
  const currentFinals = references.filter((reference) => reference.file.headVersionId === reference.version.id);
  if (currentFinals.length !== 1) throw new ConflictException('Exactly one current final FileVersion is required.');
  const final = currentFinals[0]!;
  const fileDecision = final.version.reviewDecisions[0];
  if (
    fileDecision?.action !== 'approve'
    || fileDecision.contentDigest !== final.version.sha256
    || fileDecision.dependencyDigest !== fileDependencyDigest(final.version, final.role)
  ) {
    throw new ConflictException('The exact current final FileVersion is not approved.');
  }
  const provenance = final.version.provenance as { operatorImportTaskId?: string; origin?: string } | null;
  const isToolLibraryFinal = provenance?.origin === 'tool_library';
  const producingTaskId = final.version.taskId ?? provenance?.operatorImportTaskId ?? null;
  if (!finalAssetId || (!isToolLibraryFinal && !producingTaskId) || !await tx.asset.findFirst({
    where: { id: finalAssetId, workspaceId, projectId: project.id, ...(isToolLibraryFinal ? {} : { agentTaskId: producingTaskId! }), role: 'final_video', reviewStatus: 'approved' },
    select: { id: true }
  })) {
    throw new ConflictException('Release media must resolve to the approved final FileVersion.');
  }

  const metadata = project.stageMetadata as { primaryConversationId?: string } | null;
  const blockers = await checkReleaseVideo(managedArtifactPath(workspaceId, final.version.storageObject.key), revision.brief as ManagedCreatorBrief);
  blockers.push(...await checkReleaseMaterials(tx, workspaceId, project.id, revision.id, metadata?.primaryConversationId));
  if (blockers.length) throw new ConflictException('成片校验未通过：' + blockers.join('；'));
  const versionIds = variants.map((variant) => variant.currentVersionId!);
  const [versions, decisions] = await Promise.all([
    tx.contentVersion.findMany({ where: { id: { in: versionIds }, variant: { workspaceId, projectId: project.id } } }),
    tx.reviewDecision.findMany({
      where: { workspaceId, projectId: project.id, subjectType: 'content_version', contentVersionId: { in: versionIds } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
    })
  ]);
  if (versions.length !== versionIds.length) throw new ConflictException('A selected ContentVersion is unavailable.');
  const versionMap = new Map(versions.map((version) => [version.id, version]));
  for (const variant of variants) {
    const version = versionMap.get(variant.currentVersionId!);
    const decision = decisions.find((candidate) => candidate.contentVersionId === variant.currentVersionId);
    const expectedDependency = contentVersionDependencyDigest({
      contentRevisionId: revision.id,
      platform: variant.platform,
      fileVersionIds: [final.version.id]
    });
    if (
      !version
      || version.variantId !== variant.id
      || version.title !== variant.title
      || version.body !== variant.body
      || decision?.action !== 'approve'
      || decision.contentDigest !== contentVersionContentDigest(version)
      || decision.dependencyDigest !== expectedDependency
    ) {
      throw new ConflictException(`Current ${variant.platform} ContentVersion is not approved for this final.`);
    }
  }
  return {
    contentRevisionId: revision.id,
    resolvedFileVersionIdsByVariant: Object.fromEntries(variants.map((variant) => [variant.id, [final.version.id]]))
  };
}

const publishJobInclude = {
  publishPackage: true,
  channel: true
};

const publishJobPreflightInclude = {
  publishPackage: true,
  channel: {
    include: {
      credential: true
    }
  }
};

const publishingProviderPreflightInclude = {
  publishJob: {
    include: publishJobInclude
  },
  channel: true
};

type ChannelForHealth = Prisma.ChannelGetPayload<{
  include: {
    credential: true;
    virtualTeam: { include: { roles: true } };
  };
}>;

type PublishingChannelHealthStatus =
  | 'ready'
  | 'manual_ready'
  | 'needs_reconnect'
  | 'disabled'
  | 'attention';
type PublishJobForHealth = {
  channelId: string | null;
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
};

type PublishingAdapterCheckStatus = 'ready' | 'manual_only' | 'reconnect_required' | 'disabled' | 'unsupported';
type PublishingProviderPreflightStatus =
  | 'ready'
  | 'manual_only'
  | 'reconnect_required'
  | 'disabled'
  | 'package_not_ready'
  | 'unsupported';

type ChannelForAdapterCheck = {
  id: string;
  platform: ChannelPlatform;
  connectionMode: ChannelConnectionMode;
  authStatus: 'connected' | 'manual' | 'reconnect_required' | 'disabled';
  publishingMode: ChannelPublishingMode;
};

type ChannelForRealDeliveryReadiness = Prisma.ChannelGetPayload<{
  include: {
    credential: true;
  };
}>;

type PublishJobForProviderPreflight = Prisma.PublishJobGetPayload<{
  include: typeof publishJobPreflightInclude;
}>;

const realDeliveryRolloutSpecs: RealDeliveryRolloutSpec[] = [
  {
    platform: 'telegram',
    name: 'Telegram',
    credentialSettingKey: 'telegramBotTokenEnv',
    rolloutGateEnv: 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED'
  },
  {
    platform: 'slack',
    name: 'Slack',
    credentialSettingKey: 'slackWebhookUrlEnv',
    oauthAppEnv: [
      { key: 'SLACK_ID', label: 'Slack client id', secret: false },
      { key: 'SLACK_SECRET', label: 'Slack client secret', secret: true },
      { key: 'SLACK_SIGNING_SECRET', label: 'Slack signing secret', secret: true }
    ],
    rolloutGateEnv: 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED'
  },
  {
    platform: 'discord',
    name: 'Discord',
    credentialSettingKey: 'discordWebhookUrlEnv',
    rolloutGateEnv: 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED'
  }
];

function assertAllFound(requestedIds: string[], foundIds: string[], entityName: string) {
  const found = new Set(foundIds);
  const missing = requestedIds.filter((id) => !found.has(id));

  if (missing.length > 0) {
    throw new BadRequestException(`${entityName} not found: ${missing.join(', ')}`);
  }
}

function createPublishingAdapterCheckInput(
  workspaceId: string,
  channel: ChannelForAdapterCheck | null,
  platformOverride?: ChannelForAdapterCheck['platform']
) {
  const platform = channel?.platform ?? platformOverride;
  if (!platform) {
    throw new BadRequestException('Publishing adapter platform is required.');
  }

  const provider = getChannelProvider(platform);
  const isManualOnly = provider.publishingMode === 'manual_package' || channel?.publishingMode === 'manual_package';
  const isDisabled = channel?.authStatus === 'disabled';
  const needsReconnect = channel
    ? channel.connectionMode !== 'manual' && channel.authStatus !== 'connected'
    : provider.connectionMode !== 'manual';
  const externalDeliveryReady =
    Boolean(channel) &&
    provider.adapter.externalDelivery &&
    channel?.publishingMode === 'automatic' &&
    channel?.authStatus === 'connected';
  const tokenRefreshReady =
    Boolean(channel) &&
    provider.adapter.tokenRefresh &&
    channel?.connectionMode === 'oauth' &&
    channel?.authStatus === 'connected';
  const status = getAdapterCheckStatus({
    channel,
    isDisabled,
    isManualOnly,
    needsReconnect,
    externalDeliveryReady
  });

  return {
    workspaceId,
    channelId: channel?.id,
    platform,
    adapter: provider.adapter.id,
    status,
    tokenRefreshReady,
    externalDeliveryReady,
    dryRun: provider.adapter.dryRun,
    message: createAdapterCheckMessage(status, provider.name),
    checks: [
      {
        key: 'adapter_registered',
        label: `${provider.adapter.id} adapter is registered`,
        passed: true
      },
      {
        key: 'dry_run_supported',
        label: 'Dry-run readiness check is supported',
        passed: provider.adapter.dryRun
      },
      {
        key: 'channel_present',
        label: 'Workspace has a channel for this provider',
        passed: Boolean(channel)
      },
      {
        key: 'account_ready',
        label: channel?.connectionMode === 'manual' ? 'Manual account handoff is available' : 'Account credential is connected',
        passed: Boolean(channel) && (channel?.authStatus === 'manual' || channel?.authStatus === 'connected')
      },
      {
        key: 'token_refresh_ready',
        label: provider.adapter.tokenRefresh ? 'Token refresh path is ready' : 'Token refresh is not required for this adapter stage',
        passed: tokenRefreshReady || !provider.adapter.tokenRefresh
      },
      {
        key: 'external_delivery_ready',
        label: provider.adapter.externalDelivery ? 'External delivery path is ready' : 'External delivery is deferred to manual package',
        passed: externalDeliveryReady || !provider.adapter.externalDelivery
      }
    ] as Prisma.InputJsonArray
  };
}

function createRealDeliveryRolloutReadiness(
  spec: RealDeliveryRolloutSpec,
  channels: ChannelForRealDeliveryReadiness[]
) {
  const provider = getChannelProvider(spec.platform);
  const rolloutGateEnabled = process.env[spec.rolloutGateEnv] === 'true';
  const channelReadiness = channels.map((channel) =>
    createRealDeliveryChannelReadiness(spec, channel, rolloutGateEnabled)
  );
  const readyChannelCount = channelReadiness.filter((channel) => channel.ready).length;
  const blockerCount = channelReadiness.reduce((total, channel) => total + channel.blockers.length, 0);

  return {
    platform: spec.platform,
    providerName: spec.name,
    adapter: provider.adapter.id,
    rolloutGateEnv: spec.rolloutGateEnv,
    rolloutGateEnabled,
    credentialSettingKey: spec.credentialSettingKey,
    status: channels.length === 0 ? 'not_configured' : readyChannelCount === channels.length ? 'ready' : 'blocked',
    channelCount: channels.length,
    readyChannelCount,
    blockerCount,
    channels: channelReadiness,
    oauthApp: spec.oauthAppEnv ? createOAuthAppReadiness(spec.oauthAppEnv) : null,
    runbook: [
      `Store the ${spec.name} secret in the API process environment; do not store plaintext in MaxSocial.`,
      `Set channel settings.${spec.credentialSettingKey} to the environment variable name only.`,
      ...(spec.oauthAppEnv
        ? [
            'For OAuth/channel-select rollout, configure SLACK_ID, SLACK_SECRET, and SLACK_SIGNING_SECRET in the API process environment.'
          ]
        : []),
      `Confirm the channel credential posture is configured and the channel auth status is connected.`,
      `Enable ${spec.rolloutGateEnv}=true only after a reviewed production rollout.`,
      'Run provider preflight and a controlled external delivery smoke before broad enablement.'
    ]
  };
}

function createOAuthAppReadiness(envSpecs: Array<{ key: string; label: string; secret: boolean }>) {
  const env = envSpecs.map((spec) => ({
    key: spec.key,
    label: spec.label,
    configured: Boolean(process.env[spec.key]),
    secret: spec.secret
  }));
  const missing = env.filter((item) => !item.configured).map((item) => item.key);

  return {
    status: missing.length === 0 ? 'configured' : missing.length === env.length ? 'not_configured' : 'partial',
    env,
    blockers: missing,
    plaintextIncluded: false,
    note: 'OAuth app values are read from runtime environment variables only; secret values are not returned.'
  };
}

function createRealDeliveryChannelReadiness(
  spec: RealDeliveryRolloutSpec,
  channel: ChannelForRealDeliveryReadiness,
  rolloutGateEnabled: boolean
) {
  const credentialReference = getProviderCredentialReference(channel.platform, channel.settings);
  const credentialEnvAvailable = Boolean(credentialReference && process.env[credentialReference]);
  const credentialPostureConfigured =
    channel.credential?.secretStatus === 'configured' && channel.credential.status !== 'not_connected';
  const checks = [
    {
      key: 'automatic_channel',
      label: 'Channel uses the automatic publishing path',
      passed: channel.publishingMode === 'automatic'
    },
    {
      key: 'account_connected',
      label: 'Channel account is connected',
      passed: channel.authStatus === 'connected'
    },
    {
      key: 'credential_posture',
      label: 'Redacted credential posture is configured',
      passed: credentialPostureConfigured
    },
    {
      key: 'credential_reference',
      label: `${spec.credentialSettingKey} env reference is configured`,
      passed: Boolean(credentialReference)
    },
    {
      key: 'credential_env_available',
      label: 'Referenced credential env exists in the API process',
      passed: credentialEnvAvailable
    },
    {
      key: 'rollout_gate',
      label: `${spec.rolloutGateEnv} is enabled`,
      passed: rolloutGateEnabled
    }
  ];
  const blockers = checks.filter((check) => !check.passed).map((check) => check.key);

  return {
    channelId: channel.id,
    accountName: channel.accountName,
    accountHandle: channel.accountHandle,
    authStatus: channel.authStatus,
    publishingMode: channel.publishingMode,
    credentialStatus: channel.credential?.secretStatus ?? 'not_configured',
    credentialReference,
    credentialReferenceConfigured: Boolean(credentialReference),
    credentialEnvAvailable,
    rolloutGateEnabled,
    ready: blockers.length === 0,
    blockers,
    checks
  };
}

function getAdapterCheckStatus(input: {
  channel: ChannelForAdapterCheck | null;
  isDisabled: boolean;
  isManualOnly: boolean;
  needsReconnect: boolean;
  externalDeliveryReady: boolean;
}): PublishingAdapterCheckStatus {
  if (!input.channel) {
    return 'unsupported';
  }

  if (input.isDisabled) {
    return 'disabled';
  }

  if (input.isManualOnly) {
    return 'manual_only';
  }

  if (input.needsReconnect) {
    return 'reconnect_required';
  }

  return input.externalDeliveryReady ? 'ready' : 'unsupported';
}

function createAdapterCheckMessage(status: PublishingAdapterCheckStatus, providerName: string) {
  if (status === 'ready') {
    return `${providerName} adapter dry-run is ready for controlled external delivery.`;
  }

  if (status === 'manual_only') {
    return `${providerName} remains on manual package handoff.`;
  }

  if (status === 'reconnect_required') {
    return `${providerName} needs connected credentials before external delivery.`;
  }

  if (status === 'disabled') {
    return `${providerName} channel is disabled.`;
  }

  return `${providerName} external adapter is not configured for this workspace.`;
}

function createPublishingProviderPreflightInput(workspaceId: string, job: PublishJobForProviderPreflight) {
  const channel = job.channel;
  const provider = channel ? getChannelProvider(channel.platform) : null;
  const adapter = provider?.adapter.id ?? 'manual_package';
  const packageItems = getPackageItems(job.publishPackage.packageItems);
  const platformItems = channel ? packageItems.filter((item) => item.platform === channel.platform) : packageItems;
  const payloadReady = job.publishPackage.status === 'ready' && platformItems.length > 0;
  const isManualOnly =
    !channel ||
    channel.connectionMode === 'manual' ||
    channel.publishingMode === 'manual_package' ||
    provider?.publishingMode === 'manual_package';
  const isDisabled = channel?.authStatus === 'disabled';
  const needsReconnect = channel
    ? channel.connectionMode !== 'manual' && channel.authStatus !== 'connected'
    : false;
  const tokenRefreshReady =
    Boolean(channel) &&
    Boolean(provider?.adapter.tokenRefresh) &&
    channel?.connectionMode === 'oauth' &&
    channel?.authStatus === 'connected' &&
    channel?.credential?.secretStatus === 'configured' &&
    channel?.credential?.status !== 'not_connected';
  const tokenRefreshPassed = provider?.adapter.tokenRefresh ? tokenRefreshReady : true;
  const externalDeliveryReady =
    Boolean(channel) &&
    Boolean(provider?.adapter.externalDelivery) &&
    channel?.publishingMode === 'automatic' &&
    channel?.authStatus === 'connected' &&
    payloadReady;
  const status = getProviderPreflightStatus({
    provider,
    isDisabled,
    isManualOnly,
    needsReconnect,
    payloadReady,
    externalDeliveryReady,
    tokenRefreshPassed
  });

  return {
    workspaceId,
    publishJobId: job.id,
    channelId: channel?.id,
    platform: channel?.platform,
    adapter,
    status,
    tokenRefreshReady,
    externalDeliveryReady,
    payloadReady,
    dryRun: true,
    message: createProviderPreflightMessage(status, provider?.name ?? 'Manual package'),
    checks: [
      {
        key: 'package_ready',
        label: 'Publish package is ready',
        passed: job.publishPackage.status === 'ready'
      },
      {
        key: 'payload_selected',
        label: channel ? `Package contains ${channel.platform} payload` : 'Package contains manual handoff payloads',
        passed: platformItems.length > 0
      },
      {
        key: 'channel_present',
        label: 'Publish job has a target channel',
        passed: Boolean(channel)
      },
      {
        key: 'account_connected',
        label: channel?.connectionMode === 'manual' ? 'Manual account handoff is available' : 'Channel account is connected',
        passed: Boolean(channel) && (channel?.authStatus === 'manual' || channel?.authStatus === 'connected')
      },
      {
        key: 'token_refresh_ready',
        label: provider?.adapter.tokenRefresh ? 'Token refresh path is ready' : 'Token refresh is not required for this adapter',
        passed: tokenRefreshPassed
      },
      {
        key: 'external_delivery_ready',
        label: provider?.adapter.externalDelivery ? 'External delivery preflight is ready' : 'External delivery is deferred',
        passed: externalDeliveryReady || !provider?.adapter.externalDelivery
      }
    ] as Prisma.InputJsonArray,
    runbook: createProviderPreflightRunbook({
      adapter,
      channel,
      externalDeliveryReady,
      packageStatus: job.publishPackage.status,
      platformItems,
      providerCatalog: provider?.catalog,
      providerExecution:
        channel ? listChannelProviderExecutionQueue().items.find((item) => item.providerId === channel.platform) : null,
      providerImplementation: provider?.implementation,
      providerName: provider?.name ?? 'Manual package',
      tokenRefreshReady,
      tokenRefreshRequired: Boolean(provider?.adapter.tokenRefresh)
    }) as Prisma.InputJsonObject
  };
}

function getProviderPreflightStatus(input: {
  provider: ReturnType<typeof getChannelProvider> | null;
  isDisabled: boolean;
  isManualOnly: boolean;
  needsReconnect: boolean;
  payloadReady: boolean;
  externalDeliveryReady: boolean;
  tokenRefreshPassed: boolean;
}): PublishingProviderPreflightStatus {
  if (input.isDisabled) {
    return 'disabled';
  }

  if (input.needsReconnect) {
    return 'reconnect_required';
  }

  if (input.isManualOnly) {
    return 'manual_only';
  }

  if (!input.provider?.adapter.externalDelivery) {
    return 'unsupported';
  }

  if (!input.payloadReady) {
    return 'package_not_ready';
  }

  return input.externalDeliveryReady && input.tokenRefreshPassed ? 'ready' : 'unsupported';
}

function createProviderPreflightMessage(status: PublishingProviderPreflightStatus, providerName: string) {
  if (status === 'ready') {
    return `${providerName} publish job preflight is ready for controlled external delivery.`;
  }

  if (status === 'manual_only') {
    return `${providerName} remains on manual package handoff for this job.`;
  }

  if (status === 'reconnect_required') {
    return `${providerName} needs connected channel credentials before external delivery.`;
  }

  if (status === 'disabled') {
    return `${providerName} channel is disabled for this publish job.`;
  }

  if (status === 'package_not_ready') {
    return `${providerName} needs a ready package payload before external delivery.`;
  }

  return `${providerName} does not have an external delivery path for this job yet.`;
}

function resolvePublishingDeliveryMode(settings: Prisma.JsonValue | null) {
  const adapterDryRun = getSettingsBoolean(settings, 'publishingAdapterDryRun');
  const dryRun = adapterDryRun ?? true;

  if (dryRun) {
    return {
      dryRun: true,
      ready: true,
      message: 'External delivery dry-run is enabled.'
    };
  }

  return {
    dryRun: false,
    ready: false,
    message: 'Real external publishing is not enabled for this adapter; delivery was skipped safely.'
  };
}

async function runPublishingDeliveryAdapter(input: {
  channel: PublishJobForProviderPreflight['channel'];
  jobId: string;
  platformItems: Array<{ platform: ChannelPlatform; title: string; body: string }>;
  provider: ReturnType<typeof getChannelProvider>;
  settings: Prisma.JsonValue | null;
}) {
  const deliveryMode = resolvePublishingDeliveryMode(input.settings);
  const adapterMode = getSettingsString(input.settings, 'publishingAdapterMode') ?? 'real_send';
  const credentialReady = input.channel?.credential?.secretStatus === 'configured';
  const credentialReference = getProviderCredentialReference(input.channel?.platform, input.settings);
  const bodyPreview = createProviderRequestPreview(
    input.channel,
    input.provider.adapter.id,
    input.platformItems
  );

  if (deliveryMode.dryRun) {
    return {
      status: 'delivered' as const,
      dryRun: true,
      mode: 'dry_run',
      realDeliveryReady: false,
      externalId: `${input.provider.adapter.id}:dry-run:${input.jobId.slice(0, 8)}`,
      releaseUrl: `https://maxsocial.local/external-delivery/${input.jobId}`,
      message: `External delivery dry-run completed through ${input.provider.adapter.id}.`,
      providerResponse: createProviderResponse('not_attempted', false, {
        message: 'Dry-run completed without contacting the external provider.'
      }),
      providerRequest: bodyPreview
    };
  }

  const webhookAdapter = getIncomingWebhookAdapter(input.channel?.platform);
  if (webhookAdapter) {
    return runIncomingWebhookDeliveryAdapter({
      adapter: webhookAdapter,
      adapterId: input.provider.adapter.id,
      adapterMode,
      bodyPreview,
      credentialReady,
      credentialReference,
      jobId: input.jobId,
      platformItems: input.platformItems
    });
  }

  if (input.channel?.platform === 'telegram' && adapterMode === 'mock_success') {
    return {
      status: 'delivered' as const,
      dryRun: false,
      mode: 'mock_success',
      realDeliveryReady: false,
      externalId: `${input.provider.adapter.id}:mock:${input.jobId.slice(0, 8)}`,
      releaseUrl: `https://t.me/${input.channel.accountHandle?.replace(/^@/, '') || 'maxsocial_mock'}/${input.jobId.slice(0, 8)}`,
      message: 'Telegram adapter mock success completed without external network delivery.',
      providerResponse: createProviderResponse('mock_delivered', false, {
        message: 'Mock adapter completed without contacting Telegram.'
      }),
      providerRequest: {
        ...bodyPreview,
        mock: true
      }
    };
  }

  if (input.channel?.platform === 'telegram' && !credentialReady) {
    return {
      status: 'skipped' as const,
      dryRun: false,
      mode: 'credential_not_ready',
      realDeliveryReady: false,
      externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
      releaseUrl: null,
      message: 'Telegram real delivery requires configured redacted credential metadata.',
      providerResponse: createProviderResponse('credential_missing', false, {
        message: 'Channel credential posture is not configured.'
      }),
      providerRequest: {
        ...bodyPreview,
        credentialReference: null,
        missing: ['channel_credential']
      }
    };
  }

  if (input.channel?.platform === 'telegram' && !credentialReference) {
    return {
      status: 'skipped' as const,
      dryRun: false,
      mode: 'credential_reference_missing',
      realDeliveryReady: false,
      externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
      releaseUrl: null,
      message: 'Telegram real delivery requires a telegramBotTokenEnv credential reference.',
      providerResponse: createProviderResponse('credential_missing', false, {
        message: 'Telegram credential env reference is missing from channel settings.'
      }),
      providerRequest: {
        ...bodyPreview,
        credentialReference: null,
        missing: ['telegramBotTokenEnv']
      }
    };
  }

  if (input.channel?.platform === 'telegram' && adapterMode === 'real_send') {
    if (typeof credentialReference !== 'string') {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'credential_reference_missing',
        realDeliveryReady: false,
        externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: 'Telegram real delivery requires a telegramBotTokenEnv credential reference.',
        providerResponse: createProviderResponse('credential_missing', false, {
          message: 'Telegram credential env reference is missing from channel settings.'
        }),
        providerRequest: {
          ...bodyPreview,
          credentialReference: null,
          missing: ['telegramBotTokenEnv']
        }
      };
    }

    const telegramPayload = createTelegramSendPayload(input.channel, input.platformItems);
    if (!telegramPayload.chatId) {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'telegram_chat_missing',
        realDeliveryReady: false,
        externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: 'Telegram real delivery requires a channel account handle or chat id.',
        providerResponse: createProviderResponse('validation', false, {
          message: 'Telegram chat id is missing.'
        }),
        providerRequest: {
          ...bodyPreview,
          credentialReference,
          missing: ['telegram_chat_id'],
          textBytes: telegramPayload.textBytes
        }
      };
    }

    if (process.env.MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED !== 'true') {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'real_send_disabled',
        realDeliveryReady: false,
        externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: 'Telegram real send function is wired but disabled by MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED.',
        providerResponse: createProviderResponse('rollout_disabled', false, {
          message: 'Telegram real-send rollout gate is disabled.'
        }),
        providerRequest: {
          ...bodyPreview,
          credentialReference,
          chatId: telegramPayload.chatId,
          textBytes: telegramPayload.textBytes,
          missing: ['MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED']
        }
      };
    }

    const credentialEnvName = credentialReference;
    const token = process.env[credentialEnvName];
    if (!token) {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'credential_env_missing',
        realDeliveryReady: false,
        externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: `Telegram credential env ${credentialEnvName} is not available to the API process.`,
        providerResponse: createProviderResponse('credential_missing', false, {
          message: `Telegram credential env ${credentialEnvName} is not available to the API process.`
        }),
        providerRequest: {
          ...bodyPreview,
          credentialReference: credentialEnvName,
          chatId: telegramPayload.chatId,
          textBytes: telegramPayload.textBytes,
          missing: [credentialEnvName]
        }
      };
    }

    const sendResult = await sendTelegramMessage({
      chatId: telegramPayload.chatId,
      text: telegramPayload.text,
      token
    });

    if (!sendResult.ok) {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'real_send_failed',
        realDeliveryReady: true,
        externalId: `${input.provider.adapter.id}:failed:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: sendResult.providerResponse.message ?? 'Telegram real send failed.',
        providerResponse: sendResult.providerResponse,
        providerRequest: {
          ...bodyPreview,
          credentialReference,
          chatId: telegramPayload.chatId,
          textBytes: telegramPayload.textBytes
        }
      };
    }

    return {
      status: 'delivered' as const,
      dryRun: false,
      mode: 'real_send',
      realDeliveryReady: true,
      externalId: `${input.provider.adapter.id}:message:${sendResult.messageId}`,
      releaseUrl: telegramPayload.publicHandle
        ? `https://t.me/${telegramPayload.publicHandle}/${sendResult.messageId}`
        : null,
      message: 'Telegram real send completed through the official Bot API.',
      providerResponse: createProviderResponse('delivered', false, {
        statusCode: sendResult.statusCode,
        message: 'Telegram Bot API accepted the message.'
      }),
      providerRequest: {
        ...bodyPreview,
        credentialReference,
        chatId: telegramPayload.chatId,
        textBytes: telegramPayload.textBytes,
        telegramMessageId: sendResult.messageId
      }
    };
  }

  return {
    status: 'skipped' as const,
    dryRun: false,
    mode: adapterMode ?? 'real_send_disabled',
    realDeliveryReady: false,
    externalId: `${input.provider.adapter.id}:blocked:${input.jobId.slice(0, 8)}`,
    releaseUrl: null,
    message: deliveryMode.message,
    providerResponse: createProviderResponse('rollout_disabled', false, {
      message: deliveryMode.message
    }),
    providerRequest: {
      ...bodyPreview,
      credentialReference,
      mock: false
    }
  };
}

function createProviderRequestPreview(
  channel: PublishJobForProviderPreflight['channel'],
  adapter: string,
  platformItems: Array<{ platform: ChannelPlatform; title: string; body: string }> = []
) {
  const platform = channel?.platform ?? platformItems[0]?.platform ?? null;
  const executionPlan = platform
    ? listChannelProviderExecutionQueue().items.find((item) => item.providerId === platform)
    : null;
  const implementation = platform ? getChannelProvider(platform).implementation : null;

  return {
    adapter,
    platform,
    channelId: channel?.id ?? null,
    accountHandle: channel?.accountHandle ?? null,
    plaintextCredentialIncluded: false,
    payloadPlan: createProviderPayloadPlan(platform, platformItems),
    providerImplementation: implementation
      ? {
          family: implementation.family,
          phase: implementation.phase,
          status: implementation.status,
          nextAction: implementation.nextAction,
          smokeStrategy: implementation.smokeStrategy
        }
      : null,
    providerExecutionPlan: executionPlan
      ? {
          rank: executionPlan.rank,
          currentBoundary: executionPlan.currentBoundary,
          nextMilestone: executionPlan.nextMilestone,
          recommendedAction: executionPlan.recommendedAction,
          smokeStrategy: executionPlan.smokeStrategy,
          blockers: executionPlan.blockers
        }
      : null
  };
}

function createProviderPayloadPlan(
  platform: ChannelPlatform | null,
  platformItems: Array<{ platform: ChannelPlatform; title: string; body: string }>
): ProviderPayloadPlan {
  const title = platformItems[0]?.title ?? '';
  const body = platformItems[0]?.body ?? '';
  const text = [title, body].filter(Boolean).join('\n\n');
  const preview = {
    itemCount: platformItems.length,
    titleBytes: Buffer.byteLength(title, 'utf8'),
    bodyBytes: Buffer.byteLength(body, 'utf8'),
    textBytes: Buffer.byteLength(text, 'utf8'),
    hasMedia: false
  };

  const defaults = {
    requiredFields: ['text'],
    optionalFields: ['media', 'link', 'scheduled_at'],
    mediaPolicy: 'Manual package may include optional media until the provider API rollout is reviewed.',
    preview
  };

  switch (platform) {
    case 'telegram':
      return {
        kind: 'chat_message',
        endpointHint: 'Telegram Bot API sendMessage',
        ...defaults,
        requiredFields: ['chat_id', 'text'],
        optionalFields: ['parse_mode', 'disable_web_page_preview', 'media_group'],
        mediaPolicy: 'Text delivery is wired first; media groups stay in manual handoff until reviewed.',
        notes: ['Uses channel handle or telegramChatId setting as the destination.']
      };
    case 'slack':
      return {
        kind: 'incoming_webhook_message',
        endpointHint: 'Slack Incoming Webhook',
        ...defaults,
        requiredFields: ['text'],
        optionalFields: ['blocks', 'attachments', 'thread_ts'],
        mediaPolicy: 'Webhook text is the first supported shape; files remain manual.',
        notes: ['Webhook URL is read only from the referenced API environment variable.']
      };
    case 'discord':
      return {
        kind: 'incoming_webhook_message',
        endpointHint: 'Discord Webhook execute',
        ...defaults,
        requiredFields: ['content'],
        optionalFields: ['embeds', 'allowed_mentions', 'attachments'],
        mediaPolicy: 'Webhook text/embed payloads are planned first; binary attachments remain manual.',
        notes: ['Allowed mentions should be constrained before live rollout.']
      };
    case 'x':
      return {
        kind: 'post_or_thread',
        endpointHint: 'X API v2 posts',
        ...defaults,
        requiredFields: ['text'],
        optionalFields: ['media_ids', 'reply_settings', 'quote_tweet_id'],
        mediaPolicy: 'Media upload and thread splitting are planned as separate rollout steps.',
        notes: ['Current validation keeps body near the 280 character single-post boundary.']
      };
    case 'threads':
      return {
        kind: 'text_or_media_container',
        endpointHint: 'Threads API media container publish',
        ...defaults,
        requiredFields: ['text_or_media_container'],
        optionalFields: ['image_url', 'video_url', 'reply_to_id'],
        mediaPolicy: 'Container creation/publish remains dry-run until Threads live rollout.',
        notes: ['Opening line and link card preview should be reviewed before publish.']
      };
    case 'linkedin':
    case 'linkedin_page':
      return {
        kind: platform === 'linkedin_page' ? 'organization_ugc_post' : 'member_ugc_post',
        endpointHint: 'LinkedIn UGC Posts API',
        ...defaults,
        requiredFields: ['author', 'commentary', 'visibility'],
        optionalFields: ['media', 'article_link', 'document'],
        mediaPolicy: 'Text/link post is the first adapter target; document/video upload remains staged.',
        notes: ['Author should resolve to a member URN or organization URN during OAuth rollout.']
      };
    case 'facebook_page':
      return {
        kind: 'page_feed_post',
        endpointHint: 'Facebook Graph API page feed',
        ...defaults,
        requiredFields: ['page_id', 'message'],
        optionalFields: ['link', 'attached_media', 'published'],
        mediaPolicy: 'Page feed text/link is planned before reels or multi-media publishing.',
        notes: ['Page role and Meta policy checks remain manual before live rollout.']
      };
    case 'instagram':
      return {
        kind: 'media_container',
        endpointHint: 'Instagram Graph API media publish',
        ...defaults,
        requiredFields: ['media_url', 'caption'],
        optionalFields: ['children', 'cover_url', 'location_id'],
        mediaPolicy: 'Media asset is required for real Instagram publishing; dry-run records text shape only.',
        notes: ['Carousel/Reel/Story asset checks should happen before live rollout.']
      };
    case 'youtube':
      return {
        kind: 'video_or_community_post',
        endpointHint: 'YouTube Data API videos.insert/community post handoff',
        ...defaults,
        requiredFields: ['title', 'description', 'privacy_status'],
        optionalFields: ['thumbnail', 'playlist_id', 'tags', 'made_for_kids'],
        mediaPolicy: 'Video upload requires a reviewed resumable upload rollout.',
        notes: ['Token refresh readiness is checked before dry-run delivery.']
      };
    case 'tiktok':
    case 'douyin':
      return {
        kind: 'short_video_post',
        endpointHint: `${platformPublishRules[platform].displayName} content posting API`,
        ...defaults,
        requiredFields: ['video_asset', 'caption'],
        optionalFields: ['cover_frame', 'privacy_level', 'disclosure', 'music_rights'],
        mediaPolicy: 'Short-video binary upload remains manual until provider-specific review.',
        notes: ['Caption, rights, cover, and privacy need explicit operator review.']
      };
    case 'reddit':
    case 'lemmy':
      return {
        kind: 'community_submission',
        endpointHint: `${platformPublishRules[platform].displayName} community post API`,
        ...defaults,
        requiredFields: ['community', 'title', 'kind'],
        optionalFields: ['body', 'url', 'flair_id', 'nsfw'],
        mediaPolicy: 'Community rules and post type must be selected before real submission.',
        notes: ['Subreddit/community moderation rules are part of preflight, not automation.']
      };
    case 'mastodon':
    case 'bluesky':
    case 'farcaster':
    case 'warpcast':
    case 'nostr':
      return {
        kind: 'social_status',
        endpointHint: `${platformPublishRules[platform].displayName} status/post API`,
        ...defaults,
        requiredFields: ['text'],
        optionalFields: ['reply_to', 'embed', 'media', 'visibility'],
        mediaPolicy: 'Text status is the first planned adapter target; media and reply threading stay staged.',
        notes: ['Instance/client-specific limits may differ from MaxSocial default validation.']
      };
    case 'pinterest':
      return {
        kind: 'pin',
        endpointHint: 'Pinterest API pins',
        ...defaults,
        requiredFields: ['board_id', 'title', 'media_source'],
        optionalFields: ['description', 'link', 'alt_text'],
        mediaPolicy: 'Vertical creative is required for real pin publishing.',
        notes: ['Destination URL and board should be confirmed in handoff.']
      };
    case 'wordpress':
      return {
        kind: 'cms_post',
        endpointHint: 'WordPress REST API posts',
        ...defaults,
        requiredFields: ['title', 'content', 'status'],
        optionalFields: ['slug', 'excerpt', 'categories', 'featured_media'],
        mediaPolicy: 'Featured media upload remains staged; text post payload is planned first.',
        notes: ['Slug/category/canonical review stays in manual checklist.']
      };
    case 'medium':
      return {
        kind: 'story',
        endpointHint: 'Medium publication post API',
        ...defaults,
        requiredFields: ['title', 'content', 'content_format', 'publish_status'],
        optionalFields: ['tags', 'canonical_url', 'license'],
        mediaPolicy: 'Hero image and embeds remain manual until content-format rollout.',
        notes: ['Publication/profile destination is selected at channel setup.']
      };
    case 'devto':
    case 'hashnode':
      return {
        kind: 'developer_article',
        endpointHint: `${platformPublishRules[platform].displayName} article API`,
        ...defaults,
        requiredFields: ['title', 'markdown_body'],
        optionalFields: ['tags', 'canonical_url', 'cover_image', 'organization_or_publication'],
        mediaPolicy: 'Markdown article is planned first; image upload remains staged.',
        notes: ['Code blocks and canonical URL should be previewed before publishing.']
      };
    case 'google_business':
      return {
        kind: 'local_business_update',
        endpointHint: 'Google Business Profile local posts',
        ...defaults,
        requiredFields: ['location_id', 'summary'],
        optionalFields: ['call_to_action', 'media', 'event', 'offer'],
        mediaPolicy: 'Image and CTA validation stays in preflight before live rollout.',
        notes: ['Location ownership and local policy checks must be reviewed.']
      };
    case 'dribbble':
      return {
        kind: 'shot',
        endpointHint: 'Dribbble shots API',
        ...defaults,
        requiredFields: ['title', 'image_or_video'],
        optionalFields: ['description', 'tags', 'project_id'],
        mediaPolicy: 'Shot creative is required for real delivery; text-only dry-run is a planning shell.',
        notes: ['Crop, tags, and project link are manual handoff items.']
      };
    case 'vk':
    case 'facebook':
    case 'mewe':
    case 'skool':
    case 'moltbook':
    case 'whop':
      return {
        kind: 'community_post',
        endpointHint: `${platformPublishRules[platform].displayName} community publishing API`,
        ...defaults,
        requiredFields: ['destination', 'text'],
        optionalFields: ['media', 'link', 'audience'],
        mediaPolicy: 'Community destination and attachment support remain manual until reviewed.',
        notes: ['Audience and moderation context should be confirmed before live publish.']
      };
    case 'kick':
    case 'twitch':
      return {
        kind: 'stream_announcement',
        endpointHint: `${platformPublishRules[platform].displayName} channel update API`,
        ...defaults,
        requiredFields: ['channel', 'title_or_announcement'],
        optionalFields: ['schedule', 'category', 'thumbnail', 'cta_link'],
        mediaPolicy: 'Stream assets and live timing remain manual until provider rollout.',
        notes: ['Category and schedule must be checked against the native platform.']
      };
    case 'listmonk':
      return {
        kind: 'email_campaign',
        endpointHint: 'Listmonk campaign API',
        ...defaults,
        requiredFields: ['subject', 'body', 'list_ids'],
        optionalFields: ['from_email', 'template_id', 'send_at'],
        mediaPolicy: 'HTML/text preview and unsubscribe footer are required before live send.',
        notes: ['Consent and suppression-list checks are mandatory before rollout.']
      };
    case 'xiaohongshu':
    case 'wechat_official':
    case 'wechat_channels':
    case 'bilibili':
      return {
        kind: 'manual_cn_platform_package',
        endpointHint: `${platformPublishRules[platform].displayName} native editor handoff`,
        ...defaults,
        requiredFields: ['title', 'body', 'native_editor_review'],
        optionalFields: ['cover', 'tags', 'media', 'source_settings'],
        mediaPolicy: 'These platforms remain manual package boundaries for MVP.',
        notes: ['Native editor preview is the source of truth before any API rollout.']
      };
    default:
      return {
        kind: 'generic_publish_payload',
        endpointHint: 'MaxSocial manual package handoff',
        ...defaults,
        notes: ['No provider-specific live adapter is active for this platform yet.']
      };
  }
}

function createProviderResponse(
  category: ProviderResponseCategory,
  retryable: boolean,
  details: Omit<ProviderResponseObservation, 'category' | 'retryable'> = {}
): ProviderResponseObservation {
  return {
    category,
    retryable,
    ...details
  };
}

function getIncomingWebhookAdapter(
  platform: ChannelPlatform | null | undefined
): IncomingWebhookAdapter | null {
  if (platform === 'slack') {
    return {
      platform: 'slack',
      name: 'Slack',
      credentialSettingKey: 'slackWebhookUrlEnv',
      rolloutGateEnv: 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED',
      releasePathSegment: 'slack',
      successResponse: 'slack_ok'
    };
  }

  if (platform === 'discord') {
    return {
      platform: 'discord',
      name: 'Discord',
      credentialSettingKey: 'discordWebhookUrlEnv',
      rolloutGateEnv: 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED',
      releasePathSegment: 'discord',
      successResponse: 'http_2xx'
    };
  }

  return null;
}

async function runIncomingWebhookDeliveryAdapter(input: {
  adapter: IncomingWebhookAdapter;
  adapterId: string;
  adapterMode: string | null;
  bodyPreview: ReturnType<typeof createProviderRequestPreview>;
  credentialReady: boolean;
  credentialReference: string | null;
  jobId: string;
  platformItems: Array<{ title: string; body: string }>;
}) {
  if (input.adapterMode === 'mock_success') {
    const payload = createIncomingWebhookPayload(input.platformItems);

    return {
      status: 'delivered' as const,
      dryRun: false,
      mode: 'mock_success',
      realDeliveryReady: false,
      externalId: `${input.adapterId}:mock:${input.jobId.slice(0, 8)}`,
      releaseUrl: `https://maxsocial.local/external-delivery/${input.adapter.releasePathSegment}/${input.jobId}`,
      message: `${input.adapter.name} adapter mock success completed without external network delivery.`,
      providerResponse: createProviderResponse('mock_delivered', false, {
        message: `Mock adapter completed without contacting ${input.adapter.name}.`
      }),
      providerRequest: {
        ...input.bodyPreview,
        mock: true,
        textBytes: payload.textBytes
      }
    };
  }

  if (!input.credentialReady) {
    return {
      status: 'skipped' as const,
      dryRun: false,
      mode: 'credential_not_ready',
      realDeliveryReady: false,
      externalId: `${input.adapterId}:blocked:${input.jobId.slice(0, 8)}`,
      releaseUrl: null,
      message: `${input.adapter.name} real delivery requires configured redacted credential metadata.`,
      providerResponse: createProviderResponse('credential_missing', false, {
        message: 'Channel credential posture is not configured.'
      }),
      providerRequest: {
        ...input.bodyPreview,
        credentialReference: null,
        missing: ['channel_credential']
      }
    };
  }

  if (!input.credentialReference) {
    return {
      status: 'skipped' as const,
      dryRun: false,
      mode: 'credential_reference_missing',
      realDeliveryReady: false,
      externalId: `${input.adapterId}:blocked:${input.jobId.slice(0, 8)}`,
      releaseUrl: null,
      message: `${input.adapter.name} real delivery requires a ${input.adapter.credentialSettingKey} credential reference.`,
      providerResponse: createProviderResponse('credential_missing', false, {
        message: `${input.adapter.name} webhook env reference is missing from channel settings.`
      }),
      providerRequest: {
        ...input.bodyPreview,
        credentialReference: null,
        missing: [input.adapter.credentialSettingKey]
      }
    };
  }

  if (input.adapterMode === 'real_send') {
    const payload = createIncomingWebhookPayload(input.platformItems);
    if (process.env[input.adapter.rolloutGateEnv] !== 'true') {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'real_send_disabled',
        realDeliveryReady: false,
        externalId: `${input.adapterId}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: `${input.adapter.name} real send function is wired but disabled by ${input.adapter.rolloutGateEnv}.`,
        providerResponse: createProviderResponse('rollout_disabled', false, {
          message: `${input.adapter.name} real-send rollout gate is disabled.`
        }),
        providerRequest: {
          ...input.bodyPreview,
          credentialReference: input.credentialReference,
          textBytes: payload.textBytes,
          missing: [input.adapter.rolloutGateEnv]
        }
      };
    }

    const webhookUrl = process.env[input.credentialReference];
    if (!webhookUrl) {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'credential_env_missing',
        realDeliveryReady: false,
        externalId: `${input.adapterId}:blocked:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: `${input.adapter.name} webhook env ${input.credentialReference} is not available to the API process.`,
        providerResponse: createProviderResponse('credential_missing', false, {
          message: `${input.adapter.name} webhook env ${input.credentialReference} is not available to the API process.`
        }),
        providerRequest: {
          ...input.bodyPreview,
          credentialReference: input.credentialReference,
          textBytes: payload.textBytes,
          missing: [input.credentialReference]
        }
      };
    }

    const sendResult = await sendIncomingWebhook({
      adapter: input.adapter,
      text: payload.text,
      webhookUrl
    });

    if (!sendResult.ok) {
      return {
        status: 'skipped' as const,
        dryRun: false,
        mode: 'real_send_failed',
        realDeliveryReady: true,
        externalId: `${input.adapterId}:failed:${input.jobId.slice(0, 8)}`,
        releaseUrl: null,
        message: sendResult.providerResponse.message ?? `${input.adapter.name} real send failed.`,
        providerResponse: sendResult.providerResponse,
        providerRequest: {
          ...input.bodyPreview,
          credentialReference: input.credentialReference,
          textBytes: payload.textBytes
        }
      };
    }

    return {
      status: 'delivered' as const,
      dryRun: false,
      mode: 'real_send',
      realDeliveryReady: true,
      externalId: `${input.adapterId}:message:${input.jobId.slice(0, 8)}`,
      releaseUrl: null,
      message: `${input.adapter.name} real send completed through the incoming webhook.`,
      providerResponse: createProviderResponse('delivered', false, {
        statusCode: sendResult.statusCode,
        message: `${input.adapter.name} incoming webhook accepted the message.`
      }),
      providerRequest: {
        ...input.bodyPreview,
        credentialReference: input.credentialReference,
        textBytes: payload.textBytes
      }
    };
  }

  return {
    status: 'skipped' as const,
    dryRun: false,
    mode: input.adapterMode ?? 'real_send_disabled',
    realDeliveryReady: false,
    externalId: `${input.adapterId}:blocked:${input.jobId.slice(0, 8)}`,
    releaseUrl: null,
    message: `${input.adapter.name} real external publishing is not enabled for this adapter; delivery was skipped safely.`,
    providerResponse: createProviderResponse('rollout_disabled', false, {
      message: `${input.adapter.name} real external publishing is not enabled for this adapter.`
    }),
    providerRequest: {
      ...input.bodyPreview,
      credentialReference: input.credentialReference,
      mock: false
    }
  };
}

function getProviderCredentialReference(
  platform: ChannelPlatform | null | undefined,
  settings: Prisma.JsonValue | null
) {
  if (platform === 'slack') {
    return getSettingsString(settings, 'slackWebhookUrlEnv');
  }

  if (platform === 'discord') {
    return getSettingsString(settings, 'discordWebhookUrlEnv');
  }

  if (platform === 'telegram') {
    return getSettingsString(settings, 'telegramBotTokenEnv') ?? 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
  }

  return null;
}

function createIncomingWebhookPayload(platformItems: Array<{ title: string; body: string }>) {
  const firstItem = platformItems[0];
  const text = [firstItem?.title, firstItem?.body].filter(Boolean).join('\n\n').slice(0, 3000);

  return {
    text,
    textBytes: Buffer.byteLength(text, 'utf8')
  };
}

function createTelegramSendPayload(
  channel: PublishJobForProviderPreflight['channel'],
  platformItems: Array<{ title: string; body: string }>
) {
  const firstItem = platformItems[0];
  const text = [firstItem?.title, firstItem?.body].filter(Boolean).join('\n\n').slice(0, 4096);
  const accountHandle = channel?.accountHandle?.trim() ?? '';
  const publicHandle = accountHandle.startsWith('@') ? accountHandle.slice(1) : null;
  const chatId = accountHandle || channel?.settings && getSettingsString(channel.settings, 'telegramChatId');

  return {
    chatId: chatId || null,
    publicHandle,
    text,
    textBytes: Buffer.byteLength(text, 'utf8')
  };
}

async function sendIncomingWebhook(input: {
  adapter: IncomingWebhookAdapter;
  text: string;
  webhookUrl: string;
}) {
  try {
    const response = await fetch(input.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: input.text }),
      signal: AbortSignal.timeout(10_000)
    });
    const text = await response.text();
    const accepted =
      input.adapter.successResponse === 'slack_ok'
        ? response.ok && text.trim() === 'ok'
        : response.status >= 200 && response.status < 300;

    if (!accepted) {
      return {
        ok: false as const,
        providerResponse: classifyIncomingWebhookFailure({
          adapterName: input.adapter.name,
          statusCode: response.status,
          description: text.trim() || `${input.adapter.name} incoming webhook delivery failed.`,
          retryAfterSeconds: getRetryAfterSeconds(response.headers.get('retry-after'))
        })
      };
    }

    return {
      ok: true as const,
      statusCode: response.status
    };
  } catch (error) {
    return {
      ok: false as const,
      providerResponse: createProviderResponse('provider_unavailable', true, {
        errorCode: error instanceof Error ? error.name : `${input.adapter.platform}_network_error`,
        message: `${input.adapter.name} incoming webhook request failed before a provider response was received.`
      })
    };
  }
}

async function sendTelegramMessage(input: { chatId: string; text: string; token: string }) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${input.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: input.chatId,
        text: input.text
      }),
      signal: AbortSignal.timeout(10_000)
    });
    const text = await response.text();
    const body = parseProviderJson(text);

    if (!response.ok || body?.ok !== true) {
      return {
        ok: false as const,
        providerResponse: classifyTelegramProviderFailure({
          statusCode: response.status,
          errorCode: getProviderErrorCode(body),
          description: getProviderDescription(body),
          retryAfterSeconds: getTelegramRetryAfterSeconds(body)
        })
      };
    }

    const result = getProviderObject(body, 'result');
    const messageId = typeof result?.message_id === 'number' ? result.message_id : null;
    if (messageId === null) {
      return {
        ok: false as const,
        providerResponse: createProviderResponse('provider_error', true, {
          statusCode: response.status,
          message: 'Telegram Bot API did not return a message id.'
        })
      };
    }

    return {
      ok: true as const,
      messageId,
      statusCode: response.status
    };
  } catch (error) {
    return {
      ok: false as const,
      providerResponse: createProviderResponse('provider_unavailable', true, {
        errorCode: error instanceof Error ? error.name : 'telegram_network_error',
        message: 'Telegram Bot API request failed before a provider response was received.'
      })
    };
  }
}

function classifyIncomingWebhookFailure(input: {
  adapterName: string;
  statusCode: number;
  description?: string;
  retryAfterSeconds?: number;
}): ProviderResponseObservation {
  const message = input.description ?? `${input.adapterName} incoming webhook delivery failed.`;

  if (input.statusCode === 429) {
    return createProviderResponse('rate_limited', true, {
      statusCode: input.statusCode,
      retryAfterSeconds: input.retryAfterSeconds,
      message
    });
  }

  if (input.statusCode === 401 || input.statusCode === 403 || input.statusCode === 404) {
    return createProviderResponse('credential_missing', false, {
      statusCode: input.statusCode,
      message
    });
  }

  if (input.statusCode >= 400 && input.statusCode < 500) {
    return createProviderResponse('validation', false, {
      statusCode: input.statusCode,
      message
    });
  }

  if (input.statusCode >= 500) {
    return createProviderResponse('provider_unavailable', true, {
      statusCode: input.statusCode,
      message
    });
  }

  return createProviderResponse('provider_error', true, {
    statusCode: input.statusCode,
    message
  });
}

function parseProviderJson(text: string) {
  if (!text) {
    return null;
  }

  try {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function classifyTelegramProviderFailure(input: {
  statusCode: number;
  errorCode?: string;
  description?: string;
  retryAfterSeconds?: number;
}): ProviderResponseObservation {
  const message = input.description ?? 'Telegram Bot API sendMessage failed.';

  if (input.statusCode === 429) {
    return createProviderResponse('rate_limited', true, {
      statusCode: input.statusCode,
      errorCode: input.errorCode,
      retryAfterSeconds: input.retryAfterSeconds,
      message
    });
  }

  if (input.statusCode === 401 || input.statusCode === 403) {
    return createProviderResponse('credential_missing', false, {
      statusCode: input.statusCode,
      errorCode: input.errorCode,
      message
    });
  }

  if (input.statusCode >= 400 && input.statusCode < 500) {
    return createProviderResponse('validation', false, {
      statusCode: input.statusCode,
      errorCode: input.errorCode,
      message
    });
  }

  if (input.statusCode >= 500) {
    return createProviderResponse('provider_unavailable', true, {
      statusCode: input.statusCode,
      errorCode: input.errorCode,
      message
    });
  }

  return createProviderResponse('provider_error', true, {
    statusCode: input.statusCode,
    errorCode: input.errorCode,
    message
  });
}

function getProviderObject(body: Record<string, unknown> | null, key: string) {
  const value = body?.[key];
  return isRecord(value) ? value : null;
}

function getProviderString(body: Record<string, unknown> | null, key: string) {
  const value = body?.[key];
  return typeof value === 'string' ? value : null;
}

function getProviderBoolean(body: Record<string, unknown> | null, key: string) {
  const value = body?.[key];
  return typeof value === 'boolean' ? value : null;
}

function getProviderNumber(body: Record<string, unknown> | null, key: string) {
  const value = body?.[key];
  return typeof value === 'number' ? value : null;
}

function getProviderStringArray(body: Record<string, unknown> | null, key: string) {
  const value = body?.[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function publishExternalDeliveryActionForResult(result: {
  dryRun: boolean;
  mode: string;
  realDeliveryReady: boolean;
  status: 'delivered' | 'skipped';
}) {
  if (result.dryRun) {
    return 'publish_job.external_delivery_dry_run';
  }

  if (result.mode === 'mock_success') {
    return 'publish_job.external_delivery_mock_run';
  }

  if (result.status === 'delivered' && result.realDeliveryReady) {
    return 'publish_job.external_delivery_live_run';
  }

  return 'publish_job.external_delivery_safe_skip';
}

function isExternalDeliveryAuditAction(action: string) {
  return [
    'publish_job.external_delivery_dry_run',
    'publish_job.external_delivery_mock_run',
    'publish_job.external_delivery_safe_skip',
    'publish_job.external_delivery_live_run'
  ].includes(action);
}

function createPublishJobProviderDiagnosticsContext(
  auditEvents: Array<{ action: string; metadata: Prisma.JsonValue | null }>
) {
  const externalDeliveryEvent = auditEvents.find(
    (event) => isExternalDeliveryAuditAction(event.action) && isRecord(event.metadata)
  );

  if (!externalDeliveryEvent || !isRecord(externalDeliveryEvent.metadata)) {
    return null;
  }

  const metadata = externalDeliveryEvent.metadata;
  const providerRequest = getProviderObject(metadata, 'providerRequest');
  const providerResponse = getProviderObject(metadata, 'providerResponse');
  const providerImplementation = getProviderObject(providerRequest, 'providerImplementation');
  const providerExecutionPlan = getProviderObject(providerRequest, 'providerExecutionPlan');

  return {
    adapter: getProviderString(metadata, 'adapter') ?? getProviderString(providerRequest, 'adapter'),
    platform: getProviderString(metadata, 'platform') ?? getProviderString(providerRequest, 'platform'),
    dryRun: getProviderBoolean(metadata, 'dryRun'),
    mode: getProviderString(metadata, 'mode'),
    realDeliveryReady: getProviderBoolean(metadata, 'realDeliveryReady'),
    deliveryStatus: getProviderString(metadata, 'deliveryStatus'),
    plaintextCredentialIncluded: getProviderBoolean(providerRequest, 'plaintextCredentialIncluded'),
    providerResponse: providerResponse
      ? {
          category: getProviderString(providerResponse, 'category'),
          retryable: getProviderBoolean(providerResponse, 'retryable'),
          statusCode: getProviderNumber(providerResponse, 'statusCode'),
          errorCode: getProviderString(providerResponse, 'errorCode'),
          retryAfterSeconds: getProviderNumber(providerResponse, 'retryAfterSeconds'),
          message: getProviderString(providerResponse, 'message')
        }
      : null,
    providerImplementation: providerImplementation
      ? {
          family: getProviderString(providerImplementation, 'family'),
          phase: getProviderString(providerImplementation, 'phase'),
          status: getProviderString(providerImplementation, 'status'),
          nextAction: getProviderString(providerImplementation, 'nextAction'),
          smokeStrategy: getProviderString(providerImplementation, 'smokeStrategy')
        }
      : null,
    providerExecutionPlan: providerExecutionPlan
      ? {
          rank: getProviderNumber(providerExecutionPlan, 'rank'),
          currentBoundary: getProviderString(providerExecutionPlan, 'currentBoundary'),
          nextMilestone: getProviderString(providerExecutionPlan, 'nextMilestone'),
          recommendedAction: getProviderString(providerExecutionPlan, 'recommendedAction'),
          smokeStrategy: getProviderString(providerExecutionPlan, 'smokeStrategy'),
          blockers: getProviderStringArray(providerExecutionPlan, 'blockers')
        }
      : null
  };
}

function getProviderErrorCode(body: Record<string, unknown> | null) {
  const value = body?.error_code;
  if (typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  return undefined;
}

function getProviderDescription(body: Record<string, unknown> | null) {
  return typeof body?.description === 'string' ? body.description : undefined;
}

function getTelegramRetryAfterSeconds(body: Record<string, unknown> | null) {
  const parameters = getProviderObject(body, 'parameters');
  return typeof parameters?.retry_after === 'number' ? parameters.retry_after : undefined;
}

function getRetryAfterSeconds(value: string | null) {
  if (!value) {
    return undefined;
  }

  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function getSettingsBoolean(settings: Prisma.JsonValue | null, key: string) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return null;
  }

  const value = (settings as Record<string, unknown>)[key];
  if (typeof value === 'boolean') {
    return value;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return null;
}

function getSettingsString(settings: Prisma.JsonValue | null, key: string) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return null;
  }

  const value = (settings as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

function createProviderPreflightRunbook(input: {
  adapter: string;
  channel: PublishJobForProviderPreflight['channel'];
  externalDeliveryReady: boolean;
  packageStatus: string;
  platformItems: Array<{ platform: ChannelPlatform; title: string; body: string }>;
  providerCatalog?: {
    rolloutStage: 'dry_run_adapter' | 'manual_package_boundary';
    contentTypes: string[];
    publishingSurfaces: string[];
    assetRequirements: string[];
    limits: string[];
    handoffChecklist: string[];
  };
  providerExecution?: ReturnType<typeof listChannelProviderExecutionQueue>['items'][number] | null;
  providerImplementation?: ReturnType<typeof getChannelProvider>['implementation'];
  providerName: string;
  tokenRefreshReady: boolean;
  tokenRefreshRequired: boolean;
}) {
  const payloadPlan = createProviderPayloadPlan(
    input.channel?.platform ?? input.platformItems[0]?.platform ?? null,
    input.platformItems
  );

  return {
    mode: 'dry_run_preflight',
    provider: input.providerName,
    adapter: input.adapter,
    platform: input.channel?.platform ?? null,
    externalDeliveryReady: input.externalDeliveryReady,
    tokenRefreshRequired: input.tokenRefreshRequired,
    tokenRefreshReady: input.tokenRefreshReady,
    packageStatus: input.packageStatus,
    payload: {
      itemCount: input.platformItems.length,
      titles: input.platformItems.map((item) => item.title).slice(0, 5),
      bodyBytes: input.platformItems.reduce((total, item) => total + Buffer.byteLength(item.body, 'utf8'), 0)
    },
    payloadPlan,
    providerCatalog: input.providerCatalog
      ? {
          rolloutStage: input.providerCatalog.rolloutStage,
          contentTypes: input.providerCatalog.contentTypes,
          publishingSurfaces: input.providerCatalog.publishingSurfaces,
          assetRequirements: input.providerCatalog.assetRequirements,
          limits: input.providerCatalog.limits
        }
      : null,
    providerImplementation: input.providerImplementation
      ? {
          family: input.providerImplementation.family,
          phase: input.providerImplementation.phase,
          status: input.providerImplementation.status,
          nextAction: input.providerImplementation.nextAction,
          smokeStrategy: input.providerImplementation.smokeStrategy
        }
      : null,
    providerExecutionPlan: input.providerExecution
      ? {
          rank: input.providerExecution.rank,
          currentBoundary: input.providerExecution.currentBoundary,
          nextMilestone: input.providerExecution.nextMilestone,
          recommendedAction: input.providerExecution.recommendedAction,
          smokeStrategy: input.providerExecution.smokeStrategy,
          blockers: input.providerExecution.blockers
        }
      : null,
    steps: [
      'Verify package payload and channel identity.',
      input.tokenRefreshRequired ? 'Refresh OAuth token before delivery.' : 'Confirm token refresh is not required.',
      'Run provider-specific validation in dry-run mode.',
      'Send through external provider only after this preflight is ready and reviewed.',
      'Record external ID and release URL after successful delivery.'
    ]
  };
}

function createChannelHealth(channel: ChannelForHealth, recentJobs: PublishJobForHealth[]) {
  const failedJobs = recentJobs.filter((job) => job.status === 'failed');
  const capabilities = toChannelCapabilities(channel.capabilities);
  const isManualPath = channel.connectionMode === 'manual' || channel.publishingMode === 'manual_package';
  const accountUsable = channel.authStatus === 'connected' || channel.authStatus === 'manual';
  const automaticReady =
    channel.publishingMode === 'automatic' &&
    capabilities.automaticPublishing &&
    channel.authStatus === 'connected';
  const manualPackageReady = capabilities.manualPackage && isManualPath;

  const checks = [
    {
      key: 'account_access',
      label: channel.authStatus === 'manual' ? 'Manual account handoff is available' : 'Account connection is usable',
      passed: accountUsable
    },
    {
      key: 'publishing_path',
      label: isManualPath ? 'Manual package path is available' : 'Automatic publishing path is configured',
      passed: manualPackageReady || automaticReady
    },
    {
      key: 'credential_posture',
      label: channel.connectionMode === 'manual' ? 'No stored credential required' : 'Credential requires connected status',
      passed: channel.connectionMode === 'manual' || channel.authStatus === 'connected'
    },
    {
      key: 'recent_failures',
      label: 'No recent failed publish jobs on this channel',
      passed: failedJobs.length === 0
    }
  ];

  const status = getChannelHealthStatus(channel, checks, automaticReady, manualPackageReady);

  return {
    channel: {
      id: channel.id,
      platform: channel.platform,
      accountName: channel.accountName,
      accountHandle: channel.accountHandle,
      connectionMode: channel.connectionMode,
      publishingMode: channel.publishingMode,
      authStatus: channel.authStatus,
      credential: channel.credential
        ? {
            status: channel.credential.status,
            redactedLabel: channel.credential.redactedLabel,
            expiresAt: channel.credential.expiresAt
          }
        : null,
      virtualTeamName: channel.virtualTeam?.name ?? null
    },
    status,
    blocking: status === 'needs_reconnect' || status === 'disabled',
    checks,
    recommendedActions: createChannelHealthActions(channel, status, failedJobs.length),
    recentJobs: {
      total: recentJobs.length,
      failed: failedJobs.length,
      lastStatus: recentJobs[0]?.status ?? null
    }
  };
}

function toChannelCapabilities(value: Prisma.JsonValue) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      automaticPublishing: false,
      manualPackage: false
    };
  }

  return {
    automaticPublishing: value.automaticPublishing === true,
    manualPackage: value.manualPackage === true
  };
}

function getChannelHealthStatus(
  channel: ChannelForHealth,
  checks: Array<{ passed: boolean }>,
  automaticReady: boolean,
  manualPackageReady: boolean
): PublishingChannelHealthStatus {
  if (channel.authStatus === 'disabled') {
    return 'disabled';
  }

  if (channel.authStatus === 'reconnect_required') {
    return 'needs_reconnect';
  }

  if (automaticReady) {
    return checks.every((check) => check.passed) ? 'ready' : 'attention';
  }

  if (manualPackageReady) {
    return checks.some((check) => !check.passed) ? 'attention' : 'manual_ready';
  }

  return 'attention';
}

function createChannelHealthActions(
  channel: ChannelForHealth,
  status: PublishingChannelHealthStatus,
  failedJobCount: number
) {
  if (status === 'disabled') {
    return ['Enable the channel before scheduling or running publish jobs.'];
  }

  if (status === 'needs_reconnect') {
    return [
      'Reconnect the account or switch the channel to manual package mode.',
      'Use manual package handoff until provider credentials are confirmed.'
    ];
  }

  const actions: string[] = [];

  if (channel.publishingMode === 'manual_package') {
    actions.push('Confirm the native platform account before handoff.');
  } else {
    actions.push('Run a controlled publish job before relying on automatic delivery.');
  }

  if (failedJobCount > 0) {
    actions.push('Review failed job diagnostics before the next scheduled run.');
  }

  if (!channel.virtualTeam) {
    actions.push('Attach a virtual team so review and operations ownership are visible.');
  }

  return actions.length > 0 ? actions : ['Channel is ready for the current publishing path.'];
}

const SHORT_VIDEO_RELAXED_PLATFORMS = new Set<string>([
  'tiktok',
  'douyin',
  'instagram',
  'youtube',
  'wechat_channels',
  'bilibili',
  'xiaohongshu',
  'facebook'
]);

function validateVariant(variant: VariantForPublishing): ValidationResult {
  const issues: Array<{ severity: 'warning' | 'blocked'; message: string }> = [];
  const rule = platformPublishRules[variant.platform];
  const isShortVideoPlatform = SHORT_VIDEO_RELAXED_PLATFORMS.has(variant.platform);

  if (!isShortVideoPlatform && !variant.title.trim()) {
    issues.push({ severity: 'blocked', message: 'Title is required.' });
  }

  if (!isShortVideoPlatform && variant.body.trim().length < 80) {
    issues.push({ severity: 'warning', message: 'Body is shorter than 80 characters.' });
  }

  if (rule.minBodyLength && variant.body.trim().length < rule.minBodyLength) {
    issues.push({
      severity: 'warning',
      message: `${rule.displayName} drafts usually need at least ${rule.minBodyLength} characters.`
    });
  }

  if (rule.maxTitleLength && variant.title.length > rule.maxTitleLength) {
    issues.push({
      severity: 'warning',
      message: `${rule.displayName} titles should stay within ${rule.maxTitleLength} characters.`
    });
  }

  if (rule.maxBodyLength && variant.body.length > rule.maxBodyLength) {
    issues.push({
      severity: 'warning',
      message: `${rule.displayName} body should stay within ${rule.maxBodyLength} characters.`
    });
  }

  for (const required of rule.requiredBodyIncludes ?? []) {
    if (!variant.body.includes(required.value)) {
      issues.push({ severity: 'blocked', message: required.message });
    }
  }

  for (const warning of rule.warningWhenMissing ?? []) {
    if (variant.body.trim().length > 0 && !variant.body.includes(warning.value)) {
      issues.push({ severity: 'warning', message: warning.message });
    }
  }

  const status = issues.some((issue) => issue.severity === 'blocked')
    ? 'blocked'
    : issues.length > 0
      ? 'warning'
      : 'passed';

  return {
    status,
    checklist: [
      { key: 'title', label: 'Title present', passed: isShortVideoPlatform || Boolean(variant.title.trim()) },
      { key: 'body', label: 'Body has usable length', passed: isShortVideoPlatform || variant.body.trim().length >= 80 },
      {
        key: 'platform_fit',
        label: `${rule.displayName} readiness checked`,
        passed: !issues.some((issue) => issue.severity === 'blocked')
      },
      { key: 'manual_review', label: 'Manual review remains required', passed: false }
    ],
    issues
  };
}

function createPackageItem(
  variant: { id: string; platform: ChannelPlatform; title: string; body: string; status: string },
  validation: { status: string; checklist: Prisma.JsonValue; issues: Prisma.JsonValue | null } | undefined,
  assets: Array<{
    id: string;
    kind: string;
    filename: string;
    contentType: string;
    byteSize: number;
    storageMode: string;
    storageUrl: string | null;
    metadata: Prisma.JsonValue | null;
    role: string;
    reviewStatus: string;
  }>
) {
  const rule = platformPublishRules[variant.platform];
  const media = selectPublishAssets(variant.platform, assets);

  return {
    variantId: variant.id,
    platform: variant.platform,
    platformName: rule.displayName,
    title: variant.title,
    body: variant.body,
    reviewStatus: variant.status,
    validationStatus: validation?.status ?? 'not_validated',
    validationChecklist: validation?.checklist ?? [],
    validationIssues: validation?.issues ?? [],
    media,
    mediaStatus: media.length === 0 ? 'missing' : media.some((asset) => asset.deliveryMode === 'manual_upload') ? 'manual_upload' : 'ready',
    manualChecklist: [
      'Copy the platform-specific title and body.',
      'Confirm account identity and publish time.',
      ...rule.manualChecklist,
      'Paste the final URL back into MaxSocial after publishing.'
    ]
  };
}

export function selectPublishAssets(
  platform: ChannelPlatform,
  assets: Array<{
    id: string;
    kind: string;
    filename: string;
    contentType: string;
    byteSize: number;
    storageMode: string;
    storageUrl: string | null;
    metadata: Prisma.JsonValue | null;
    role: string;
    reviewStatus: string;
  }>
) {
  const wantsVideo = ['youtube', 'tiktok', 'douyin', 'bilibili'].includes(platform);
  const wantsImage = ['instagram', 'xiaohongshu', 'pinterest', 'dribbble'].includes(platform);
  const matching = assets.filter((asset) => {
    if (asset.reviewStatus !== 'approved' || asset.role !== 'final_video') return false;
    if (wantsVideo) return asset.kind === 'video' || asset.contentType.startsWith('video/');
    if (wantsImage) return asset.kind === 'image' || asset.kind === 'cover' || asset.contentType.startsWith('image/');
    return asset.kind === 'video' || asset.kind === 'image' || asset.kind === 'cover';
  });

  return matching.slice(0, wantsVideo ? 1 : 6).map((asset) => ({
    assetId: asset.id,
    kind: asset.kind,
    filename: asset.filename,
    contentType: asset.contentType,
    byteSize: asset.byteSize,
    storageMode: asset.storageMode,
    storageUrl: asset.storageUrl,
    deliveryMode: asset.storageUrl?.startsWith('http://') || asset.storageUrl?.startsWith('https://')
      ? 'external_url'
      : asset.storageMode === 'managed_artifact' || asset.storageUrl?.startsWith('file://')
        ? 'manual_upload'
        : 'unavailable',
    metadata: asset.metadata ?? null
  }));
}

function createManualJobChecklist(packageItems: Prisma.JsonValue) {
  if (!Array.isArray(packageItems)) {
    return ['Open the publish package', 'Copy approved content', 'Record release URL after posting'];
  }

  const checklist = new Set<string>();
  for (const item of packageItems) {
    if (
      item &&
      typeof item === 'object' &&
      'manualChecklist' in item &&
      Array.isArray(item.manualChecklist)
    ) {
      for (const entry of item.manualChecklist) {
        if (typeof entry === 'string' && entry.trim()) {
          checklist.add(entry.trim());
        }
      }
    }
  }

  if (checklist.size === 0) {
    checklist.add('Open the publish package');
    checklist.add('Copy approved content');
    checklist.add('Record release URL after posting');
  }

  return [...checklist].slice(0, 12);
}

function getPackageItems(packageItems: Prisma.JsonValue) {
  if (!Array.isArray(packageItems)) {
    return [];
  }

  return packageItems.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return [];
    }

    const record = item as Record<string, unknown>;
    if (
      typeof record.platform !== 'string' ||
      typeof record.title !== 'string' ||
      typeof record.body !== 'string' ||
      !isChannelPlatform(record.platform)
    ) {
      return [];
    }

    return [
      {
        variantId: typeof record.variantId === 'string' ? record.variantId : null,
        platform: record.platform,
        platformName:
          typeof record.platformName === 'string'
            ? record.platformName
            : platformPublishRules[record.platform].displayName,
        title: record.title,
        body: record.body
      }
    ];
  });
}

function createVariantMetricComparisons(
  snapshots: Array<
    Prisma.PublishMetricSnapshotGetPayload<{
      include: {
        publishJob: {
          include: typeof publishJobInclude;
        };
      };
    }>
  >
) {
  return snapshots
    .flatMap((snapshot) => {
      const packageItems = getPackageItems(snapshot.publishJob.publishPackage.packageItems);
      const matchedItems = snapshot.publishJob.channel
        ? packageItems.filter((item) => item.platform === snapshot.publishJob.channel?.platform)
        : packageItems;
      const items = matchedItems.length > 0 ? matchedItems : packageItems.slice(0, 1);

      return items.map((item) => ({
        variantId: item.variantId,
        platform: item.platform,
        platformName: item.platformName,
        title: item.title,
        publishJobId: snapshot.publishJobId,
        publishPackageId: snapshot.publishJob.publishPackageId,
        publishPackageTitle: snapshot.publishJob.publishPackage.title,
        channel: snapshot.publishJob.channel
          ? {
              id: snapshot.publishJob.channel.id,
              accountName: snapshot.publishJob.channel.accountName,
              accountHandle: snapshot.publishJob.channel.accountHandle
            }
          : null,
        impressions: snapshot.impressions,
        engagements: snapshot.engagements,
        clicks: snapshot.clicks,
        shares: snapshot.shares,
        comments: snapshot.comments,
        saves: snapshot.saves,
        engagementRate:
          snapshot.impressions > 0 ? Number((snapshot.engagements / snapshot.impressions).toFixed(4)) : 0,
        snapshotAt: snapshot.snapshotAt.toISOString()
      }));
    })
    .sort((left, right) => {
      if (right.engagementRate !== left.engagementRate) {
        return right.engagementRate - left.engagementRate;
      }

      return right.engagements - left.engagements;
    });
}

function isChannelPlatform(value: string): value is ChannelPlatform {
  return [
    'telegram',
    'youtube',
    'instagram',
    'facebook',
    'facebook_page',
    'threads',
    'linkedin',
    'linkedin_page',
    'reddit',
    'mastodon',
    'bluesky',
    'pinterest',
    'tiktok',
    'wordpress',
    'medium',
    'google_business',
    'dribbble',
    'slack',
    'discord',
    'lemmy',
    'farcaster',
    'warpcast',
    'nostr',
    'vk',
    'devto',
    'hashnode',
    'whop',
    'kick',
    'mewe',
    'twitch',
    'listmonk',
    'skool',
    'moltbook',
    'xiaohongshu',
    'douyin',
    'wechat_official',
    'wechat_channels',
    'bilibili',
    'x'
  ].includes(value);
}

function toStringArray(value: Prisma.JsonValue | null) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
}

function createPublishJobRecommendations(
  job: Prisma.PublishJobGetPayload<{ include: typeof publishJobInclude }>,
  manualChecklist: string[]
) {
  if (job.status === 'failed') {
    return [
      'Review the failure reason before retrying.',
      'Confirm the publish package is ready.',
      'Create a retry job after the manual handoff is updated.'
    ];
  }

  if (job.status === 'scheduled') {
    return [
      manualChecklist.length > 0 ? 'Confirm each manual handoff item before the scheduled time.' : 'Add manual handoff steps.',
      'Reschedule or cancel if the publish window changes.'
    ];
  }

  if (job.status === 'published') {
    return job.releaseUrl || job.externalId
      ? ['Verify release URL and external ID are correct.']
      : ['Record release URL and external ID for analytics follow-up.'];
  }

  if (job.status === 'cancelled') {
    return ['Create a new publish job when this package is ready again.'];
  }

  return ['Wait for the provider to finish, then refresh diagnostics.'];
}

function createPackageChecklist(
  variants: Array<{ platform: string; status: string }>,
  blockedCount: number,
  packageItems?: Array<{ platform: ChannelPlatform; mediaStatus: string }>
) {
  const platformNames = [
    ...new Set(
      variants.map((variant) =>
        isChannelPlatform(variant.platform)
          ? platformPublishRules[variant.platform].displayName
          : variant.platform
      )
    )
  ];

  return [
    { key: 'variants_selected', label: `${variants.length} variant(s) selected`, passed: variants.length > 0 },
    {
      key: 'review_approved',
      label: 'All selected variants are approved',
      passed: variants.length > 0 && variants.every((variant) => variant.status === 'approved')
    },
    { key: 'validation_clear', label: 'No blocking validation issues', passed: blockedCount === 0 },
    {
      key: 'manual_package',
      label: `Platform-specific handoff generated for ${platformNames.join(', ') || 'selected platforms'}`,
      passed: true
    },
    {
      key: 'media_assets',
      label: 'Required video or image assets are attached',
      passed: (packageItems ?? []).every((item) => !isMediaRequiredPlatform(item.platform) || item.mediaStatus !== 'missing')
    }
  ];
}

function isMediaRequiredPlatform(platform: ChannelPlatform) {
  return ['youtube', 'instagram', 'pinterest', 'tiktok', 'xiaohongshu', 'douyin', 'bilibili', 'dribbble'].includes(platform);
}

const offlineExportRecord = z.object({ exportId: z.string().uuid(), filename: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), manifestSha256: z.string().regex(/^[a-f0-9]{64}$/), byteSize: z.number().int().positive(), requestKey: z.string(), packageId: z.string(), projectId: z.string() });

function readOfflineObject(value: Prisma.JsonValue | null) { return value && typeof value === 'object' && !Array.isArray(value) ? value : null; }
