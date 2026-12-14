import { BrowserWindow, session } from 'electron';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { publicGitHubPage } from '../../../../packages/shared/src/github-page';

export async function captureGitHubPage(value: unknown) {
  const url = typeof value === 'string' && publicGitHubPage(value);
  if (!url) throw new Error('Enter a public GitHub repository, README, Releases or Commits URL.');
  const captureSession = session.fromPartition('github-material-capture', { cache: false });
  await captureSession.clearStorageData();
  captureSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  captureSession.setPermissionCheckHandler(() => false);
  const preventDownload: Parameters<typeof captureSession.on>[1] = (event) => event.preventDefault();
  captureSession.on('will-download', preventDownload);
  captureSession.webRequest.onBeforeRequest(({ url: requestUrl }, respond) => {
    const { protocol, hostname, port } = new URL(requestUrl);
    const allowed = hostname === 'github.com' || hostname === 'github.githubassets.com'
      || hostname.endsWith('.githubusercontent.com');
    respond({ cancel: protocol !== 'https:' || Boolean(port) || !allowed });
  });
  const window = new BrowserWindow({
    width: 1440, height: 1080, show: false,
    webPreferences: { session: captureSession, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event, target) => {
    if (!publicGitHubPage(target)) event.preventDefault();
  });
  const timeout = setTimeout(() => { if (!window.isDestroyed()) window.destroy(); }, 15_000);
  async function openVisiblePage(page: string) {
    const domReady = once(contents, 'dom-ready');
    const navigation = window.loadURL(page);
    await Promise.race([domReady, navigation]);
    // GitHub's server-rendered repository is available before optional media and telemetry finish.
    await Promise.race([navigation.catch(() => undefined), delay(900)]);
    if (!contents.isDestroyed() && contents.isLoading()) contents.stop();
  }
  try {
    await openVisiblePage(url);
    if (url.endsWith('/releases') && await contents.executeJavaScript(
      `[...document.querySelectorAll('h2, h3')].some(element =>
        /there aren.t any releases here/i.test(element.textContent ?? ''))`
    )) {
      await openVisiblePage(url.replace(/\/releases$/, '/commits'));
    }
    const finalPage = publicGitHubPage(contents.getURL());
    if (!finalPage) throw new Error('The GitHub page redirected outside the supported repository pages.');
    const repositoryPage = await contents.executeJavaScript(
      `(async () => {
        if (!document.querySelector('meta[name="octolytics-dimension-repository_id"]')) return false;
        if (!${url.endsWith('#readme')}) return true;
        const readme = document.querySelector('article.markdown-body.entry-content') ?? document.querySelector('#readme');
        if (!readme) return false;
        readme.scrollIntoView({ behavior: 'instant', block: 'start' });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const top = readme.getBoundingClientRect().top;
        return top > -readme.clientHeight && top < innerHeight / 2;
      })()`
    );
    if (!repositoryPage) throw new Error('The public repository page or README is unavailable.');
    const screenshot = await contents.capturePage();
    if (screenshot.isEmpty()) throw new Error('GitHub returned an empty screenshot.');
    const source = url.endsWith('#readme') && !finalPage.endsWith('#readme') ? finalPage + '#readme' : finalPage;
    const file = source.slice('https://github.com/'.length).replace(/[/#]/g, '-');
    return { url: source, filename: `github-${file.slice(0, 145)}.png`, png: screenshot.toPNG().toString('base64') };
  } finally {
    clearTimeout(timeout);
    if (!window.isDestroyed()) window.destroy();
    captureSession.removeListener('will-download', preventDownload);
    captureSession.webRequest.onBeforeRequest(null);
  }
}
