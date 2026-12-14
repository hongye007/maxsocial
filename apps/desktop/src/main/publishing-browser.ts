import { createHash } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BrowserWindow as ElectronBrowserWindow } from 'electron';
import type {
  PublishingBrowserAccount,
  PublishingBrowserBounds,
  PublishingBrowserDraft,
  PublishingBrowserPhase,
  PublishingBrowserPlatform,
  PublishingBrowserPrepareResult,
  PublishingBrowserSnapshot,
  PublishingBrowserStatus,
  PublishingBrowserSteps,
  PublishingBrowserVisionDiagnosis
} from '../shared/desktop-api';

const destinations: Record<PublishingBrowserPlatform, {
  title: string;
  login: string;
  publish: string;
  loginUrl: RegExp;
  authenticatedUrl: RegExp;
  publishedUrl: RegExp;
}> = {
  youtube: {
    title: 'YouTube Studio',
    login: 'https://studio.youtube.com/',
    publish: 'https://studio.youtube.com/',
    loginUrl: /^https:\/\/accounts\.google\.com\//u,
    authenticatedUrl: /^https:\/\/studio\.youtube\.com\/channel\//u,
    publishedUrl: /^https:\/\/(www\.youtube\.com\/watch\?v=|youtu\.be\/)/u
  },
  douyin: {
    title: '抖音创作者服务平台',
    login: 'https://creator.douyin.com/',
    publish: 'https://creator.douyin.com/creator-micro/content/upload',
    loginUrl: /^https:\/\/(sso\.douyin\.com|open\.douyin\.com|creator\.douyin\.com\/?$)/u,
    authenticatedUrl: /^https:\/\/creator\.douyin\.com\/creator-micro\//u,
    publishedUrl: /^https:\/\/www\.douyin\.com\/video\/\d+/u
  },
  xiaohongshu: {
    title: '小红书创作服务平台',
    login: 'https://creator.xiaohongshu.com/',
    publish: 'https://creator.xiaohongshu.com/publish/publish',
    loginUrl: /^https:\/\/creator\.xiaohongshu\.com\/login/u,
    authenticatedUrl: /^https:\/\/creator\.xiaohongshu\.com\/(new\/home|publish|creator)/u,
    publishedUrl: /^https:\/\/www\.xiaohongshu\.com\/(explore|discovery\/item)\/[a-zA-Z0-9]+/u
  },
  tiktok: {
    title: 'TikTok Studio',
    login: 'https://www.tiktok.com/login?redirect_url=https%3A%2F%2Fwww.tiktok.com%2Ftiktokstudio%2Fupload',
    publish: 'https://www.tiktok.com/tiktokstudio/upload',
    loginUrl: /^https:\/\/(www\.)?tiktok\.com\/(login|signup)/u,
    authenticatedUrl: /^https:\/\/www\.tiktok\.com\/tiktokstudio\/(upload|content|analytics|comment)/u,
    publishedUrl: /^https:\/\/www\.tiktok\.com\/@[^/]+\/video\/\d+/u
  },
  x: {
    title: 'X',
    login: 'https://x.com/i/flow/login',
    publish: 'https://x.com/compose/post',
    loginUrl: /^https:\/\/x\.com\/i\/flow\/login/u,
    authenticatedUrl: /^https:\/\/x\.com\/(home|compose\/post)/u,
    publishedUrl: /^https:\/\/x\.com\/[^/]+\/status\/\d+/u
  },
  facebook: {
    title: 'Facebook',
    login: 'https://www.facebook.com/',
    publish: 'https://www.facebook.com/',
    loginUrl: /^https:\/\/www\.facebook\.com\/login/u,
    authenticatedUrl: /^https:\/\/(www|business)\.facebook\.com\/(latest|composer|profile|home)/u,
    publishedUrl: /^https:\/\/www\.facebook\.com\/.*(reel|videos|posts)\//u
  },
  wechat_channels: {
    title: '微信视频号助手',
    login: 'https://channels.weixin.qq.com/',
    publish: 'https://channels.weixin.qq.com/platform/post/create',
    loginUrl: /^https:\/\/channels\.weixin\.qq\.com\/login/u,
    authenticatedUrl: /^https:\/\/channels\.weixin\.qq\.com\/platform\//u,
    publishedUrl: /^https:\/\/channels\.weixin\.qq\.com\/platform\/post\/list/u
  }
};

export type PageInspection = {
  url: string;
  hasCaptcha: boolean;
  isUploading: boolean;
  errorText?: string;
  draftPromptDismissed?: boolean;
  harvestedVideoUrl?: string;
  onContentList?: boolean;
};

export type InteractiveElementSnapshot = {
  index: number;
  tag: string;
  text: string;
  role?: string;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
};

export type PublishingWindowHandle = {
  embedded?: boolean;
  loadURL(url: string): Promise<void>;
  getURL?(): string;
  focus(): void;
  close(): void;
  isDestroyed(): boolean;
  setBounds?(bounds: PublishingBrowserBounds): void;
  attachFile?(filePath: string): Promise<boolean>;
  attachCover?(filePath: string): Promise<boolean>;
  fillCaption?(text: string): Promise<boolean>;
  clickPublish?(): Promise<boolean>;
  captureSnapshot?(width?: number): Promise<string | null>;
  inspectPage?(): Promise<PageInspection | null>;
  extractInteractiveElements?(): Promise<InteractiveElementSnapshot[]>;
  clickElementByIndex?(index: number): Promise<boolean>;
};

export type PublishingWindowOptions = {
  partition: string;
  title: string;
  url: string;
  bounds?: PublishingBrowserBounds;
  hostWindow?: ElectronBrowserWindow | null;
  onReady?(handle: PublishingWindowHandle): void;
  onNavigate(url: string): void;
  onClosed(): void;
};

export type PublishingWindowFactory = (options: PublishingWindowOptions) => Promise<PublishingWindowHandle>;

type PendingPublishTask = {
  workspaceId: string;
  directory: string;
  platform: PublishingBrowserPlatform;
  stagedVideoPath: string | null;
  stagedCoverPath: string | null;
  caption: string;
  autoSubmit: boolean;
  apiBaseUrl?: string;
  authToken?: string;
};

type LiveBrowserState = {
  phase: PublishingBrowserPhase;
  statusMessage?: string;
  issue?: string;
  steps?: PublishingBrowserSteps;
  snapshot?: PublishingBrowserSnapshot;
  visionDiagnosis?: PublishingBrowserVisionDiagnosis;
  retryCount?: number;
  maxRetries?: number;
  lastCheckedAt?: string;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeBounds(value: unknown): PublishingBrowserBounds | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<PublishingBrowserBounds>;
  if (
    typeof candidate.x !== 'number'
    || typeof candidate.y !== 'number'
    || typeof candidate.width !== 'number'
    || typeof candidate.height !== 'number'
    || typeof candidate.visible !== 'boolean'
  ) {
    return undefined;
  }
  const zoomFactor = typeof candidate.zoomFactor === 'number' && Number.isFinite(candidate.zoomFactor)
    ? Math.min(2, Math.max(0.25, candidate.zoomFactor))
    : undefined;
  return {
    x: Math.max(0, Math.round(candidate.x)),
    y: Math.max(0, Math.round(candidate.y)),
    width: Math.max(0, Math.round(candidate.width)),
    height: Math.max(0, Math.round(candidate.height)),
    visible: candidate.visible,
    ...(zoomFactor !== undefined ? { zoomFactor } : {})
  };
}

function createWebContentsHelpers(webContents: Electron.WebContents, isDestroyed: () => boolean) {
  const cleanUa = webContents
    .getUserAgent()
    .replace(/\s*Electron\/[^\s]+/gu, '')
    .replace(/\s*MaxSocial\/[^\s]+/gu, '');
  webContents.setUserAgent(cleanUa);

  async function attachFile(filePath: string): Promise<boolean> {
    if (isDestroyed()) return false;
    const dbg = webContents.debugger;
    const wasAttached = dbg.isAttached();

    type CdpDomNode = {
      nodeId: number;
      nodeName?: string;
      attributes?: string[];
      children?: CdpDomNode[];
      shadowRoots?: CdpDomNode[];
      contentDocument?: CdpDomNode;
    };

    const getAttr = (node: CdpDomNode, name: string): string => {
      const attrs = node.attributes;
      if (!attrs) return '';
      const target = name.toLowerCase();
      for (let i = 0; i + 1 < attrs.length; i += 2) {
        if (attrs[i]?.toLowerCase() === target) return attrs[i + 1] ?? '';
      }
      return '';
    };

    const collectFileInputs = (node: CdpDomNode | undefined, out: Array<{ nodeId: number; accept: string }>) => {
      if (!node) return;
      if (node.nodeName?.toUpperCase() === 'INPUT' && getAttr(node, 'type').toLowerCase() === 'file') {
        out.push({ nodeId: node.nodeId, accept: getAttr(node, 'accept').toLowerCase() });
      }
      if (node.contentDocument) collectFileInputs(node.contentDocument, out);
      for (const sr of node.shadowRoots ?? []) collectFileInputs(sr, out);
      for (const child of node.children ?? []) collectFileInputs(child, out);
    };

    try {
      if (!wasAttached) dbg.attach('1.3');
      for (let attempt = 0; attempt < 25; attempt += 1) {
        if (isDestroyed()) return false;
        const { root } = (await dbg.sendCommand('DOM.getDocument', { depth: -1, pierce: true })) as {
          root: CdpDomNode;
        };
        const candidates: Array<{ nodeId: number; accept: string }> = [];
        collectFileInputs(root, candidates);
        const target =
          candidates.find((c) => c.accept.includes('video') || c.accept.includes('.mp4')) ??
          candidates.find((c) => !c.accept.includes('image')) ??
          candidates[0];

        if (target?.nodeId) {
          await dbg.sendCommand('DOM.setFileInputFiles', {
            nodeId: target.nodeId,
            files: [filePath]
          });
          // Ensure React / TikTok Studio synthetic change listeners always fire
          try {
            const resolved = (await dbg.sendCommand('DOM.resolveNode', { nodeId: target.nodeId })) as {
              object?: { objectId?: string };
            };
            if (resolved.object?.objectId) {
              await dbg.sendCommand('Runtime.callFunctionOn', {
                objectId: resolved.object.objectId,
                functionDeclaration:
                  'function() { this.dispatchEvent(new Event("input", { bubbles: true })); this.dispatchEvent(new Event("change", { bubbles: true })); }'
              });
            }
          } catch {
            // ignore synthetic dispatch fallback errors
          }
          return true;
        }
        await sleep(600);
      }
      return false;
    } catch {
      return false;
    } finally {
      if (!wasAttached && !isDestroyed() && dbg.isAttached()) {
        try {
          dbg.detach();
        } catch {
          // ignore detach errors
        }
      }
    }
  }

  async function fillCaption(text: string): Promise<boolean> {
    if (isDestroyed() || !text.trim()) return false;
    const { clipboard } = await import('electron');
    const cleanText = text.trim();
    const focusScript = `(() => {
      const selectors = [
        '.public-DraftEditor-content[contenteditable="true"]',
        '[data-e2e="caption-input"] [contenteditable="true"]',
        'div[contenteditable="true"][role="textbox"]',
        'textarea[placeholder]'
      ];
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 20) continue;
        el.focus();
        if (el.tagName === 'TEXTAREA') {
          el.select();
          return 'textarea';
        }
        const selection = window.getSelection();
        if (selection) {
          selection.selectAllChildren(el);
        }
        return 'contenteditable';
      }
      return null;
    })()`;

    for (let attempt = 0; attempt < 25; attempt += 1) {
      if (isDestroyed()) return false;
      try {
        const kind = await webContents.executeJavaScript(focusScript, true);
        if (kind === 'contenteditable' || kind === 'textarea') {
          const previousClipboard = clipboard.readText();
          try {
            clipboard.writeText(cleanText);
            webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
            webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
            await sleep(100);
            webContents.paste();
            await sleep(120);
          } finally {
            clipboard.writeText(previousClipboard);
          }
          return true;
        }
      } catch {
        // page may still be transitioning
      }
      await sleep(700);
    }
    return false;
  }

  async function attachCover(filePath: string): Promise<boolean> {
    if (isDestroyed()) return false;
    const clickByText = async (patterns: string[], insideDialogOnly = false): Promise<boolean> => {
      if (isDestroyed()) return false;
      const script = `(() => {
        const patterns = ${JSON.stringify(patterns)};
        const insideDialogOnly = ${JSON.stringify(insideDialogOnly)};
        const roots = insideDialogOnly
          ? Array.from(document.querySelectorAll('[role="dialog"], .TUXModal-content, [class*="modal"], [class*="Modal"]'))
          : [document];
        if (!roots.length) return false;
        for (const root of roots) {
          const candidates = Array.from(root.querySelectorAll('button, [role="button"], [role="tab"], a, div, span'));
          // Prefer innermost matching element so we click the actual button/label
          const matches = [];
          for (const el of candidates) {
            const rect = el.getBoundingClientRect();
            if (rect.width < 18 || rect.height < 14 || rect.width > 420 || rect.height > 120) continue;
            const style = window.getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
            const text = (el.textContent || '').replace(/\\s+/g, ' ').trim();
            if (!text || text.length > 24) continue;
            if (patterns.some((p) => text === p || text.toLowerCase() === p.toLowerCase())) {
              matches.push({ el, area: rect.width * rect.height });
            }
          }
          matches.sort((a, b) => a.area - b.area);
          if (matches[0]) {
            const target = matches[0].el;
            target.scrollIntoView({ block: 'center', inline: 'center' });
            const clickable = target.closest('button, [role="button"], [role="tab"]') || target;
            clickable.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            clickable.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            clickable.click();
            return true;
          }
        }
        return false;
      })()`;
      try {
        return Boolean(await webContents.executeJavaScript(script, true));
      } catch {
        return false;
      }
    };

    const setImageInput = async (): Promise<boolean> => {
      if (isDestroyed()) return false;
      const dbg = webContents.debugger;
      const wasAttached = dbg.isAttached();
      try {
        if (!wasAttached) dbg.attach('1.3');
        const { root } = (await dbg.sendCommand('DOM.getDocument', { depth: -1, pierce: true })) as {
          root: { nodeId: number };
        };
        const selectors = [
          '[role="dialog"] input[type="file"]',
          '.TUXModal-content input[type="file"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"][accept*=".png"]',
          'input[type="file"][accept*=".jpg"]',
          'input[type="file"][accept*=".jpeg"]'
        ];
        for (const selector of selectors) {
          const { nodeId } = (await dbg.sendCommand('DOM.querySelector', {
            nodeId: root.nodeId,
            selector
          })) as { nodeId: number };
          if (nodeId) {
            await dbg.sendCommand('DOM.setFileInputFiles', {
              nodeId,
              files: [filePath]
            });
            return true;
          }
        }
        return false;
      } catch {
        return false;
      } finally {
        if (!wasAttached && !isDestroyed() && dbg.isAttached()) {
          try {
            dbg.detach();
          } catch {
            // ignore detach errors
          }
        }
      }
    };

    let editorOpened = false;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      if (isDestroyed()) return false;
      if (!editorOpened) {
        editorOpened = await clickByText(['编辑封面', 'Edit cover', '更换封面', '设置封面']);
        if (editorOpened) {
          await sleep(1000);
          await clickByText(['上传封面', 'Upload cover', '本地上传'], true)
            || await clickByText(['上传封面', 'Upload cover', '本地上传'], false);
          await sleep(800);
        }
      } else {
        await clickByText(['上传封面', 'Upload cover', '本地上传'], true);
        await sleep(500);
      }

      const attached = await setImageInput();
      if (attached) {
        await sleep(1800);
        await clickByText(['确认', 'Confirm', '保存', 'Save', '完成', 'Done'], true)
          || await clickByText(['确认', 'Confirm', '保存', 'Save', '完成', 'Done'], false);
        await sleep(1000);
        return true;
      }
      await sleep(800);
    }
    return false;
  }

  async function clickPublish(): Promise<boolean> {
    if (isDestroyed()) return false;
    const dismissPopupsScript = `(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .TUXModal-content, [class*="modal"], [class*="Modal"]'));
      for (const dialog of dialogs) {
        const text = (dialog.textContent || '').trim();
        if (text.includes('自动内容检查') || text.includes('Automatic content check')) {
          const btns = Array.from(dialog.querySelectorAll('button'));
          const cancel = btns.find((b) => /取消|Cancel|关闭/i.test((b.textContent || '').trim()));
          if (cancel) { cancel.click(); return 'dismissed'; }
        }
      }
      return null;
    })()`;

    const checkUploadAndClickScript = `(() => {
      // Wait if page shows active upload progress (never match percentages inside the user's caption like "33%" or "4.25%"!)
      const bodyText = document.body?.innerText || '';
      const uploadDone = /已上传\\s*\\(|\\bUploaded\\b/i.test(bodyText);
      if (!uploadDone && (/\\d+(?:\\.\\d+)?\\s*[KMGT]?B\\s*\\/\\s*\\d+(?:\\.\\d+)?\\s*[KMGT]?B/i.test(bodyText) || /正在上传|上传中|Uploading/i.test(bodyText))) {
        return 'uploading';
      }
      // Ensure bottom action bar is scrolled into view on long studio pages (TikTok / Douyin / Xiaohongshu)
      try {
        window.scrollTo(0, document.body.scrollHeight);
        document.querySelectorAll('[class*="scroll"], main, [role="main"]').forEach((c) => {
          if (c.scrollHeight > c.clientHeight + 80) c.scrollTop = c.scrollHeight;
        });
      } catch {}
      const explicitSelectors = [
        'button[data-e2e="post_video_button"]',
        'button[data-e2e="publish-button"]',
        '[data-e2e="post_video_button"]',
        '.btn-post button',
        '[class*="btn-post"]'
      ];
      const isEnabledButton = (el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 36 || rect.height < 22) return false;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.35) return false;
        if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('data-disabled') === 'true' || el.getAttribute('data-loading') === 'true') return false;
        return true;
      };
      const trigger = (btn) => {
        btn.scrollIntoView({ block: 'center', inline: 'center' });
        btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        btn.click();
      };
      for (const sel of explicitSelectors) {
        const btn = document.querySelector(sel);
        if (isEnabledButton(btn)) {
          trigger(btn);
          return 'clicked';
        }
      }
      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
      for (const btn of buttons) {
        if (!isEnabledButton(btn)) continue;
        const text = (btn.textContent || '').replace(/\\s+/g, ' ').trim();
        if (/^(发布|立即发布|确认发布|Post|Publish)$/i.test(text)) {
          trigger(btn);
          return 'clicked';
        }
      }
      return 'waiting';
    })()`;

    const confirmPostScript = `(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .TUXModal-content, [class*="modal"], [class*="Modal"]'));
      for (const dialog of dialogs) {
        const btns = Array.from(dialog.querySelectorAll('button'));
        const confirm = btns.find((b) => !b.disabled && /^(立即发布|确认发布|Post now|Publish now|继续发布|Continue)$/i.test((b.textContent || '').trim()));
        if (confirm) { confirm.click(); return true; }
      }
      return false;
    })()`;

    for (let attempt = 0; attempt < 240; attempt += 1) {
      if (isDestroyed()) return false;
      try {
        await webContents.executeJavaScript(dismissPopupsScript, true);
        const result = String(await webContents.executeJavaScript(checkUploadAndClickScript, true) ?? '');
        if (result === 'clicked') {
          await sleep(1600);
          await webContents.executeJavaScript(confirmPostScript, true).catch(() => false);
          return true;
        }
      } catch {
        // page may still be uploading or transitioning
      }
      await sleep(1500);
    }
    return false;
  }

  async function captureSnapshot(width = 480): Promise<string | null> {
    if (isDestroyed()) return null;
    try {
      const image = await webContents.capturePage();
      if (image.isEmpty()) return null;
      const resized = image.resize({ width });
      const jpeg = resized.toJPEG(72);
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async function inspectPage(): Promise<PageInspection | null> {
    if (isDestroyed()) return null;
    const script = `(() => {
      const url = window.location.href || '';
      const text = (document.body?.innerText || '').slice(0, 6000);
      const hasCaptcha = Boolean(
        document.querySelector('[class*="captcha"], [id*="captcha"], iframe[src*="captcha"], [class*="verify-bar"]')
        || /请完成验证|拖动滑块|安全验证|Verify to continue|Drag the slider/i.test(text)
      );
      const uploadDone = /已上传\\s*\\(|\\bUploaded\\b/i.test(text);
      const isUploading = !uploadDone && Boolean(
        /\\d+(?:\\.\\d+)?\\s*[KMGT]?B\\s*\\/\\s*\\d+(?:\\.\\d+)?\\s*[KMGT]?B/i.test(text)
        || /正在上传|上传中|Uploading/i.test(text)
      );
      let draftPromptDismissed = false;
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .TUXModal-content, [class*="modal"], [class*="Modal"]'));
      for (const dialog of dialogs) {
        const dText = (dialog.textContent || '').trim();
        if (dText.includes('自动内容检查') || dText.includes('Automatic content check')) {
          const cancel = Array.from(dialog.querySelectorAll('button')).find((b) => /取消|Cancel|关闭/i.test((b.textContent || '').trim()));
          if (cancel) { cancel.click(); draftPromptDismissed = true; }
        }
      }
      let errorText = '';
      const alerts = Array.from(document.querySelectorAll('[role="alert"], .TUXToast, [class*="error-msg"], [class*="toast"]'));
      for (const el of alerts) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 12) continue;
        const msg = (el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (msg && msg.length >= 4 && msg.length <= 140 && /失败|错误|出错|超限|不支持|违规|受限|error|failed|wrong|limit|invalid/i.test(msg)) {
          errorText = msg;
          break;
        }
      }
      const onContentList = /\\/tiktokstudio\\/content|\\/creator-micro\\/content\\/manage|\\/platform\\/post\\/list/i.test(url);
      let harvestedVideoUrl = '';
      if (onContentList) {
        const link = document.querySelector('a[href*="/video/"], a[href*="/watch?v="], a[href*="/explore/"], a[href*="/status/"]');
        if (link && link.getAttribute('href')) {
          try {
            harvestedVideoUrl = new URL(link.getAttribute('href'), window.location.origin).toString();
          } catch {}
        }
      }
      return { url, hasCaptcha, isUploading, errorText: errorText || undefined, draftPromptDismissed, harvestedVideoUrl: harvestedVideoUrl || undefined, onContentList };
    })()`;
    try {
      return (await webContents.executeJavaScript(script, true)) as PageInspection;
    } catch {
      return null;
    }
  }

  async function extractInteractiveElements(): Promise<InteractiveElementSnapshot[]> {
    if (isDestroyed()) return [];
    const script = `(() => {
      document.querySelectorAll('[data-ms-idx]').forEach((n) => n.removeAttribute('data-ms-idx'));
      const raw = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"], input, textarea, [contenteditable="true"]'));
      const out = [];
      let idx = 0;
      for (const el of raw) {
        if (idx >= 55) break;
        const rect = el.getBoundingClientRect();
        if (rect.width < 16 || rect.height < 14) continue;
        const isButton = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
        if (!isButton && (rect.bottom < 0 || rect.top > window.innerHeight + 400)) continue;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
        const text = (el.textContent || el.value || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
        const ariaLabel = (el.getAttribute('aria-label') || el.getAttribute('data-e2e') || '').trim().slice(0, 80);
        const placeholder = (el.getAttribute('placeholder') || '').trim().slice(0, 80);
        if (!text && !ariaLabel && !placeholder) continue;
        el.setAttribute('data-ms-idx', String(idx));
        out.push({
          index: idx,
          tag: el.tagName.toLowerCase(),
          text,
          ...(el.getAttribute('role') ? { role: el.getAttribute('role') } : {}),
          ...(ariaLabel ? { ariaLabel } : {}),
          ...(placeholder ? { placeholder } : {}),
          ...(el.disabled || el.getAttribute('aria-disabled') === 'true' ? { disabled: true } : {})
        });
        idx += 1;
      }
      return out;
    })()`;
    try {
      return (await webContents.executeJavaScript(script, true)) as InteractiveElementSnapshot[];
    } catch {
      return [];
    }
  }

  async function clickElementByIndex(index: number): Promise<boolean> {
    if (isDestroyed() || !Number.isInteger(index) || index < 0) return false;
    const script = `(() => {
      const el = document.querySelector('[data-ms-idx="${index}"]');
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      el.click();
      return true;
    })()`;
    try {
      return Boolean(await webContents.executeJavaScript(script, true));
    } catch {
      return false;
    }
  }

  return { attachFile, attachCover, fillCaption, clickPublish, captureSnapshot, inspectPage, extractInteractiveElements, clickElementByIndex };
}

async function createElectronPublishingWindow(options: PublishingWindowOptions): Promise<PublishingWindowHandle> {
  const { BrowserWindow, WebContentsView } = await import('electron');

  if (options.bounds && options.hostWindow && !options.hostWindow.isDestroyed()) {
    const host = options.hostWindow;
    const view = new WebContentsView({
      webPreferences: {
        partition: options.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    let closed = false;
    const isDestroyed = () => closed || host.isDestroyed() || view.webContents.isDestroyed();
    const helpers = createWebContentsHelpers(view.webContents, isDestroyed);

    host.contentView.addChildView(view);
    let currentZoomFactor = options.bounds.zoomFactor ?? 1;
    const getHostZoom = () => {
      if (host.isDestroyed() || host.webContents.isDestroyed()) return 1;
      const factor = host.webContents.getZoomFactor();
      return Number.isFinite(factor) && factor > 0 ? factor : 1;
    };
    const applyZoom = () => {
      if (isDestroyed()) return;
      try {
        const effectiveZoom = Math.max(0.2, Math.min(3, currentZoomFactor * getHostZoom()));
        view.webContents.setZoomFactor(effectiveZoom);
      } catch {
        // ignore zoom errors while loading
      }
    };
    const applyBounds = (next: PublishingBrowserBounds) => {
      if (isDestroyed()) return;
      if (next.zoomFactor !== undefined) {
        currentZoomFactor = next.zoomFactor;
      }
      const visible = next.visible && next.width > 0 && next.height > 0;
      view.setVisible(visible);
      if (visible) {
        const hostZoom = getHostZoom();
        const [contentWidth, contentHeight] = host.getContentSize();
        const x = Math.max(0, Math.round(next.x * hostZoom));
        const y = Math.max(0, Math.round(next.y * hostZoom));
        const width = Math.max(0, Math.min(Math.max(0, contentWidth - x), Math.round(next.width * hostZoom)));
        const height = Math.max(0, Math.min(Math.max(0, contentHeight - y), Math.round(next.height * hostZoom)));
        view.setBounds({ x, y, width, height });
        applyZoom();
      }
    };
    applyBounds(options.bounds);

    view.webContents.on('did-finish-load', applyZoom);
    view.webContents.on('did-navigate', (_event, url) => {
      applyZoom();
      options.onNavigate(url);
    });
    view.webContents.on('did-navigate-in-page', (_event, url) => {
      applyZoom();
      options.onNavigate(url);
    });
    host.once('closed', () => {
      closed = true;
      options.onClosed();
    });

    const handle: PublishingWindowHandle = {
      embedded: true,
      loadURL: (url: string) => view.webContents.loadURL(url),
      getURL: () => (isDestroyed() ? '' : view.webContents.getURL()),
      focus: () => {
        if (!isDestroyed()) view.webContents.focus();
      },
      close: () => {
        if (closed) return;
        closed = true;
        if (!host.isDestroyed()) {
          try {
            host.contentView.removeChildView(view);
          } catch {
            // ignore if already removed
          }
        }
        if (!view.webContents.isDestroyed()) {
          view.webContents.close();
        }
        options.onClosed();
      },
      isDestroyed,
      setBounds: applyBounds,
      ...helpers
    };

    options.onReady?.(handle);
    await view.webContents.loadURL(options.url);

    return handle;
  }

  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 960,
    minHeight: 680,
    title: `MaxSocial · ${options.title}`,
    autoHideMenuBar: true,
    webPreferences: {
      partition: options.partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const helpers = createWebContentsHelpers(win.webContents, () => win.isDestroyed());
  win.webContents.on('did-navigate', (_event, url) => options.onNavigate(url));
  win.webContents.on('did-navigate-in-page', (_event, url) => options.onNavigate(url));
  win.on('closed', () => options.onClosed());

  await win.loadURL(options.url);

  return {
    embedded: false,
    loadURL: (url: string) => win.loadURL(url),
    getURL: () => (win.isDestroyed() ? '' : win.webContents.getURL()),
    focus: () => {
      if (!win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
    },
    close: () => {
      if (!win.isDestroyed()) win.close();
    },
    isDestroyed: () => win.isDestroyed(),
    ...helpers
  };
}

export class PublishingBrowser {
  private readonly windows = new Map<string, PublishingWindowHandle>();
  private readonly latestBounds = new Map<string, PublishingBrowserBounds>();
  private readonly windowPurposes = new Map<string, 'login' | 'publish'>();
  private readonly pendingPublish = new Map<string, PendingPublishTask>();
  private readonly activeTasks = new Map<string, PendingPublishTask>();
  private readonly liveStates = new Map<string, LiveBrowserState>();
  private readonly stagedFiles = new Map<string, string[]>();
  private readonly resumingKeys = new Set<string>();
  private readonly watchdogs = new Map<string, ReturnType<typeof setInterval>>();
  private readonly watchdogBusy = new Set<string>();
  private readonly retryCounts = new Map<string, number>();

  constructor(
    private readonly userData: string,
    private readonly createWindow: PublishingWindowFactory = createElectronPublishingWindow,
    private readonly getHostWindow: () => ElectronBrowserWindow | null = () => null
  ) {}

  async status(account: unknown): Promise<PublishingBrowserStatus> {
    const { key, directory } = this.profile(account);
    const [opened, confirmed, capturedUrl] = await Promise.all([
      this.exists(join(directory, 'opened')),
      this.exists(join(directory, 'confirmed')),
      readFile(join(directory, 'captured-url.txt'), 'utf8').then((v) => v.trim() || undefined).catch(() => undefined)
    ]);
    const existing = this.windows.get(key);
    const isOpen = Boolean(existing && !existing.isDestroyed());
    const live = this.liveStates.get(key);
    return {
      state: confirmed ? 'confirmed' : opened ? 'login_pending' : 'not_opened',
      ...(capturedUrl ? { capturedUrl } : {}),
      ...(isOpen ? { isOpen: true } : {}),
      ...(live
        ? {
            phase: live.phase,
            statusMessage: live.statusMessage,
            ...(live.issue ? { issue: live.issue } : {}),
            ...(live.steps ? { steps: live.steps } : {}),
            ...(live.snapshot ? { snapshot: live.snapshot } : {}),
            ...(live.visionDiagnosis ? { visionDiagnosis: live.visionDiagnosis } : {}),
            ...(live.retryCount !== undefined ? { retryCount: live.retryCount } : {}),
            ...(live.maxRetries !== undefined ? { maxRetries: live.maxRetries } : {}),
            ...(live.lastCheckedAt ? { lastCheckedAt: live.lastCheckedAt } : {})
          }
        : {})
    };
  }

  async open(account: unknown, purpose: unknown, rawBounds?: unknown): Promise<PublishingBrowserStatus> {
    if (purpose !== 'login' && purpose !== 'publish') throw new Error('Invalid publishing browser action.');
    const { key, directory, platform } = this.profile(account);
    if (purpose === 'publish' && (await this.status(account)).state !== 'confirmed') {
      throw new Error('Confirm the account login in Publishing Accounts on this device.');
    }

    const destination = destinations[platform];
    const targetUrl = destination[purpose];
    const bounds = sanitizeBounds(rawBounds);
    await mkdir(directory, { recursive: true, mode: 0o700 });

    if (purpose === 'login') {
      await rm(join(directory, 'confirmed'), { force: true });
      this.liveStates.set(key, { phase: 'login_required', statusMessage: '请在内置窗口完成登录' });
    } else {
      this.liveStates.set(key, { phase: 'opening', statusMessage: '正在打开内置发布窗口…' });
    }
    await writeFile(join(directory, 'opened'), '', { mode: 0o600 });

    this.windowPurposes.set(key, purpose);
    await this.ensureWindow(key, directory, platform, targetUrl, bounds);
    return this.status(account);
  }

  async preparePublish(account: unknown, rawDraft: unknown, rawBounds?: unknown): Promise<PublishingBrowserPrepareResult> {
    const { key, directory, platform, workspaceId } = this.profile(account);
    const current = await this.status(account);
    if (current.state !== 'confirmed') {
      throw new Error('Confirm the account login in Publishing Accounts on this device.');
    }

    const draft = (rawDraft && typeof rawDraft === 'object' ? rawDraft : {}) as PublishingBrowserDraft;
    const bounds = sanitizeBounds(rawBounds);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await rm(join(directory, 'captured-url.txt'), { force: true });

    this.liveStates.set(key, { phase: 'opening', statusMessage: '正在准备视频与打开发布页…' });

    let stagedVideoPath: string | null = null;
    let stagedCoverPath: string | null = null;
    const stagedList: string[] = [];
    await this.cleanupStagedFile(key);
    if (typeof draft.videoUrl === 'string' && draft.videoUrl.trim()) {
      const stagedVideo = await this.stageRemoteAsset(draft.videoUrl.trim(), draft.authToken, draft.filename, 'mp4');
      if (stagedVideo.ok) {
        stagedVideoPath = stagedVideo.filePath;
        stagedList.push(stagedVideoPath);
      } else {
        console.warn('[publishing-browser] failed to stage video:', draft.videoUrl.trim(), stagedVideo.reason);
        const issue = `拉取成片视频到本地失败（${stagedVideo.reason}），无法自动上传；请检查网络/登录状态或先点击左侧「下载」后在放大窗口内手动上传。`;
        this.liveStates.set(key, {
          phase: 'attaching_video',
          statusMessage: `拉取成片视频失败（${stagedVideo.reason}），已暂停自动发布`,
          issue,
          steps: {
            video: 'failed',
            caption: [draft.title?.trim(), draft.body?.trim()].filter(Boolean).length ? 'pending' : 'skipped',
            cover: typeof draft.coverUrl === 'string' && draft.coverUrl.trim() ? 'pending' : 'skipped',
            submit: draft.autoSubmit ? 'pending' : 'skipped',
            receipt: 'pending'
          },
          lastCheckedAt: new Date().toISOString()
        });
        throw new Error(issue);
      }
    }
    if (typeof draft.coverUrl === 'string' && draft.coverUrl.trim()) {
      const stagedCover = await this.stageRemoteAsset(draft.coverUrl.trim(), draft.authToken, draft.coverFilename || 'cover.png', 'png');
      if (stagedCover.ok) {
        stagedCoverPath = stagedCover.filePath;
        stagedList.push(stagedCoverPath);
      } else {
        console.warn('[publishing-browser] failed to stage cover:', draft.coverUrl.trim(), stagedCover.reason);
      }
    }
    if (stagedList.length > 0) this.stagedFiles.set(key, stagedList);

    const caption = [draft.title?.trim(), draft.body?.trim()].filter(Boolean).join('\n\n');
    const task: PendingPublishTask = {
      workspaceId,
      directory,
      platform,
      stagedVideoPath,
      stagedCoverPath,
      caption,
      autoSubmit: Boolean(draft.autoSubmit),
      apiBaseUrl: typeof draft.apiBaseUrl === 'string' && draft.apiBaseUrl.trim() ? draft.apiBaseUrl.trim().replace(/\/+$/u, '') : undefined,
      authToken: draft.authToken
    };
    this.pendingPublish.set(key, task);
    this.activeTasks.set(key, task);
    this.retryCounts.set(key, 0);

    const destination = destinations[platform];
    this.windowPurposes.set(key, 'publish');
    const handle = await this.ensureWindow(key, directory, platform, destination.publish, bounds);
    handle.focus();
    this.startWatchdog(key);

    const currentUrl = handle.getURL?.() ?? '';
    if (currentUrl && destination.loginUrl.test(currentUrl)) {
      await rm(join(directory, 'confirmed'), { force: true });
      const issue = '检测到平台登录已过期，请点击「放大」重新登录，登录完成后将自动继续传片与填文案。';
      this.liveStates.set(key, { phase: 'login_required', statusMessage: '登录已过期，等待重新登录', issue });
      return {
        state: 'login_pending',
        prefilled: { videoAttached: false, captionFilled: false },
        message: issue
      };
    }

    const prefilled = await this.runPrefillSteps(key, handle, task);
    const nextStatus = await this.status(account);
    return {
      state: nextStatus.state,
      prefilled,
      message: this.liveStates.get(key)?.statusMessage ?? '已打开内置发布窗口，请在窗口内确认并完成发布。'
    };
  }

  async retryPublish(account: unknown): Promise<PublishingBrowserPrepareResult> {
    const { key } = this.profile(account);
    const handle = this.windows.get(key);
    const task = this.activeTasks.get(key);
    if (!handle || handle.isDestroyed() || !task) {
      return {
        state: (await this.status(account)).state,
        prefilled: { videoAttached: false, captionFilled: false, coverUploaded: false, submitted: false },
        message: '内置浏览器会话已断开，请点击「重新发起发布」。'
      };
    }
    this.retryCounts.set(key, 0);
    const prevSteps = this.liveStates.get(key)?.steps;
    const prefilled = await this.runPrefillSteps(key, handle, task, prevSteps);
    this.startWatchdog(key);
    const nextStatus = await this.status(account);
    return {
      state: nextStatus.state,
      prefilled,
      message: this.liveStates.get(key)?.statusMessage ?? '已重试当前发布步骤。'
    };
  }

  async diagnosePublish(account: unknown): Promise<{ ok: boolean; message: string; diagnosis?: PublishingBrowserVisionDiagnosis }> {
    const { key } = this.profile(account);
    const handle = this.windows.get(key);
    const task = this.activeTasks.get(key);
    if (!handle || handle.isDestroyed() || !task) {
      return { ok: false, message: '内置发布窗口未打开，请先发起发布或开启实时预览。' };
    }
    const prevSteps = this.liveStates.get(key)?.steps;
    const failedStep = prevSteps?.video === 'failed'
      ? 'video'
      : prevSteps?.caption === 'failed'
        ? 'caption'
        : prevSteps?.cover === 'failed'
          ? 'cover'
          : prevSteps?.submit === 'failed'
            ? 'submit'
            : 'unknown';
    return this.runVisionFallback(key, handle, task, failedStep);
  }

  private async runVisionFallback(
    key: string,
    handle: PublishingWindowHandle,
    task: PendingPublishTask,
    failedStep: 'video' | 'caption' | 'cover' | 'submit' | 'receipt' | 'unknown'
  ): Promise<{ ok: boolean; message: string; diagnosis?: PublishingBrowserVisionDiagnosis }> {
    if (!task.apiBaseUrl || !task.authToken || !handle.captureSnapshot || !handle.extractInteractiveElements) {
      return { ok: false, message: '当前会话不支持 AI 视觉诊断。' };
    }
    try {
      const [screenshotDataUrl, elements] = await Promise.all([
        handle.captureSnapshot(720),
        handle.extractInteractiveElements()
      ]);
      if (!screenshotDataUrl) {
        return { ok: false, message: '未能截取当前发布窗口画面。' };
      }
      const response = await fetch(`${task.apiBaseUrl}/workspaces/${task.workspaceId}/publishing/browser-diagnose`, {
        method: 'POST',
        signal: AbortSignal.timeout(40_000),
        headers: {
          Authorization: `Bearer ${task.authToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          platform: task.platform,
          url: handle.getURL?.() ?? '',
          failedStep,
          screenshotDataUrl,
          elements
        })
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return { ok: false, message: text || `AI 视觉诊断失败（HTTP ${response.status}）` };
      }
      const raw = (await response.json()) as Omit<PublishingBrowserVisionDiagnosis, 'diagnosedAt'>;
      const diagnosis: PublishingBrowserVisionDiagnosis = {
        ...raw,
        diagnosedAt: new Date().toISOString()
      };
      const prev = this.liveStates.get(key);
      this.liveStates.set(key, {
        ...(prev ?? { phase: 'ready_to_publish' }),
        visionDiagnosis: diagnosis,
        statusMessage: `AI 视觉诊断：${diagnosis.diagnosis}`,
        ...(diagnosis.action === 'need_human' && diagnosis.humanGuidance ? { issue: diagnosis.humanGuidance } : {}),
        lastCheckedAt: diagnosis.diagnosedAt
      });

      if ((diagnosis.action === 'click_element' || diagnosis.action === 'dismiss_popup') && typeof diagnosis.elementIndex === 'number' && handle.clickElementByIndex) {
        const clicked = await handle.clickElementByIndex(diagnosis.elementIndex);
        if (clicked) {
          await sleep(1200);
          await this.runPrefillSteps(key, handle, task, this.liveStates.get(key)?.steps);
        }
      } else if (diagnosis.action === 'retry_step') {
        await this.runPrefillSteps(key, handle, task, this.liveStates.get(key)?.steps);
      } else if (diagnosis.action === 'already_published') {
        const latest = this.liveStates.get(key);
        this.liveStates.set(key, {
          ...(latest ?? { phase: 'ready_to_publish' }),
          statusMessage: `AI 视觉确认作品已提交发布：${diagnosis.diagnosis}`,
          ...(latest?.steps ? { steps: { ...latest.steps, submit: 'done', receipt: 'running' } } : {})
        });
      }
      return { ok: true, message: diagnosis.diagnosis, diagnosis };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'AI 视觉诊断异常' };
    }
  }

  async setBounds(account: unknown, rawBounds: unknown): Promise<void> {
    const { key } = this.profile(account);
    const bounds = sanitizeBounds(rawBounds);
    if (!bounds) return;
    this.latestBounds.set(key, bounds);
    const existing = this.windows.get(key);
    if (existing && !existing.isDestroyed() && existing.setBounds) {
      existing.setBounds(bounds);
    }
  }

  async confirm(account: unknown): Promise<PublishingBrowserStatus> {
    const { directory } = this.profile(account);
    if (!(await this.exists(join(directory, 'opened')))) throw new Error('Open the account login window first.');
    await writeFile(join(directory, 'confirmed'), '', { mode: 0o600 });
    return { state: 'confirmed' };
  }

  async close(account: unknown): Promise<void> {
    const { key } = this.profile(account);
    const existing = this.windows.get(key);
    if (existing && !existing.isDestroyed()) {
      existing.close();
    }
    this.stopWatchdog(key);
    this.windows.delete(key);
    this.latestBounds.delete(key);
    this.windowPurposes.delete(key);
    this.pendingPublish.delete(key);
    this.activeTasks.delete(key);
    this.retryCounts.delete(key);
    this.liveStates.delete(key);
    this.resumingKeys.delete(key);
    await this.cleanupStagedFile(key);
  }

  private stopWatchdog(key: string) {
    const timer = this.watchdogs.get(key);
    if (timer) {
      clearInterval(timer);
      this.watchdogs.delete(key);
    }
    this.watchdogBusy.delete(key);
  }

  private startWatchdog(key: string) {
    if (this.watchdogs.has(key)) return;
    const maxRetries = 3;
    const tick = async () => {
      if (this.watchdogBusy.has(key)) return;
      const handle = this.windows.get(key);
      if (!handle || handle.isDestroyed()) {
        this.stopWatchdog(key);
        return;
      }
      const prev = this.liveStates.get(key);
      if (prev?.phase === 'published') {
        this.stopWatchdog(key);
        return;
      }
      this.watchdogBusy.add(key);
      try {
        const [dataUrl, inspection] = await Promise.all([
          handle.captureSnapshot ? handle.captureSnapshot() : Promise.resolve(null),
          handle.inspectPage ? handle.inspectPage() : Promise.resolve(null)
        ]);
        const now = new Date().toISOString();
        const latest = this.liveStates.get(key);
        const snapshot: PublishingBrowserSnapshot | undefined = dataUrl
          ? {
              dataUrl,
              capturedAt: now,
              url: inspection?.url,
              summary: inspection?.hasCaptcha
                ? '检测到安全验证'
                : inspection?.isUploading
                  ? '平台上传处理中'
                  : inspection?.errorText
                    ? `页面报错：${inspection.errorText}`
                    : inspection?.onContentList
                      ? '已进入作品管理页'
                      : '页面巡检正常'
            }
          : latest?.snapshot;

        // Harvest receipt URL automatically if platform redirected to content list
        const task = this.activeTasks.get(key);
        if (inspection?.harvestedVideoUrl && task) {
          await writeFile(join(task.directory, 'captured-url.txt'), `${inspection.harvestedVideoUrl}\n`, { mode: 0o600 }).catch(() => undefined);
          this.liveStates.set(key, {
            ...(latest ?? { phase: 'published' }),
            phase: 'published',
            statusMessage: '巡检已自动从作品列表捕获发布链接，可直接绑定回执。',
            issue: undefined,
            ...(latest?.steps ? { steps: { ...latest.steps, submit: 'done', receipt: 'done' } } : {}),
            ...(snapshot ? { snapshot } : {}),
            lastCheckedAt: now
          });
          this.stopWatchdog(key);
          return;
        }

        if (inspection?.hasCaptcha) {
          this.liveStates.set(key, {
            ...(latest ?? { phase: 'ready_to_publish' }),
            issue: '巡检检测到平台安全验证/滑块，请点击「放大」完成验证，通过后将自动继续。',
            ...(snapshot ? { snapshot } : {}),
            lastCheckedAt: now
          });
          return;
        }

        const nextIssue = inspection?.errorText
          ? `平台提示异常：${inspection.errorText}`
          : latest?.phase === 'login_required'
            ? latest.issue
            : undefined;

        const nextSteps = latest?.steps ? { ...latest.steps } : undefined;
        if (inspection?.onContentList && nextSteps && nextSteps.submit !== 'done') {
          nextSteps.submit = 'done';
          nextSteps.receipt = 'running';
        }

        const currentRetries = this.retryCounts.get(key) ?? 0;
        this.liveStates.set(key, {
          ...(latest ?? { phase: 'ready_to_publish' }),
          ...(inspection?.onContentList
            ? { statusMessage: '已成功提交发布并进入平台作品管理页，正在等待生成作品链接。' }
            : {}),
          ...(nextIssue ? { issue: nextIssue } : { issue: undefined }),
          ...(nextSteps ? { steps: nextSteps } : {}),
          ...(snapshot ? { snapshot } : {}),
          retryCount: currentRetries,
          maxRetries,
          lastCheckedAt: now
        });

        // Auto-diagnose & self-heal immediately on any failed step or unhandled platform error (up to maxRetries)
        const isIdleEnough = latest?.phase === 'ready_to_publish' || latest?.phase === 'error';
        const hasFailedStep = Boolean(
          nextSteps && (nextSteps.video === 'failed' || nextSteps.caption === 'failed' || nextSteps.cover === 'failed' || nextSteps.submit === 'failed')
        );
        const hasActionableError = Boolean(inspection?.errorText && !inspection.hasCaptcha);
        if (task && isIdleEnough && (hasFailedStep || hasActionableError) && !inspection?.isUploading && !inspection?.onContentList && currentRetries < maxRetries) {
          const nextAttempt = currentRetries + 1;
          this.retryCounts.set(key, nextAttempt);
          this.liveStates.set(key, {
            ...(this.liveStates.get(key) ?? { phase: 'resuming' }),
            phase: 'resuming',
            statusMessage: `巡检检测到异常，正在自动看图诊断并执行第 ${nextAttempt}/${maxRetries} 次调整…`,
            retryCount: nextAttempt,
            maxRetries,
            lastCheckedAt: now
          });
          if (task.apiBaseUrl && task.authToken) {
            const failedStep = nextSteps?.video === 'failed'
              ? 'video'
              : nextSteps?.caption === 'failed'
                ? 'caption'
                : nextSteps?.cover === 'failed'
                  ? 'cover'
                  : nextSteps?.submit === 'failed'
                    ? 'submit'
                    : 'unknown';
            await this.runVisionFallback(key, handle, task, failedStep);
          } else {
            await this.runPrefillSteps(key, handle, task, nextSteps);
          }
        }
      } catch {
        // ignore transient watchdog tick errors
      } finally {
        this.watchdogBusy.delete(key);
      }
    };

    const timer = setInterval(() => {
      void tick();
    }, 5000);
    timer.unref?.();
    this.watchdogs.set(key, timer);
  }

  private async cleanupStagedFile(key: string) {
    const filePaths = this.stagedFiles.get(key);
    if (!filePaths?.length) return;
    this.stagedFiles.delete(key);
    await Promise.all(filePaths.map((filePath) => rm(filePath, { force: true }).catch(() => undefined)));
  }

  private async runPrefillSteps(
    key: string,
    handle: PublishingWindowHandle,
    task: PendingPublishTask,
    previousSteps?: PublishingBrowserSteps
  ): Promise<{ videoAttached: boolean; captionFilled: boolean; coverUploaded: boolean; submitted: boolean }> {
    const destination = destinations[task.platform];
    const steps: PublishingBrowserSteps = {
      video: previousSteps?.video === 'done' ? 'done' : task.stagedVideoPath ? 'pending' : 'skipped',
      caption: previousSteps?.caption === 'done' ? 'done' : task.caption ? 'pending' : 'skipped',
      cover: previousSteps?.cover === 'done' ? 'done' : task.stagedCoverPath ? 'pending' : 'skipped',
      submit: previousSteps?.submit === 'done' ? 'done' : task.autoSubmit ? 'pending' : 'skipped',
      receipt: previousSteps?.receipt === 'done' ? 'done' : 'pending'
    };
    const updateLive = (phase: PublishingBrowserPhase, statusMessage: string, issue?: string) => {
      const prev = this.liveStates.get(key);
      this.liveStates.set(key, {
        ...prev,
        phase,
        statusMessage,
        ...(issue ? { issue } : { issue: undefined }),
        steps: { ...steps },
        retryCount: this.retryCounts.get(key) ?? prev?.retryCount ?? 0,
        maxRetries: 3,
        lastCheckedAt: new Date().toISOString()
      });
    };

    const checkExpired = async () => {
      const url = handle.getURL?.() ?? '';
      if (url && destination.loginUrl.test(url)) {
        await rm(join(task.directory, 'confirmed'), { force: true });
        updateLive(
          'login_required',
          '登录已过期，等待重新登录',
          '检测到平台登录已过期，请点击「放大」重新登录，登录完成后将自动继续传片与填文案。'
        );
        return true;
      }
      return false;
    };

    if (await checkExpired()) return { videoAttached: false, captionFilled: false, coverUploaded: false, submitted: false };

    let videoAttached = steps.video === 'done';
    if (!videoAttached && task.stagedVideoPath && handle.attachFile) {
      steps.video = 'running';
      updateLive('attaching_video', '正在上传已审阅成片视频…');
      videoAttached = await handle.attachFile(task.stagedVideoPath);
      if (await checkExpired()) return { videoAttached: false, captionFilled: false, coverUploaded: false, submitted: false };
      steps.video = videoAttached ? 'done' : 'failed';
      updateLive('attaching_video', videoAttached ? '成片视频已注入，等待平台解析…' : '未能自动找到视频上传框，巡检将自动重试。');
      if (videoAttached) {
        await sleep(2500);
      } else {
        updateLive(
          'attaching_video',
          '未能自动注入成片视频，已暂停自动提交',
          '未能定位平台视频上传框，请点击右上角「放大」手动选择视频，或等待自动巡检重试。'
        );
        return { videoAttached: false, captionFilled: false, coverUploaded: false, submitted: false };
      }
    }

    let captionFilled = steps.caption === 'done';
    if (!captionFilled && task.caption && handle.fillCaption) {
      steps.caption = 'running';
      updateLive('filling_caption', '正在填充标题、正文与话题词…');
      captionFilled = await handle.fillCaption(task.caption);
      if (await checkExpired()) return { videoAttached, captionFilled: false, coverUploaded: false, submitted: false };
      steps.caption = captionFilled ? 'done' : 'failed';
      updateLive('filling_caption', captionFilled ? '标题、正文与话题词已填写完成' : '未能自动定位文案框，巡检将自动重试。');
    }

    let coverUploaded = steps.cover === 'done';
    if (!coverUploaded && task.stagedCoverPath && handle.attachCover) {
      steps.cover = 'running';
      updateLive('uploading_cover', '正在自动打开封面编辑器并替换作品封面…');
      coverUploaded = await handle.attachCover(task.stagedCoverPath);
      if (await checkExpired()) return { videoAttached, captionFilled, coverUploaded: false, submitted: false };
      steps.cover = coverUploaded ? 'done' : 'failed';
      updateLive('uploading_cover', coverUploaded ? '作品封面已替换完成' : '未能自动替换封面，巡检将自动重试。');
    }

    let submitted = steps.submit === 'done';
    if (!submitted && task.autoSubmit && handle.clickPublish) {
      steps.submit = 'running';
      updateLive('submitting', '前置进度已完成，正在检测上传就绪并自动提交发布…');
      submitted = await handle.clickPublish();
      if (await checkExpired()) return { videoAttached, captionFilled, coverUploaded, submitted: false };
      steps.submit = submitted ? 'done' : 'failed';
    }

    this.pendingPublish.delete(key);
    const summaryParts: string[] = [];
    if (videoAttached) summaryParts.push('成片已上传');
    if (captionFilled) summaryParts.push('文案与话题已填写');
    if (coverUploaded) summaryParts.push('封面已替换');
    if (submitted) {
      steps.receipt = 'running';
      updateLive('ready_to_publish', `${summaryParts.join('、')}，已自动提交发布，正在定时巡检等待平台回执…`);
      return { videoAttached, captionFilled, coverUploaded, submitted };
    }
    const message = summaryParts.length
      ? `${summaryParts.join('、')}，巡检持续跟进中。`
      : '已打开内置发布窗口，巡检持续跟进中。';
    updateLive('ready_to_publish', message);
    return { videoAttached, captionFilled, coverUploaded, submitted };
  }

  private async resumePendingPublish(key: string) {
    if (this.resumingKeys.has(key)) return;
    const task = this.pendingPublish.get(key);
    const handle = this.windows.get(key);
    if (!task || !handle || handle.isDestroyed()) return;
    this.resumingKeys.add(key);
    try {
      this.liveStates.set(key, { phase: 'resuming', statusMessage: '已检测到重新登录成功，正在自动继续发布…' });
      const destination = destinations[task.platform];
      const currentUrl = handle.getURL?.() ?? '';
      if (!currentUrl || !currentUrl.startsWith(destination.publish)) {
        await handle.loadURL(destination.publish);
      }
      await this.runPrefillSteps(key, handle, task);
    } catch {
      this.liveStates.set(key, {
        phase: 'error',
        statusMessage: '自动恢复发布失败',
        issue: '请手动刷新内置发布窗口后重试。'
      });
    } finally {
      this.resumingKeys.delete(key);
    }
  }

  private async ensureWindow(
    key: string,
    directory: string,
    platform: PublishingBrowserPlatform,
    targetUrl: string,
    bounds?: PublishingBrowserBounds
  ): Promise<PublishingWindowHandle> {
    const existing = this.windows.get(key);
    const wantsEmbedded = Boolean(bounds);
    if (existing && !existing.isDestroyed()) {
      if (Boolean(existing.embedded) === wantsEmbedded) {
        if (bounds && existing.setBounds) existing.setBounds(bounds);
        await existing.loadURL(targetUrl);
        existing.focus();
        return existing;
      }
      existing.close();
    }

    const destination = destinations[platform];
    const effectiveBounds = this.latestBounds.get(key) ?? bounds;
    const handle = await this.createWindow({
      partition: `persist:channel-${key}`,
      title: destination.title,
      url: targetUrl,
      bounds: effectiveBounds,
      hostWindow: this.getHostWindow(),
      onReady: (readyHandle) => {
        this.windows.set(key, readyHandle);
        const latest = this.latestBounds.get(key);
        if (latest && readyHandle.setBounds) {
          readyHandle.setBounds(latest);
        }
      },
      onNavigate: (url: string) => {
        if (destination.loginUrl.test(url)) {
          void rm(join(directory, 'confirmed'), { force: true }).catch(() => undefined);
          if (this.windowPurposes.get(key) === 'publish') {
            this.liveStates.set(key, {
              phase: 'login_required',
              statusMessage: '登录已过期，等待重新登录',
              issue: '检测到平台登录已过期，请点击「放大」重新登录，登录完成后将自动继续传片与填文案。'
            });
          }
          return;
        }
        if (destination.authenticatedUrl.test(url)) {
          void writeFile(join(directory, 'confirmed'), '', { mode: 0o600 }).catch(() => undefined);
          if (this.pendingPublish.has(key) && this.liveStates.get(key)?.phase === 'login_required') {
            void this.resumePendingPublish(key);
          }
        }
        if (this.windowPurposes.get(key) === 'publish' && destination.publishedUrl.test(url)) {
          void writeFile(join(directory, 'captured-url.txt'), `${url}\n`, { mode: 0o600 }).catch(() => undefined);
          const prev = this.liveStates.get(key);
          this.liveStates.set(key, {
            phase: 'published',
            statusMessage: '已自动捕获发布链接，可直接点「绑定链接并标记已发布」。',
            ...(prev?.steps ? { steps: { ...prev.steps, submit: prev.steps.submit === 'running' ? 'done' : prev.steps.submit, receipt: 'done' } } : {})
          });
        }
      },
      onClosed: () => {
        this.stopWatchdog(key);
        this.windows.delete(key);
        this.latestBounds.delete(key);
        this.windowPurposes.delete(key);
        this.pendingPublish.delete(key);
        this.activeTasks.delete(key);
        this.retryCounts.delete(key);
        this.liveStates.delete(key);
        this.resumingKeys.delete(key);
        void this.cleanupStagedFile(key);
      }
    });
    this.windows.set(key, handle);
    const latest = this.latestBounds.get(key);
    if (latest && handle.setBounds) {
      handle.setBounds(latest);
    }
    return handle;
  }

  private async stageRemoteAsset(
    assetUrl: string,
    authToken?: string,
    filename?: string,
    defaultExt: 'mp4' | 'png' = 'mp4'
  ): Promise<{ ok: true; filePath: string } | { ok: false; reason: string }> {
    let parsed: URL;
    try {
      parsed = new URL(assetUrl);
    } catch {
      return { ok: false, reason: '无效的资源 URL' };
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { ok: false, reason: `不支持的协议 ${parsed.protocol}` };
    }
    if (parsed.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
      return { ok: false, reason: `非本机地址不支持 HTTP（${parsed.hostname}）` };
    }
    const headers: Record<string, string> = {};
    if (authToken) headers.authorization = `Bearer ${authToken}`;
    let response: Response;
    try {
      response = await fetch(parsed.toString(), { headers, signal: AbortSignal.timeout(120000) });
    } catch (caught) {
      return { ok: false, reason: `网络请求失败：${caught instanceof Error ? caught.message : String(caught)}` };
    }
    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      const snippet = bodyText.replace(/\s+/gu, ' ').trim().slice(0, 120);
      return { ok: false, reason: `HTTP ${response.status}${snippet ? ` - ${snippet}` : ''}` };
    }
    let buffer: Buffer;
    try {
      buffer = Buffer.from(await response.arrayBuffer());
    } catch (caught) {
      return { ok: false, reason: `读取文件流失败：${caught instanceof Error ? caught.message : String(caught)}` };
    }
    if (buffer.length === 0) {
      return { ok: false, reason: '服务端返回空文件（0 字节）' };
    }
    const stagedDir = join(this.userData, 'publishing-browser', 'staged');
    await mkdir(stagedDir, { recursive: true, mode: 0o700 });
    const safeName = (filename || `asset.${defaultExt}`).replace(/[^a-zA-Z0-9._-]/gu, '').replace(/^\.+/, '') || `asset.${defaultExt}`;
    const hasExt = /\.[a-z0-9]{2,5}$/i.test(safeName);
    const finalName = hasExt ? safeName : `${safeName}.${defaultExt}`;
    const filePath = join(stagedDir, `maxsocial-${Date.now()}-${finalName}`);
    await writeFile(filePath, buffer, { mode: 0o600 });
    return { ok: true, filePath };
  }

  private profile(value: unknown): { key: string; directory: string; platform: PublishingBrowserPlatform; workspaceId: string } {
    if (!value || typeof value !== 'object') throw new Error('Invalid publishing account.');
    const { workspaceId, channelId, platform } = value as Partial<PublishingBrowserAccount>;
    const isId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(id);
    if (!isId(workspaceId) || !isId(channelId) || typeof platform !== 'string' || !Object.hasOwn(destinations, platform)) {
      throw new Error('Invalid publishing account.');
    }
    const key = createHash('sha256').update(JSON.stringify([workspaceId, channelId, platform])).digest('hex');
    return { key, directory: join(this.userData, 'publishing-browser', key), platform: platform as PublishingBrowserPlatform, workspaceId };
  }

  private async exists(path: string) {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }
}
