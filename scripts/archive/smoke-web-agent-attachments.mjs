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
    name: 'Attachment UI Smoke',
    email: `attachment-ui-${id}@example.com`,
    password: 'MaxSocial123!',
    workspaceName: 'Attachment UI Smoke'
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
    description: '阅读用户提供的材料，提炼重点并给出可执行的社媒内容方案。',
    skills: '材料整理、内容策划',
    skillTags: ['材料整理', '内容策划'],
    agentProvider: 'local_cli_agent',
    providerLabel: '自动选择本机 Agent Provider',
    model: 'provider-default',
    runtimePreference: 'local_cli_agent',
    expectedOutput: '清晰、可执行的内容结果'
  })
});

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true
});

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
  const composer = page.locator('#agent-composer-input');
  await composer.waitFor({ state: 'visible' });
  const pastedText = `大型粘贴材料\n${'这是用于验证附件气泡的正文。'.repeat(6000)}`;
  await composer.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData
      })
    );
  }, pastedText);

  const attachment = page.locator('.ms-agent-attachment');
  await attachment.waitFor({ state: 'visible' });
  const desktopLayout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    attachmentCount: document.querySelectorAll('.ms-agent-attachment').length,
    sendDisabled: document.querySelector('.ms-agent-send-button')?.disabled ?? true
  }));
  if (
    desktopLayout.documentWidth > desktopLayout.viewportWidth ||
    desktopLayout.attachmentCount !== 1 ||
    desktopLayout.sendDisabled
  ) {
    throw new Error(`desktop attachment composer layout failed: ${JSON.stringify(desktopLayout)}`);
  }
  await page.screenshot({ path: '/tmp/maxsocial-agent-attachment-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobileLayout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    attachmentWidth: document.querySelector('.ms-agent-attachment')?.getBoundingClientRect().width ?? 0,
    composerWidth: document.querySelector('.ms-agent-composer__surface')?.getBoundingClientRect().width ?? 0
  }));
  if (
    mobileLayout.documentWidth > mobileLayout.viewportWidth ||
    mobileLayout.attachmentWidth <= 0 ||
    mobileLayout.attachmentWidth > mobileLayout.composerWidth
  ) {
    throw new Error(`mobile attachment composer layout failed: ${JSON.stringify(mobileLayout)}`);
  }
  await page.screenshot({ path: '/tmp/maxsocial-agent-attachment-mobile.png', fullPage: true });

  console.log(JSON.stringify({ desktopLayout, mobileLayout }, null, 2));
  console.log('web agent attachment smoke passed');
} finally {
  await browser.close();
}
