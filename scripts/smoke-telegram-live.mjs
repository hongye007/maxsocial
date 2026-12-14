const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const liveEnabled = process.env.MAXSOCIAL_TELEGRAM_LIVE_SMOKE_ENABLED === 'true';
const sendConfirmation = process.env.MAXSOCIAL_TELEGRAM_LIVE_CONFIRM_SEND;
const tokenEnvName = process.env.MAXSOCIAL_TELEGRAM_LIVE_BOT_TOKEN_ENV ?? 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
const chatId = process.env.MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID;
const visibleTokenValue = process.env[tokenEnvName];
const id = Date.now();
const email = `telegram-live-smoke-${id}@example.com`;
const password = 'MaxSocial123!';

if (!liveEnabled || !chatId) {
  throw new Error(
    [
      'Telegram live smoke is intentionally disabled.',
      'Set MAXSOCIAL_TELEGRAM_LIVE_SMOKE_ENABLED=true and MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID to run a real Telegram send.',
      `The API process must also have MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true and ${tokenEnvName} configured.`
    ].join(' ')
  );
}

if (sendConfirmation !== 'send-one-telegram-message') {
  throw new Error(
    [
      'Telegram live smoke requires explicit send confirmation because it posts one real message.',
      'Set MAXSOCIAL_TELEGRAM_LIVE_CONFIRM_SEND=send-one-telegram-message only after the target chat is confirmed.'
    ].join(' ')
  );
}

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

function withExternalDeliveryConfirmation(path, options) {
  if (!path.includes('/external-delivery/run') || options.body) {
    return options;
  }

  return {
    ...options,
    body: JSON.stringify({
      confirmation: 'RUN_EXTERNAL_DELIVERY',
      note: 'Confirmed Telegram live smoke external delivery run.'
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

function assertNoTokenLeak(value, label) {
  if (!visibleTokenValue) {
    return;
  }

  const serialized = JSON.stringify(value);
  if (serialized.includes(visibleTokenValue)) {
    throw new Error(`${label} leaked the Telegram token value.`);
  }
}

function formatReadinessBlockers(channelReadiness) {
  return [
    `channel=${channelReadiness?.channelId ?? 'missing'}`,
    `ready=${channelReadiness?.ready ?? false}`,
    `blockers=${(channelReadiness?.blockers ?? ['channel_readiness_missing']).join(',')}`
  ].join(' ');
}

function redactChatId(value) {
  if (!value) {
    return null;
  }

  if (value.startsWith('@')) {
    return value.length <= 5 ? `${value[0]}***` : `${value.slice(0, 3)}***${value.slice(-2)}`;
  }

  return value.length <= 6 ? '***' : `${value.slice(0, 3)}***${value.slice(-3)}`;
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Telegram Live Smoke User',
    email,
    password,
    workspaceName: 'Telegram Live Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const accountHandle = chatId.startsWith('@') ? chatId : undefined;

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Telegram Live Smoke Channel',
    accountHandle,
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramChatId: chatId,
      telegramBotTokenEnv: tokenEnvName,
      publishingAdapterDryRun: false,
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
    credentialSecretLabel: `${tokenEnvName}:configured`,
    settings: {
      telegramChatId: chatId,
      telegramBotTokenEnv: tokenEnvName,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

if (
  configuredChannel.authStatus !== 'connected' ||
  configuredChannel.credential?.secretStatus !== 'configured' ||
  configuredChannel.settings?.telegramBotTokenEnv !== tokenEnvName ||
  configuredChannel.settings?.publishingAdapterDryRun !== false ||
  configuredChannel.settings?.publishingAdapterMode !== 'real_send'
) {
  throw new Error('Telegram live channel configuration did not persist real-send settings.');
}

const readiness = await request(`/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`, {
  headers
});

const telegramReadiness = readiness.providers?.find((item) => item.platform === 'telegram');
const channelReadiness = telegramReadiness?.channels?.find((item) => item.channelId === channel.id);

assertNoTokenLeak(readiness, 'Telegram live readiness response');

if (
  readiness.provider !== 'publishing_real_delivery_readiness' ||
  !telegramReadiness ||
  telegramReadiness.rolloutGateEnv !== 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED' ||
  telegramReadiness.rolloutGateEnabled !== true ||
  channelReadiness?.credentialReference !== tokenEnvName ||
  channelReadiness?.credentialEnvAvailable !== true ||
  channelReadiness?.rolloutGateEnabled !== true ||
  channelReadiness?.ready !== true ||
  channelReadiness?.blockers?.length !== 0
) {
  throw new Error(
    [
      'Telegram live readiness is not ready before attempting a real send.',
      'Confirm the API process was restarted with MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true',
      `and ${tokenEnvName} configured.`,
      formatReadinessBlockers(channelReadiness)
    ].join(' ')
  );
}

console.log('Telegram live rollout readiness is ready.');

const channelTest = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/test`, {
  method: 'POST',
  headers
});

if (
  channelTest.provider !== 'channel_api_test' ||
  channelTest.status !== 'succeeded' ||
  channelTest.mode !== 'telegram_bot_api' ||
  !channelTest.checks.some((check) => check.key === 'telegram_bot_valid' && check.passed) ||
  !channelTest.checks.some((check) => check.key === 'telegram_chat_accessible' && check.passed)
) {
  throw new Error(`Telegram live channel API test failed: ${channelTest.message}`);
}

console.log('Telegram live channel API test succeeded.');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'Telegram live smoke launch note',
    content: 'A real smoke message should be short, identifiable, and safe to delete after verification.',
    hook: 'Live publish verification should leave a clear audit trail.',
    category: 'Release Verification',
    tags: ['telegram', 'live-smoke']
  })
});

const recommendationRun = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'Telegram live smoke post',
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
    brief: `Create a concise Telegram live smoke message. Include smoke id ${id}.`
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

const telegramVariant = generated.variants.find((variant) => variant.platform === 'telegram');
if (!telegramVariant) {
  throw new Error('Telegram live smoke did not generate a Telegram variant.');
}

const smokeMarker = `MaxSocial Telegram live smoke ${id}`;
const liveSmokeBody = [
  'This is a controlled MaxSocial Telegram live publish verification message.',
  'It proves channel configuration, read-only connection test, preflight, sendMessage delivery, diagnostics, audit, and notification persistence for the Telegram V1 chain.'
].join(' ');

const savedTelegramVariant = await request('/content-versions', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: telegramVariant.id,
    title: smokeMarker,
    body: liveSmokeBody,
    editorNote: 'Pinned by live smoke so the received Telegram message can be manually confirmed.'
  })
});

if (
  savedTelegramVariant.title !== smokeMarker ||
  savedTelegramVariant.body !== liveSmokeBody ||
  !savedTelegramVariant.title.includes(smokeMarker)
) {
  throw new Error('Telegram live smoke variant was not pinned to an identifiable message before publishing.');
}

const variantIds = [savedTelegramVariant.id];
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

if (publishPackage.status !== 'ready') {
  throw new Error('Telegram live publish package was not ready after variant approval.');
}

const job = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: channel.id,
    scheduledFor: new Date(Date.now() + 5 * 60 * 1000).toISOString()
  })
});

const preflight = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${job.id}/provider-preflight/run`, {
  method: 'POST',
  headers
});

if (
  preflight.preflight.status !== 'ready' ||
  preflight.preflight.adapter !== 'telegram_official_api' ||
  preflight.preflight.externalDeliveryReady !== true ||
  preflight.preflight.runbook?.payloadPlan?.kind !== 'chat_message' ||
  preflight.preflight.runbook?.payloadPlan?.preview?.textBytes !== Buffer.byteLength(
    `${smokeMarker}\n\n${liveSmokeBody}`,
    'utf8'
  )
) {
  throw new Error('Telegram live preflight did not reach ready state.');
}

const delivery = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${job.id}/external-delivery/run`, {
  method: 'POST',
  headers
});

if (
  delivery.provider !== 'publishing_external_delivery_dry_run' ||
  delivery.delivery.adapter !== 'telegram_official_api' ||
  delivery.delivery.dryRun !== false ||
  delivery.delivery.mode !== 'real_send' ||
  delivery.delivery.realDeliveryReady !== true ||
  delivery.delivery.providerResponse?.category !== 'delivered' ||
  delivery.delivery.providerRequest?.credentialReference !== tokenEnvName ||
  delivery.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  delivery.delivery.providerRequest?.chatId !== chatId ||
  delivery.delivery.providerRequest?.textBytes !== Buffer.byteLength(`${smokeMarker}\n\n${liveSmokeBody}`, 'utf8') ||
  typeof delivery.delivery.providerRequest?.telegramMessageId !== 'number' ||
  delivery.job.status !== 'published' ||
  delivery.job.provider !== 'telegram_official_api' ||
  !delivery.job.externalId
) {
  throw new Error(`Telegram live delivery did not complete: ${JSON.stringify(delivery.delivery)}`);
}

assertNoTokenLeak(delivery, 'Telegram live delivery response');

const diagnostics = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${delivery.job.id}/diagnostics`, {
  headers
});

if (
  diagnostics.providerContext?.providerResponse?.category !== 'delivered' ||
  diagnostics.providerContext?.plaintextCredentialIncluded !== false ||
  !diagnostics.timeline?.auditEvents?.some((event) => event.action === 'publish_job.external_delivery_live_run') ||
  !diagnostics.timeline?.notifications?.some((notification) => notification.type === 'publish_job.external_delivery_live_run')
) {
  throw new Error('Telegram live diagnostics did not preserve delivered provider evidence, audit, and notification timeline.');
}

assertNoTokenLeak(diagnostics, 'Telegram live diagnostics response');

const jobs = await request(`/workspaces/${auth.workspaceId}/publish-jobs`, { headers });
const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });

assertNoTokenLeak(jobs, 'Telegram live jobs response');
assertNoTokenLeak(notifications, 'Telegram live notifications response');
assertNoTokenLeak(auditEvents, 'Telegram live audit response');

if (!jobs.some((item) => item.id === delivery.job.id && item.status === 'published' && item.externalId)) {
  throw new Error('Telegram live published job was not persisted with an external id.');
}

if (!notifications.some((item) => item.type === 'publish_job.external_delivery_live_run')) {
  throw new Error('Telegram live delivery notification was not visible.');
}

if (!auditEvents.some((item) => item.action === 'channel_api.test_attempted')) {
  throw new Error('Telegram live channel test audit event was not visible.');
}

if (!auditEvents.some((item) => item.action === 'publishing_provider.preflighted')) {
  throw new Error('Telegram live preflight audit event was not visible.');
}

if (!auditEvents.some((item) => item.action === 'publish_job.external_delivery_live_run')) {
  throw new Error('Telegram live delivery audit event was not visible.');
}

const acceptanceRecord = {
  marker: smokeMarker,
  workspaceId: auth.workspaceId,
  channelId: channel.id,
  publishJobId: delivery.job.id,
  provider: delivery.job.provider,
  externalId: delivery.job.externalId,
  telegramMessageId: delivery.delivery.providerRequest.telegramMessageId,
  destination: redactChatId(chatId),
  textBytes: delivery.delivery.providerRequest.textBytes,
  notificationEvidence: notifications.filter((item) => item.type === 'publish_job.external_delivery_live_run').length,
  auditEvidence: auditEvents.filter((item) =>
    ['channel_api.test_attempted', 'publishing_provider.preflighted', 'publish_job.external_delivery_live_run'].includes(item.action)
  ).length
};

console.log(`Telegram live send completed with external id ${delivery.job.externalId}.`);
console.log(`Confirm the Telegram destination received: ${smokeMarker}`);
console.log(`Telegram live acceptance record: ${JSON.stringify(acceptanceRecord, null, 2)}`);
console.log(
  '\nTelegram live smoke API verification passed. Manual Telegram destination confirmation is still required before rollout acceptance.'
);
