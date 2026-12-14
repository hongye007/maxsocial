import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, systemPreferences } from 'electron';
import { isAbsolute, join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import dockIconPath from '../../assets/dock-icon.png?asset';
import type { DesktopRuntimeSetupInput } from '../shared/desktop-api';
import { RuntimeManager } from './runtime-manager';
import { LocalServices, validateLocalProfile } from './local-services';
import { contentRoot } from './content-root';
import { PublishingBrowser } from './publishing-browser';
import { captureGitHubPage } from './github-capture';
import { captureExternalMediaLocally } from './media-capture';
import { startupScreenUrl } from './startup-screen';
import { DesktopAutoUpdater } from './auto-updater';

app.setName('MaxSocial');
// Cloudflare advertises HTTP/3 (QUIC), which repeatedly stalls and breaks over local TUN proxies or UDP-filtered networks.
app.commandLine.appendSwitch('disable-quic');
if (process.env.MAXSOCIAL_DESKTOP_USER_DATA) app.setPath('userData', resolve(process.env.MAXSOCIAL_DESKTOP_USER_DATA));

const defaultCloudWebUrl = process.env.MAXSOCIAL_CLOUD_WEB_URL || 'http://127.0.0.1:55577';
let webUrl =
  process.env.MAXSOCIAL_DESKTOP_WEB_URL ||
  process.env.MAXSOCIAL_DESKTOP_DEFAULT_WEB_URL ||
  (app.isPackaged ? defaultCloudWebUrl : 'http://127.0.0.1:55577');
let allowedOrigin = new URL(webUrl).origin;

function isLoopbackUrl(value: string): boolean {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

async function isHealthyMaxSocialWeb(candidate: string): Promise<boolean> {
  try {
    const response = await fetch(`${candidate.replace(/\/+$/u, '')}/login`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return false;
    const html = await response.text();
    return html.includes('MaxSocial');
  } catch {
    return false;
  }
}

async function resolveActiveWebUrl(preferred: string): Promise<string> {
  if (process.env.MAXSOCIAL_DESKTOP_WEB_URL || !isLoopbackUrl(preferred)) return preferred;
  const candidates = [preferred, 'http://localhost:3033', 'http://localhost:3000'];
  for (const candidate of candidates) {
    if (await isHealthyMaxSocialWeb(candidate)) return candidate;
  }
  return preferred;
}
const runtime = new RuntimeManager();
const localServices = new LocalServices();
const runFile = promisify(execFile);
let mainWindow: BrowserWindow | null = null;
const desktopUpdater = new DesktopAutoUpdater(() => mainWindow);

async function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    title: 'MaxSocial',
    backgroundColor: '#f4f6f5',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  mainWindow = window;
  window.once('ready-to-show', () => window.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAppUrl(url)) return { action: 'allow' };
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppUrl(url)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) void shell.openExternal(url);
    }
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.on('did-finish-load', () => void redirectAnonymousSessionToLogin());
  const loadingUrl = startupScreenUrl(false);
  const failureUrl = startupScreenUrl(true);
  let canRecover = false;
  let retryTimer: NodeJS.Timeout | null = null;

  async function start() {
    canRecover = false;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    try {
      await window.loadURL(loadingUrl);
      if (isLoopbackUrl(webUrl)) {
        await localServices.start(app.getPath('userData'), app.isPackaged ? join(process.resourcesPath, 'local-services/launch.mjs') : join(app.getAppPath(), 'scripts/local-services.mjs'), webUrl, app.getPath('documents'));
      }
      const resolvedWebUrl = await resolveActiveWebUrl(webUrl);
      webUrl = resolvedWebUrl;
      allowedOrigin = new URL(webUrl).origin;
      if (!window.isDestroyed()) {
        await window.loadURL(webUrl);
        // Start a configured local Runtime after the workspace is available.
        // Runtime setup is optional and must never block the app shell.
        void runtime.start().catch(() => null);
      }
    } catch {
      localServices.stop();
      if (window.isDestroyed()) return;
      await window.loadURL(failureUrl);
      canRecover = true;
      // The database or Docker service can finish starting after the first
      // attempt. Keep the recovery screen actionable without requiring users
      // to understand local services or press Retry themselves.
      retryTimer = setTimeout(() => { if (canRecover) void start(); }, 3000);
    }
  }

  window.webContents.ipc.on('startup:action', (event, action: unknown) => {
    const sender = event.senderFrame;
    if (!canRecover || !sender || sender !== window.webContents.mainFrame || sender.url !== failureUrl) return;
    if (action === 'retry') void start();
    if (action === 'quit') app.quit();
  });
  await start();
}

function isSafeExternalUrl(value: string) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

async function redirectAnonymousSessionToLogin() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (!isAllowedAppUrl(mainWindow.webContents.getURL())) return;
  const currentUrl = new URL(mainWindow.webContents.getURL());
  if (currentUrl.pathname === '/login' || currentUrl.pathname === '/register') return;

  const hasSession = await mainWindow.webContents.executeJavaScript(
    "Boolean(window.localStorage.getItem('maxsocial.authToken'))",
    true
  );
  if (!hasSession) {
    await mainWindow.loadURL(new URL('/login', webUrl).toString());
  }
}

function isAllowedAppUrl(value: string) {
  try {
    return new URL(value).origin === allowedOrigin;
  } catch {
    return false;
  }
}

function assertTrustedSender(event: Electron.IpcMainInvokeEvent) {
  if (!event.senderFrame || !isAllowedAppUrl(event.senderFrame.url)) {
    throw new Error('Blocked desktop request from an untrusted page.');
  }
}

function assertPublishingBrowserSender(event: Electron.IpcMainInvokeEvent) {
  assertTrustedSender(event);
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Blocked publishing browser request outside the MaxSocial window.');
  }
}

function registerIpc() {
  const browser = new PublishingBrowser(app.getPath('userData'), undefined, () => mainWindow);
  let capturingGitHub = false;
  ipcMain.handle('materials:capture-github', async (event, url: unknown) => {
    assertPublishingBrowserSender(event);
    if (capturingGitHub) throw new Error('A GitHub screenshot is already in progress.');
    capturingGitHub = true;
    try {
      return await captureGitHubPage(url);
    } finally {
      capturingGitHub = false;
    }
  });
  let capturingMedia = false;
  ipcMain.handle('materials:capture-media', async (event, url: unknown) => {
    assertPublishingBrowserSender(event);
    if (capturingMedia) throw new Error('已有本地媒体解析任务在进行中，请稍候。');
    capturingMedia = true;
    try {
      return await captureExternalMediaLocally(url, mainWindow);
    } finally {
      capturingMedia = false;
    }
  });
  ipcMain.handle('publishing-browser:status', (event, account: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.status(account);
  });
  ipcMain.handle('publishing-browser:open', (event, account: unknown, purpose: unknown, bounds?: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.open(account, purpose, bounds);
  });
  ipcMain.handle('publishing-browser:confirm', (event, account: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.confirm(account);
  });
  ipcMain.handle('publishing-browser:prepare-publish', (event, account: unknown, draft: unknown, bounds?: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.preparePublish(account, draft, bounds);
  });
  ipcMain.handle('publishing-browser:retry-publish', (event, account: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.retryPublish(account);
  });
  ipcMain.handle('publishing-browser:diagnose-publish', (event, account: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.diagnosePublish(account);
  });
  ipcMain.handle('publishing-browser:set-bounds', (event, account: unknown, bounds: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.setBounds(account, bounds);
  });
  ipcMain.handle('publishing-browser:close', (event, account: unknown) => {
    assertPublishingBrowserSender(event);
    return browser.close(account);
  });
  ipcMain.handle('local-settings:proxy', async event => {
    assertTrustedSender(event);
    const profile = JSON.parse(await readFile(join(app.getPath('userData'), 'local-services.json'), 'utf8').catch(() => '{}')) as { outboundProxy?: string };
    if (profile.outboundProxy !== undefined) return { value: profile.outboundProxy, source: profile.outboundProxy ? 'app' as const : 'none' as const };
    if (process.platform === 'darwin') {
      try {
        const { stdout } = await runFile('/usr/sbin/scutil', ['--proxy'], { timeout: 1000 });
        if (/^\s*HTTPSEnable\s*:\s*1\s*$/m.test(stdout)) {
          const host = stdout.match(/^\s*HTTPSProxy\s*:\s*(\S+)\s*$/m)?.[1];
          const port = stdout.match(/^\s*HTTPSPort\s*:\s*(\d+)\s*$/m)?.[1];
          if (host && port) return { value: `http://${host}:${port}`, source: 'system' as const };
        }
      } catch { /* A system proxy is optional. */ }
    }
    return { value: '', source: 'none' as const };
  });
  ipcMain.handle('local-settings:set-proxy', async (event, value: unknown) => {
    assertTrustedSender(event);
    if (typeof value !== 'string' || value.length > 500 || (value !== '' && !['http:', 'https:'].includes(new URL(value).protocol))) throw new Error('Invalid proxy URL.');
    return localServices.setOutboundProxy(value);
  });
  ipcMain.handle('local-settings:storage-path', async event => {
    assertTrustedSender(event);
    const raw = await readFile(join(app.getPath('userData'), 'local-services.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!raw) return null;
    return contentRoot(validateLocalProfile(JSON.parse(raw)), app.getPath('documents'));
  });
  ipcMain.handle('local-settings:choose-storage-path', async event => {
    assertTrustedSender(event);
    const result = mainWindow && !mainWindow.isDestroyed()
      ? await dialog.showOpenDialog(mainWindow, { title: '选择本地存储目录', properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ title: '选择本地存储目录', properties: ['openDirectory', 'createDirectory'] });
    return { value: result.canceled ? null : result.filePaths[0] ?? null };
  });
  ipcMain.handle('local-settings:set-storage-path', async (event, value: unknown) => {
    assertTrustedSender(event);
    if (typeof value !== 'string' || !isAbsolute(value)) throw new Error('Invalid local storage path.');
    return localServices.setStoragePath(resolve(value));
  });
  ipcMain.handle('runtime:setup', (event, input: DesktopRuntimeSetupInput) => {
    assertTrustedSender(event);
    return runtime.setup(input);
  });
  ipcMain.handle('runtime:start', (event) => {
    assertTrustedSender(event);
    return runtime.start();
  });
  ipcMain.handle('runtime:stop', (event) => {
    assertTrustedSender(event);
    return runtime.stop();
  });
  ipcMain.handle('runtime:restart', (event) => {
    assertTrustedSender(event);
    return runtime.restart();
  });
  ipcMain.handle('runtime:status', (event) => {
    assertTrustedSender(event);
    return runtime.status();
  });
  ipcMain.handle('runtime:logs', (event, lines?: number) => {
    assertTrustedSender(event);
    return runtime.logs(lines);
  });
  ipcMain.handle('updater:status', (event) => {
    assertTrustedSender(event);
    return desktopUpdater.getStatus();
  });
  ipcMain.handle('updater:check', (event, interactive?: boolean) => {
    assertTrustedSender(event);
    return desktopUpdater.checkForUpdates(Boolean(interactive));
  });
  ipcMain.handle('updater:install', (event) => {
    assertTrustedSender(event);
    desktopUpdater.quitAndInstall();
  });
}

function installMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'MaxSocial',
      submenu: [
        { role: 'about' },
        { label: '检查更新…', click: () => void desktopUpdater.checkForUpdates(true) },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'Runtime',
      submenu: [
        { label: '启动', click: () => void showRuntimeResult(runtime.start()) },
        { label: '停止', click: () => void showRuntimeResult(runtime.stop()) },
        { label: '重启', click: () => void showRuntimeResult(runtime.restart()) },
        { type: 'separator' },
        { label: '查看最近日志', click: () => void showRuntimeLogs() }
      ]
    },
    { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools', visible: !app.isPackaged }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function showRuntimeResult(resultPromise: ReturnType<RuntimeManager['start']>) {
  const result = await resultPromise;
  const options: Electron.MessageBoxOptions = {
    type: result.ok ? 'info' : 'error',
    title: 'MaxSocial Runtime',
    message: result.message
  };
  await (mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options));
}

async function showRuntimeLogs() {
  try {
    const logs = await runtime.logs(120);
    const options: Electron.MessageBoxOptions = {
      type: 'info',
      title: 'Runtime 日志',
      message: logs || '暂无 Runtime 日志。'
    };
    await (mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options));
  } catch (error) {
    await dialog.showErrorBox('Runtime 日志读取失败', error instanceof Error ? error.message : '未知错误');
  }
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
    const dockIcon = nativeImage.createFromPath(dockIconPath);
    if (!dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }
  if (!app.isPackaged) {
    await session.defaultSession.clearCache();
  }
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const originUrl = webContents.getURL();
    if (originUrl && !isAllowedAppUrl(originUrl)) {
      callback(false);
      return;
    }
    if (permission === 'media') {
      const mediaTypes = (details as { mediaTypes?: string[] } | undefined)?.mediaTypes ?? [];
      const wantsAudio = mediaTypes.length === 0 || mediaTypes.includes('audio');
      if (process.platform === 'darwin' && wantsAudio) {
        void systemPreferences.askForMediaAccess('microphone')
          .then((granted) => callback(Boolean(granted)))
          .catch(() => callback(false));
        return;
      }
      callback(true);
      return;
    }
    if (permission === 'clipboard-sanitized-write' || permission === 'fullscreen') {
      callback(true);
      return;
    }
    callback(false);
  });
  registerIpc();
  installMenu();
  desktopUpdater.start();
  void createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

let quitting = false;
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault(); quitting = true;
  desktopUpdater.stop();
  void Promise.allSettled([runtime.stop(), localServices.stop()]).finally(() => { app.quit(); });
});
