const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }

  return body;
}

async function expectStatus(path, expectedStatus, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

async function register(name, emailPrefix, workspaceName) {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name,
      email: `${emailPrefix}-${id}@example.com`,
      password,
      workspaceName
    })
  });
}

const providers = await request('/channel-providers');
if (!providers.some((provider) => provider.id === 'xiaohongshu' && provider.publishingMode === 'manual_package')) {
  throw new Error('expected xiaohongshu manual package provider');
}

const expectedPostizInspiredProviders = [
  'facebook',
  'lemmy',
  'farcaster',
  'warpcast',
  'nostr',
  'whop',
  'kick',
  'mewe',
  'twitch',
  'skool',
  'moltbook'
];

for (const providerId of expectedPostizInspiredProviders) {
  const provider = providers.find((item) => item.id === providerId);
  if (!provider || provider.publishingMode !== 'manual_package' || provider.adapter.externalDelivery !== false) {
    throw new Error(`expected ${providerId} manual package provider boundary`);
  }

  if (
    provider.catalog?.rolloutStage !== 'manual_package_boundary' ||
    !Array.isArray(provider.catalog.contentTypes) ||
    provider.catalog.contentTypes.length === 0 ||
    !Array.isArray(provider.catalog.assetRequirements) ||
    provider.catalog.assetRequirements.length === 0
  ) {
    throw new Error(`expected ${providerId} catalog metadata`);
  }
}

const expectedPostizDryRunProviders = [
  ['facebook_page', 'facebook_page_graph_api', 'oauth', true],
  ['instagram', 'instagram_graph_api', 'oauth', true],
  ['threads', 'threads_api', 'oauth', true],
  ['linkedin', 'linkedin_ugc_api', 'oauth', true],
  ['linkedin_page', 'linkedin_page_ugc_api', 'oauth', true],
  ['reddit', 'reddit_api', 'oauth', true],
  ['mastodon', 'mastodon_api', 'api_key', false],
  ['bluesky', 'bluesky_atproto_api', 'api_key', false],
  ['pinterest', 'pinterest_api', 'oauth', true],
  ['tiktok', 'tiktok_content_posting_api', 'oauth', true],
  ['wordpress', 'wordpress_rest_api', 'api_key', false],
  ['medium', 'medium_publication_api', 'api_key', false],
  ['google_business', 'google_business_profile_api', 'oauth', true],
  ['dribbble', 'dribbble_api', 'oauth', true],
  ['vk', 'vk_api', 'oauth', true],
  ['devto', 'devto_api', 'api_key', false],
  ['hashnode', 'hashnode_api', 'api_key', false],
  ['listmonk', 'listmonk_api', 'api_key', false],
  ['x', 'x_api_v2_posts', 'oauth', true]
];

for (const [providerId, adapterId, connectionMode, tokenRefresh] of expectedPostizDryRunProviders) {
  const provider = providers.find((item) => item.id === providerId);
  if (
    !provider ||
    provider.publishingMode !== 'automatic' ||
    provider.connectionMode !== connectionMode ||
    provider.adapter.id !== adapterId ||
    provider.adapter.externalDelivery !== true ||
    provider.adapter.tokenRefresh !== tokenRefresh ||
    provider.catalog?.rolloutStage !== 'dry_run_adapter'
  ) {
    throw new Error(`expected ${providerId} controlled dry-run adapter provider boundary`);
  }
}

const googleBusinessProvider = providers.find((item) => item.id === 'google_business');
if (!googleBusinessProvider?.aliases?.includes('gmb')) {
  throw new Error('expected Postiz gmb alias metadata for Google Business Profile');
}

if (
  !googleBusinessProvider.setup?.credentialFields.some(
    (field) => field.key === 'refreshTokenEnv' && field.envReferenceOnly && field.secret
  ) ||
  !googleBusinessProvider.setup?.settingFields.includes('googleBusinessLocationId') ||
  !googleBusinessProvider.setup?.publishActions.includes('runDryRunDelivery')
) {
  throw new Error('expected Google Business Postiz-style setup schema metadata');
}

const linkedInPageProvider = providers.find((item) => item.id === 'linkedin_page');
if (!linkedInPageProvider?.aliases?.includes('linkedin-page')) {
  throw new Error('expected Postiz linkedin-page alias metadata for LinkedIn Page');
}

const slackProvider = providers.find((item) => item.id === 'slack');
if (
  slackProvider?.publishingMode !== 'automatic' ||
  slackProvider.connectionMode !== 'api_key' ||
  slackProvider.adapter.id !== 'slack_incoming_webhook' ||
  slackProvider.adapter.externalDelivery !== true ||
  slackProvider.catalog?.rolloutStage !== 'dry_run_adapter' ||
  slackProvider.implementation?.family !== 'webhook' ||
  slackProvider.implementation?.status !== 'real_rollout_candidate' ||
  slackProvider.implementation?.smokeStrategy !== 'provider_specific_rollout'
) {
  throw new Error('expected Slack incoming webhook dry-run adapter boundary');
}

if (
  !slackProvider.setup?.credentialFields.some(
    (field) => field.key === 'slackApiKeyEnv' && field.envReferenceOnly && field.secret
  ) ||
  !slackProvider.setup?.settingFields.includes('slackWebhookUrlEnv') ||
  !slackProvider.setup?.publishActions.includes('runProviderPreflight')
) {
  throw new Error('expected Slack webhook setup schema metadata');
}

const discordProvider = providers.find((item) => item.id === 'discord');
if (
  discordProvider?.publishingMode !== 'automatic' ||
  discordProvider.connectionMode !== 'api_key' ||
  discordProvider.adapter.id !== 'discord_webhook' ||
  discordProvider.adapter.externalDelivery !== true ||
  discordProvider.catalog?.rolloutStage !== 'dry_run_adapter'
) {
  throw new Error('expected Discord webhook dry-run adapter boundary');
}

const youtubeProvider = providers.find((item) => item.id === 'youtube');
if (
  youtubeProvider?.catalog?.rolloutStage !== 'dry_run_adapter' ||
  youtubeProvider.catalog.contentTypes.length === 0 ||
  youtubeProvider.adapter.tokenRefresh !== true ||
  youtubeProvider.implementation?.family !== 'video' ||
  youtubeProvider.implementation?.status !== 'controlled_dry_run'
) {
  throw new Error('expected YouTube dry-run adapter catalog metadata');
}

const xiaohongshuProvider = providers.find((item) => item.id === 'xiaohongshu');
if (
  !xiaohongshuProvider ||
  xiaohongshuProvider.setup.credentialFields.length !== 0 ||
  !xiaohongshuProvider.setup.settingFields.includes('nativeDestination') ||
  !xiaohongshuProvider.setup.safetyNotes.some((note) => note.includes('native editor preview')) ||
  xiaohongshuProvider.implementation?.family !== 'manual_cn' ||
  xiaohongshuProvider.implementation?.status !== 'manual_package'
) {
  throw new Error('expected manual package setup schema metadata');
}

const mediumProvider = providers.find((item) => item.id === 'medium');
const devtoProvider = providers.find((item) => item.id === 'devto');
const listmonkProvider = providers.find((item) => item.id === 'listmonk');
if (
  mediumProvider?.implementation?.family !== 'content_article' ||
  mediumProvider.implementation.status !== 'controlled_dry_run' ||
  mediumProvider.implementation.smokeStrategy !== 'representative_family' ||
  devtoProvider?.implementation?.family !== 'content_article' ||
  listmonkProvider?.implementation?.family !== 'campaign'
) {
  throw new Error('expected representative Postiz-style provider implementation families');
}

console.log('provider registry includes Postiz-inspired manual package batch, dry-run adapters, catalog, setup schema, and implementation contract metadata');

const executionQueue = await request('/channel-provider-execution-queue');
if (
  executionQueue.provider !== 'channel_provider_execution_queue' ||
  executionQueue.generatedFrom !== 'channel_provider_registry' ||
  executionQueue.summary.total !== providers.length ||
  executionQueue.summary.realRolloutCandidates < 3 ||
  executionQueue.summary.controlledDryRunAdapters < 5 ||
  executionQueue.summary.manualPackageBoundaries < 4 ||
  !executionQueue.summary.representativeSmokeFamilies.includes('webhook') ||
  !executionQueue.summary.representativeSmokeFamilies.includes('content_article')
) {
  throw new Error('provider execution queue did not expose staged rollout summary');
}

const firstQueueItems = executionQueue.items.slice(0, 3).map((item) => item.providerId);
if (!firstQueueItems.includes('telegram') || !firstQueueItems.includes('slack') || !firstQueueItems.includes('discord')) {
  throw new Error('provider execution queue did not prioritize real rollout candidates');
}

const mediumQueueItem = executionQueue.items.find((item) => item.providerId === 'medium');
const xiaohongshuQueueItem = executionQueue.items.find((item) => item.providerId === 'xiaohongshu');
if (
  mediumQueueItem?.currentBoundary !== 'controlled_dry_run' ||
  mediumQueueItem.smokeStrategy !== 'representative_family' ||
  !mediumQueueItem.nextMilestone.includes('preflight') ||
  xiaohongshuQueueItem?.currentBoundary !== 'manual_package' ||
  xiaohongshuQueueItem.smokeStrategy !== 'registry_only'
) {
  throw new Error('provider execution queue did not preserve family-specific next actions');
}

console.log('provider execution queue prioritizes rollout candidates and staged provider families');

const auth = await register('Channel Smoke User', 'channel-smoke', 'Channel Smoke Workspace');
const outsider = await register('Channel Smoke Outsider', 'channel-outsider', 'Channel Outsider Workspace');

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };
const gmbAliasChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'gmb',
    accountName: 'MaxSocial Local Desk',
    accountHandle: 'MaxSocial HQ',
    connectionMode: 'oauth',
    publishingMode: 'automatic'
  })
});

if (gmbAliasChannel.platform !== 'google_business' || gmbAliasChannel.adapter.id !== 'google_business_profile_api') {
  throw new Error('Postiz gmb provider alias did not normalize to google_business');
}

console.log('created Google Business channel through Postiz-style gmb alias');

const linkedInPageAliasChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'linkedin-page',
    accountName: 'MaxSocial Company Desk',
    accountHandle: '@maxsocial-company',
    connectionMode: 'oauth',
    publishingMode: 'automatic'
  })
});

if (
  linkedInPageAliasChannel.platform !== 'linkedin_page' ||
  linkedInPageAliasChannel.adapter.id !== 'linkedin_page_ugc_api'
) {
  throw new Error('Postiz linkedin-page provider alias did not normalize to linkedin_page');
}

console.log('created LinkedIn Page channel through Postiz-style hyphen alias');

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'xiaohongshu',
    accountName: 'MaxSocial Demo',
    accountHandle: '@maxsocial-demo',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

if (channel.authStatus !== 'manual' || channel.credential !== null) {
  throw new Error('manual channel should not expose credentials');
}
console.log('created manual channel without credential leakage');

const moltbookChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'moltbook',
    accountName: 'MaxSocial Agent Community',
    accountHandle: '@maxsocial-agents',
    connectionMode: 'manual',
    publishingMode: 'manual_package',
    settings: { submolt: 'ai-agents' }
  })
});

if (moltbookChannel.authStatus !== 'manual' || moltbookChannel.platform !== 'moltbook') {
  throw new Error('moltbook manual channel should be creatable through the channel API');
}
console.log('created Moltbook manual channel boundary');

await expectStatus(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, 400, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'should-not-attach-to-manual'
  })
});

console.log('manual channel rejects credential metadata');

const youtubeChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'youtube',
    accountName: 'MaxSocial Video Desk',
    accountHandle: '@maxsocial-video',
    connectionMode: 'oauth',
    publishingMode: 'automatic'
  })
});

if (
  youtubeChannel.authStatus !== 'reconnect_required' ||
  youtubeChannel.credential?.secretStatus !== 'not_configured' ||
  youtubeChannel.adapter.tokenRefresh !== true
) {
  throw new Error('oauth channel did not expose initial redacted credential posture');
}

const credentialConfiguredChannel = await request(
  `/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}`,
  {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      authStatus: 'connected',
      credentialSecretStatus: 'configured',
      credentialSecretLabel: 'oauth-token:yt-...1234'
    })
  }
);

if (
  credentialConfiguredChannel.credential?.secretStatus !== 'configured' ||
  credentialConfiguredChannel.credential?.secretLabel !== 'oauth-token:yt-...1234' ||
  credentialConfiguredChannel.credential?.redactedLabel !== 'oauth-token:yt-...1234'
) {
  throw new Error('credential metadata update did not persist redacted fields');
}

const serializedCredentialChannel = JSON.stringify(credentialConfiguredChannel);
if (serializedCredentialChannel.includes('plaintextStored') || serializedCredentialChannel.includes('metadata')) {
  throw new Error('channel response leaked credential metadata internals');
}

const refreshResult = await request(
  `/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}/credential/refresh`,
  {
    method: 'POST',
    headers
  }
);

if (
  refreshResult.provider !== 'channel_token_refresh_boundary' ||
  refreshResult.status !== 'succeeded' ||
  refreshResult.channel.credential?.lastRefreshStatus !== 'succeeded'
) {
  throw new Error('credential refresh boundary did not return success for connected configured channel');
}

console.log('verified oauth credential posture and refresh boundary');

const slackChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'slack',
    accountName: 'MaxSocial Slack Desk',
    accountHandle: '#launch',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      slackWebhookUrlEnv: 'MAXSOCIAL_SLACK_WEBHOOK_URL',
      slackChannelId: 'launch'
    }
  })
});

const telegramChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'MaxSocial Telegram Desk',
    accountHandle: '@maxsocial_smoke',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramBotTokenEnv: 'MAXSOCIAL_SMOKE_MISSING_TELEGRAM_BOT_TOKEN',
      telegramChatId: '@maxsocial_smoke'
    }
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${telegramChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot:...test'
  })
});

const telegramTestResult = await request(`/workspaces/${auth.workspaceId}/channels/${telegramChannel.id}/test`, {
  method: 'POST',
  headers
});

if (
  telegramTestResult.provider !== 'channel_api_test' ||
  telegramTestResult.status !== 'failed' ||
  telegramTestResult.mode !== 'credential_env_missing' ||
  telegramTestResult.message.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED') ||
  !telegramTestResult.checks.some((check) => check.key === 'rollout_gate_enabled' && check.passed === true) ||
  !telegramTestResult.checks.some((check) => check.key === 'credential_env_available' && check.passed === false)
) {
  throw new Error('Telegram channel API test should run read-only checks without requiring the real-send gate');
}

console.log('Telegram channel API test reaches credential env readiness without requiring the real-send gate');

await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'slack-webhook:...test'
  })
});

const slackTestResult = await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}/test`, {
  method: 'POST',
  headers
});

if (
  slackTestResult.provider !== 'channel_api_test' ||
  slackTestResult.status !== 'failed' ||
  slackTestResult.mode !== 'configuration_blocked' ||
  !slackTestResult.message.includes('MAXSOCIAL_SLACK_REAL_SEND_ENABLED') ||
  slackTestResult.channel.credential?.lastRefreshStatus !== 'failed' ||
  !slackTestResult.checks.some((check) => check.key === 'rollout_gate_enabled' && check.passed === false)
) {
  throw new Error('Slack channel API test did not fail safely behind the rollout gate');
}

const serializedSlackTestResult = JSON.stringify(slackTestResult);
if (serializedSlackTestResult.includes('https://hooks.slack.com')) {
  throw new Error('Slack channel API test leaked webhook URL');
}

console.log('Slack channel API test is wired and safely blocked by rollout gate');

await request(`/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    credentialSecretStatus: 'rotation_required',
    credentialSecretLabel: 'oauth-token:rotation-required'
  })
});

const clearedCredentialChannel = await request(
  `/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}`,
  {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      credentialSecretStatus: 'not_configured',
      credentialSecretLabel: null
    })
  }
);

if (
  clearedCredentialChannel.credential?.secretStatus !== 'not_configured' ||
  clearedCredentialChannel.credential?.secretLabel !== null ||
  clearedCredentialChannel.credential?.status !== 'not_connected'
) {
  throw new Error('credential clear did not reset redacted credential state');
}

console.log('credential metadata supports rotation and clearing states');

const virtualTeam = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/virtual-team`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'Xiaohongshu Operating Team',
    description: 'MVP smoke virtual team',
    styleGuide: 'Clear, useful, practical.',
    roles: [
      {
        role: 'chief_editor',
        name: 'Chief Editor',
        instructions: 'Shape the topic and approve the angle.',
        enabled: true
      },
      {
        role: 'copywriter',
        name: 'Copywriter',
        instructions: 'Draft platform-native copy.',
        enabled: true
      },
      {
        role: 'compliance_reviewer',
        name: 'Reviewer',
        instructions: 'Check claims and platform safety.',
        enabled: true
      }
    ]
  })
});

if (virtualTeam.roles.length !== 3) {
  throw new Error('virtual team roles were not saved');
}
console.log('configured virtual team roles');

const channels = await request(`/workspaces/${auth.workspaceId}/channels`, { headers });
if (
  channels.length < 4 ||
  channels.find((item) => item.id === channel.id)?.virtualTeam.roles.length !== 3 ||
  !channels.some((item) => item.id === gmbAliasChannel.id && item.platform === 'google_business') ||
  !channels.some((item) => item.id === moltbookChannel.id && item.platform === 'moltbook')
) {
  throw new Error('channel list did not include virtual team');
}
console.log('listed channel with virtual team');

const detail = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, { headers });
if (detail.id !== channel.id || detail.virtualTeam.name !== 'Xiaohongshu Operating Team') {
  throw new Error('channel detail did not return expected virtual team');
}
console.log('loaded channel detail');

const updatedChannel = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    accountName: 'MaxSocial Demo Updated',
    accountHandle: '@maxsocial-updated',
    authStatus: 'disabled'
  })
});

if (
  updatedChannel.accountName !== 'MaxSocial Demo Updated' ||
  updatedChannel.accountHandle !== '@maxsocial-updated' ||
  updatedChannel.authStatus !== 'disabled'
) {
  throw new Error('channel detail update did not persist editable fields');
}
console.log('updated channel detail fields');

const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (!auditEvents.some((event) => event.action === 'channel.updated' && event.entityId === channel.id)) {
  throw new Error('channel update audit event was not visible');
}
if (!auditEvents.some((event) => event.action === 'channel_credential.refresh_attempted')) {
  throw new Error('credential refresh audit event was not visible');
}
console.log('channel update and credential refresh audit events visible');

await expectStatus(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}/credential/refresh`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}/test`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

console.log('outsider cannot read workspace channels, refresh credentials, or test provider APIs');

console.log('\nM4 channel smoke passed.');
