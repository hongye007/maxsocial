const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const missingTelegramEnv = `MAXSOCIAL_TELEGRAM_SMOKE_MISSING_${id}`;
const email = `telegram-v1-smoke-${id}@example.com`;
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const normalizedOptions = withExternalDeliveryConfirmation(path, options);
  const response = await fetch(`${apiUrl}${path}`, {
    ...normalizedOptions,
    headers: {
      'content-type': 'application/json',
      ...(normalizedOptions.headers ?? {})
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
  const normalizedOptions = withExternalDeliveryConfirmation(path, options);
  const response = await fetch(`${apiUrl}${path}`, {
    ...normalizedOptions,
    headers: {
      'content-type': 'application/json',
      ...(normalizedOptions.headers ?? {})
    }
  });

  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

function withExternalDeliveryConfirmation(path, options) {
  if (!path.includes('/external-delivery/run') || options.body) {
    return options;
  }

  return {
    ...options,
    body: JSON.stringify({
      confirmation: 'RUN_EXTERNAL_DELIVERY',
      note: 'Telegram v1 smoke external delivery run.'
    })
  };
}

async function approveVariants(workspaceId, headers, variantIds) {
  for (const variantId of variantIds) {
    await request('/content-variant-review', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspaceId,
        variantId,
        status: 'ready_for_review'
      })
    });

    await request('/content-variant-review', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspaceId,
        variantId,
        status: 'approved'
      })
    });
  }
}

async function createTelegramJob(input) {
  return request('/publish-jobs', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      publishPackageId: input.publishPackageId,
      channelId: input.channelId,
      scheduledFor: new Date(Date.now() + input.minutesFromNow * 60 * 1000).toISOString()
    })
  });
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Telegram V1 Smoke User',
    email,
    password,
    workspaceName: 'Telegram V1 Smoke Workspace'
  })
});

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Telegram V1 Smoke Outsider',
    email: `telegram-v1-outsider-${id}@example.com`,
    password,
    workspaceName: 'Telegram V1 Outsider Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const minimumChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Telegram V1 Minimum Channel',
    accountHandle: '@telegram_v1_minimum',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramChatId: '@telegram_v1_minimum',
      publishingAdapterDryRun: false
    }
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${minimumChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot:default-env',
    settings: {
      telegramChatId: '@telegram_v1_minimum',
      publishingAdapterDryRun: false
    }
  })
});

const minimumReadiness = await request(`/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`, {
  headers
});
const minimumTelegramReadiness = minimumReadiness.providers?.find((provider) => provider.platform === 'telegram');
const minimumChannelReadiness = minimumTelegramReadiness?.channels?.find(
  (item) => item.channelId === minimumChannel.id
);

if (
  minimumReadiness.provider !== 'publishing_real_delivery_readiness' ||
  minimumChannelReadiness?.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  minimumChannelReadiness?.rolloutGateEnabled !== false ||
  !minimumChannelReadiness?.blockers?.includes('rollout_gate')
) {
  throw new Error('Telegram minimum-fill channel did not resolve the default bot token env readiness boundary');
}

const minimumChannelTest = await request(`/workspaces/${auth.workspaceId}/channels/${minimumChannel.id}/test`, {
  method: 'POST',
  headers
});

if (
  minimumChannelTest.provider !== 'channel_api_test' ||
  minimumChannelTest.message.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED') ||
  !minimumChannelTest.checks.some((check) => check.key === 'credential_reference_configured' && check.passed === true) ||
  !minimumChannelTest.checks.some((check) => check.key === 'rollout_gate_enabled' && check.passed === true)
) {
  throw new Error('Telegram minimum-fill channel test did not use the default env reference safely');
}

console.log('verified Telegram minimum-fill default env reference boundary');

const telegramConnectStart = await request(`/workspaces/${auth.workspaceId}/telegram-connect/start`, {
  method: 'POST',
  headers
});

if (
  telegramConnectStart.provider !== 'telegram_connect' ||
  telegramConnectStart.status !== 'started' ||
  telegramConnectStart.mode !== 'bot_command' ||
  telegramConnectStart.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  telegramConnectStart.plaintextCredentialIncluded !== false ||
  typeof telegramConnectStart.word !== 'string' ||
  typeof telegramConnectStart.expiresAt !== 'string' ||
  telegramConnectStart.ttlMinutes !== 15 ||
  telegramConnectStart.command !== `/connect ${telegramConnectStart.word}`
) {
  throw new Error('Telegram bot-command connect start did not return the expected safe command contract');
}

await expectStatus(`/workspaces/${auth.workspaceId}/telegram-connect/start`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${auth.workspaceId}/telegram-connect/poll`, 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    word: `notstarted${String(id).slice(-6)}`
  })
});

const telegramConnectPoll = await request(`/workspaces/${auth.workspaceId}/telegram-connect/poll`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    word: telegramConnectStart.word
  })
});

if (
  telegramConnectPoll.provider !== 'telegram_connect' ||
  telegramConnectPoll.mode !== 'bot_command' ||
  telegramConnectPoll.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  telegramConnectPoll.plaintextCredentialIncluded !== false ||
  !['blocked', 'pending'].includes(telegramConnectPoll.status) ||
  (telegramConnectPoll.status === 'blocked' && telegramConnectPoll.result !== 'credential_env_missing') ||
  (telegramConnectPoll.status === 'pending' && telegramConnectPoll.result !== 'connect_message_not_found') ||
  telegramConnectPoll.channel !== null
) {
  throw new Error('Telegram bot-command connect poll did not preserve the safe pre-connect boundary');
}

await expectStatus(`/workspaces/${auth.workspaceId}/telegram-connect/poll`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    word: telegramConnectStart.word
  })
});

console.log('verified Telegram bot-command connect safe boundary');

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Telegram V1 Smoke Channel',
    accountHandle: '@telegram_v1_smoke',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramChatId: '@telegram_v1_smoke',
      telegramBotTokenEnv: missingTelegramEnv,
      publishingAdapterDryRun: true,
      publishingAdapterMode: 'real_send'
    }
  })
});

const configuredChannel = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot:env-ref',
    settings: {
      telegramChatId: '@telegram_v1_smoke',
      telegramBotTokenEnv: missingTelegramEnv,
      publishingAdapterDryRun: true,
      publishingAdapterMode: 'real_send'
    }
  })
});

if (
  configuredChannel.authStatus !== 'connected' ||
  configuredChannel.credential?.secretStatus !== 'configured' ||
  configuredChannel.settings?.publishingAdapterDryRun !== true ||
  configuredChannel.settings?.publishingAdapterMode !== 'real_send'
) {
  throw new Error('Telegram channel configuration did not persist the required V1 setup fields');
}

const channelTest = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/test`, {
  method: 'POST',
  headers
});

if (
  channelTest.provider !== 'channel_api_test' ||
  channelTest.mode !== 'credential_env_missing' ||
  channelTest.message.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED') ||
  !channelTest.checks.some((check) => check.key === 'rollout_gate_enabled' && check.passed === true) ||
  !channelTest.checks.some((check) => check.key === 'credential_env_available' && check.passed === false)
) {
  throw new Error('Telegram read-only channel test did not stop safely at env readiness without token leakage');
}

await expectStatus(`/workspaces/${auth.workspaceId}/channels/${channel.id}/test`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

console.log('configured Telegram channel and verified read-only connection test boundary');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'Telegram launch checklist',
    content:
      'A launch note should clearly state the promise, timing, expected action, and fallback if the link is busy.',
    hook: 'The best Telegram launch notes remove uncertainty before the first tap.',
    category: 'Launch Operations',
    tags: ['telegram', 'launch']
  })
});

const recommendationRun = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'Telegram launch post',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: [channel.id]
  })
});

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: recommendationRun.topicCandidates[0].id
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a Telegram-ready launch note for the focused V1 publish chain.'
  })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['telegram']
  })
});

const variantIds = generated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds
  })
});
await approveVariants(auth.workspaceId, headers, variantIds);

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds
  })
});

if (
  publishPackage.status !== 'ready' ||
  !publishPackage.packageItems?.some((item) => item.platform === 'telegram' && item.reviewStatus === 'approved')
) {
  throw new Error('Telegram publish package was not ready after validation and approval');
}

console.log('created approved Telegram variant and ready publish package');

const dryRunJob = await createTelegramJob({
  workspaceId: auth.workspaceId,
  headers,
  publishPackageId: publishPackage.id,
  channelId: channel.id,
  minutesFromNow: 30
});

const preflight = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${dryRunJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  preflight.preflight.status !== 'ready' ||
  preflight.preflight.adapter !== 'telegram_official_api' ||
  preflight.preflight.externalDeliveryReady !== true ||
  preflight.preflight.runbook?.payloadPlan?.kind !== 'chat_message' ||
  preflight.preflight.runbook?.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate'
) {
  throw new Error('Telegram provider preflight did not expose ready payload and rollout context');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publish-jobs/${dryRunJob.id}/provider-preflight/run`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

const dryRunDelivery = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${dryRunJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  dryRunDelivery.provider !== 'publishing_external_delivery_dry_run' ||
  dryRunDelivery.delivery.adapter !== 'telegram_official_api' ||
  dryRunDelivery.delivery.dryRun !== true ||
  dryRunDelivery.delivery.providerResponse?.category !== 'not_attempted' ||
  dryRunDelivery.delivery.providerRequest?.payloadPlan?.kind !== 'chat_message' ||
  dryRunDelivery.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  dryRunDelivery.job.status !== 'published' ||
  dryRunDelivery.job.provider !== 'telegram_official_api' ||
  !dryRunDelivery.job.releaseUrl ||
  !dryRunDelivery.job.externalId
) {
  throw new Error('Telegram dry-run delivery did not publish through the controlled adapter boundary');
}

const dryRunDiagnostics = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${dryRunDelivery.job.id}/diagnostics`,
  {
    headers
  }
);

if (
  dryRunDiagnostics.providerContext?.adapter !== 'telegram_official_api' ||
  dryRunDiagnostics.providerContext?.providerResponse?.category !== 'not_attempted' ||
  dryRunDiagnostics.providerContext?.plaintextCredentialIncluded !== false ||
  !dryRunDiagnostics.timeline?.auditEvents?.some((event) => event.action === 'publish_job.external_delivery_dry_run') ||
  !dryRunDiagnostics.timeline?.notifications?.some((notification) => notification.type === 'publish_job.external_delivery_dry_run')
) {
  throw new Error('Telegram dry-run diagnostics did not expose provider response, audit, and notification evidence');
}

console.log('ran Telegram dry-run delivery and verified diagnostics');

await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      telegramChatId: '@telegram_v1_smoke',
      telegramBotTokenEnv: missingTelegramEnv,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

const gatedJob = await createTelegramJob({
  workspaceId: auth.workspaceId,
  headers,
  publishPackageId: publishPackage.id,
  channelId: channel.id,
  minutesFromNow: 40
});

const gatedDelivery = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${gatedJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  gatedDelivery.provider !== 'publishing_external_delivery_safe_skip' ||
  gatedDelivery.delivery.adapter !== 'telegram_official_api' ||
  gatedDelivery.delivery.dryRun !== false ||
  gatedDelivery.delivery.status !== 'failed' ||
  !['real_send_disabled', 'credential_env_missing'].includes(gatedDelivery.delivery.mode) ||
  !['rollout_disabled', 'credential_missing'].includes(gatedDelivery.delivery.providerResponse?.category) ||
  gatedDelivery.delivery.providerRequest?.credentialReference !== missingTelegramEnv ||
  gatedDelivery.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  gatedDelivery.job.status !== 'failed' ||
  gatedDelivery.job.releaseUrl !== null
) {
  throw new Error('Telegram gated real-send path did not fail safely with redacted provider metadata');
}

const retryJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${gatedDelivery.job.id}/retry`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    runImmediately: true
  })
});

if (
  retryJob.status !== 'scheduled' ||
  retryJob.provider !== 'telegram_official_api' ||
  retryJob.channelId !== channel.id ||
  retryJob.releaseUrl !== null ||
  retryJob.externalId !== null ||
  !retryJob.manualChecklist?.some((item) => /provider preflight/i.test(item))
) {
  throw new Error('Telegram failed delivery retry did not preserve provider-aware staged recovery');
}

console.log('verified Telegram gated real-send safe failure and retry staging');

await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      telegramChatId: '@telegram_v1_smoke',
      telegramBotTokenEnv: missingTelegramEnv,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'mock_success'
    }
  })
});

const mockJob = await createTelegramJob({
  workspaceId: auth.workspaceId,
  headers,
  publishPackageId: publishPackage.id,
  channelId: channel.id,
  minutesFromNow: 50
});

const mockDelivery = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${mockJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  mockDelivery.provider !== 'publishing_external_delivery_dry_run' ||
  mockDelivery.delivery.adapter !== 'telegram_official_api' ||
  mockDelivery.delivery.dryRun !== false ||
  mockDelivery.delivery.mode !== 'mock_success' ||
  mockDelivery.delivery.providerResponse?.category !== 'mock_delivered' ||
  mockDelivery.delivery.providerRequest?.mock !== true ||
  mockDelivery.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  mockDelivery.job.status !== 'published' ||
  !mockDelivery.job.releaseUrl?.startsWith('https://t.me/')
) {
  throw new Error('Telegram mock-success delivery did not complete the controlled publish path');
}

console.log('verified Telegram mock-success controlled delivery');

const jobs = await request(`/workspaces/${auth.workspaceId}/publish-jobs`, { headers });
const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });

if (!jobs.some((job) => job.id === dryRunDelivery.job.id && job.status === 'published')) {
  throw new Error('Telegram dry-run job result was not persisted');
}

if (!jobs.some((job) => job.id === gatedDelivery.job.id && job.status === 'failed')) {
  throw new Error('Telegram gated failure result was not persisted');
}

if (!jobs.some((job) => job.id === mockDelivery.job.id && job.status === 'published')) {
  throw new Error('Telegram mock-success job result was not persisted');
}

if (!notifications.some((notification) => notification.type === 'publish_job.external_delivery_mock_run')) {
  throw new Error('Telegram external delivery notification was not visible');
}

if (!notifications.some((notification) => notification.type === 'publish_job.retry_created')) {
  throw new Error('Telegram retry notification was not visible');
}

if (!auditEvents.some((event) => event.action === 'channel_api.test_attempted')) {
  throw new Error('Telegram channel test audit event was not visible');
}

if (!auditEvents.some((event) => event.action === 'publishing_provider.preflighted')) {
  throw new Error('Telegram provider preflight audit event was not visible');
}

if (!auditEvents.some((event) => event.action === 'publish_job.external_delivery_mock_run')) {
  throw new Error('Telegram delivery audit event was not visible');
}

if (!auditEvents.some((event) => event.action === 'publish_job.retry_created')) {
  throw new Error('Telegram retry audit event was not visible');
}

console.log('verified Telegram result persistence, notifications, and audit evidence');
console.log('\nTelegram V1 smoke passed.');
