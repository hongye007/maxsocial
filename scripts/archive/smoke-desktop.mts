/* eslint-disable @typescript-eslint/no-explicit-any -- Electron APIs and real content snapshots are checked live. */
import assert from 'node:assert/strict';
import { _electron, expect } from '@playwright/test';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { PrismaClient } from '../../packages/db/dist/index.js';
const root = '/Users/admin/Documents/MaxSocialContent/acceptance/desktop-20261105'; await mkdir(root, { recursive: true, mode: 0o700 });
const environment = JSON.parse(await readFile('/Users/admin/Documents/MaxSocialCandidates/preflight-20261105/private-env.json', 'utf8'));
const trial = JSON.parse(await readFile('/Users/admin/Documents/MaxSocialContent/acceptance/operator-trial-20261105/operation-trial.json', 'utf8'));
const candidate = JSON.parse(await readFile(new URL('../../docs/04-quality/acceptance/local-candidate-2026-11-05.json', import.meta.url), 'utf8'));
const auth = JSON.parse(await readFile(join(candidate.p1.root, 'private-session.json'), 'utf8'));
const appPath = process.env.MAXSOCIAL_DESKTOP_APP ?? new URL('../../apps/desktop/release/mac-arm64/MaxSocial.app/Contents/MacOS/MaxSocial', import.meta.url).pathname;
const application = await _electron.launch({ executablePath: appPath, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, timeout: 150000 });
const report: any = { startedAt: new Date().toISOString(), root, appPath, status: 'in_progress', platformDelivery: false, works: [] };
try {
  const page = await application.firstWindow(); page.setDefaultTimeout(30000);
  await page.waitForURL(url => url.origin === environment.WEB_URL, { timeout: 150000 });
  await page.evaluate(() => localStorage.removeItem('maxsocial.authToken')); await page.goto(`${environment.WEB_URL}/login`);
  const metadata = await application.evaluate(({ app, BrowserWindow }) => ({ version: app.getVersion(), userData: app.getPath('userData'), packaged: app.isPackaged, preferences: BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences() }));
  assert.equal(metadata.packaged, true); assert.equal(metadata.version, '0.1.1'); assert.equal(metadata.preferences.contextIsolation, true); assert.equal(metadata.preferences.sandbox, true); assert.equal(metadata.preferences.nodeIntegration, false); report.metadata = { version: metadata.version, userData: metadata.userData, packaged: true, sandbox: true, contextIsolation: true };
  let credentials: any; try { credentials = JSON.parse(await readFile(join(root, 'private-login.json'), 'utf8')); }
  catch {
    const db = new PrismaClient({ datasources: { db: { url: environment.DATABASE_URL } } });
    try {
      const user = await db.user.findUniqueOrThrow({ where: { id: auth.userId } });
      assert.match(user.email, /^p1-chain-.*@example\.com$/); // Only provision the known isolated test owner, never a production account.
      const password = randomBytes(24).toString('base64url'), bcrypt = createRequire(new URL('../../apps/api/package.json', import.meta.url))('bcryptjs');
      await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 12) } });
      credentials = { email: user.email, password, userId: user.id }; await writeFile(join(root, 'private-login.json'), JSON.stringify(credentials), { mode: 0o600 });
      await writeFile(join(metadata.userData, 'local-login.txt'), `MaxSocial 本机隔离工作区登录\n邮箱：${user.email}\n密码：${password}\n仅用于本机；不要公开此文件。\n`, { mode: 0o600 });
    } finally { await db.$disconnect(); }
  }
  await page.getByRole('textbox', { name: '邮箱', exact: true }).fill(credentials.email);
  await page.getByLabel('密码', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: '登录', exact: true }).click(); await page.waitForURL(/dashboard/, { timeout: 30000 });
  const bridge = await page.evaluate(() => ({ desktop: Boolean((window as any).maxsocialDesktop), marker: document.documentElement.dataset.maxsocialDesktop })); assert.equal(bridge.desktop, true); assert.equal(bridge.marker, 'macos'); report.preloadBridge = true;
  await application.evaluate(({ session }, output) => { session.defaultSession.on('will-download', (_event, item) => { item.setSavePath(`${output}/${item.getFilename()}`); }); }, root);
  const external: string[] = []; const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.context().route('**/*', route => { if ([environment.API_URL, environment.WEB_URL].includes(new URL(route.request().url()).origin)) return route.continue(); external.push(route.request().url()); return route.abort(); });
  for (const work of Object.values(trial.works) as any[]) {
    await page.goto(`${environment.WEB_URL}/works?workId=${work.projectId}&workSection=review`);
    const review = page.getByRole('region', { name: '审阅与发布包准备', exact: true }); await expect(review).toBeVisible({ timeout: 30000 });
    const copy = review.getByRole('article', { name: '平台文案 youtube', exact: true });
    await copy.getByRole('button', { name: '修改平台文案', exact: true }).click(); await expect(copy.getByRole('textbox', { name: '修改后标题', exact: true })).toHaveValue(/11-04存档/); await copy.getByRole('button', { name: '取消编辑', exact: true }).click();
    const asset = page.locator(`#work-asset-${work.newFinalId}`); await asset.getByRole('button', { name: '载入媒体／文件', exact: true }).click();
    await expect.poll(() => asset.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 30000 }).toBe(1440);
    await asset.locator('video').evaluate(async (v: HTMLVideoElement) => { v.muted = true; await v.play(); }); await expect.poll(() => asset.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.5); await asset.locator('video').evaluate((v: HTMLVideoElement) => v.pause());
    const handoff = page.getByRole('region', { name: '平台发布交接', exact: true });
    const target = handoff.getByRole('article', { name: '平台 youtube', exact: true }); await target.getByRole('button', { name: '复制标题', exact: true }).click();
    await expect.poll(() => application.evaluate(({ clipboard }) => clipboard.readText())).toBe(await target.locator('textarea').first().inputValue());
    await handoff.locator('details').filter({ has: page.getByText(/已保存离线快照/) }).locator('summary').click();
    await handoff.getByRole('button', { name: `下载离线包 ${work.export.exportId}`, exact: true }).click();
    await expect.poll(async () => { try { return createHash('sha256').update(await readFile(join(root, work.export.filename))).digest('hex'); } catch { return ''; } }, { timeout: 30000 }).toBe(work.export.sha256);
    await copyFile(join(root, work.export.filename), join(root, 'verified-' + work.export.filename));
    const bytes = await readFile(join(root, 'verified-' + work.export.filename)); assert.equal(createHash('sha256').update(bytes).digest('hex'), work.export.sha256);
    await page.screenshot({ path: join(root, `desktop-${work.slug}.png`) }); report.works.push({ projectId: work.projectId, mediaPlayed: true, clipboardMatched: true, exportId: work.export.exportId, sha256: work.export.sha256 });
  }
  // A sandboxed preload on an untrusted document must not reach host Runtime controls.
  report.untrustedIpcBlocked = await application.evaluate(async ({ app, BrowserWindow }) => { const win = new BrowserWindow({ show: false, webPreferences: { preload: `${app.getAppPath()}/out/preload/index.cjs`, sandbox: true, nodeIntegration: false, contextIsolation: true } }); try { await win.loadURL('data:text/html,<p>boundary check</p>'); return await win.webContents.executeJavaScript('window.maxsocialDesktop.runtime.status().then(()=>false).catch(e=>String(e).includes("untrusted"))'); } finally { win.destroy(); } }); assert.equal(report.untrustedIpcBlocked, true);
  await page.goto(`${environment.WEB_URL}/settings`);
  await page.screenshot({ path: join(root, 'settings-initial.png') });
  report.settingsText = (await page.locator('body').innerText()).slice(0, 3000);
  await writeFile(join(root, 'progress.json'), JSON.stringify(report, null, 2));
  // Runtime setup is exercised through the actual exposed desktop bridge using this local session.
  const connected = await page.evaluate(async ({ workspaceId, apiUrl }) => (window as any).maxsocialDesktop.runtime.setup({ workspaceId, apiUrl, sessionToken: localStorage.getItem('maxsocial.authToken'), name: 'MaxSocial 桌面本机' }), { workspaceId: trial.workspaceId, apiUrl: environment.API_URL });
  assert.equal(connected.ok, true, connected.message); const status = await page.evaluate(() => (window as any).maxsocialDesktop.runtime.status()); assert.equal(status.running, true); assert.equal(status.workspaceId, trial.workspaceId); assert.ok(status.providers.some((p: any) => p.providerId === 'hyperframes' && p.configured)); report.runtime = status;
  const logs = await page.evaluate(() => (window as any).maxsocialDesktop.runtime.logs(30)); assert.ok(!logs.includes(credentials.password)); assert.ok(!logs.includes(auth.token));
  await page.goto(`${environment.WEB_URL}/works?workId=${(Object.values(trial.works)[0] as any).projectId}`);
  const production = page.getByRole('region', { name: '作品生产', exact: true }); await production.getByRole('combobox', { name: '产出类型', exact: true }).selectOption('github_trending_video');
  await production.getByRole('textbox', { name: 'Runtime 上已准备好的 V2 工程目录', exact: true }).fill('/Users/admin/Documents/MaxSocialContent/acceptance/operator-trial-20261105/episodes/agent-workflow');
  await expect(production.getByRole('button', { name: '检查工程准备', exact: true })).toBeEnabled({ timeout: 30000 });
  const checked = page.waitForResponse(r => r.url().endsWith('/preparation-checks') && r.request().method() === 'POST'); await production.getByRole('button', { name: '检查工程准备', exact: true }).click(); const check = await (await checked).json();
  await expect(production.getByRole('button', { name: '启动生产', exact: true })).toBeEnabled({ timeout: 90000 }); report.nativeRuntimeCheckTaskId = check.id;
  await page.screenshot({ path: join(root, 'desktop-runtime-ready.png') });
  assert.deepEqual(external, []); assert.deepEqual(errors, []); report.externalRequests = 0; report.status = 'passed'; report.completedAt = new Date().toISOString();
  delete report.settingsText;
  await writeFile(join(root, 'acceptance.json'), JSON.stringify(report, null, 2)); await writeFile('/tmp/maxsocial-desktop-acceptance.json', JSON.stringify(report, null, 2)); console.log(`PASS packaged desktop playback/download/clipboard, sandbox IPC and bundled Runtime preflight. ${root}`);
} finally { await application.close(); }
