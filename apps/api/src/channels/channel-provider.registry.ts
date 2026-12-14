import type {
  ChannelConnectionMode,
  ChannelPlatform,
  ChannelPublishingMode
} from '@maxsocial/shared';

interface ChannelProviderMetadata {
  id: ChannelPlatform;
  name: string;
  aliases?: string[];
  connectionMode: ChannelConnectionMode;
  publishingMode: ChannelPublishingMode;
  adapter: {
    id: string;
    dryRun: boolean;
    externalDelivery: boolean;
    tokenRefresh: boolean;
  };
  capabilities: {
    automaticPublishing: boolean;
    manualPackage: boolean;
    validation: boolean;
    metrics: boolean;
  };
  catalog: {
    rolloutStage: 'dry_run_adapter' | 'manual_package_boundary';
    contentTypes: string[];
    publishingSurfaces: string[];
    assetRequirements: string[];
    limits: string[];
    handoffChecklist: string[];
  };
  setup?: ChannelProviderSetup;
}

type ChannelProviderSetup = {
  credentialFields: Array<{
    key: string;
    label: string;
    required: boolean;
    secret: boolean;
    envReferenceOnly: boolean;
  }>;
  accountFields: string[];
  settingFields: string[];
  publishActions: string[];
  safetyNotes: string[];
};

type ChannelProviderImplementation = {
  family:
    | 'social_status'
    | 'professional'
    | 'content_article'
    | 'webhook'
    | 'video'
    | 'local_visual'
    | 'community'
    | 'campaign'
    | 'streaming'
    | 'manual_cn';
  phase: 'mvp' | 'post_mvp' | 'commercial_rollout';
  status: 'manual_package' | 'controlled_dry_run' | 'real_rollout_candidate';
  nextAction: string;
  smokeStrategy: 'registry_only' | 'representative_family' | 'provider_specific_rollout';
};

type ChannelProviderResponse = ChannelProviderMetadata & {
  aliases: string[];
  setup: ChannelProviderSetup;
  implementation: ChannelProviderImplementation;
};

type ChannelProviderExecutionQueueItem = {
  rank: number;
  providerId: ChannelPlatform;
  providerName: string;
  family: ChannelProviderImplementation['family'];
  phase: ChannelProviderImplementation['phase'];
  status: ChannelProviderImplementation['status'];
  adapter: string;
  currentBoundary: 'manual_package' | 'controlled_dry_run' | 'real_rollout_candidate';
  nextMilestone: string;
  recommendedAction: string;
  smokeStrategy: ChannelProviderImplementation['smokeStrategy'];
  blockers: string[];
};

type ChannelProviderExecutionQueue = {
  provider: 'channel_provider_execution_queue';
  generatedFrom: 'channel_provider_registry';
  summary: {
    total: number;
    realRolloutCandidates: number;
    controlledDryRunAdapters: number;
    manualPackageBoundaries: number;
    representativeSmokeFamilies: ChannelProviderImplementation['family'][];
  };
  items: ChannelProviderExecutionQueueItem[];
};

const providers: Record<ChannelPlatform, ChannelProviderMetadata> = {
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    adapter: {
      id: 'telegram_official_api',
      dryRun: true,
      externalDelivery: true,
      tokenRefresh: false
    },
    capabilities: {
      automaticPublishing: true,
      manualPackage: true,
      validation: true,
      metrics: false
    },
    catalog: {
      rolloutStage: 'dry_run_adapter',
      contentTypes: ['message', 'announcement', 'link_post'],
      publishingSurfaces: ['channel', 'group'],
      assetRequirements: ['Optional image, video, document, or link preview asset.'],
      limits: ['Confirm bot permissions and destination channel before automatic delivery.'],
      handoffChecklist: [
        'Verify bot access to the destination channel or group.',
        'Preview links, mentions, and line breaks before delivery.'
      ]
    }
  },
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    connectionMode: 'oauth',
    publishingMode: 'automatic',
    adapter: {
      id: 'youtube_data_api',
      dryRun: true,
      externalDelivery: true,
      tokenRefresh: true
    },
    capabilities: {
      automaticPublishing: true,
      manualPackage: true,
      validation: true,
      metrics: true
    },
    catalog: {
      rolloutStage: 'dry_run_adapter',
      contentTypes: ['video', 'short', 'community_post'],
      publishingSurfaces: ['channel'],
      assetRequirements: ['Video asset, title, description, thumbnail, and visibility setting.'],
      limits: ['Title should stay within 100 characters for the current validation rule.'],
      handoffChecklist: [
        'Attach final video and thumbnail assets.',
        'Confirm visibility, playlist, audience, tags, and rights settings.'
      ]
    }
  },
  instagram: dryRunAdapterProvider('instagram', 'Instagram', 'oauth', 'instagram_graph_api', {
    contentTypes: ['feed_post', 'carousel', 'reel', 'story'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Image, carousel, Reel, or Story creative is required before handoff.'],
    limits: ['Caption validation keeps Instagram body under 2,200 characters.'],
    handoffChecklist: [
      'Confirm Instagram professional account access and media destination.',
      'Preview media order, caption, hashtags, tags, and first-frame crop before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  facebook: manualProvider('facebook', 'Facebook', {
    contentTypes: ['page_post', 'group_post', 'link_post', 'reel'],
    publishingSurfaces: ['page', 'group', 'profile'],
    assetRequirements: ['Optional image, video, or link preview asset.'],
    limits: ['Audience and destination must be selected during manual handoff.']
  }),
  facebook_page: dryRunAdapterProvider('facebook_page', 'Facebook Page', 'oauth', 'facebook_page_graph_api', {
    contentTypes: ['page_post', 'reel', 'link_post', 'event_update'],
    publishingSurfaces: ['page'],
    assetRequirements: ['Page destination, optional media asset, link preview, and audience setting.'],
    limits: ['Page role, brand safety, and Meta policy checks remain manual until the API adapter rollout.'],
    handoffChecklist: [
      'Confirm Facebook Page role and destination.',
      'Preview media, link card, audience, and comment settings before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  threads: dryRunAdapterProvider('threads', 'Threads', 'oauth', 'threads_api', {
    contentTypes: ['post', 'thread'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Optional image or link card asset.'],
    limits: ['Body validation keeps Threads copy under 500 characters.'],
    handoffChecklist: [
      'Confirm Threads profile and whether the payload is a single post or thread.',
      'Preview link cards, mentions, and opening line before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  linkedin: dryRunAdapterProvider('linkedin', 'LinkedIn', 'oauth', 'linkedin_ugc_api', {
    contentTypes: ['profile_post', 'company_page_post', 'article'],
    publishingSurfaces: ['profile', 'company_page'],
    assetRequirements: ['Optional image, document, video, or link preview asset.'],
    limits: ['Body validation keeps LinkedIn copy under 3,000 characters.'],
    handoffChecklist: [
      'Confirm personal profile or Company Page destination.',
      'Review link preview, mentions, document/video attachment, and compliance tone.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  linkedin_page: dryRunAdapterProvider('linkedin_page', 'LinkedIn Page', 'oauth', 'linkedin_page_ugc_api', {
    contentTypes: ['company_page_post', 'article', 'document_post'],
    publishingSurfaces: ['company_page'],
    assetRequirements: ['Company Page destination, optional image, document, video, or link preview asset.'],
    limits: ['Company Page admin rights and professional tone should be checked before handoff.'],
    handoffChecklist: [
      'Confirm LinkedIn Page admin access and target organization.',
      'Review link preview, mentions, document/video attachment, and compliance tone.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  reddit: dryRunAdapterProvider('reddit', 'Reddit', 'oauth', 'reddit_api', {
    contentTypes: ['text_post', 'link_post', 'image_post', 'video_post'],
    publishingSurfaces: ['subreddit'],
    assetRequirements: ['Asset depends on subreddit post type.'],
    limits: ['Subreddit rules must be reviewed before handoff.'],
    handoffChecklist: [
      'Confirm subreddit, flair, and post type.',
      'Review subreddit rules, title/body fit, and link/media preview before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  mastodon: dryRunAdapterProvider('mastodon', 'Mastodon', 'api_key', 'mastodon_api', {
    contentTypes: ['status', 'thread'],
    publishingSurfaces: ['server_profile'],
    assetRequirements: ['Optional media attachment and content warning.'],
    limits: ['Server-specific limits can differ; default validation uses 500 characters.'],
    handoffChecklist: [
      'Confirm server profile, visibility, and content warning needs.',
      'Preview media attachments and thread structure before publishing.'
    ]
  }, { metrics: true }),
  bluesky: dryRunAdapterProvider('bluesky', 'Bluesky', 'api_key', 'bluesky_atproto_api', {
    contentTypes: ['post', 'thread'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Optional image or link card asset.'],
    limits: ['Body validation keeps Bluesky copy under 300 characters.'],
    handoffChecklist: [
      'Confirm Bluesky handle and thread/card structure.',
      'Preview links, mentions, and alt text before publishing.'
    ]
  }, { metrics: true }),
  pinterest: dryRunAdapterProvider('pinterest', 'Pinterest', 'oauth', 'pinterest_api', {
    contentTypes: ['pin'],
    publishingSurfaces: ['board'],
    assetRequirements: ['Vertical pin creative and destination URL are recommended.'],
    limits: ['Destination URL should be confirmed during handoff.'],
    handoffChecklist: [
      'Confirm board, destination URL, and creative dimensions.',
      'Preview pin title, description, and outbound link before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  tiktok: dryRunAdapterProvider('tiktok', 'TikTok', 'oauth', 'tiktok_content_posting_api', {
    contentTypes: ['short_video'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Short video, cover frame, caption, and sound usage note are required.'],
    limits: ['Caption validation keeps TikTok body under 2,200 characters.'],
    handoffChecklist: [
      'Confirm short-video asset, cover, caption, and music rights.',
      'Preview privacy, disclosure, tags, and upload constraints before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  wordpress: dryRunAdapterProvider('wordpress', 'WordPress', 'api_key', 'wordpress_rest_api', {
    contentTypes: ['post', 'page'],
    publishingSurfaces: ['site'],
    assetRequirements: ['Featured image, slug, category, and excerpt are recommended.'],
    limits: ['Body validation expects a long-form draft of at least 300 characters.'],
    handoffChecklist: [
      'Confirm site, category, slug, excerpt, and featured image.',
      'Preview headings, embeds, links, and canonical/source settings before publishing.'
    ]
  }),
  medium: dryRunAdapterProvider('medium', 'Medium', 'api_key', 'medium_publication_api', {
    contentTypes: ['story'],
    publishingSurfaces: ['profile', 'publication'],
    assetRequirements: ['Hero image, subtitle, tags, and canonical link are recommended.'],
    limits: ['Body validation expects a long-form draft of at least 300 characters.'],
    handoffChecklist: [
      'Confirm target profile or publication, tags, and canonical link.',
      'Preview headings, embeds, subtitle, and call to action before publishing.'
    ]
  }),
  google_business: dryRunAdapterProvider('google_business', 'Google Business Profile', 'oauth', 'google_business_profile_api', {
    contentTypes: ['update', 'offer', 'event'],
    publishingSurfaces: ['business_location'],
    assetRequirements: ['Business location, image, CTA, and destination URL should be confirmed.'],
    limits: ['Local business policy and location ownership must be checked before handoff.'],
    handoffChecklist: [
      'Confirm business location ownership, update type, CTA, and offer/event timing.',
      'Preview local policy fit, image, and destination URL before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  dribbble: dryRunAdapterProvider('dribbble', 'Dribbble', 'oauth', 'dribbble_api', {
    contentTypes: ['shot'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Final visual shot, tags, and project link are required.'],
    limits: ['Design asset dimensions and tags should be checked in Dribbble preview.'],
    handoffChecklist: [
      'Confirm final shot image/video, tags, project link, and team/profile destination.',
      'Preview crop, description, and external links before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  slack: {
    id: 'slack',
    name: 'Slack',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    adapter: {
      id: 'slack_incoming_webhook',
      dryRun: true,
      externalDelivery: true,
      tokenRefresh: false
    },
    capabilities: {
      automaticPublishing: true,
      manualPackage: true,
      validation: true,
      metrics: false
    },
    catalog: {
      rolloutStage: 'dry_run_adapter',
      contentTypes: ['channel_message', 'announcement'],
      publishingSurfaces: ['workspace_channel'],
      assetRequirements: ['Destination channel and optional file/link attachment.'],
      limits: ['Incoming webhook URL must remain in environment secrets; confirm workspace/channel audience before delivery.'],
      handoffChecklist: [
        'Verify incoming webhook destination workspace and channel.',
        'Preview mentions, links, and attachment expectations before delivery.'
      ]
    }
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    adapter: {
      id: 'discord_webhook',
      dryRun: true,
      externalDelivery: true,
      tokenRefresh: false
    },
    capabilities: {
      automaticPublishing: true,
      manualPackage: true,
      validation: true,
      metrics: false
    },
    catalog: {
      rolloutStage: 'dry_run_adapter',
      contentTypes: ['channel_message', 'announcement'],
      publishingSurfaces: ['server_channel'],
      assetRequirements: ['Destination server/channel and optional media/link attachment.'],
      limits: ['Webhook URL must remain in environment secrets; confirm role mentions and channel rules before delivery.'],
      handoffChecklist: [
        'Verify webhook destination server and channel.',
        'Preview mentions, links, embeds, and attachment expectations before delivery.'
      ]
    }
  },
  lemmy: manualProvider('lemmy', 'Lemmy', {
    contentTypes: ['text_post', 'link_post'],
    publishingSurfaces: ['community'],
    assetRequirements: ['Community, title, body or URL, and instance context are required.'],
    limits: ['Community rules and instance moderation norms must be reviewed.']
  }),
  farcaster: manualProvider('farcaster', 'Farcaster', {
    contentTypes: ['cast', 'thread'],
    publishingSurfaces: ['profile', 'channel'],
    assetRequirements: ['Optional image, embed, channel context, and frame/link preview.'],
    limits: ['Cast length, channel context, and client-specific preview should be checked before handoff.'],
    handoffChecklist: [
      'Confirm Farcaster profile or channel context.',
      'Check embeds, frames, mentions, and opening line in the target client.'
    ]
  }),
  warpcast: manualProvider('warpcast', 'Warpcast', {
    contentTypes: ['cast', 'thread'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Optional image or embed asset.'],
    limits: ['Cast length and channel/context should be checked before handoff.']
  }),
  nostr: manualProvider('nostr', 'Nostr', {
    contentTypes: ['note', 'thread'],
    publishingSurfaces: ['relay_profile'],
    assetRequirements: ['Optional media link and relay context.'],
    limits: ['Relay availability and key custody remain outside the MVP adapter boundary.']
  }),
  vk: dryRunAdapterProvider('vk', 'VK', 'oauth', 'vk_api', {
    contentTypes: ['wall_post', 'community_post'],
    publishingSurfaces: ['profile', 'community'],
    assetRequirements: ['Optional media, link, and community destination.'],
    limits: ['Language, community, and audience settings must be checked before handoff.'],
    handoffChecklist: [
      'Confirm profile/community destination and audience.',
      'Preview media, link attachment, and language fit before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  devto: dryRunAdapterProvider('devto', 'DEV.to', 'api_key', 'devto_api', {
    contentTypes: ['article'],
    publishingSurfaces: ['profile', 'organization'],
    assetRequirements: ['Markdown article, cover image, tags, and canonical URL are recommended.'],
    limits: ['Tags and canonical URL should be reviewed before publishing.'],
    handoffChecklist: [
      'Confirm tags, cover image, canonical URL, and organization destination.',
      'Preview Markdown, code blocks, and call to action before publishing.'
    ]
  }, { metrics: true }),
  hashnode: dryRunAdapterProvider('hashnode', 'Hashnode', 'api_key', 'hashnode_api', {
    contentTypes: ['article'],
    publishingSurfaces: ['publication'],
    assetRequirements: ['Markdown article, cover image, tags, and canonical URL are recommended.'],
    limits: ['Publication, slug, and SEO metadata should be reviewed.'],
    handoffChecklist: [
      'Confirm publication, slug, tags, cover image, and canonical URL.',
      'Preview Markdown, SEO metadata, and call to action before publishing.'
    ]
  }, { metrics: true }),
  whop: manualProvider('whop', 'Whop', {
    contentTypes: ['community_post', 'announcement'],
    publishingSurfaces: ['community'],
    assetRequirements: ['Community destination and optional media/link attachment.'],
    limits: ['Commercial claims and member audience should be checked before handoff.']
  }),
  kick: manualProvider('kick', 'Kick', {
    contentTypes: ['stream_announcement'],
    publishingSurfaces: ['channel'],
    assetRequirements: ['Stream title, schedule, thumbnail, and CTA are recommended.'],
    limits: ['Live timing and channel moderation rules should be checked.']
  }),
  mewe: manualProvider('mewe', 'MeWe', {
    contentTypes: ['post', 'group_post'],
    publishingSurfaces: ['profile', 'group'],
    assetRequirements: ['Optional image, video, or link preview asset.'],
    limits: ['Group destination and audience should be checked before handoff.']
  }),
  twitch: manualProvider('twitch', 'Twitch', {
    contentTypes: ['stream_announcement', 'channel_update'],
    publishingSurfaces: ['channel'],
    assetRequirements: ['Stream title, schedule, category, and thumbnail are recommended.'],
    limits: ['Live timing, category, and moderation rules should be checked.']
  }),
  listmonk: dryRunAdapterProvider('listmonk', 'Listmonk', 'api_key', 'listmonk_api', {
    contentTypes: ['campaign'],
    publishingSurfaces: ['mailing_list'],
    assetRequirements: ['Subject, HTML/text body, list segment, and unsubscribe footer.'],
    limits: ['Consent, sender identity, and suppression list must be checked before handoff.'],
    handoffChecklist: [
      'Confirm list segment, sender identity, subject, and unsubscribe footer.',
      'Check consent, suppression list, HTML/text preview, and send window before delivery.'
    ]
  }, { metrics: true }),
  skool: manualProvider('skool', 'Skool', {
    contentTypes: ['community_post', 'course_update'],
    publishingSurfaces: ['community'],
    assetRequirements: ['Community destination and optional lesson/link attachment.'],
    limits: ['Member audience and course context should be checked before handoff.']
  }),
  moltbook: manualProvider('moltbook', 'Moltbook', {
    contentTypes: ['submolt_post', 'discussion', 'link_post'],
    publishingSurfaces: ['submolt'],
    assetRequirements: ['Target submolt, optional link/media asset, and agent/community context.'],
    limits: ['Submolt rules, agent identity, and audience expectations should be checked before handoff.'],
    handoffChecklist: [
      'Confirm the target submolt and whether the post is for agents, humans, or both.',
      'Check link preview, tags, and opening context before publishing.'
    ]
  }),
  xiaohongshu: manualProvider('xiaohongshu', 'Xiaohongshu', {
    contentTypes: ['note', 'image_carousel', 'short_video'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Cover image, image carousel or video, and topic tags are required.'],
    limits: ['Topic tags and mobile note layout should be checked before handoff.']
  }),
  douyin: manualProvider('douyin', 'Douyin', {
    contentTypes: ['short_video'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Short video, cover frame, caption, topics, and music rights note.'],
    limits: ['Caption validation keeps Douyin body under 2,200 characters.']
  }),
  wechat_official: manualProvider('wechat_official', 'WeChat Official Account', {
    contentTypes: ['article'],
    publishingSurfaces: ['official_account'],
    assetRequirements: ['Cover, author, summary, body, and original/source settings.'],
    limits: ['Mobile typography and links should be previewed in WeChat editor.']
  }),
  wechat_channels: manualProvider('wechat_channels', 'WeChat Channels', {
    contentTypes: ['short_video', 'video'],
    publishingSurfaces: ['channels'],
    assetRequirements: ['Final short video, cover image, caption, and topic tags.'],
    limits: ['Keep captions under 1,000 characters and review original declaration in WeChat Channels Studio.']
  }),
  bilibili: manualProvider('bilibili', 'Bilibili', {
    contentTypes: ['video', 'dynamic'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Video asset, cover image, partition, tags, and copyright/source settings.'],
    limits: ['Title validation keeps Bilibili titles under 80 characters.']
  }),
  x: dryRunAdapterProvider('x', 'X', 'oauth', 'x_api_v2_posts', {
    contentTypes: ['post', 'thread'],
    publishingSurfaces: ['profile'],
    assetRequirements: ['Optional image, video, or link card asset.'],
    limits: ['Body validation keeps X copy under 280 characters.'],
    handoffChecklist: [
      'Confirm whether this should be a single post or thread.',
      'Check mentions, links, media preview, and quote/reference context before publishing.'
    ]
  }, { tokenRefresh: true, metrics: true }),
  custom: manualProvider('custom', 'Custom Channel', {
    contentTypes: ['article', 'post', 'markdown', 'webhook'],
    publishingSurfaces: ['blog', 'cms', 'webhook'],
    assetRequirements: ['Defined by the workspace CustomChannelDefinition format specification.'],
    limits: ['Validated dynamically against the channel formatSpec before publishing.']
  })
};

export function getChannelProvider(platform: ChannelPlatform): ChannelProviderResponse {
  return withProviderAliases(providers[platform]);
}

export function listChannelProviders(): ChannelProviderResponse[] {
  return Object.values(providers).map(withProviderAliases);
}

export function listChannelProviderExecutionQueue(): ChannelProviderExecutionQueue {
  const items = listChannelProviders()
    .map(createExecutionQueueItem)
    .sort((left, right) => left.rank - right.rank || left.providerName.localeCompare(right.providerName));
  const representativeSmokeFamilies = [
    ...new Set(items.map((item) => item.family).filter((family) => itemNeedsRepresentativeSmoke(family, items)))
  ];

  return {
    provider: 'channel_provider_execution_queue',
    generatedFrom: 'channel_provider_registry',
    summary: {
      total: items.length,
      realRolloutCandidates: items.filter((item) => item.status === 'real_rollout_candidate').length,
      controlledDryRunAdapters: items.filter((item) => item.status === 'controlled_dry_run').length,
      manualPackageBoundaries: items.filter((item) => item.status === 'manual_package').length,
      representativeSmokeFamilies
    },
    items
  };
}

const providerAliases: Partial<Record<ChannelPlatform, string[]>> = {
  devto: ['dev.to'],
  facebook_page: ['facebook_pages', 'facebook-pages', 'fb_page'],
  google_business: ['gmb', 'google_my_business', 'google_business_profile'],
  instagram: ['instagram_standalone', 'instagram-standalone'],
  linkedin_page: ['linkedin_company', 'linkedin_company_page', 'linkedin-page'],
  x: ['twitter', 'twitter_x']
};

function withProviderAliases(provider: ChannelProviderMetadata): ChannelProviderResponse {
  return {
    ...provider,
    aliases: providerAliases[provider.id] ?? [],
    setup: provider.setup ?? createProviderSetup(provider),
    implementation: createProviderImplementation(provider)
  };
}

function createProviderImplementation(provider: ChannelProviderMetadata): ChannelProviderImplementation {
  const family = getProviderFamily(provider.id);
  const realRolloutCandidate = ['telegram', 'slack', 'discord'].includes(provider.id);
  const manualPackage = provider.catalog.rolloutStage === 'manual_package_boundary';

  if (realRolloutCandidate) {
    return {
      family,
      phase: 'commercial_rollout',
      status: 'real_rollout_candidate',
      nextAction: 'Keep dry-run and mock-success rehearsal active until a one-provider reviewed live rollout is scheduled.',
      smokeStrategy: 'provider_specific_rollout'
    };
  }

  if (manualPackage) {
    return {
      family,
      phase: ['xiaohongshu', 'douyin', 'wechat_official', 'wechat_channels', 'bilibili'].includes(provider.id) ? 'mvp' : 'post_mvp',
      status: 'manual_package',
      nextAction: 'Use MaxSocial publish packages and native editor handoff before promoting this provider to an adapter.',
      smokeStrategy: 'registry_only'
    };
  }

  return {
    family,
    phase: ['youtube'].includes(provider.id) ? 'mvp' : 'post_mvp',
    status: 'controlled_dry_run',
    nextAction: 'Exercise connected channel, provider preflight, payload plan, and controlled dry-run delivery before live API work.',
    smokeStrategy: 'representative_family'
  };
}

function createExecutionQueueItem(provider: ChannelProviderResponse): ChannelProviderExecutionQueueItem {
  const implementation = provider.implementation;
  const currentBoundary = implementation.status;

  return {
    rank: createExecutionRank(provider),
    providerId: provider.id,
    providerName: provider.name,
    family: implementation.family,
    phase: implementation.phase,
    status: implementation.status,
    adapter: provider.adapter.id,
    currentBoundary,
    nextMilestone: createExecutionNextMilestone(provider),
    recommendedAction: implementation.nextAction,
    smokeStrategy: implementation.smokeStrategy,
    blockers: createExecutionBlockers(provider)
  };
}

function createExecutionRank(provider: ChannelProviderResponse) {
  if (provider.implementation.status === 'real_rollout_candidate') {
    return ['telegram', 'slack', 'discord'].indexOf(provider.id) + 1;
  }

  if (provider.implementation.status === 'controlled_dry_run') {
    const familyRank: Record<ChannelProviderImplementation['family'], number> = {
      webhook: 10,
      content_article: 20,
      campaign: 30,
      professional: 40,
      social_status: 50,
      video: 60,
      local_visual: 70,
      community: 80,
      streaming: 90,
      manual_cn: 100
    };

    return familyRank[provider.implementation.family] + (provider.capabilities.metrics ? 0 : 5);
  }

  if (provider.implementation.phase === 'mvp') {
    return 150;
  }

  return 200;
}

function createExecutionNextMilestone(provider: ChannelProviderResponse) {
  if (provider.implementation.status === 'real_rollout_candidate') {
    return 'Reviewed one-provider live delivery rollout with env-gated credentials and monitored rollback.';
  }

  if (provider.implementation.status === 'controlled_dry_run') {
    return 'Keep provider preflight, payload plan, and controlled dry-run green before choosing a live API rollout.';
  }

  if (provider.implementation.phase === 'mvp') {
    return 'Keep native manual package handoff stable before considering a controlled adapter boundary.';
  }

  return 'Wait for user demand or API feasibility before promoting beyond registry/manual package coverage.';
}

function createExecutionBlockers(provider: ChannelProviderResponse) {
  if (provider.implementation.status === 'real_rollout_candidate') {
    return [
      'Live credential and rollout owner required.',
      'Real provider network calls must stay disabled by default.',
      'One-provider rollout window and rollback path required.'
    ];
  }

  if (provider.implementation.status === 'controlled_dry_run') {
    return [
      'Real provider API semantics not reviewed yet.',
      'Remote credential verification and refresh remain staged.',
      'Provider-specific media upload or analytics may need separate rollout.'
    ];
  }

  return [
    'Manual/native editor preview remains source of truth.',
    'API feasibility and user demand are not proven for adapter work.',
    'Representative registry smoke is enough until promotion is planned.'
  ];
}

function itemNeedsRepresentativeSmoke(
  family: ChannelProviderImplementation['family'],
  items: ChannelProviderExecutionQueueItem[]
) {
  return items.some((item) => item.family === family && item.smokeStrategy !== 'registry_only');
}

function getProviderFamily(providerId: ChannelPlatform): ChannelProviderImplementation['family'] {
  if (['slack', 'discord'].includes(providerId)) {
    return 'webhook';
  }

  if (['wordpress', 'medium', 'devto', 'hashnode'].includes(providerId)) {
    return 'content_article';
  }

  if (['listmonk'].includes(providerId)) {
    return 'campaign';
  }

  if (['youtube', 'tiktok', 'douyin', 'bilibili'].includes(providerId)) {
    return 'video';
  }

  if (['linkedin', 'linkedin_page', 'facebook_page'].includes(providerId)) {
    return 'professional';
  }

  if (['google_business', 'dribbble', 'pinterest'].includes(providerId)) {
    return 'local_visual';
  }

  if (['reddit', 'lemmy', 'facebook', 'vk', 'mewe', 'skool', 'moltbook', 'whop'].includes(providerId)) {
    return 'community';
  }

  if (['kick', 'twitch'].includes(providerId)) {
    return 'streaming';
  }

  if (['xiaohongshu', 'wechat_official'].includes(providerId)) {
    return 'manual_cn';
  }

  return 'social_status';
}

function createProviderSetup(provider: ChannelProviderMetadata): ChannelProviderSetup {
  return {
    credentialFields: createProviderCredentialFields(provider),
    accountFields: createProviderAccountFields(provider),
    settingFields: createProviderSettingFields(provider),
    publishActions: createProviderPublishActions(provider),
    safetyNotes: createProviderSafetyNotes(provider)
  };
}

function createProviderCredentialFields(provider: ChannelProviderMetadata): ChannelProviderSetup['credentialFields'] {
  if (provider.connectionMode === 'manual') {
    return [];
  }

  if (provider.connectionMode === 'oauth') {
    return [
      {
        key: 'oauthCredentialEnv',
        label: `${provider.name} OAuth credential environment reference`,
        required: true,
        secret: true,
        envReferenceOnly: true
      },
      ...(provider.adapter.tokenRefresh
        ? [
            {
              key: 'refreshTokenEnv',
              label: `${provider.name} refresh token environment reference`,
              required: true,
              secret: true,
              envReferenceOnly: true
            }
          ]
        : [])
    ];
  }

  return [
    {
      key: `${provider.id}ApiKeyEnv`,
      label: `${provider.name} API key environment reference`,
      required: true,
      secret: true,
      envReferenceOnly: true
    }
  ];
}

function createProviderAccountFields(provider: ChannelProviderMetadata): string[] {
  const destinationField = provider.catalog.publishingSurfaces[0] ?? 'destination';
  return ['accountName', 'accountHandle', destinationField];
}

function createProviderSettingFields(provider: ChannelProviderMetadata): string[] {
  if (provider.id === 'telegram') {
    return ['telegramChatId', 'telegramBotTokenEnv', 'publishingAdapterDryRun', 'publishingAdapterMode'];
  }

  if (provider.id === 'slack') {
    return ['slackWebhookUrlEnv', 'slackChannelId', 'publishingAdapterDryRun', 'publishingAdapterMode'];
  }

  if (provider.id === 'discord') {
    return ['discordWebhookUrlEnv', 'discordChannelId', 'publishingAdapterDryRun', 'publishingAdapterMode'];
  }

  if (provider.id === 'youtube') {
    return ['youtubeChannelId', 'defaultPrivacyStatus', 'publishingAdapterDryRun'];
  }

  if (provider.id === 'google_business') {
    return ['googleBusinessLocationId', 'defaultCallToAction', 'publishingAdapterDryRun'];
  }

  if (provider.id === 'wordpress') {
    return ['siteUrl', 'defaultCategoryId', 'publishingAdapterDryRun'];
  }

  if (provider.id === 'listmonk') {
    return ['listIds', 'senderEmail', 'publishingAdapterDryRun'];
  }

  if (provider.catalog.rolloutStage === 'manual_package_boundary') {
    return ['nativeDestination', 'handoffOwner', 'manualPreviewUrl'];
  }

  return ['providerAccountId', 'defaultDestination', 'publishingAdapterDryRun'];
}

function createProviderPublishActions(provider: ChannelProviderMetadata): string[] {
  const actions = ['validateContent', 'generatePublishPackage'];

  if (provider.adapter.externalDelivery) {
    actions.push('runProviderPreflight', 'runDryRunDelivery');
  }

  if (provider.adapter.tokenRefresh) {
    actions.push('refreshTokenBoundary');
  }

  if (provider.capabilities.metrics) {
    actions.push('recordMetricSnapshot');
  }

  return actions;
}

function createProviderSafetyNotes(provider: ChannelProviderMetadata): string[] {
  const notes = [
    'Store plaintext provider secrets only in deployment environment variables.',
    'Return only redacted credential posture through API responses.'
  ];

  if (provider.catalog.rolloutStage === 'manual_package_boundary') {
    notes.push('Keep native editor preview as the source of truth for this MVP platform.');
  } else {
    notes.push('Keep real external publishing behind a provider-specific rollout gate.');
  }

  return notes;
}

function manualProvider(
  id: ChannelPlatform,
  name: string,
  catalog: Omit<ChannelProviderMetadata['catalog'], 'rolloutStage' | 'handoffChecklist'> & {
    handoffChecklist?: string[];
  }
): ChannelProviderMetadata {
  return {
    id,
    name,
    connectionMode: 'manual',
    publishingMode: 'manual_package',
    adapter: {
      id: `${id}_manual_package`,
      dryRun: true,
      externalDelivery: false,
      tokenRefresh: false
    },
    capabilities: {
      automaticPublishing: false,
      manualPackage: true,
      validation: true,
      metrics: false
    },
    catalog: {
      rolloutStage: 'manual_package_boundary',
      ...catalog,
      handoffChecklist: catalog.handoffChecklist ?? [
        `Prepare the final ${name} package in MaxSocial.`,
        `Open ${name} manually and confirm destination, preview, and audience before publishing.`
      ]
    }
  };
}

function dryRunAdapterProvider(
  id: ChannelPlatform,
  name: string,
  connectionMode: Exclude<ChannelConnectionMode, 'manual'>,
  adapterId: string,
  catalog: Omit<ChannelProviderMetadata['catalog'], 'rolloutStage' | 'handoffChecklist'> & {
    handoffChecklist?: string[];
  },
  options: { tokenRefresh?: boolean; metrics?: boolean } = {}
): ChannelProviderMetadata {
  return {
    id,
    name,
    connectionMode,
    publishingMode: 'automatic',
    adapter: {
      id: adapterId,
      dryRun: true,
      externalDelivery: true,
      tokenRefresh: options.tokenRefresh ?? false
    },
    capabilities: {
      automaticPublishing: true,
      manualPackage: true,
      validation: true,
      metrics: options.metrics ?? false
    },
    catalog: {
      rolloutStage: 'dry_run_adapter',
      ...catalog,
      handoffChecklist: catalog.handoffChecklist ?? [
        `Prepare the final ${name} package in MaxSocial.`,
        `Run controlled ${name} dry-run delivery before any real provider rollout.`
      ]
    }
  };
}
