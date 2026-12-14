export * from './work-lifecycle.js';
export * from './agent-video-attachment.js';
export * from './agent-input-attachment.js';
export * from './project-media.js';
import { agentInputAttachmentMaxBytes, agentInputAttachmentMaxBase64Length } from './agent-input-attachment.js';
import { projectMaterialInventorySchema } from './project-media.js';
export * from './product-feedback.js';
export * from './audit-history.js';
export * from './website-research.js';
export * from './skill-releases.js';
export * from './narration-patterns.js';
export * from './video-direction.js';
export * from './sound-design.js';
export * from './creation-templates.js';
export * from './creative-feedback.js';
export * from './retrospective.js';
export * from './fact-ledger.js';
import { mixedSourceRecipe } from './mixed-source.js';
import { z } from 'zod';

export * from './project-workspace.js';
export * from './external-publishing.js';
export * from './external-publish-diagnostics.js';
export * from './custom-channels.js';

export const healthStatusSchema = z.object({
  service: z.string(),
  status: z.enum(['ok', 'degraded']),
  timestamp: z.string(),
  version: z.string().optional()
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;

export function createHealthStatus(service: string, status: HealthStatus['status'] = 'ok'): HealthStatus {
  return {
    service,
    status,
    timestamp: new Date().toISOString()
  };
}

export const workspaceRoleSchema = z.enum(['owner', 'admin', 'editor', 'operator', 'viewer']);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

export const registerInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(200),
  workspaceName: z.string().trim().min(1).max(120).optional(),
  turnstileToken: z.string().trim().min(1).max(4096).optional()
});

export const loginInputSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
  rememberMe: z.boolean().default(false)
});

export const mockGoogleCallbackInputSchema = z.object({
  providerUserId: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320),
  name: z.string().trim().min(1).max(120)
});

export const updateWorkspaceInputSchema = z.object({
  name: z.string().trim().min(1).max(120)
});

export const addWorkspaceMemberInputSchema = z.object({
  email: z.string().trim().email().max(320),
  role: workspaceRoleSchema.exclude(['owner'])
});

export const updateWorkspaceMemberInputSchema = z
  .object({
    role: workspaceRoleSchema.optional(),
    disabled: z.boolean().optional()
  })
  .refine((input) => input.role !== undefined || input.disabled !== undefined, {
    message: 'At least one member field must be updated.'
  });

export const updateSystemSettingsInputSchema = z
  .object({
    registrationEnabled: z.boolean().optional(),
    emailRegistrationEnabled: z.boolean().optional(),
    emailAllowlist: z.array(z.string().trim().min(1).max(320)).max(200).optional(),
    turnstileEnabled: z.boolean().optional(),
    turnstileSiteKeyConfigured: z.boolean().optional(),
    googleLoginEnabled: z.boolean().optional(),
    googleClientConfigured: z.boolean().optional(),
    smtpAllowlistEnabled: z.boolean().optional()
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one system setting field must be updated.'
  });

export type RegisterInput = z.infer<typeof registerInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type MockGoogleCallbackInput = z.infer<typeof mockGoogleCallbackInputSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceInputSchema>;
export type AddWorkspaceMemberInput = z.infer<typeof addWorkspaceMemberInputSchema>;
export type UpdateWorkspaceMemberInput = z.infer<typeof updateWorkspaceMemberInputSchema>;
export type UpdateSystemSettingsInput = z.infer<typeof updateSystemSettingsInputSchema>;

export const channelPlatformSchema = z.enum([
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
  'x',
  'custom'
]);

export type ChannelPlatform = z.infer<typeof channelPlatformSchema>;

const channelPlatformAliases = {
  twitter: 'x',
  twitter_x: 'x',
  shipinhao: 'wechat_channels',
  weixin_channels: 'wechat_channels',
  wechat_video: 'wechat_channels',
  gmb: 'google_business',
  google_my_business: 'google_business',
  google_business_profile: 'google_business',
  facebook_pages: 'facebook_page',
  'facebook-pages': 'facebook_page',
  fb_page: 'facebook_page',
  linkedin_company: 'linkedin_page',
  linkedin_company_page: 'linkedin_page',
  'linkedin-page': 'linkedin_page',
  instagram_standalone: 'instagram',
  'instagram-standalone': 'instagram',
  'dev.to': 'devto'
} as const satisfies Record<string, ChannelPlatform>;

const channelPlatformAliasSchema = z.enum(
  Object.keys(channelPlatformAliases) as [
    keyof typeof channelPlatformAliases,
    ...(keyof typeof channelPlatformAliases)[]
  ]
);

export const channelPlatformInputSchema = z
  .union([channelPlatformSchema, channelPlatformAliasSchema])
  .transform((platform) => normalizeChannelPlatformId(platform));

export function normalizeChannelPlatformId(
  platform: ChannelPlatform | keyof typeof channelPlatformAliases
): ChannelPlatform {
  return channelPlatformAliases[platform as keyof typeof channelPlatformAliases] ?? (platform as ChannelPlatform);
}

export const channelConnectionModeSchema = z.enum(['oauth', 'api_key', 'manual']);
export const channelPublishingModeSchema = z.enum(['automatic', 'manual_package']);
export const channelAuthStatusSchema = z.enum([
  'connected',
  'manual',
  'reconnect_required',
  'disabled'
]);

export const channelCredentialSecretStatusSchema = z.enum([
  'not_configured',
  'configured',
  'rotation_required'
]);

export const virtualTeamRoleKindSchema = z.enum([
  'chief_editor',
  'copywriter',
  'visual_planner',
  'compliance_reviewer',
  'operations_planner',
  'data_analyst'
]);

export const createChannelInputSchema = z.object({
  workspaceId: z.string().min(1),
  platform: channelPlatformInputSchema,
  accountName: z.string().trim().min(1).max(120),
  accountHandle: z.string().trim().max(120).optional(),
  connectionMode: channelConnectionModeSchema.default('manual'),
  publishingMode: channelPublishingModeSchema.default('manual_package'),
  settings: z.record(z.string(), z.unknown()).optional()
});

export const updateChannelInputSchema = z.object({
  accountName: z.string().trim().min(1).max(120).optional(),
  accountHandle: z.string().trim().max(120).nullable().optional(),
  authStatus: channelAuthStatusSchema.optional(),
  credentialSecretStatus: channelCredentialSecretStatusSchema.optional(),
  credentialSecretLabel: z.string().trim().min(1).max(120).nullable().optional(),
  settings: z.record(z.string(), z.unknown()).nullable().optional()
});

export const telegramConnectPollInputSchema = z.object({
  word: z.string().trim().min(4).max(24),
  lastUpdateId: z.number().int().nonnegative().optional()
});

export const virtualTeamRoleInputSchema = z.object({
  role: virtualTeamRoleKindSchema,
  name: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(2000),
  enabled: z.boolean().default(true)
});

export const upsertVirtualTeamInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  styleGuide: z.string().trim().max(2000).optional(),
  roles: z.array(virtualTeamRoleInputSchema).min(1).max(6)
});

export const skillSourceSchema = z.enum(['workspace']);

export const createSkillInputSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)
    .optional(),
  description: z.string().trim().max(500).optional(),
  content: z.string().trim().min(1).max(20000),
  source: skillSourceSchema.default('workspace'),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const updateSkillInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    content: z.string().trim().min(1).max(20000).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    metadata: z.record(z.string(), z.unknown()).nullable().optional()
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one skill field must be provided.'
  });

export const setVirtualTeamRoleSkillsInputSchema = z.object({
  skillIds: z.array(z.string().min(1)).max(12)
});

export type ChannelConnectionMode = z.infer<typeof channelConnectionModeSchema>;
export type ChannelPublishingMode = z.infer<typeof channelPublishingModeSchema>;
export type ChannelAuthStatus = z.infer<typeof channelAuthStatusSchema>;
export type ChannelCredentialSecretStatus = z.infer<typeof channelCredentialSecretStatusSchema>;
export type VirtualTeamRoleKind = z.infer<typeof virtualTeamRoleKindSchema>;
export type CreateChannelInput = z.infer<typeof createChannelInputSchema>;
export type UpdateChannelInput = z.infer<typeof updateChannelInputSchema>;
export type TelegramConnectPollInput = z.infer<typeof telegramConnectPollInputSchema>;
export type UpsertVirtualTeamInput = z.infer<typeof upsertVirtualTeamInputSchema>;
export type SkillSource = z.infer<typeof skillSourceSchema>;
export type CreateSkillInput = z.infer<typeof createSkillInputSchema>;
export type UpdateSkillInput = z.infer<typeof updateSkillInputSchema>;
export type SetVirtualTeamRoleSkillsInput = z.infer<typeof setVirtualTeamRoleSkillsInputSchema>;

export const inspirationSourceTypeSchema = z.enum(['manual', 'url', 'note']);
export const contentSourceMonitorKindSchema = z.enum(['url', 'keyword', 'rss']);
export const contentSourceMonitorStatusSchema = z.enum(['enabled', 'paused']);

export const socialTrendStatusSchema = z.enum(['fire', 'hot', 'normal', 'cooling', 'stopped']);
export const socialTrendingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(50).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  hours: z.coerce.number().int().min(0).max(168).default(0),
  maxFollowers: z.coerce.number().int().min(0).max(10_000_000).default(0),
  minHotCount: z.coerce.number().int().min(0).max(100_000).default(0)
});

export const importSocialTrendItemInputSchema = z.object({
  inspirationTitle: z.string().trim().min(1).max(200).optional(),
  workspaceId: z.string().min(1),
  tweetId: z.string().regex(/^\d+$/),
  authorHandle: z.string().trim().min(1).max(50),
  displayName: z.string().trim().max(120),
  sourceUrl: z
    .string()
    .url()
    .refine((value) => ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(new URL(value).hostname), {
      message: 'Trend source URL must point to X.'
    }),
  content: z.string().trim().min(1).max(5000),
  status: socialTrendStatusSchema,
  viewsPerMin: z.number().nonnegative(),
  publishTime: z.string().datetime().nullable().optional(),
  followersCount: z.number().int().nonnegative(),
  viewCount: z.number().int().nonnegative(),
  likeCount: z.number().int().nonnegative(),
  retweetCount: z.number().int().nonnegative(),
  replyCount: z.number().int().nonnegative(),
  snapshotCount: z.number().int().nonnegative(),
  hotCount: z.number().int().nonnegative(),
  lastCheckTime: z.string().datetime().nullable().optional()
});

export const githubTrendingPeriodSchema = z.enum(['daily', 'weekly', 'monthly']);
export const githubTrendingQuerySchema = z.object({
  period: githubTrendingPeriodSchema.default('daily'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  language: z.string().trim().max(80).optional(),
  search: z.string().trim().max(200).optional(),
  aiOnly: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((value) => value === true || value === 'true' || value === '1')
});

export const importGithubTrendingItemInputSchema = z.object({
  inspirationTitle: z.string().trim().min(1).max(200).optional(),
  workspaceId: z.string().min(1),
  owner: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(160),
  url: z.string().url().startsWith('https://github.com/'),
  description: z.string().trim().max(1000).default(''),
  language: z.string().trim().max(80).nullable().optional(),
  starsPeriod: z.number().int().nonnegative(),
  totalStars: z.number().int().nonnegative(),
  period: githubTrendingPeriodSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  mainFunction: z.string().trim().max(2000).nullable().optional(),
  techFeatures: z.string().trim().max(2000).nullable().optional(),
  useCases: z.string().trim().max(1000).nullable().optional(),
  isAi: z.boolean(),
  sources: z.array(z.enum(['github', 'tl1'])).min(1).max(2)
});

export const createInspirationItemInputSchema = z.object({
  workspaceId: z.string().min(1),
  sourceType: inspirationSourceTypeSchema.default('manual'),
  sourceUrl: z.string().url().optional(),
  platform: channelPlatformInputSchema.optional(),
  authorName: z.string().trim().max(120).optional(),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(5000),
  hook: z.string().trim().max(500).optional(),
  category: z.string().trim().max(120).optional(),
  topic: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  intent: z.enum(['replicate_subject', 'deconstruct_style', 'topic_source', 'raw_broll']).optional()
});

export const createContentSourceMonitorInputSchema = z
  .object({
    workspaceId: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    kind: contentSourceMonitorKindSchema,
    sourceUrl: z.string().trim().url().max(2000).optional(),
    query: z.string().trim().min(1).max(500).optional(),
    platform: channelPlatformInputSchema.optional(),
    status: contentSourceMonitorStatusSchema.default('enabled'),
    settings: z.record(z.string(), z.unknown()).optional()
  })
  .superRefine((input, context) => {
    if (input.kind === 'url' && !input.sourceUrl) {
      context.addIssue({
        code: 'custom',
        message: 'URL source monitors require sourceUrl.',
        path: ['sourceUrl']
      });
    }

    if (input.kind !== 'url' && !input.query && !input.sourceUrl) {
      context.addIssue({
        code: 'custom',
        message: 'Keyword and RSS source monitors require query or sourceUrl.',
        path: ['query']
      });
    }
  });

export const updateContentSourceMonitorInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    status: contentSourceMonitorStatusSchema.optional(),
    sourceUrl: z.string().trim().url().max(2000).nullable().optional(),
    query: z.string().trim().min(1).max(500).nullable().optional(),
    platform: channelPlatformInputSchema.nullable().optional(),
    settings: z.record(z.string(), z.unknown()).nullable().optional()
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: 'At least one source monitor field must be updated.'
  });

export const runRecommendationInputSchema = z.object({
  workspaceId: z.string().min(1),
  query: z.string().trim().min(1).max(500),
  selectedChannelIds: z.array(z.string().min(1)).max(12).default([]),
  inspirationItemIds: z.array(z.string().min(1)).max(20).default([]),
  feedbackSeed: z
    .object({
      source: z.enum(['weekly_review', 'topic_performance', 'distribution_performance']),
      summary: z.string().trim().min(1).max(1200),
      actions: z.array(z.string().trim().min(1).max(500)).min(1).max(6),
      topicIds: z.array(z.string().min(1)).max(6).default([])
    })
    .optional()
});

export const createTopicFromCandidateInputSchema = z.object({
  workspaceId: z.string().min(1),
  candidateId: z.string().min(1)
});

export const createTopicInputSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  angle: z.string().trim().max(1200).optional(),
  hook: z.string().trim().max(500).optional(),
  category: z.string().trim().max(120).optional(),
  sourceType: z
    .enum(['manual', 'github', 'website', 'document', 'news', 'codex_thread', 'trend_radar'])
    .default('manual'),
  sourceUrl: z.string().trim().url().max(2000).optional(),
  sourceNote: z.string().trim().max(2000).optional(),
  targetPlatforms: z.array(channelPlatformInputSchema).max(8).default([])
});

export const extractTopicDraftInputSchema = z.object({
  workspaceId: z.string().min(1),
  rawInput: z.string().trim().min(1).max(8000),
  category: z.string().trim().max(120).optional()
});

export const evaluateTopicInputSchema = z.object({
  workspaceId: z.string().min(1),
  note: z.string().trim().max(2000).optional()
});

export type CreateInspirationItemInput = z.infer<typeof createInspirationItemInputSchema>;
export type CreateContentSourceMonitorInput = z.infer<typeof createContentSourceMonitorInputSchema>;
export type UpdateContentSourceMonitorInput = z.infer<typeof updateContentSourceMonitorInputSchema>;
export type SocialTrendStatus = z.infer<typeof socialTrendStatusSchema>;
export type SocialTrendingQuery = z.infer<typeof socialTrendingQuerySchema>;
export type ImportSocialTrendItemInput = z.infer<typeof importSocialTrendItemInputSchema>;
export type GithubTrendingQuery = z.infer<typeof githubTrendingQuerySchema>;
export type ImportGithubTrendingItemInput = z.infer<typeof importGithubTrendingItemInputSchema>;
export type RunRecommendationInput = z.infer<typeof runRecommendationInputSchema>;
export type CreateTopicFromCandidateInput = z.infer<typeof createTopicFromCandidateInputSchema>;
export type CreateTopicInput = z.infer<typeof createTopicInputSchema>;
export type ExtractTopicDraftInput = z.infer<typeof extractTopicDraftInputSchema>;
export type EvaluateTopicInput = z.infer<typeof evaluateTopicInputSchema>;

export const createContentProjectInputSchema = z.object({
  workspaceId: z.string().min(1),
  topicId: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  brief: z.string().trim().max(2000).optional(),
  contentGoal: z.enum(['reach', 'trust', 'identity']).default('trust'),
  seriesId: z.string().min(1).optional(),
  plannedFor: z.string().datetime().optional(),
  contentHypothesis: z.string().trim().max(1000).optional()
});

export const createWorkFromInspirationInputSchema = z.object({
  workspaceId: z.string().min(1),
  inspirationItemId: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  brief: z.string().trim().min(1).max(4000).optional(),
  agentId: z.string().trim().min(1).max(120).optional(),
  targetPlatforms: z.array(channelPlatformInputSchema).max(8).default([]),
  contentGoal: z.enum(['reach', 'trust', 'identity']).default('reach'),
  seriesId: z.string().min(1).optional(),
  plannedFor: z.string().datetime().optional(),
  contentHypothesis: z.string().trim().max(1000).optional()
});

export const createWorkFromAgentInputSchema = z.object({
  workspaceId: z.string().min(1),
  agentId: z.string().trim().min(1).max(120),
  conversationId: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200),
  brief: z.string().trim().min(1).max(4000),
  category: z.string().trim().max(120).optional(),
  targetPlatforms: z.array(channelPlatformInputSchema).max(8).default([]),
  contentGoal: z.enum(['reach', 'trust', 'identity']).default('trust'),
  seriesId: z.string().min(1).optional(),
  plannedFor: z.string().datetime().optional(),
  contentHypothesis: z.string().trim().max(1000).optional()
});

export const contentGoalSchema = z.enum(['reach', 'trust', 'identity']);
export const contentStrategyGrowthStageSchema = z.enum([
  'exploring',
  'amplifying',
  'systemizing',
  'flywheel'
]);
export const contentSeriesStatusSchema = z.enum(['active', 'paused', 'completed', 'archived']);
export const contentPlanStatusSchema = z.enum(['draft', 'confirmed', 'completed', 'cancelled']);
export const contentPlanItemStatusSchema = z.enum(['proposed', 'confirmed', 'created', 'skipped']);

export const contentMixSchema = z
  .object({
    reach: z.number().int().min(0).max(100),
    trust: z.number().int().min(0).max(100),
    identity: z.number().int().min(0).max(100)
  })
  .refine((mix) => mix.reach + mix.trust + mix.identity === 100, {
    message: 'Content mix percentages must add up to 100.'
  });

export const upsertContentStrategyInputSchema = z.object({
  workspaceId: z.string().min(1),
  channelId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(120),
  positioning: z.string().trim().min(1).max(1200),
  audience: z.string().trim().min(1).max(1200),
  audiencePromise: z.string().trim().min(1).max(1200),
  contentPillars: z.array(z.string().trim().min(1).max(120)).min(1).max(8),
  corePoints: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  voice: z.string().trim().min(1).max(1000),
  visualStyle: z.string().trim().max(1000).optional(),
  growthStage: contentStrategyGrowthStageSchema.default('exploring'),
  targetCadencePerWeek: z.number().int().min(1).max(21).default(3),
  inventoryBufferDays: z.number().int().min(0).max(60).default(14),
  contentMix: contentMixSchema.default({ reach: 40, trust: 30, identity: 30 })
});

export const createContentSeriesInputSchema = z.object({
  workspaceId: z.string().min(1),
  strategyId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1200).optional(),
  defaultGoal: contentGoalSchema.default('trust'),
  cadence: z.string().trim().max(200).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(12).default([])
});

export const updateContentSeriesInputSchema = z
  .object({
    workspaceId: z.string().min(1),
    strategyId: z.string().min(1).nullable().optional(),
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(1200).nullable().optional(),
    defaultGoal: contentGoalSchema.optional(),
    status: contentSeriesStatusSchema.optional(),
    cadence: z.string().trim().max(200).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(80)).max(12).optional()
  })
  .refine(
    (input) =>
      input.strategyId !== undefined ||
      input.name !== undefined ||
      input.description !== undefined ||
      input.defaultGoal !== undefined ||
      input.status !== undefined ||
      input.cadence !== undefined ||
      input.tags !== undefined,
    { message: 'At least one content series field must be provided.' }
  );

export const generateContentPlanInputSchema = z.object({
  workspaceId: z.string().min(1),
  strategyId: z.string().min(1),
  agentProfileId: z.string().min(1).optional(),
  periodStart: z.string().datetime().optional(),
  title: z.string().trim().min(1).max(200).optional()
});

export const confirmContentPlanInputSchema = z.object({
  workspaceId: z.string().min(1),
  itemIds: z.array(z.string().min(1)).max(42).optional()
});

export const updateContentProjectOperationsInputSchema = z
  .object({
    workspaceId: z.string().min(1),
    contentGoal: contentGoalSchema.optional(),
    seriesId: z.string().min(1).nullable().optional(),
    plannedFor: z.string().datetime().nullable().optional(),
    contentHypothesis: z.string().trim().max(1000).nullable().optional()
  })
  .refine(
    (input) =>
      input.contentGoal !== undefined ||
      input.seriesId !== undefined ||
      input.plannedFor !== undefined ||
      input.contentHypothesis !== undefined,
    { message: 'At least one content operations field must be provided.' }
  );

export const seriesizeContentProjectInputSchema = z.object({
  workspaceId: z.string().min(1),
  seriesId: z.string().min(1).optional(),
  seriesName: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1200).optional()
});

export const generateVariantsInputSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1),
  platforms: z.array(channelPlatformSchema).min(1).max(6)
});

/** 发布中心添加发布目标：只生成平台文案，不改变作品创作状态 (docs/02-domain/work-release-handoff.md). */
export const releaseTargetsInputSchema = z.object({
  platforms: z.array(channelPlatformSchema).min(1).max(6)
});
/** "要求修改成片": the only path from publishing back to creation. */
export const workRevisionRequestInputSchema = z.object({
  note: z.string().trim().min(1).max(1000),
  platform: channelPlatformSchema.optional()
});
export type ReleaseTargetsInput = z.infer<typeof releaseTargetsInputSchema>;
export type WorkRevisionRequestInput = z.infer<typeof workRevisionRequestInputSchema>;

export const createProjectMediaTaskInputSchema = z.object({
  contractV2: z.object({projectRevisionId:z.string().min(1),grantId:z.string().min(1),planDigest:z.string().regex(/^[a-f0-9]{64}$/),expectedGeneration:z.number().int().min(0),productionDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict().optional(),
  requestKey: z.string().trim().min(8).max(120).optional(),
  workspaceId: z.string().min(1),
  projectId: z.string().min(1),
  kind: z.enum(['voiceover', 'render', 'media_pipeline']),
  recipe: z.object({ id: z.literal('github-trending-video'), version: z.literal('1.0.0'), preparedProjectDirectory: z.string().trim().min(1).max(1000), preflightTaskId: z.string().min(1).optional() }).optional(),
  agentId: z.string().trim().min(1).max(120).optional(),
  script: z.string().trim().min(1).max(12000),
  output: z.enum(['audio', 'video', 'media_package']).default('media_package'),
  settings: z.record(z.string(), z.unknown()).optional()
});

export const saveContentVersionInputSchema = z.object({
  expectedVersionId: z.string().min(1).nullable().optional(),
  workspaceId: z.string().min(1),
  variantId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
  editorNote: z.string().trim().max(1000).optional()
});

export const updateContentVariantReviewInputSchema = z.object({
  workspaceId: z.string().min(1),
  variantId: z.string().min(1),
  status: z.enum(['ready_for_review', 'approved']),
  expectedVersionId: z.string().min(1).nullable().optional(),
  reviewNote: z.string().trim().max(1000).optional()
});

export type CreateContentProjectInput = z.infer<typeof createContentProjectInputSchema>;
export type CreateWorkFromInspirationInput = z.infer<typeof createWorkFromInspirationInputSchema>;
export type CreateWorkFromAgentInput = z.infer<typeof createWorkFromAgentInputSchema>;
export type ContentGoal = z.infer<typeof contentGoalSchema>;
export type ContentStrategyGrowthStage = z.infer<typeof contentStrategyGrowthStageSchema>;
export type ContentSeriesStatus = z.infer<typeof contentSeriesStatusSchema>;
export type ContentPlanStatus = z.infer<typeof contentPlanStatusSchema>;
export type ContentPlanItemStatus = z.infer<typeof contentPlanItemStatusSchema>;
export type ContentMix = z.infer<typeof contentMixSchema>;
export type UpsertContentStrategyInput = z.infer<typeof upsertContentStrategyInputSchema>;
export type CreateContentSeriesInput = z.infer<typeof createContentSeriesInputSchema>;
export type UpdateContentSeriesInput = z.infer<typeof updateContentSeriesInputSchema>;
export type GenerateContentPlanInput = z.infer<typeof generateContentPlanInputSchema>;
export type ConfirmContentPlanInput = z.infer<typeof confirmContentPlanInputSchema>;
export type UpdateContentProjectOperationsInput = z.infer<typeof updateContentProjectOperationsInputSchema>;
export type SeriesizeContentProjectInput = z.infer<typeof seriesizeContentProjectInputSchema>;
export type GenerateVariantsInput = z.infer<typeof generateVariantsInputSchema>;
export type CreateProjectMediaTaskInput = z.infer<typeof createProjectMediaTaskInputSchema>;
export type SaveContentVersionInput = z.infer<typeof saveContentVersionInputSchema>;
export type UpdateContentVariantReviewInput = z.infer<typeof updateContentVariantReviewInputSchema>;

export const validateContentVariantsInputSchema = z.object({
  workspaceId: z.string().min(1),
  variantIds: z.array(z.string().min(1)).min(1).max(10)
});

export const createPublishPackageInputSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1),
  variantIds: z.array(z.string().min(1)).min(1).max(10).refine((ids) => new Set(ids).size === ids.length),
  reviewDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  requestKey: z.string().trim().min(8).max(120).optional()
}).refine((input) => !input.reviewDigest || Boolean(input.requestKey), 'Reviewed package preparation requires a request key.');

export const archiveContentProjectInputSchema = z.object({
  workspaceId: z.string().min(1),
  reason: z.string().trim().min(1).max(500).optional()
});

export const renameContentProjectInputSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(1).max(160)
});

export const archivePublishPackageInputSchema = z.object({
  workspaceId: z.string().min(1),
  reason: z.string().trim().min(1).max(500).optional()
});

export const createPublishJobInputSchema = z.object({
  workspaceId: z.string().min(1),
  publishPackageId: z.string().min(1),
  channelId: z.string().min(1).optional(),
  scheduledFor: z.string().datetime().optional(),
  runImmediately: z.boolean().default(false)
});

export const updatePublishJobInputSchema = z
  .object({
    scheduledFor: z.string().datetime().optional(),
    cancel: z.boolean().optional(),
    releaseUrl: z.string().trim().url().max(2000).nullable().optional(),
    externalId: z.string().trim().min(1).max(240).nullable().optional(),
    manualChecklist: z.array(z.string().trim().min(1).max(240)).max(12).nullable().optional(),
    manualNote: z.string().trim().max(1000).nullable().optional()
  })
  .refine(
    (input) =>
      input.scheduledFor !== undefined ||
      input.cancel !== undefined ||
      input.releaseUrl !== undefined ||
      input.externalId !== undefined ||
      input.manualChecklist !== undefined ||
      input.manualNote !== undefined,
    {
      message: 'At least one publish job field must be updated.'
    }
  );

export const retryPublishJobInputSchema = z.object({
  scheduledFor: z.string().datetime().optional(),
  runImmediately: z.boolean().default(false)
});

export const runPublishJobExternalDeliveryInputSchema = z.object({
  confirmation: z.literal('RUN_EXTERNAL_DELIVERY'),
  note: z.string().trim().max(500).optional()
});

export const createPublishMetricSnapshotInputSchema = z.object({
  workspaceId: z.string().min(1),
  publishJobId: z.string().min(1),
  impressions: z.number().int().min(0).max(1_000_000_000).default(0),
  engagements: z.number().int().min(0).max(1_000_000_000).default(0),
  clicks: z.number().int().min(0).max(1_000_000_000).default(0),
  shares: z.number().int().min(0).max(1_000_000_000).default(0),
  comments: z.number().int().min(0).max(1_000_000_000).default(0),
  saves: z.number().int().min(0).max(1_000_000_000).default(0),
  snapshotAt: z.string().datetime().optional(),
  source: z.string().trim().min(1).max(80).default('manual'),
  note: z.string().trim().max(1000).optional()
});

export const markNotificationsReadInputSchema = z.object({
  notificationIds: z.array(z.string().min(1)).max(50).optional()
});

export const updateNotificationPreferenceInputSchema = z.object({
  criticalEmails: z.boolean().optional(),
  successEmails: z.boolean().optional(),
  failureEmails: z.boolean().optional(),
  reviewEmails: z.boolean().optional(),
  weeklyDigest: z.boolean().optional()
}).refine((input) => Object.values(input).some((value) => value !== undefined), {
  message: 'At least one notification preference must be updated.'
});

export const clearNotificationEmailSuppressionInputSchema = z.object({
  userId: z.string().min(1),
  reason: z.string().trim().min(1).max(500).optional()
});

export const notificationDeliveryProviderSecretStatusSchema = z.enum([
  'not_configured',
  'configured',
  'rotation_required'
]);

export const updateNotificationDeliveryProviderInputSchema = z.object({
  enabled: z.boolean().optional(),
  dryRun: z.boolean().optional(),
  secretStatus: notificationDeliveryProviderSecretStatusSchema.optional(),
  secretLabel: z.string().trim().min(1).max(120).nullable().optional(),
  fromEmail: z.string().trim().email().max(320).nullable().optional(),
  replyToEmail: z.string().trim().email().max(320).nullable().optional()
}).refine((input) => Object.values(input).some((value) => value !== undefined), {
  message: 'At least one notification delivery provider field must be updated.'
});

export const processNotificationDeliveriesInputSchema = z
  .object({
    trigger: z.enum(['manual_api', 'worker_once', 'worker_scheduler']).default('manual_api'),
    worker: z.string().trim().min(1).max(120).optional(),
    tick: z.number().int().positive().optional(),
    startedAt: z.string().datetime().optional()
  })
  .default({ trigger: 'manual_api' });

export const recordNotificationDeliveryProviderEventInputSchema = z.object({
  eventType: z.enum(['delivered', 'bounced', 'complained', 'deferred', 'provider_error']),
  providerEventId: z.string().trim().min(1).max(200).optional(),
  occurredAt: z.string().datetime().optional(),
  message: z.string().trim().min(1).max(1000).optional(),
  statusCode: z.number().int().min(100).max(599).optional(),
  errorCode: z.string().trim().min(1).max(120).optional(),
  retryAfterSeconds: z.number().int().positive().max(604800).optional()
});

export const aiProviderHealthStatusSchema = z.enum(['healthy', 'disabled', 'misconfigured']);
export const aiProviderSecretStatusSchema = z.enum([
  'not_configured',
  'configured',
  'rotation_required'
]);

export const updateAiProviderInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  enabled: z.boolean().optional(),
  defaultModel: z.string().trim().min(1).max(120).optional(),
  secretStatus: aiProviderSecretStatusSchema.optional(),
  secretLabel: z.string().trim().min(1).max(120).nullable().optional(),
  dailyRunLimit: z.number().int().min(1).max(100000).nullable().optional(),
  monthlyCostLimit: z.number().min(0).max(1000000).nullable().optional()
}).refine(
  (input) =>
    input.name !== undefined ||
    input.enabled !== undefined ||
    input.defaultModel !== undefined ||
    input.secretStatus !== undefined ||
    input.secretLabel !== undefined ||
    input.dailyRunLimit !== undefined ||
    input.monthlyCostLimit !== undefined,
  {
    message: 'At least one AI provider field must be updated.'
  }
);

export const updateAiProviderRouteInputSchema = z.object({
  providerId: z.string().min(1),
  model: z.string().trim().min(1).max(120),
  enabled: z.boolean().optional(),
  priority: z.number().int().min(1).max(1000).optional()
});

export const createPromptTemplateVersionInputSchema = z.object({
  key: z.string().trim().min(1).max(120).regex(/^[a-z][a-z0-9_]*$/, {
    message: 'Prompt key must use lowercase letters, numbers, and underscores.'
  }),
  content: z.string().trim().min(20).max(8000),
  baseVersion: z.number().int().positive().optional(),
  changeNote: z.string().trim().min(1).max(500).optional()
});

export const localCliProviderIds = ['codex_cli', 'claude_cli', 'opencode_cli', 'antigravity_cli'] as const;
export type LocalCliProviderId = typeof localCliProviderIds[number];

export function isLocalCliProviderId(value: unknown): value is LocalCliProviderId {
  return localCliProviderIds.some(providerId => providerId === value);
}

/** Model identifiers forwarded to a local CLI as a single argv value (never through a shell). */
export const localCliModelPattern = /^[A-Za-z0-9_][\w .:/@+-]{0,127}$/;
export const localCliModelSchema = z.string().trim().regex(localCliModelPattern, 'Invalid CLI model name.');
export type LocalCliModels = Partial<Record<LocalCliProviderId, string>>;

export function readLocalCliModels(value: unknown): LocalCliModels {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const models: LocalCliModels = {};
  for (const providerId of localCliProviderIds) {
    const model = (value as Record<string, unknown>)[providerId];
    if (typeof model === 'string' && localCliModelPattern.test(model.trim())) models[providerId] = model.trim();
  }
  return models;
}

export const agentRuntimeProviderSchema = z.enum([
  'local-runtime',
  'local-mock',
  'local-codex-cli',
  'local-claude-cli',
  'local-opencode-cli',
  'local-gemini-cli'
]);

export const agentRuntimeStatusSchema = z.enum(['online', 'offline', 'disabled']);
export const agentTaskStatusSchema = z.enum([
  'pending',
  'claimed',
  'running',
  'completed',
  'failed',
  'cancelled'
]);
export const agentRunStatusSchema = z.enum(['running', 'completed', 'failed', 'cancelled']);
export const agentEventLevelSchema = z.enum(['info', 'warning', 'error']);

export const registerAgentRuntimeInputSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  provider: agentRuntimeProviderSchema,
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(64)
});

export const agentRuntimeProviderManifestEntrySchema = z
  .object({
    providerId: z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/),
    capabilities: z.array(z.string().trim().min(1).max(80)).max(64).default([]),
    configured: z.boolean(),
    credentialMode: z.enum(['none', 'local_env']).optional(),
    credentialEnv: z.string().trim().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional(),
    credentialAvailable: z.boolean().optional(),
    settingKeys: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
    profiles: z.array(z.object({
      id: z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/),
      displayName: z.string().trim().min(1).max(120),
      commandName: z.string().trim().min(1).max(120),
      fixedArgs: z.array(z.string().trim().min(1).max(300)).max(40).default([]),
      enabled: z.boolean(),
      isDefault: z.boolean()
    })).max(20).optional(),
    updatedAt: z.string().datetime().optional()
  })
  .superRefine((entry, context) => {
    if (entry.credentialMode === 'local_env' && !entry.credentialEnv) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentialEnv'],
        message: 'credentialEnv is required for local_env credentials.'
      });
    }

    if (entry.credentialMode === 'none' && entry.credentialEnv) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentialEnv'],
        message: 'credentialEnv must be omitted when credentialMode is none.'
      });
    }
  });

export const heartbeatAgentRuntimeInputSchema = z.object({
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(64).optional(),
  providers: z.array(agentRuntimeProviderManifestEntrySchema).max(20).optional()
});

export const agentRuntimeProviderSummarySchema = z.object({
  providerSummaryStatus: z.enum(['not_configured', 'incomplete', 'ready']),
  providerCount: z.number().int().nonnegative().max(20),
  configuredProviderCount: z.number().int().nonnegative().max(20),
  configuredProviderIds: z.array(z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/)).max(20),
  missingCredentialCount: z.number().int().nonnegative().max(20),
  missingCredentialProviderIds: z.array(z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/)).max(20)
});

export const reportAgentRuntimeDiagnosticsInputSchema = z.object({
  generatedAt: z.string().datetime(),
  runtime: z.object({
    configured: z.boolean(),
    configPath: z.string().trim().min(1).max(500),
    logPath: z.string().trim().min(1).max(500),
    pidPath: z.string().trim().min(1).max(500),
    apiUrl: z.string().trim().max(500).optional(),
    runtimeId: z.string().trim().max(120).optional(),
    workspaceId: z.string().trim().max(120).optional(),
    name: z.string().trim().max(120).optional(),
    capabilities: z.array(z.string().trim().min(1).max(80)).max(64).optional(),
    hasRuntimeToken: z.boolean()
  }),
  providerConfigPath: z.string().trim().min(1).max(500),
  providerConfigExists: z.boolean().optional(),
  providerSummary: agentRuntimeProviderSummarySchema.optional(),
  providers: z.array(agentRuntimeProviderManifestEntrySchema).max(20),
  daemon: z.object({
    pidPath: z.string().trim().min(1).max(500),
    running: z.boolean(),
    stale: z.boolean(),
    pid: z.number().int().positive().nullable(),
    runtimeId: z.string().trim().max(120).optional(),
    startedAt: z.string().datetime().optional(),
    configPath: z.string().trim().max(500).optional(),
    logPath: z.string().trim().max(500).optional()
  }),
  logs: z.object({
    logPath: z.string().trim().min(1).max(500),
    exists: z.boolean()
  }),
  artifacts: z.object({
    artifactDir: z.string().trim().min(1).max(500),
    exists: z.boolean()
  }).optional(),
  launchAgent: z.object({
    label: z.string().trim().min(1).max(120),
    installed: z.boolean(),
    plistPath: z.string().trim().min(1).max(500)
  }).optional(),
  api: z.object({
    apiUrl: z.string().trim().max(500).nullable(),
    reachable: z.boolean(),
    status: z.number().int().positive().nullable(),
    message: z.string().trim().min(1).max(500)
  }),
  nextActions: z.array(z.string().trim().min(1).max(500)).max(20)
});

export const disableAgentRuntimeInputSchema = z.object({
  confirmation: z.literal('DISABLE_RUNTIME'),
  reason: z.string().trim().min(1).max(500)
});

export const agentRuntimePreferenceSchema = z.enum(['local_cli_agent', 'media_runtime', 'server_workflow']);
export type AgentRuntimePreference = z.infer<typeof agentRuntimePreferenceSchema>;

export const createAgentProfileInputSchema = z.object({
  workspaceId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(240),
  roleTags: z.array(z.string().trim().min(1).max(80)).min(1).max(8),
  description: z.string().trim().min(1).max(4000),
  skills: z.string().trim().min(1).max(500),
  skillTags: z.array(z.string().trim().min(1).max(120)).min(1).max(16),
  agentProvider: z.string().trim().min(1).max(80).default('local_cli_agent'),
  providerLabel: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(160),
  runtimePreference: agentRuntimePreferenceSchema.default('local_cli_agent'),
  expectedOutput: z.string().trim().min(1).max(500),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export type CreateAgentProfileInput = z.infer<typeof createAgentProfileInputSchema>;

export const updateAgentProfileInputSchema = createAgentProfileInputSchema
  .omit({ workspaceId: true })
  .partial()
  .extend({
    status: z.enum(['ready', 'archived']).optional()
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one agent profile field is required.'
  });

export const archiveAgentProfileInputSchema = z.object({
  reason: z.string().trim().min(1).max(500)
});

export const agentConversationRoleSchema = z.enum(['user', 'assistant', 'system']);

export const createAgentConversationInputSchema = z.object({
  agentId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160).optional()
});

export const appendAgentConversationMessageInputSchema = z.object({
  role: agentConversationRoleSchema,
  content: z.string().trim().min(1).max(12000),
  taskId: z.string().min(1).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const createAgentTextAttachmentInputSchema = z.object({
  filename: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/).default('application/octet-stream'),
  content: z.string().min(1).max(agentInputAttachmentMaxBytes).optional(),
  contentBase64: z.string().min(1).max(agentInputAttachmentMaxBase64Length)
    .refine(value => value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value), 'Invalid base64 payload.').optional()
}).superRefine((value,context)=>{
  if(Boolean(value.content)===Boolean(value.contentBase64))context.addIssue({code:'custom',message:'Provide exactly one attachment payload.'});
});

export const createAgentTaskInputSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
  virtualTeamRoleId: z.string().min(1).optional(),
  skillIds: z.array(z.string().min(1)).max(12).optional(),
  attachmentIds: z.array(z.string().min(1)).max(3).optional(),
  kind: z.enum(['mock_media_render', 'local_cli_agent', 'voiceover', 'render', 'media_pipeline']),
  input: z.record(z.string(), z.unknown())
});

export const claimAgentTaskInputSchema = z.object({
  requestKey: z.string().trim().min(8).max(120).optional(),
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(64).optional()
});

export const appendAgentEventInputSchema = z.object({
  runId: z.string().min(1).optional(),
  level: agentEventLevelSchema.default('info'),
  message: z.string().trim().min(1).max(2000),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const appendAgentArtifactInputSchema = z.object({
  clientKey: z.string().trim().min(1).max(200).optional(),
  runId: z.string().min(1).optional(),
  kind: z.enum(['audio', 'video', 'image', 'subtitle', 'report', 'mock']),
  filename: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(120),
  byteSize: z.number().int().nonnegative(),
  storageUrl: z.string().trim().url().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const completeAgentTaskInputSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('cancelled'), runId: z.string().min(1), failureReason: z.string().max(2000).optional(), completionKey: z.string().min(8).max(120).optional() }),
  z.object({
    status: z.literal('completed'),
    completionKey: z.string().min(8).max(120).optional(),
    runId: z.string().min(1),
    result: z.record(z.string(), z.unknown()).default({})
  }),
  z.object({
    status: z.literal('failed'),
    completionKey: z.string().min(8).max(120).optional(),
    failureCode: z.enum(['timeout', 'execution_failed']).optional(),
    runId: z.string().min(1),
    failureReason: z.string().trim().min(1).max(2000)
  })
]);

export const cancelAgentTaskInputSchema = z.object({
  confirmation: z.literal('CANCEL_AGENT_TASK'),
  reason: z.string().trim().min(1).max(500)
});

export const retryAgentTaskInputSchema = z.object({
  mode: z.enum(['checkpoint', 'restart']).default('restart'),
  reason: z.string().trim().min(1).max(500)
});

export type ValidateContentVariantsInput = z.infer<typeof validateContentVariantsInputSchema>;
export type CreatePublishPackageInput = z.infer<typeof createPublishPackageInputSchema>;
export type ArchiveContentProjectInput = z.infer<typeof archiveContentProjectInputSchema>;
export type RenameContentProjectInput = z.infer<typeof renameContentProjectInputSchema>;
export type ArchivePublishPackageInput = z.infer<typeof archivePublishPackageInputSchema>;
export type CreatePublishJobInput = z.infer<typeof createPublishJobInputSchema>;
export type UpdatePublishJobInput = z.infer<typeof updatePublishJobInputSchema>;
export type RetryPublishJobInput = z.infer<typeof retryPublishJobInputSchema>;
export type RunPublishJobExternalDeliveryInput = z.infer<typeof runPublishJobExternalDeliveryInputSchema>;
export type CreatePublishMetricSnapshotInput = z.infer<typeof createPublishMetricSnapshotInputSchema>;
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadInputSchema>;
export type UpdateNotificationPreferenceInput = z.infer<typeof updateNotificationPreferenceInputSchema>;
export type ClearNotificationEmailSuppressionInput = z.infer<
  typeof clearNotificationEmailSuppressionInputSchema
>;
export type NotificationDeliveryProviderSecretStatus = z.infer<typeof notificationDeliveryProviderSecretStatusSchema>;
export type UpdateNotificationDeliveryProviderInput = z.infer<typeof updateNotificationDeliveryProviderInputSchema>;
export type ProcessNotificationDeliveriesInput = z.infer<typeof processNotificationDeliveriesInputSchema>;
export type RecordNotificationDeliveryProviderEventInput = z.infer<
  typeof recordNotificationDeliveryProviderEventInputSchema
>;
export type AiProviderHealthStatus = z.infer<typeof aiProviderHealthStatusSchema>;
export type AiProviderSecretStatus = z.infer<typeof aiProviderSecretStatusSchema>;
export type UpdateAiProviderInput = z.infer<typeof updateAiProviderInputSchema>;
export type UpdateAiProviderRouteInput = z.infer<typeof updateAiProviderRouteInputSchema>;
export type CreatePromptTemplateVersionInput = z.infer<typeof createPromptTemplateVersionInputSchema>;
export type AgentRuntimeProvider = z.infer<typeof agentRuntimeProviderSchema>;
export type AgentRuntimeStatus = z.infer<typeof agentRuntimeStatusSchema>;
export type AgentRuntimeProviderManifestEntry = z.infer<typeof agentRuntimeProviderManifestEntrySchema>;
export type AgentTaskStatus = z.infer<typeof agentTaskStatusSchema>;
export type AgentRunStatus = z.infer<typeof agentRunStatusSchema>;
export type AgentEventLevel = z.infer<typeof agentEventLevelSchema>;
export type RegisterAgentRuntimeInput = z.infer<typeof registerAgentRuntimeInputSchema>;
export type HeartbeatAgentRuntimeInput = z.infer<typeof heartbeatAgentRuntimeInputSchema>;
export type ReportAgentRuntimeDiagnosticsInput = z.infer<typeof reportAgentRuntimeDiagnosticsInputSchema>;
export type DisableAgentRuntimeInput = z.infer<typeof disableAgentRuntimeInputSchema>;
export type UpdateAgentProfileInput = z.infer<typeof updateAgentProfileInputSchema>;
export type ArchiveAgentProfileInput = z.infer<typeof archiveAgentProfileInputSchema>;
export type CreateAgentConversationInput = z.infer<typeof createAgentConversationInputSchema>;
export type AppendAgentConversationMessageInput = z.infer<typeof appendAgentConversationMessageInputSchema>;
export type CreateAgentTextAttachmentInput = z.infer<typeof createAgentTextAttachmentInputSchema>;
export type CreateAgentTaskInput = z.infer<typeof createAgentTaskInputSchema>;
export type CancelAgentTaskInput = z.infer<typeof cancelAgentTaskInputSchema>;
export type RetryAgentTaskInput = z.infer<typeof retryAgentTaskInputSchema>;
export type ClaimAgentTaskInput = z.infer<typeof claimAgentTaskInputSchema>;
export type AppendAgentEventInput = z.infer<typeof appendAgentEventInputSchema>;
export type AppendAgentArtifactInput = z.infer<typeof appendAgentArtifactInputSchema>;
export type CompleteAgentTaskInput = z.infer<typeof completeAgentTaskInputSchema>;

/** Successful release requires coverage of every required platform, not just existing jobs. */
export function requiredPublishPlatforms(packageItems: unknown, workPlatforms: readonly string[] = []): string[] {
  const platforms = Array.isArray(packageItems) ? packageItems.flatMap((item: unknown) =>
    item && typeof item === 'object' && 'platform' in item && typeof item.platform === 'string' ? [item.platform] : []) : [];
  return [...new Set([...workPlatforms, ...platforms])];
}

export function isWorkReleaseComplete(jobs: readonly { id?: string; publishPackageId?: string; retryOfJobId?: string | null; status: string; platform?: string | null; provider?: string; releaseUrl?: string | null; channel?: { platform: string } | null }[], platforms: readonly string[] = []): boolean {
  const requiredJobs = jobs.filter((job) => job.status !== 'cancelled' && !(job.id && job.status === 'failed' && jobs.some((child) => child.retryOfJobId === job.id && child.publishPackageId === job.publishPackageId && (child.platform ?? child.channel?.platform) === (job.platform ?? job.channel?.platform))));
  return requiredJobs.length > 0 && requiredJobs.every((job) => job.status === 'published' && (job.provider !== 'manual_handoff' || Boolean(job.releaseUrl)))
    && platforms.every((platform) => requiredJobs.some((job) => (job.platform ?? job.channel?.platform) === platform));
}

export const prepareManualHandoffInputSchema = z.object({
  confirmation: z.literal('PREPARE_MANUAL_HANDOFF'),
  targets: z.array(z.object({ platform: z.string().min(1).max(80), channelId: z.string().min(1) })).min(1).max(10)
});
export const recordManualHandoffInputSchema = z.object({
  confirmation: z.literal('RECORD_MANUAL_HANDOFF'),
  action: z.enum(['start', 'failed', 'published', 'cancel']),
  note: z.string().trim().min(1).max(1000),
  releaseUrl: z.string().trim().url().max(2000).refine((url) => /^https?:\/\//i.test(url), 'Only HTTP(S) evidence URLs are allowed.').optional(),
  externalId: z.string().trim().min(1).max(240).optional(),
  failureReason: z.string().trim().min(1).max(1000).optional()
}).superRefine((input, ctx) => {
  if (input.action === 'published' && !input.releaseUrl) ctx.addIssue({ code: 'custom', message: 'Release evidence URL is required.' });
  if (input.action === 'failed' && !input.failureReason) ctx.addIssue({ code: 'custom', message: 'Failure reason is required.' });
});
export type PrepareManualHandoffInput = z.infer<typeof prepareManualHandoffInputSchema>;
export type RecordManualHandoffInput = z.infer<typeof recordManualHandoffInputSchema>;

export const productionRecipes = [{
  id: 'github-trending-video', version: '1.0.0', name: 'GitHub Trending V2',
  taskKind: 'render', providerId: 'hyperframes', skill: 'github-trending-video/video',
  builderSha256: '436f9c8bf8d8ddb85744bd26a6a49abaf18dc2b2fd139cf7e3985418bdb08fae',
  validatorSha256: '4129db3421c9092121ce1c3da4454651cc0850a0d43d8d3b475555f34a7124b8',
  templateVersion: 'v2', width: 1440, height: 1920, fps: 30,
  requiredInputs: ['preparedProjectDirectory'], requiredRoles: ['preview', 'final_video'],
  timeoutSeconds: 1800, automaticRetry: false
}] as const;

export const nativeProductionCapability = 'creator_media_v1';
export const nativeProductionRecipeId = 'creator-media';
export const productionImageMaxBytes = 2 * 1024 * 1024;
export const nativeProductionInputSchema = z.object({
  images: z.array(z.string().min(1).max(150000).regex(/^[A-Za-z0-9+/]+={0,2}$/)).min(1).max(6).optional(),
  imageVersionIds: z.array(z.string().min(1).max(128)).min(1).max(6).optional(),
  copy: z.string().trim().min(1).max(4000)
}).strict().refine(input => !!input.images !== !!input.imageVersionIds, 'Choose image versions or upload images.');
export function nativeProductionMode(preset?: string) {
  if (preset === 'carousel-v1') return 'carousel';
  if (preset === 'single-image-v1') return 'image';
  return null;
}
export function nativeProductionRoles(_mode: 'carousel' | 'image', count: number): string[] {
  return [...Array.from({length: count}, (_, index) => 'image_' + (index + 1)), 'script', 'sources', 'qa_report'];
}

export * from './runtime-skills.js';

import { runtimeSkillSampleRecipe } from './runtime-skills.js';
import { remotionRecipeId, remotionTemplateChoiceSchema } from './remotion-production.js';
export * from './remotion-production.js';

export const productionArtifactSchema = z.object({
  recipeId: z.enum(['github-trending-video', nativeProductionRecipeId, 'narration-alignment', mixedSourceRecipe, runtimeSkillSampleRecipe, remotionRecipeId]), recipeVersion: z.literal('1.0.0'),
  role: z.enum(['preview', 'final_video', 'script', 'sources', 'qa_report', 'subtitles', 'caption_timing', 'narration_audio', 'timeline', 'website_research', 'editable_project', 'image_1', 'image_2', 'image_3', 'image_4', 'image_5', 'image_6']),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
  duration: z.number().positive().optional(), dryRun: z.literal(false)
}).superRefine((value, ctx) => {
  if (value.role === 'website_research' && value.recipeId !== remotionRecipeId) ctx.addIssue({ code: 'custom', message: 'Website research belongs to a Remotion website task.' });
  if (value.recipeId === 'github-trending-video' && value.role.startsWith('image_')) {
    ctx.addIssue({ code: 'custom', message: 'Image role is unsupported by this recipe.' });
  }
  if (['preview', 'final_video'].includes(value.role) && (!value.width || !value.height || !value.duration)) {
    ctx.addIssue({ code: 'custom', message: 'Video artifacts require dimensions and duration.' });
  }
});

export const reviewAssetInputSchema = z.object({ status: z.enum(['approved', 'rejected']),
  expectedTaskId: z.string().min(1).nullable().optional(), note: z.string().trim().min(1).max(1000) });

export const renewTaskLeaseInputSchema = z.object({
  runId: z.string().min(1), phase: z.enum(['executing', 'finalizing']).default('executing'),
  resumeFinalization: z.boolean().default(false)
});


export const saveProductionDefaultInputSchema = z.object({
  seriesId: z.string().min(1).optional(),
  expectedRevision: z.number().int().min(0),
  recipeId: z.literal('github-trending-video'),
  recipeVersion: z.literal('1.0.0'),
  targetPlatforms: z.array(channelPlatformSchema).min(1).max(6).refine((items) => new Set(items).size === items.length)
});
export const productionBatchSelectionInputSchema = z.object({
  seriesId: z.string().min(1).optional(), defaultId: z.string().min(1), defaultRevision: z.number().int().min(1),
  items: z.array(z.object({ projectId: z.string().min(1), preparedProjectDirectory: z.string().trim().max(1000), preflightTaskId: z.string().min(1).optional() })).min(1).max(20)
    .refine((items) => new Set(items.map((item) => item.projectId)).size === items.length)
});
export const enqueueProductionBatchInputSchema = productionBatchSelectionInputSchema.extend({
  confirmation: z.literal('ENQUEUE_CONFIRMED_WORKS'), requestKey: z.string().trim().min(8).max(120),
  eligibilityDigest: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).refine((input) => Boolean(input.eligibilityDigest) || input.items.every((item) => item.preparedProjectDirectory.length > 0), 'Every project needs a prepared directory.');
export const batchPreparationChecksInputSchema = z.object({
  requestKey: z.string().trim().min(8).max(70),
  items: productionBatchSelectionInputSchema.shape.items
});
export const queueRecoveryInputSchema = z.object({
  confirmation: z.literal('MANAGE_PRODUCTION_TASKS'), action: z.enum(['cancel', 'checkpoint', 'restart']), reason: z.string().trim().min(1).max(500),
  taskIds: z.array(z.string().min(1)).min(1).max(20).refine((ids) => new Set(ids).size === ids.length)
});
export type ProductionBatchSelectionInput = z.infer<typeof productionBatchSelectionInputSchema>;
export type BatchPreparationChecksInput = z.infer<typeof batchPreparationChecksInputSchema>;
export type QueueRecoveryInput = z.infer<typeof queueRecoveryInputSchema>;
export type SaveProductionDefaultInput = z.infer<typeof saveProductionDefaultInputSchema>;
export type EnqueueProductionBatchInput = z.infer<typeof enqueueProductionBatchInputSchema>;


export const feedbackActionSchema = z.enum(['test', 'amplify', 'stabilize', 'hold']);
export const feedbackWindowSchema = z.object({ windowStart: z.string().datetime(), windowEnd: z.string().datetime() }).refine((input) => {
  const span = Date.parse(input.windowEnd) - Date.parse(input.windowStart);
  return span > 0 && span <= 90 * 24 * 60 * 60 * 1000;
}, { message: 'Feedback window must be positive and at most 90 days.' });
export const saveFeedbackReviewInputSchema = z.object({
  confirmation: z.literal('SAVE_FEEDBACK_REVIEW'), requestKey: z.string().trim().min(8).max(120),
  windowStart: z.string().datetime(), windowEnd: z.string().datetime(), parentReviewId: z.string().min(1).optional(),
  note: z.string().trim().min(1).max(2000),
  decisions: z.array(z.object({ projectId: z.string().min(1), evidenceDigest: z.string().length(64), action: feedbackActionSchema, rationale: z.string().trim().min(1).max(1200) })).min(1).max(20)
    .refine((items) => new Set(items.map((item) => item.projectId)).size === items.length)
}).refine((input) => feedbackWindowSchema.safeParse(input).success, { message: 'Invalid feedback window.' });
export const createFeedbackProposalInputSchema = z.object({
  // strategyId is optional: the service falls back to the workspace strategy and creates an explicit, audited default when none exists.
  requestKey: z.string().trim().min(8).max(120), strategyId: z.string().min(1).optional(),
  items: z.array(z.object({ decisionId: z.string().min(1), kind: z.enum(['topic', 'series']), title: z.string().trim().min(1).max(200).optional(), brief: z.string().trim().min(1).max(4000).optional(), seriesName: z.string().trim().min(1).max(160).optional() })).min(1).max(20)
    .refine((items) => new Set(items.map((item) => item.decisionId)).size === items.length)
});
export type SaveFeedbackReviewInput = z.infer<typeof saveFeedbackReviewInputSchema>;
export type CreateFeedbackProposalInput = z.infer<typeof createFeedbackProposalInputSchema>;


export const preparedProjectCheckInputSchema = z.object({
  preparedProjectDirectory: z.string().trim().min(1).max(1000),
  requestKey: z.string().trim().min(8).max(120)
});
export const preparedProjectReportSchema = z.object({
  version: z.literal(1), directory: z.string().min(1), checkedAt: z.string().datetime(),
  ready: z.boolean(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  checklist: z.array(z.object({ id: z.enum(['documents', 'resources', 'subtitles', 'recipe']), status: z.enum(['passed', 'blocked']) })).length(4),
  issues: z.array(z.object({ group: z.enum(['documents', 'resources', 'subtitles', 'recipe']), code: z.string().max(100), path: z.string().max(1500), message: z.string().max(1500) })).max(300)
}).refine((report) => report.ready === (report.issues.length === 0 && report.fingerprint !== null && report.checklist.every((item) => item.status === 'passed')), 'Inconsistent preparation check result');
export type PreparedProjectReport = z.infer<typeof preparedProjectReportSchema>;

// Versioned project commands (shared by Web, API and Desktop Runtime).
export const creationPresets = {
  'single-image-v1': {
    nameZh: '单图配文', nameEn: 'Single Image Post',
    mode: 'single-image', format: 'image',
    descriptionZh: '1080 × 1350 · 一张主图与中文配文',
    descriptionEn: '1080 × 1350 · one lead image and Chinese copy'
  },
  'carousel-v1': {
    nameZh: '多页轮播', nameEn: 'Carousel',
    mode: 'carousel', format: 'carousel',
    descriptionZh: '4–6 页 · 每页一个结论',
    descriptionEn: '4–6 slides · one takeaway per slide'
  }
} as const;
export type CreationPreset = keyof typeof creationPresets;
export const imageCreationPresetIds = ['single-image-v1', 'carousel-v1'] as const satisfies readonly CreationPreset[];
export const creationTemplateSkills = {
  'single-image-v1': { binding: 'compatible', skills: ['image-post'] },
  'carousel-v1': { binding: 'compatible', skills: ['image-post'] }
} as const satisfies Record<CreationPreset, {binding:'fixed'|'compatible';skills:readonly [string,...string[]]}>;
export const creationPresetSchema = z.enum(Object.keys(creationPresets) as CreationPreset[]);

/** Presets that can start without an inspiration source. */
export function allowsSourceFreeStart(preset?: CreationPreset) {
  return preset === 'single-image-v1';
}

export const creatorBriefSchema = z.object({
 creationPreset: creationPresetSchema.optional(),
 successSignal:z.string().max(4000).default(''), resourceNeeds:z.array(z.string().max(4000)).max(50).default([]),
 topic: z.string().trim().min(1).max(200), objective: z.string().trim().max(4000).default(''),
 audience: z.string().trim().max(4000).default(''), coreArgument: z.string().trim().max(4000).default(''),
 angle: z.string().trim().max(4000).default(''), outline: z.array(z.string().max(4000)).max(50).default([]),
 platforms: z.array(z.enum(['youtube','tiktok'])).min(1).max(2).refine(v=>new Set(v).size===v.length),
 format: z.string().max(120).default('video'), language: z.string().max(40).default('zh-CN'),
 constraints: z.array(z.string().max(4000)).max(50).default([]), openQuestions: z.array(z.string().max(4000)).max(50).default([])
}).strict().refine(
 brief => !brief.creationPreset || brief.format === creationPresets[brief.creationPreset].format,
 { path: ['format'], message: 'Format must match the selected creation template.' }
);
export const creatorIntakeSchema = z.object({
 sources: z.array(z.object({kind:z.literal('inspiration'),inspirationItemId:z.string().min(1),expectedUpdatedAt:z.string().datetime().optional()}).strict()).max(50),
 briefDraft: creatorBriefSchema,
 remotionTemplate: remotionTemplateChoiceSchema.optional(),
 creationTemplateSlug: z.string().trim().min(1).max(64).optional(),
 projectName: z.string().trim().min(1).max(80).optional(),
 mixedSourcePrompt: z.string().trim().min(1).max(4000).optional(),
 startConversation: z.boolean().default(false)
}).strict().refine(input => !input.remotionTemplate || (!input.mixedSourcePrompt &&
  !input.briefDraft.creationPreset && input.briefDraft.format === 'video'), { path: ['remotionTemplate'], message: 'Select one compatible video template.' })
 .refine(input => input.sources.length > 0 || !input.briefDraft.creationPreset || allowsSourceFreeStart(input.briefDraft.creationPreset), {
 path: ['sources'], message: 'Choose an inspiration source for this template.'
}).refine(input => !input.projectName || (input.briefDraft.language.toLowerCase().startsWith('zh')
 ? Array.from(input.projectName).length <= 16
 : input.projectName.split(/\s+/).filter(Boolean).length <= 8), {
 path: ['projectName'], message: '项目名称最多 16 个字或 8 个英文词 / Project names must use at most 16 Chinese characters or 8 words.'
});
export const creatorSelectionSchema=z.object({recipeId:z.literal('github-trending-video'),recipeVersion:z.literal('1.0.0'),templateVersion:z.literal('v2')}).strict();
export const creatorRevisionSchema = z.object({skillSelection:creatorSelectionSchema.optional(),expectedGeneration:z.number().int().min(0),baseRevisionId:z.string().min(1),brief:creatorBriefSchema,sourceIds:z.array(z.string().min(1)).max(50),reason:z.string().trim().min(1).max(1000)}).strict().refine(input => input.sourceIds.length > 0 || !input.brief.creationPreset || allowsSourceFreeStart(input.brief.creationPreset), {path:['sourceIds'],message:'A source is required for this template.'});
export const creatorConfirmSchema = z.object({expectedGeneration:z.number().int().min(0),expectedDigest:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().min(1).max(1000)}).strict();
export type CreatorIntake = z.infer<typeof creatorIntakeSchema>;
export type CreatorRevision = z.infer<typeof creatorRevisionSchema>;
export type CreatorConfirm = z.infer<typeof creatorConfirmSchema>;

export const creatorExecutionPlanSchema=z.object({confirmedRevisionId:z.string().min(1),skillVersionId:z.string().min(1),templateVersionId:z.string().min(1),runtimeId:z.string().min(1),preparedProjectHandle:z.string().min(1)}).strict();
export const creatorGrantSchema=z.object({planId:z.string().min(16),planDigest:z.string().regex(/^[a-f0-9]{64}$/),explicitConfirmation:z.literal(true)}).strict();
export const creatorLaunchSchema=z.object({workspaceId:z.string().min(1),projectId:z.string().min(1),contractVersion:z.literal('ms20-domain.v1'),grantId:z.string().min(1),planDigest:z.string().regex(/^[a-f0-9]{64}$/),expectedGeneration:z.number().int().min(0),requestKey:z.string().min(16).max(120),expectedRecipe:z.literal('github-trending-video').optional()}).strict();
export const creatorReviewSchema=z.object({subject:z.literal('file_version'),id:z.string().min(1),action:z.enum(['approve','reject','revoke']),contentDigest:z.string().regex(/^[a-f0-9]{64}$/),dependencyDigest:z.string().regex(/^[a-f0-9]{64}$/),expectedContextDigest:z.string().regex(/^[a-f0-9]{64}$/),expectedGeneration:z.number().int().min(0),reason:z.string().trim().min(1).max(1000)}).strict();

export const copilotBriefChangesSchema = z.object({
  topic: z.string().trim().min(1).max(200).optional(),
  objective: z.string().trim().max(4000).optional(),
  audience: z.string().trim().max(4000).optional(),
  coreArgument: z.string().trim().max(4000).optional(),
  angle: z.string().trim().max(4000).optional()
}).strict();
import { graphicPostSchema, graphicPageCountMatches } from './graphic-post.js';
export * from './graphic-post.js';
export * from './failure-copy.js';
export const copilotGuidanceSchema = z.object({
  phase: z.enum(['clarifying','plan_ready','discussion']),
  clarifications: z.array(z.object({
    id: z.string().trim().min(1).max(80),
    statement: z.string().trim().min(1).max(1000),
    why: z.string().trim().max(1000).optional()
  }).strict()).max(8).default([]),
  plan: z.object({
    title: z.string().trim().min(1).max(200),
    summary: z.string().trim().min(1).max(4000),
    steps: z.array(z.object({
      title: z.string().trim().min(1).max(200),
      details: z.string().trim().min(1).max(2000),
      checkpoint: z.string().trim().max(1000).optional()
    }).strict()).min(1).max(12),
    deliverables: z.array(z.string().trim().min(1).max(1000)).max(20).default([]),
    library: z.object({
      templateId: creationPresetSchema,
      imageVersionIds: z.array(z.string().min(1).max(128)).max(6).refine(ids => new Set(ids).size === ids.length),
      missingMaterials: z.array(z.string().trim().min(1).max(400)).max(6).default([]),
      graphic: graphicPostSchema.optional()
    }).strict().refine(library => !library.graphic || graphicPageCountMatches(library.templateId, library.graphic.pages.length)).optional(),
    assumptions: z.array(z.string().trim().min(1).max(1000)).max(20).default([])
  }).strict().optional()
}).strict().refine(value => value.phase !== 'clarifying' || value.clarifications.length > 0, {
  path: ['clarifications'], message: 'Clarifying guidance requires at least one item.'
}).refine(value => value.phase !== 'plan_ready' || Boolean(value.plan), {
  path: ['plan'], message: 'Plan-ready guidance requires a plan.'
});
import { projectResearchResultSchema, projectVideoDraftSchema } from './project-research.js';
import { draftReviewSchema } from './video-direction.js';
export * from './project-research.js';

export const copilotResultSchema = z.object({
  displayText: z.string().trim().min(1).max(12000),
  model: z.string().min(1).max(200),
  recovery: z.object({sourceTaskId:z.string(),executionReplayed:z.literal(false)}).optional(),
  changes: copilotBriefChangesSchema.optional(),
  guidance: copilotGuidanceSchema.optional(),
  research: projectResearchResultSchema.optional(),
  videoDraft: projectVideoDraftSchema.optional(),
  draftReview: draftReviewSchema.optional(),
  materialInventory: projectMaterialInventorySchema.optional(),
  visualRevision: z.object({ sourceTaskId: z.string().min(1).max(100) }).strict().optional(),
  voiceRevision: z.object({
    sourceTaskId: z.string().min(1).max(100),
    voiceId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    voiceName: z.string().trim().max(160).optional()
  }).strict().optional()
}).strict();

export { creationChannels, type CreationCapability } from './creation-channels.js';
export { isDefaultGithubTrendingRequest, publicGitHubPage, publicGitHubRepository, requiresGitHubRoundupSources } from './github-page.js';

export * from "./mixed-source.js";
export * from './motion-assets.js';
export * from './motion-narrative.js';
export * from './motion-release.js';

export { creationDurationGuidance } from './creation-duration.js';

export * from './skill-packages.js';
export * from './reference-extraction.js';
export * from './workspace-assistant.js';
export * from './film-theme.js';
export * from './motion-skill.js';
export * from './platform-discovery.js';
