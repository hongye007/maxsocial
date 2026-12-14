import { chromium, expect } from '@playwright/test';

const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-settings-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectPage(path, expectedText) {
  const response = await fetch(`${webUrl}${path}`);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }

  if (!text.includes(expectedText)) {
    throw new Error(`${path} did not render expected text: ${expectedText}`);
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

await expectPage('/settings', '设置');
for (const path of ['/squads', '/virtual-teams']) {
  const response = await fetch(`${webUrl}${path}`, { redirect: 'manual' });
  if (response.status !== 307 || response.headers.get('location') !== '/settings#creation') {
    throw new Error(`${path} did not redirect to creation tools settings`);
  }
}
console.log('settings page rendered');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Settings Smoke',
    email,
    password
  })
});

const login = await request('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email, password })
});
if (!login.token || login.workspaceId !== auth.workspaceId) {
  throw new Error('new account could not log in to its default workspace');
}

const me = await request('/auth/me', {
  headers: { authorization: `Bearer ${auth.token}` }
});

if (me.user.email !== email || me.workspaces.length !== 1 || me.workspaces[0].id !== auth.workspaceId ||
  me.workspaces[0].role !== 'owner' || me.workspaces[0].name !== me.user.name) {
  throw new Error('registration did not provision one default workspace owned by the new account');
}

if (!me.user.identities.some((identity) => identity.provider === 'local')) {
  throw new Error('settings dependency did not expose the local login identity');
}

const headers = { authorization: `Bearer ${auth.token}` };
const providers = await request('/channel-providers');
const telegramProvider = providers.find((provider) => provider.id === 'telegram');

if (
  !telegramProvider ||
  telegramProvider.connectionMode !== 'api_key' ||
  telegramProvider.adapter?.id !== 'telegram_official_api' ||
  telegramProvider.implementation?.status !== 'real_rollout_candidate' ||
  !telegramProvider.setup?.settingFields?.includes('telegramChatId') ||
  !telegramProvider.setup?.settingFields?.includes('telegramBotTokenEnv') ||
  !telegramProvider.setup?.settingFields?.includes('publishingAdapterDryRun') ||
  !telegramProvider.setup?.settingFields?.includes('publishingAdapterMode')
) {
  throw new Error('settings channel configuration dependency did not expose the Telegram setup schema');
}

const telegramChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Web Settings Telegram Channel',
    accountHandle: '@web_settings_telegram',
    connectionMode: 'api_key',
    publishingMode: 'automatic',
    settings: {
      telegramChatId: '@web_settings_telegram',
      telegramBotTokenEnv: `MAXSOCIAL_WEB_SETTINGS_MISSING_TELEGRAM_${id}`,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

const updatedTelegramChannel = await request(`/workspaces/${auth.workspaceId}/channels/${telegramChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot:env-ref',
    settings: {
      telegramChatId: '@web_settings_telegram',
      telegramBotTokenEnv: `MAXSOCIAL_WEB_SETTINGS_MISSING_TELEGRAM_${id}`,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send'
    }
  })
});

if (
  updatedTelegramChannel.authStatus !== 'connected' ||
  updatedTelegramChannel.credential?.secretStatus !== 'configured' ||
  updatedTelegramChannel.settings?.publishingAdapterDryRun !== false ||
  updatedTelegramChannel.settings?.publishingAdapterMode !== 'real_send'
) {
  throw new Error('settings channel configuration dependency did not persist Telegram setup values');
}

const channels = await request(`/workspaces/${auth.workspaceId}/channels`, { headers });
if (!channels.some((channel) => channel.id === telegramChannel.id && channel.platform === 'telegram')) {
  throw new Error('settings channel configuration dependency did not list the saved Telegram channel');
}

const readiness = await request(`/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`, { headers });
const telegramReadiness = readiness.providers?.find((provider) => provider.platform === 'telegram');
const channelReadiness = telegramReadiness?.channels?.find((channel) => channel.channelId === telegramChannel.id);
const rolloutGateCheckPassed = channelReadiness?.checks?.some(
  (check) => check.key === 'rollout_gate' && check.passed === telegramReadiness?.rolloutGateEnabled
);

if (
  readiness.provider !== 'publishing_real_delivery_readiness' ||
  !telegramReadiness ||
  telegramReadiness.rolloutGateEnv !== 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED' ||
  channelReadiness?.credentialReference !== `MAXSOCIAL_WEB_SETTINGS_MISSING_TELEGRAM_${id}` ||
  channelReadiness?.credentialEnvAvailable !== false ||
  !channelReadiness?.blockers?.includes('credential_env_available') ||
  (telegramReadiness.rolloutGateEnabled === false && !channelReadiness?.blockers?.includes('rollout_gate')) ||
  (telegramReadiness.rolloutGateEnabled === true && channelReadiness?.blockers?.includes('rollout_gate')) ||
  !rolloutGateCheckPassed
) {
  throw new Error('settings channel configuration dependency did not expose Telegram rollout blockers safely');
}

const channelTest = await request(`/workspaces/${auth.workspaceId}/channels/${telegramChannel.id}/test`, {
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
  throw new Error('settings channel test dependency did not stop safely at Telegram env readiness');
}

const telegramConnectStart = await request(`/workspaces/${auth.workspaceId}/telegram-connect/start`, {
  method: 'POST',
  headers
});

if (
  telegramConnectStart.provider !== 'telegram_connect' ||
  telegramConnectStart.status !== 'started' ||
  telegramConnectStart.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  telegramConnectStart.plaintextCredentialIncluded !== false ||
  typeof telegramConnectStart.expiresAt !== 'string' ||
  telegramConnectStart.ttlMinutes !== 15 ||
  telegramConnectStart.command !== `/connect ${telegramConnectStart.word}`
) {
  throw new Error('settings Telegram connect dependency did not expose a safe bot-command contract');
}

await expectStatus(`/workspaces/${auth.workspaceId}/telegram-connect/poll`, 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({ word: `notstarted${String(id).slice(-6)}` })
});

const telegramConnectPoll = await request(`/workspaces/${auth.workspaceId}/telegram-connect/poll`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ word: telegramConnectStart.word })
});

if (
  telegramConnectPoll.provider !== 'telegram_connect' ||
  telegramConnectPoll.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  telegramConnectPoll.plaintextCredentialIncluded !== false ||
  !['blocked', 'pending'].includes(telegramConnectPoll.status) ||
  telegramConnectPoll.channel !== null
) {
  throw new Error('settings Telegram connect dependency did not preserve the safe pre-connect boundary');
}

const adapterChecks = await request(`/workspaces/${auth.workspaceId}/publishing-adapter-checks`, { headers });
if (!Array.isArray(adapterChecks)) {
  throw new Error('settings channel adapter dependency did not return a list');
}

console.log('settings API contract supports workspace settings and Telegram channel configuration flow');

async function reportCli(computerName, providerId, commandName) {
  const { runtime, token } = await request('/agent-runtimes', {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, name: computerName, provider: 'local-runtime', capabilities: ['local_cli_agent'] })
  });
  await request('/runtime/heartbeat', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({
      providers: [{
        providerId, configured: true, capabilities: ['local_cli_agent'],
        profiles: [{ id: `auto_${providerId}`, displayName: commandName, commandName, enabled: true, isDefault: true }]
      }]
    })
  });
  return runtime.id;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.addInitScript(({ token, workspaceId }) => {
    localStorage.setItem('maxsocial.authToken', token);
    localStorage.setItem('maxsocial.workspaceId', workspaceId);
    localStorage.setItem('maxsocial-locale', 'zh-CN');
  }, { token: auth.token, workspaceId: auth.workspaceId });

  await page.goto(`${webUrl}/settings#team`);
  await expect(page.getByRole('heading', { name: '个人', exact: true })).toBeVisible();
  const nav = page.locator('.ms-settings-nav');
  await expect(nav.getByRole('button')).toHaveText(['个人', '创作工具', '发布账号', 'CLI 执行', '存储设置']);
  const personalTabs = page.getByRole('tablist', { name: '个人', exact: true });
  await expect(personalTabs.getByRole('tab')).toHaveText(['账号与登录', '外观与语言', '通知偏好']);
  await personalTabs.getByRole('tab', { name: '账号与登录' }).press('ArrowRight');
  await expect(page.getByRole('tabpanel', { name: '外观与语言' })).toBeVisible();
  await personalTabs.getByRole('tab', { name: '通知偏好' }).click();
  await expect(page.getByRole('tabpanel', { name: '通知偏好' })).toBeVisible();
  await nav.getByRole('button', { name: 'CLI 执行', exact: true }).click();
  const currentCli = page.getByRole('region', { name: '默认 CLI', exact: true });
  const detectedCli = page.getByRole('region', { name: '检测到的 CLI', exact: true });
  await expect(currentCli).toContainText('尚未收到默认 CLI');
  await expect(detectedCli).toContainText('连接执行服务后');
  await page.getByRole('button', { name: '连接执行服务', exact: true }).click();
  await page.getByRole('button', { name: '生成配对命令', exact: true }).click();
  await expect(page.getByText(`maxsocial setup --workspace ${auth.workspaceId}`, { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');

  const codexRuntimeId = await reportCli('剪辑电脑', 'codex_cli', 'codex');
  const claudeRuntimeId = await reportCli('制作电脑', 'claude_cli', 'claude');
  const scanDrawer = page.getByRole('dialog', { name: '重新检测', exact: true });
  let releaseDetection;
  const detectionGate = new Promise(resolve => { releaseDetection = resolve; });
  await page.route('**/local-runtime-readiness', async route => {
    await detectionGate;
    await route.continue();
  }, { times: 1 });
  await currentCli.getByRole('button', { name: '重新检测', exact: true }).click();
  try {
    await expect(scanDrawer.getByText('检测中', { exact: true })).toBeVisible();
    await expect(scanDrawer.getByText('已跳过', { exact: true })).toBeVisible();
  } finally {
    releaseDetection();
  }
  await expect(scanDrawer).toContainText('Codex CLI · Claude Code');
  await scanDrawer.getByRole('button', { name: '完成', exact: true }).click();
  await expect(currentCli).toContainText('Claude Code');
  await expect(currentCli).toContainText('Codex CLI');
  await expect(currentCli.getByRole('button', { name: '连接执行服务', exact: true })).toHaveCount(0);
  const claudeRow = detectedCli.getByRole('listitem').filter({ hasText: 'Claude Code' });
  await claudeRow.getByRole('button', { name: '设为默认', exact: true }).click();
  await expect(claudeRow.getByText('默认', { exact: true })).toBeVisible();
  await expect(currentCli).not.toContainText('Codex CLI');

  const createCliTask = (input) => request('/agent-tasks', {
    method: 'POST', headers, body: JSON.stringify({
      workspaceId: auth.workspaceId, kind: 'local_cli_agent', input: { prompt: 'Settings smoke fixture', ...input }
    })
  });
  const automatic = await createCliTask({ preferredProviderId: 'local_cli_agent' });
  const explicit = await createCliTask({ preferredProviderId: 'codex_cli' });
  if (automatic.input.preferredProviderId !== 'claude_cli' || automatic.input.preferredProvider !== 'claude_cli' ||
    explicit.input.preferredProviderId !== 'codex_cli') {
    throw new Error('default CLI did not route new automatic tasks while preserving explicit selection');
  }

  await request(`/workspaces/${auth.workspaceId}/agent-runtimes/${codexRuntimeId}/disable`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ confirmation: 'DISABLE_RUNTIME', reason: 'Settings smoke fixture' })
  });
  await currentCli.getByRole('button', { name: '重新检测', exact: true }).click();
  await scanDrawer.getByRole('button', { name: '完成', exact: true }).click();
  await expect(detectedCli.getByText('执行服务已停用', { exact: true })).toBeVisible();
  await expect(currentCli).not.toContainText('Codex CLI');
  await expect(currentCli.getByText('可用', { exact: true })).toBeVisible();
  await expect(page.getByText('连接诊断', { exact: true })).toHaveCount(0);
  await page.evaluate(({ workspaceId, runtimeId }) => {
    let running = false;
    window.maxsocialDesktop = {
      runtime: {
        status: async () => ({
          configured: true, running, workspaceId, runtimeId,
          providers: [{ providerId: 'claude_cli', configured: true }]
        }),
        start: async () => { running = true; return { ok: true }; }
      }
    };
  }, { workspaceId: auth.workspaceId, runtimeId: claudeRuntimeId });
  await currentCli.getByRole('button', { name: '重新检测', exact: true }).click();
  await expect(scanDrawer).toContainText('服务未启动');
  await expect(scanDrawer).toContainText('Claude Code');
  await scanDrawer.getByRole('button', { name: '完成', exact: true }).click();
  await expect(currentCli).toContainText('应用会自动尝试启动');
  await expect(currentCli.getByRole('button', { name: '启动本地执行服务', exact: true })).toHaveCount(0);
  await expect(currentCli.getByRole('button', { name: '连接执行服务', exact: true })).toHaveCount(0);
  await page.evaluate(() => { delete window.maxsocialDesktop; });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 960 });

  await page.goBack();
  await expect(page.getByRole('heading', { name: '个人', exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'CLI 执行', exact: true })).toBeVisible();
  await expect(currentCli).toContainText('Claude Code');
  await expect(claudeRow.getByText('默认', { exact: true })).toBeVisible();

  await nav.getByRole('button', { name: '发布账号', exact: true }).click();
  const platforms = page.getByRole('region', { name: '发布账号', exact: true });
  await expect(platforms.getByRole('region')).toHaveCount(providers.length);
  await expect(page.getByText('发布诊断', { exact: true })).toHaveCount(0);
  const unconfigured = providers.find(provider => provider.connectionMode === 'manual');
  const manualPlatform = platforms.getByRole('region', { name: unconfigured.name, exact: true });
  await expect(manualPlatform.getByText('未配置', { exact: true })).toBeVisible();
  await expect(manualPlatform.getByText('手动发布', { exact: true })).toBeVisible();
  await manualPlatform.getByRole('button', { name: '配置', exact: true }).click();
  await expect(page.getByRole('dialog', { name: unconfigured.name, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const telegram = platforms.getByRole('region', { name: telegramProvider.name, exact: true });
  const response = page.waitForResponse(res => res.url().endsWith(`/channels/${telegramChannel.id}/test`) && res.request().method() === 'POST');
  await telegram.getByRole('button', { name: '测试连接', exact: true }).click();
  if (!(await response).ok()) throw new Error('Telegram connection test did not complete');
  await expect(telegram.getByText('测试失败', { exact: true })).toBeVisible();
  await expect(telegram.getByRole('status')).toContainText(channelTest.message);
  await telegram.getByRole('button', { name: '配置', exact: true }).click();
  await expect(page.getByRole('dialog', { name: telegramProvider.name, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await nav.getByRole('button', { name: '创作工具', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: '创作工具', exact: true });
  await expect(tabs.getByRole('tab')).toHaveText(['图片生成', '配音', '视频生成', '音乐生成', '图片素材', '视频素材', '音频素材']);
  const imageRow = page.locator('.ms-settings-connected-row').filter({ hasText: 'OpenAI' });
  await imageRow.locator('.ms-settings-connected-row__select').click();
  await expect(page.getByText('Atomflow · GPT Image 2', { exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: '名称', exact: true }).fill('OpenAI Studio');
  await page.getByRole('textbox', { name: 'API URL', exact: true }).fill('https://api.openai.com/v1');
  await expect(page.locator('.ms-settings-channel-editor').getByRole('button', { name: '保存渠道', exact: true })).toHaveCount(1);
  const keyInput = page.getByLabel('密钥', { exact: true });
  await keyInput.fill('draft-only-key');
  await expect(page.getByRole('button', { name: '测试连接', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '同步模型', exact: true })).toBeEnabled();
  await page.route('**/creation-channels/image/openai/test', async route => {
    const body = route.request().postDataJSON();
    if (body.apiKey !== 'draft-only-key' || body.url !== 'https://api.openai.com/v1') throw new Error('test did not use unsaved fields');
    await route.fulfill({ json: { status: 'healthy', reason: '' } });
  });
  await page.getByRole('button', { name: '测试连接', exact: true }).click();
  await expect(page.locator('.ms-settings-channel-editor__tools')).toContainText('测试通过');
  await expect(imageRow).toContainText('测试通过');
  await expect(page.locator('.ms-settings-channel-editor__tools')).toContainText('未保存草稿');
  await page.unroute('**/creation-channels/image/openai/test');
  await keyInput.fill('');
  await expect(keyInput).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '显示密钥', exact: true }).click();
  await expect(keyInput).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: '隐藏密钥', exact: true }).click();
  await expect(keyInput).toHaveAttribute('type', 'password');
  await page.getByRole('textbox', { name: '模型', exact: true }).fill('gpt-image-2.5');
  const saveChannelResponse = page.waitForResponse(res => res.url().endsWith('/creation-channels/image') && res.request().method() === 'PATCH');
  await page.locator('.ms-settings-channel-editor').getByRole('button', { name: '保存渠道', exact: true }).click();
  if (!(await saveChannelResponse).ok()) throw new Error('image channel configuration did not save');
  await expect(imageRow).toContainText('OpenAI Studio-gpt-image-2.5');
  let finishSync;
  const syncGate = new Promise(resolve => { finishSync = resolve; });
  await page.route('**/creation-channels/image/openai/models', async route => {
    await syncGate;
    await route.fulfill({ status: 400, json: { message: 'Connection unavailable' } });
  });
  await keyInput.fill('draft-sync-key');
  const editorBeforeSync = await page.locator('.ms-settings-channel-editor').boundingBox();
  await page.getByRole('button', { name: '同步模型', exact: true }).click();
  await expect(page.getByRole('button', { name: '同步中', exact: true })).toBeDisabled();
  await expect(keyInput).toBeEnabled();
  await expect(page.locator('.ms-settings-channel-editor')).not.toHaveAttribute('disabled');
  finishSync();
  await expect(page.locator('.ms-settings-channel-feedback')).toContainText('Connection unavailable');
  const editorAfterSync = await page.locator('.ms-settings-channel-editor').boundingBox();
  if (Math.abs(editorBeforeSync.y - editorAfterSync.y) > 1) throw new Error('sync failure shifted the editor');
  await expect(keyInput).toHaveValue('draft-sync-key');
  await page.unroute('**/creation-channels/image/openai/models');
  await page.route('**/creation-channels/image/openai/models', route => route.fulfill({ json: { models: ['gpt-image-2.5', 'image-other'] } }));
  await keyInput.fill('draft-sync-key');
  await page.getByRole('button', { name: '同步模型', exact: true }).click();
  const modelSelect = page.getByRole('combobox', { name: '模型', exact: true });
  await expect(modelSelect).toHaveValue('gpt-image-2.5');
  await modelSelect.selectOption('image-other');
  await expect(modelSelect).toHaveValue('image-other');
  await modelSelect.selectOption('__custom__');
  await expect(page.getByRole('textbox', { name: '自定义模型 ID', exact: true })).toBeVisible();
  await modelSelect.selectOption('gpt-image-2.5');
  const editorTools = page.locator('.ms-settings-channel-editor__tools');
  await expect(editorTools.getByRole('button', { name: '保存渠道', exact: true })).toBeVisible();
  await expect(editorTools.getByRole('button', { name: '测试连接', exact: true })).toBeVisible();

  await keyInput.fill('');
  const setDefaultResponse = page.waitForResponse(res => res.url().endsWith('/creation-channels/image/route') && res.request().method() === 'PATCH');
  await page.locator('.ms-settings-channel-editor').getByRole('button', { name: '设为默认', exact: true }).click();
  if (!(await setDefaultResponse).ok()) throw new Error('image channel did not become the default route');
  await expect(imageRow.getByText('默认', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '当前渠道', exact: true })).toContainText('OpenAI');
  await page.getByRole('combobox', { name: '使用策略', exact: true }).selectOption('fallback');
  const saveRouteResponse = page.waitForResponse(res => res.url().endsWith('/creation-channels/image/route') && res.request().method() === 'PATCH');
  await page.getByRole('button', { name: '保存使用策略', exact: true }).click();
  if (!(await saveRouteResponse).ok()) throw new Error('image fallback strategy did not save');

  for (const name of ['配音', '视频生成', '音乐生成']) {
    await tabs.getByRole('tab', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: '候选渠道', exact: true })).toBeVisible();
  }
  for (const [name, sourceName] of [['图片素材', 'Pexels'], ['视频素材', 'Pexels 视频'], ['音频素材', 'Freesound']]) {
    await tabs.getByRole('tab', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: '素材来源', exact: true })).toBeVisible();
    await expect(page.locator('.ms-settings-connected-row').filter({ hasText: sourceName })).toBeVisible();
    await expect(page.getByRole('button', { name: '搜索已启用来源', exact: true })).toBeDisabled();
  }
  await tabs.getByRole('tab', { name: '音乐生成', exact: true }).click();
  await tabs.getByRole('tab', { name: '音乐生成', exact: true }).press('ArrowLeft');
  await expect(tabs.getByRole('tab', { name: '视频生成', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const directory = page.getByRole('button', { name: '设置目录', exact: true });
  await directory.click();
  await nav.getByRole('button', { name: '个人', exact: true }).click();
  await expect(directory).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
} finally {
  await browser.close();
}

console.log('\nWeb settings smoke passed.');
