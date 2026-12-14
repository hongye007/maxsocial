import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PublishingBrowser, type PublishingWindowHandle, type PublishingWindowOptions } from './publishing-browser';

const temp = await mkdtemp(join(tmpdir(), 'maxsocial-publishing-browser-'));
try {
  const created: Array<{
    options: PublishingWindowOptions;
    urls: string[];
    closed: boolean;
    focused: number;
    attachedFiles: string[];
    captions: string[];
  }> = [];
  const browser = new PublishingBrowser(temp, async (options): Promise<PublishingWindowHandle> => {
    const entry = { options, urls: [options.url], closed: false, focused: 0, attachedFiles: [] as string[], captions: [] as string[] };
    created.push(entry);
    return {
      loadURL: async (url: string) => {
        entry.urls.push(url);
      },
      getURL: () => entry.urls.at(-1) ?? '',
      focus: () => {
        entry.focused += 1;
      },
      close: () => {
        entry.closed = true;
        options.onClosed();
      },
      isDestroyed: () => entry.closed,
      attachFile: async (filePath: string) => {
        entry.attachedFiles.push(filePath);
        return true;
      },
      fillCaption: async (text: string) => {
        entry.captions.push(text);
        return true;
      }
    };
  });

  const account = { workspaceId: 'w1', channelId: 'x1', platform: 'x' };
  assert.deepEqual(await browser.status(account), { state: 'not_opened' });
  await assert.rejects(browser.confirm(account), /login window first/);
  await assert.rejects(browser.open(account, 'publish'), /Confirm the account login/);
  await assert.rejects(browser.open({ ...account, platform: 'https://other.example' }, 'login'), /Invalid publishing account/);
  await assert.rejects(browser.open({ ...account, channelId: '../x1' }, 'login'), /Invalid publishing account/);

  // Open in-app isolated window for login
  const openStatus = await browser.open(account, 'login');
  assert.equal(openStatus.state, 'login_pending');
  assert.equal(openStatus.isOpen, true);
  assert.equal(created.length, 1);
  assert.equal(created[0].urls[0], 'https://x.com/i/flow/login');
  assert.ok(created[0].options.partition.startsWith('persist:channel-'));

  // Manual confirm + reuse existing open window for publish
  assert.deepEqual(await browser.confirm(account), { state: 'confirmed' });
  await browser.open(account, 'publish');
  assert.equal(created.length, 1);
  assert.equal(created[0].urls.at(-1), 'https://x.com/compose/post');
  assert.equal(created[0].focused, 1);

  // Per-account & per-workspace partition isolation
  for (const other of [{ ...account, channelId: 'x2' }, { ...account, workspaceId: 'w2' }]) {
    assert.deepEqual(await browser.status(other), { state: 'not_opened' });
    await browser.open(other, 'login');
  }
  assert.equal(new Set(created.map((item) => item.options.partition)).size, 3);

  // Auto-login detection on WeChat Channels when navigating into creator studio
  const wechat = { workspaceId: 'w1', channelId: 'wc1', platform: 'wechat_channels' };
  const wechatOpen = await browser.open(wechat, 'login');
  assert.equal(wechatOpen.state, 'login_pending');
  const wechatWin = created.at(-1)!;
  assert.equal(wechatWin.urls[0], 'https://channels.weixin.qq.com/');
  wechatWin.options.onNavigate('https://channels.weixin.qq.com/platform/post/list');
  await new Promise((resolve) => setTimeout(resolve, 20));
  const wechatConfirmed = await browser.status(wechat);
  assert.equal(wechatConfirmed.state, 'confirmed');
  assert.equal(wechatConfirmed.capturedUrl, undefined);
  await browser.open(wechat, 'publish');
  assert.equal(wechatWin.urls.at(-1), 'https://channels.weixin.qq.com/platform/post/create');

  // Re-opening login resets confirmed state
  const relogin = await browser.open(account, 'login');
  assert.equal(relogin.state, 'login_pending');
  await assert.rejects(browser.open(account, 'publish'), /Confirm the account login/);

  // TikTok preparePublish + login expiry detection + auto-resume after re-login + published URL capture
  const tiktok = { workspaceId: 'w1', channelId: 'tt1', platform: 'tiktok' };
  await browser.open(tiktok, 'login');
  const ttWin = created.at(-1)!;
  ttWin.options.onNavigate('https://www.tiktok.com/tiktokstudio/upload');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await browser.status(tiktok)).state, 'confirmed');

  // Simulate session expiring right after opening publish -> redirects to /login -> auto-resumes on re-login!
  const ttExpired = { workspaceId: 'w1', channelId: 'tt2', platform: 'tiktok' };
  await browser.open(ttExpired, 'login');
  const ttExpWin = created.at(-1)!;
  ttExpWin.options.onNavigate('https://www.tiktok.com/tiktokstudio/upload');
  await new Promise((resolve) => setTimeout(resolve, 20));
  await browser.preparePublish(ttExpired, { title: 'Resume Title', body: 'Resume Body' });
  // Trigger expired login redirect while publishing
  ttExpWin.urls.push('https://www.tiktok.com/login');
  ttExpWin.options.onNavigate('https://www.tiktok.com/login');
  await new Promise((resolve) => setTimeout(resolve, 20));
  const expiredStatus = await browser.status(ttExpired);
  assert.equal(expiredStatus.phase, 'login_required');
  assert.ok(expiredStatus.issue);

  // Normal preparePublish + receipt capture
  const prepared = await browser.preparePublish(tiktok, { title: 'Test Title', body: 'Test Body #ai' });
  assert.equal(prepared.prefilled.captionFilled, true);
  assert.equal(ttWin.captions[0], 'Test Title\n\nTest Body #ai');
  ttWin.options.onNavigate('https://www.tiktok.com/@creator/video/7400000000000000001');
  await new Promise((resolve) => setTimeout(resolve, 20));
  const publishedStatus = await browser.status(tiktok);
  assert.equal(publishedStatus.state, 'confirmed');
  assert.equal(publishedStatus.phase, 'published');
  assert.equal(publishedStatus.capturedUrl, 'https://www.tiktok.com/@creator/video/7400000000000000001');

  // Closing removes window cleanly
  await browser.close(account);
  assert.equal(created[0].closed, true);

  console.log('In-app publishing browser isolation, auto-login detection, and 7-platform checks passed.');
} finally {
  await rm(temp, { recursive: true, force: true });
}
