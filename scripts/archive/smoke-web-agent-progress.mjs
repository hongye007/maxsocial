import { chromium } from '@playwright/test';

const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const id = Date.now();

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

const owner = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Agent Progress UI Smoke',
    email: `agent-progress-ui-${id}@example.com`,
    password: 'MaxSocial123!',
    workspaceName: 'Agent Progress UI Smoke'
  })
});
const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const agent = await request('/agent-profiles', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: '内容助理',
    role: '内容策划与整理',
    roleTags: ['内容策划'],
    description: '阅读材料并整理为可执行的社媒内容。',
    skills: '材料整理、内容策划',
    skillTags: ['材料整理', '内容策划'],
    agentProvider: 'local_cli_agent',
    providerLabel: '自动选择本机 Agent Provider',
    model: 'provider-default',
    runtimePreference: 'local_cli_agent',
    expectedOutput: '清晰、可执行的内容结果'
  })
});
const conversation = await request(`/workspaces/${owner.workspaceId}/agent-conversations`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({ agentId: agent.id, title: '整理产品材料' })
});
const runtimeRegistration = await request('/agent-runtimes', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: 'Progress UI Runtime',
    provider: 'local-codex-cli',
    capabilities: ['local_cli_agent']
  })
});
const runtimeHeaders = { authorization: `Bearer ${runtimeRegistration.token}` };
await request('/runtime/heartbeat', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    capabilities: ['local_cli_agent'],
    providers: [
      {
        providerId: 'codex_cli',
        capabilities: ['local_cli_agent'],
        configured: true,
        credentialMode: 'none',
        settingKeys: []
      }
    ]
  })
});
const task = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    conversationId: conversation.id,
    kind: 'local_cli_agent',
    input: {
      prompt: '读取产品材料，整理成一段社媒内容。',
      preferredProviderId: 'codex_cli'
    }
  })
});
const claim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['local_cli_agent'] })
});

async function appendProgress(message, metadata) {
  await request(`/runtime/tasks/${task.id}/events`, {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({
      runId: claim.run.id,
      level: metadata.status === 'failed' ? 'error' : 'info',
      message,
      metadata: {
        provider: 'codex_cli',
        adapter: 'codex-app-server',
        progress: true,
        ...metadata
      }
    })
  });
}

await appendProgress('我先梳理材料结构，再提炼适合社媒传播的核心表达。', {
  category: 'commentary',
  kind: 'commentary',
  status: 'completed',
  label: '我先梳理材料结构，再提炼适合社媒传播的核心表达。',
  itemId: 'commentary_1'
});
await appendProgress('Read files', {
  category: 'tool',
  kind: 'read',
  status: 'completed',
  label: 'Read files',
  detail: 'product-brief.md, audience-notes.txt',
  durationMs: 820,
  itemId: 'read_1'
});
await appendProgress('Searched files', {
  category: 'tool',
  kind: 'search',
  status: 'completed',
  label: 'Searched files',
  durationMs: 460,
  itemId: 'search_1'
});
await appendProgress('Ran a local command', {
  category: 'tool',
  kind: 'command',
  status: 'completed',
  label: 'Ran a local command',
  durationMs: 1250,
  itemId: 'command_1'
});
await request(`/runtime/tasks/${task.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    status: 'completed',
    result: {
      summary: '内容整理完成。',
      displayText: '材料已经整理完成：核心表达聚焦于让内容团队用更少的重复操作，稳定推进选题、创作与发布。'
    }
  })
});

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  await page.addInitScript(
    ({ token, workspaceId }) => {
      window.localStorage.setItem('maxsocial.authToken', token);
      window.localStorage.setItem('maxsocial.workspaceId', workspaceId);
      window.localStorage.setItem('maxsocial-locale', 'zh-CN');
    },
    { token: owner.token, workspaceId: owner.workspaceId }
  );
  await page.goto(`${webUrl}/agents?agent=${agent.id}`, { waitUntil: 'networkidle' });
  const progress = page.locator('.ms-agent-progress');
  await progress.waitFor({ state: 'visible', timeout: 10_000 });
  const agentBubble = page.locator('.ms-agent-message--agent .ms-agent-message__bubble').last();
  const completedOrder = await agentBubble.evaluate((element) => ({
    firstClass: element.children[0]?.className ?? '',
    secondClass: element.children[1]?.className ?? '',
    summary: element.querySelector('.ms-agent-progress > summary')?.textContent?.trim() ?? ''
  }));
  if (
    !completedOrder.firstClass.includes('ms-agent-progress') ||
    !completedOrder.secondClass.includes('ms-markdown-message') ||
    !completedOrder.summary.startsWith('已处理')
  ) {
    throw new Error(`completed chat message order failed: ${JSON.stringify(completedOrder)}`);
  }
  await agentBubble.screenshot({ path: '/tmp/maxsocial-agent-progress-collapsed.png' });
  await progress.locator('summary').click();
  await page.locator('.ms-agent-progress__item').first().waitFor({ state: 'visible' });

  const desktop = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    progressItems: document.querySelectorAll('.ms-agent-progress__item').length,
    leakedSecret: document.body.innerText.includes('secret-test-value')
  }));
  if (desktop.documentWidth > desktop.viewportWidth || desktop.progressItems !== 4 || desktop.leakedSecret) {
    throw new Error(`desktop chat progress layout failed: ${JSON.stringify(desktop)}`);
  }
  await progress.screenshot({ path: '/tmp/maxsocial-agent-progress-desktop.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobile = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    progressWidth: document.querySelector('.ms-agent-progress')?.getBoundingClientRect().width ?? 0,
    bubbleWidth: document.querySelector('.ms-agent-message--agent .ms-agent-message__bubble')?.getBoundingClientRect().width ?? 0
  }));
  if (
    mobile.documentWidth > mobile.viewportWidth ||
    mobile.progressWidth <= 0 ||
    mobile.progressWidth > mobile.bubbleWidth
  ) {
    throw new Error(`mobile chat progress layout failed: ${JSON.stringify(mobile)}`);
  }
  await progress.screenshot({ path: '/tmp/maxsocial-agent-progress-mobile.png' });

  console.log(JSON.stringify({ completedOrder, desktop, mobile }, null, 2));
  console.log('web agent chat progress smoke passed');
} finally {
  await browser.close();
}
