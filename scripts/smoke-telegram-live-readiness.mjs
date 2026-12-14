const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const liveReadinessEnabled = process.env.MAXSOCIAL_TELEGRAM_LIVE_READINESS_ENABLED === 'true';
const tokenEnvName = process.env.MAXSOCIAL_TELEGRAM_LIVE_BOT_TOKEN_ENV ?? 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
const explicitChatId = process.env.MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID;
const chatId = explicitChatId ?? '@maxsocial_live_readiness_probe';
const visibleTokenValue = process.env[tokenEnvName];
const id = Date.now();
const email = `telegram-live-readiness-${id}@example.com`;
const password = 'MaxSocial123!';

if (liveReadinessEnabled && !explicitChatId) {
  throw new Error(
    'Telegram live readiness mode requires MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID so the readiness check uses the intended destination.'
  );
}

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

function assertNoTokenLeak(value, label) {
  if (!visibleTokenValue) {
    return;
  }

  const serialized = JSON.stringify(value);
  if (serialized.includes(visibleTokenValue)) {
    throw new Error(`${label} leaked the Telegram token value.`);
  }
}

function hasCheck(channelReadiness, key, passed) {
  return channelReadiness?.checks?.some((check) => check.key === key && check.passed === passed);
}

function describeBlockers(channelReadiness) {
  return [
    `channel=${channelReadiness?.channelId ?? 'missing'}`,
    `ready=${channelReadiness?.ready ?? false}`,
    `blockers=${(channelReadiness?.blockers ?? ['channel_readiness_missing']).join(',')}`
  ].join(' ');
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Telegram Live Readiness Smoke User',
    email,
    password,
    workspaceName: 'Telegram Live Readiness Workspace'
  })
});

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Telegram Live Readiness Outsider',
    email: `telegram-live-readiness-outsider-${id}@example.com`,
    password,
    workspaceName: 'Telegram Live Readiness Outsider Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };
const credentialReference = liveReadinessEnabled ? tokenEnvName : `MAXSOCIAL_TELEGRAM_LIVE_READINESS_MISSING_${id}`;
const accountHandle = chatId.startsWith('@') ? chatId : undefined;

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: liveReadinessEnabled
      ? 'Telegram Live Readiness Candidate'
      : 'Telegram Safe Readiness Probe',
    accountHandle,
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramChatId: chatId,
      telegramBotTokenEnv: credentialReference,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: `${credentialReference}:configured`,
    settings: {
      telegramChatId: chatId,
      telegramBotTokenEnv: credentialReference,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`, 403, {
  headers: outsiderHeaders
});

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
  channelReadiness?.credentialReference !== credentialReference ||
  channelReadiness?.credentialStatus !== 'configured'
) {
  throw new Error(`Telegram readiness response did not expose the expected channel contract: ${describeBlockers(channelReadiness)}`);
}

if (!liveReadinessEnabled) {
  if (
    telegramReadiness.status !== 'blocked' ||
    telegramReadiness.rolloutGateEnabled !== false ||
    channelReadiness?.ready !== false ||
    channelReadiness?.credentialEnvAvailable !== false ||
    channelReadiness?.rolloutGateEnabled !== false ||
    !channelReadiness?.blockers?.includes('credential_env_available') ||
    !channelReadiness?.blockers?.includes('rollout_gate') ||
    !hasCheck(channelReadiness, 'credential_env_available', false) ||
    !hasCheck(channelReadiness, 'rollout_gate', false)
  ) {
    throw new Error(`Telegram default readiness did not fail safely: ${describeBlockers(channelReadiness)}`);
  }

  console.log('Telegram live readiness smoke passed in default safe blocked mode.');
  process.exit(0);
}

if (
  telegramReadiness.status !== 'ready' ||
  telegramReadiness.rolloutGateEnabled !== true ||
  channelReadiness?.ready !== true ||
  channelReadiness?.credentialEnvAvailable !== true ||
  channelReadiness?.rolloutGateEnabled !== true ||
  channelReadiness?.blockers?.length !== 0 ||
  !hasCheck(channelReadiness, 'credential_env_available', true) ||
  !hasCheck(channelReadiness, 'rollout_gate', true)
) {
  throw new Error(
    [
      'Telegram live readiness is not ready.',
      'Restart the API process with MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true',
      `and ${tokenEnvName} configured before running pnpm smoke:telegram-live.`,
      describeBlockers(channelReadiness)
    ].join(' ')
  );
}

const channelTest = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/test`, {
  method: 'POST',
  headers
});

assertNoTokenLeak(channelTest, 'Telegram live readiness channel test response');

if (
  channelTest.provider !== 'channel_api_test' ||
  channelTest.status !== 'succeeded' ||
  channelTest.mode !== 'telegram_bot_api' ||
  !channelTest.checks.some((check) => check.key === 'telegram_bot_valid' && check.passed) ||
  !channelTest.checks.some((check) => check.key === 'telegram_chat_accessible' && check.passed)
) {
  throw new Error(`Telegram live readiness channel API test failed: ${channelTest.message}`);
}

const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, {
  headers
});

assertNoTokenLeak(auditEvents, 'Telegram live readiness audit response');

if (!auditEvents.some((event) => event.action === 'channel_api.test_attempted')) {
  throw new Error('Telegram live readiness channel API test audit event was not visible.');
}

console.log('Telegram live readiness smoke passed with read-only Telegram API checks. No message was sent.');
