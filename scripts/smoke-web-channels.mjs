const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-channels-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectRedirect(path, location) {
  const response = await fetch(`${webUrl}${path}`, { redirect: 'manual' });
  if (![307, 308].includes(response.status) || response.headers.get('location') !== location) {
    throw new Error(`${path} should redirect to ${location}, got ${response.status} ${response.headers.get('location')}`);
  }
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

await expectRedirect('/channels', '/settings#channels');
console.log('legacy /channels redirects to settings');

const providers = await request('/channel-providers');
if (!providers.some((provider) => provider.id === 'telegram')) {
  throw new Error('provider registry did not include Telegram');
}

const executionQueue = await request('/channel-provider-execution-queue');
if (
  executionQueue.provider !== 'channel_provider_execution_queue' ||
  !executionQueue.items.some(
    (item) => item.providerId === 'telegram' && item.status === 'real_rollout_candidate'
  ) ||
  !executionQueue.items.some(
    (item) => item.providerId === 'xiaohongshu' && item.currentBoundary === 'manual_package'
  )
) {
  throw new Error('provider execution queue did not expose channel page dependency');
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Channels Smoke',
    email,
    password,
    workspaceName: 'Web Channels Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const provider = providers.find((item) => item.id === 'xiaohongshu');
if (!provider) {
  throw new Error('provider registry did not include Xiaohongshu');
}

if (
  !provider.setup?.settingFields.includes('nativeDestination') ||
  provider.setup.credentialFields.length !== 0
) {
  throw new Error('provider registry did not expose manual provider setup fields for the web form');
}

const slackProvider = providers.find((item) => item.id === 'slack');
if (
  !slackProvider?.setup?.settingFields.includes('slackWebhookUrlEnv') ||
  !slackProvider.setup.credentialFields.some((field) => field.envReferenceOnly)
) {
  throw new Error('provider registry did not expose webhook provider setup fields for the web form');
}

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: provider.id,
    accountName: 'Web Channels Demo',
    accountHandle: '@web-channels-demo',
    connectionMode: provider.connectionMode,
    publishingMode: provider.publishingMode,
    settings: {
      nativeDestination: 'xiaohongshu-profile',
      manualPreviewUrl: 'https://example.com/xhs-preview'
    }
  })
});

const channels = await request(`/workspaces/${auth.workspaceId}/channels`, { headers });
if (
  !channels.some(
    (item) =>
      item.id === channel.id &&
      item.settings?.nativeDestination === 'xiaohongshu-profile' &&
      item.settings?.manualPreviewUrl === 'https://example.com/xhs-preview'
  )
) {
  throw new Error('created channel was not visible in workspace channel list');
}

console.log('channels API contract supports web channel setup and list flow');
console.log('\nWeb channels smoke passed.');
