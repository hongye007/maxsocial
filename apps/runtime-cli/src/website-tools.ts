import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request } from 'node:https';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { load } from 'cheerio';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { publicWebsiteTarget, type WebsiteEvidenceAsset } from '@maxsocial/shared';
import { clipDuration, encodeRecording, recordingSegments, remapEvents, type SessionEvent } from './website-recording.js';

const blockedV4 = new BlockList(), blockedV6 = new BlockList(), fakeDns = new BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['192.0.0.0', 24], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blockedV4.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blockedV6.addSubnet(address, prefix, 'ipv6');
fakeDns.addSubnet('198.18.0.0', 15, 'ipv4');

export function browserExecutable() {
  const paths = [process.env.MAXSOCIAL_BROWSER_EXECUTABLE, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', chromium.executablePath()];
  return paths.find(path => path && existsSync(path));
}
export function websiteToolsAvailable() { return Boolean(browserExecutable()); }

async function outboundProxy() {
  const configured = process.env.MAXSOCIAL_OUTBOUND_PROXY ?? process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (configured !== undefined) return configured || undefined;
  if (process.platform !== 'darwin') return;
  try {
    const { stdout } = await promisify(execFile)('/usr/sbin/scutil', ['--proxy'], { timeout: 1000 });
    const host = stdout.match(/^\s*HTTPSProxy\s*:\s*(\S+)/m)?.[1], port = stdout.match(/^\s*HTTPSPort\s*:\s*(\d+)/m)?.[1];
    if (/^\s*HTTPSEnable\s*:\s*1\s*$/m.test(stdout) && host && port) return `http://${host}:${port}`;
  } catch { /* No configured proxy. */ }
}

export async function publicWebAddress(url: string, proxy?: string, resolver = lookup, fallback?: typeof lookup) {
  if (!publicWebsiteTarget(url)) throw Error('Only public HTTPS website addresses are supported.');
  const hostname = new URL(url).hostname;
  const addresses = await resolver(hostname, { all: true });
  if (!proxy && fallback && addresses.length && addresses.every(item => item.family === 4 ? fakeDns.check(item.address, 'ipv4') : item.address.startsWith('2001:2:'))) return publicWebAddress(url, undefined, fallback);
  if (!addresses.length || addresses.some(item => (item.family === 6 ? blockedV6.check(item.address, 'ipv6') : blockedV4.check(item.address, 'ipv4')) &&
    !(proxy && item.family === 4 && fakeDns.check(item.address, 'ipv4')))) throw Error('The webpage resolves to a private or reserved network.');
  return addresses[0];
}

const dnsCache = new Map<string, { address: string; expires: number }>();
// Cloudflare's public DNS JSON API: https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/
// Only used for a local TUN's synthetic DNS answers; real private addresses remain rejected.
const resolvePublicDns = (async (hostname: string) => {
  const cached = dnsCache.get(hostname);
  if (cached && cached.expires > Date.now()) return [{ address: cached.address, family: 4 }];
  const endpoint = 'https://cloudflare-dns.com/dns-query?' + new URLSearchParams({ name: hostname, type: 'A' });
  const response = await fetch(endpoint, { headers: { accept: 'application/dns-json' }, redirect: 'error', signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw Error('Public DNS lookup failed.');
  const text = await response.text(); if (text.length > 16000) throw Error('Public DNS response exceeds limit.');
  const data = JSON.parse(text) as { Status?: number; Answer?: Array<{ type: number; data: string }> };
  const addresses = data.Status === 0 ? (data.Answer ?? []).filter(item => item.type === 1 && isIP(item.data) === 4).map(item => ({ address: item.data, family: 4 })) : [];
  if (!addresses.length || addresses.some(item => blockedV4.check(item.address, 'ipv4'))) throw Error('Public DNS returned no valid public address.');
  if (dnsCache.size > 256) dnsCache.clear();
  dnsCache.set(hostname, { address: addresses[0].address, expires: Date.now() + 60000 });
  return addresses;
}) as unknown as typeof lookup;

export async function readWebsiteBytes(url: string, maximum: number, signal?: AbortSignal, redirects = 3) {
  const proxy = await outboundProxy();
  const address = await publicWebAddress(url, proxy, lookup, resolvePublicDns);
  const value = await new Promise<{ status: number; url: string; type: string; headers: Record<string, string>; bytes: Buffer }>((resolve, reject) => {
    const req = request(url, { signal, timeout: 15000, family: address.family, agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
      lookup: (_host, _options, callback) => callback(null, address.address, address.family),
      headers: { 'user-agent': 'Mozilla/5.0 MaxSocial Website Research/1.0', accept: '*/*', 'accept-encoding': 'identity' } }, response => {
      const chunks: Buffer[] = []; let size = 0;
      response.on('data', (chunk: Buffer) => { size += chunk.length; if (size > maximum) req.destroy(Error('Website resource exceeds the size limit.')); else chunks.push(chunk); });
      response.on('end', () => {
        try {
          const raw = Buffer.concat(chunks), encoding = response.headers['content-encoding'];
          const bytes = encoding === 'br' ? brotliDecompressSync(raw, { maxOutputLength: maximum }) : encoding === 'gzip' ? gunzipSync(raw, { maxOutputLength: maximum })
            : encoding === 'deflate' ? inflateSync(raw, { maxOutputLength: maximum }) : raw;
          resolve({ status: response.statusCode ?? 502, url, type: String(response.headers['content-type'] ?? ''),
            headers: Object.fromEntries(Object.entries(response.headers).filter(([, value]) => typeof value === 'string') as [string, string][]), bytes });
        } catch (error) { reject(error); }
      });
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Error('Website request timed out.')));
    req.on('error', reject); req.end();
  });
  if (redirects > 0 && value.status >= 300 && value.status < 400 && value.headers.location) {
    return readWebsiteBytes(new URL(value.headers.location, url).href, maximum, signal, redirects - 1);
  }
  return value;
}

export type WebsiteObservation = { url: string; title: string; text: string; links: Array<{ url: string; text: string }>;
  images: Array<{ url: string; description: string }>; controls?: Array<{ ref: string; role: string; text: string }>; method: 'web_read' | 'browser' };
const clean = (text: string) => text.replace(/\s+/gu, ' ').trim();

export class WebsiteTools {
  readonly assets: WebsiteEvidenceAsset[] = [];
  readonly observed = new Map<string, WebsiteObservation>();
  private browser?: Browser;
  private context?: BrowserContext;
  private page?: Page;
  private refs = new Map<string, { index: number; text: string }>();
  private loadedBytes = 0;
  private requests = 0;
  private sessionStart = 0;
  private recording?: { label: string; url: string; start: number; events: SessionEvent[] };
  private readonly recordings: Array<{ label: string; url: string; start: number; end: number; events: SessionEvent[] }> = [];
  private readonly viewport = { width: 1365, height: 900 };
  private elapsed() { return (Date.now() - this.sessionStart) / 1000; }
  constructor(readonly roots: readonly string[], readonly directory: string, readonly signal?: AbortSignal, private readonly reader = readWebsiteBytes) {}

  private allowed(url: string) {
    const target = publicWebsiteTarget(url);
    if (!target || !this.roots.some(root => new URL(root).origin === new URL(target).origin)) throw Error('This page is outside the supplied website.');
    return target;
  }
  private remember(observation: WebsiteObservation) { this.observed.set(observation.url, observation); return observation; }

  async read(url: string): Promise<WebsiteObservation> {
    this.signal?.throwIfAborted();
    const target = this.allowed(url), result = await this.reader(target, 1024 * 1024, this.signal);
    this.allowed(result.url);
    if (result.status < 200 || result.status >= 300) throw Error('Website returned HTTP ' + result.status);
    const $ = load(result.bytes.toString('utf8'));
    $('script,style,noscript,svg,template').remove();
    const absolute = (raw: string) => { try { return publicWebsiteTarget(new URL(raw, result.url).href); } catch { return; } };
    return this.remember({ url: result.url, title: clean($('title').text()).slice(0, 200) || new URL(result.url).hostname,
      text: clean($('body').text()).slice(0, 12000), method: 'web_read',
      links: $('a[href]').toArray().flatMap(element => { const link = absolute($(element).attr('href') ?? ''); return link ? [{ url: link, text: clean($(element).text()).slice(0, 100) }] : []; }).slice(0, 60),
      images: $('img[src]').toArray().flatMap(element => { const link = absolute($(element).attr('src') ?? ''); return link ? [{ url: link, description: clean($(element).attr('alt') ?? '').slice(0, 200) }] : []; }).slice(0, 30)
    });
  }

  private async startBrowser() {
    if (this.page) return this.page;
    const executablePath = browserExecutable();
    if (!executablePath) throw Error('A Chromium browser is not installed on this Runtime.');
    this.browser = await chromium.launch({ executablePath, headless: true });
    this.context = await this.browser.newContext({ viewport: this.viewport, serviceWorkers: 'block',
      recordVideo: { dir: join(this.directory, 'research/raw-video'), size: this.viewport } });
    // All browser network I/O passes through the same bounded, public-address reader.
    await this.context.route('**/*', async route => {
      const request = route.request();
      if (!['GET', 'HEAD'].includes(request.method()) || !request.url().startsWith('https:') || this.signal?.aborted || this.loadedBytes > 96 * 1024 * 1024 || ++this.requests > 300) { await route.abort(); return; }
      try {
        const response = await this.reader(request.url(), 16 * 1024 * 1024, this.signal, 0);
        this.loadedBytes += response.bytes.length;
        const headers = { ...response.headers };
        for (const key of ['content-length', 'content-encoding', 'transfer-encoding', 'set-cookie']) delete headers[key];
        await route.fulfill({ status: response.status, headers, body: response.bytes });
      } catch { await route.abort().catch(() => undefined); }
    });
    await this.context.routeWebSocket('**/*', socket => socket.close());
    this.page = await this.context.newPage();
    this.sessionStart = Date.now();
    this.page.setDefaultTimeout(10000);
    this.page.on('dialog', dialog => { void dialog.dismiss(); });
    this.signal?.addEventListener('abort', () => { void this.close(); }, { once: true });
    return this.page;
  }

  private async snapshot() {
    const page = this.page!;
    this.allowed(page.url());
    this.refs.clear();
    const data = await page.evaluate(() => {
      const all = [...document.querySelectorAll('a,button,[role="tab"],[aria-expanded],[role="option"],[role="menuitemradio"]')];
      return { url: location.href, title: document.title, text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 12000),
        links: [...document.querySelectorAll('a[href]')].map(a => ({ url: (a as HTMLAnchorElement).href, text: (a as HTMLElement).innerText.replace(/\s+/g, ' ').trim().slice(0, 100) })).slice(0, 60),
        images: [...document.images].filter(element => { const r = element.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; }).map(img => ({ url: img.currentSrc || img.src, description: img.alt.replace(/\s+/g, ' ').trim().slice(0, 200) })).slice(0, 30),
        controls: all.flatMap((element, index) => { const r = element.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth ? [{ index, role: element.getAttribute('role') || element.tagName.toLowerCase(), text: ((element as HTMLElement).innerText || element.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 100) }] : []; }).slice(0, 70)
      };
    });
    const controls = data.controls.map((control, index) => { const ref = 'e' + (index + 1); this.refs.set(ref, { index: control.index, text: control.text }); return { ref, role: control.role, text: control.text }; });
    return this.remember({ ...data, controls, method: 'browser' });
  }

  async open(url: string) {
    const page = await this.startBrowser();
    await page.goto(this.allowed(url), { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    return this.snapshot();
  }

  async click(ref: string) {
    if (!this.page || !this.refs.has(ref)) throw Error('Read the current browser view before using a reference.');
    const reference = this.refs.get(ref)!;
    const element = this.page.locator('a,button,[role="tab"],[aria-expanded],[role="option"],[role="menuitemradio"]').nth(reference.index);
    const metadata = await element.evaluate(element => ({ tag: element.tagName, text: (element as HTMLElement).innerText || element.getAttribute('aria-label') || '',
      type: element.getAttribute('type'), form: Boolean(element.closest('form')), href: element.getAttribute('href') }));
    if (clean(metadata.text).slice(0, 100) !== reference.text) throw Error('The browser view changed; inspect it again before clicking.');
    if (metadata.form || metadata.type === 'submit' || /登录|注册|退出|支付|购买|生成|删除|发布|提交|sign\s?(?:in|up|out)|purchase|pay|generate|delete|publish|submit/iu.test(metadata.text)) throw Error('This control requires a write or account action; research is read-only.');
    if (metadata.href) this.allowed(new URL(metadata.href, this.page.url()).href);
    if (this.recording) {
      const box = await element.boundingBox().catch(() => null);
      const clamp = (value: number) => Math.min(1, Math.max(0, value));
      const target = box ? (() => {
        const left = clamp(box.x / this.viewport.width), top = clamp(box.y / this.viewport.height);
        return { left, top, width: clamp((box.x + box.width) / this.viewport.width) - left, height: clamp((box.y + box.height) / this.viewport.height) - top };
      })() : undefined;
      this.recording.events.push({ at: this.elapsed(), action: 'click', label: reference.text,
        ...(target && target.width > 0 && target.height > 0 ? { target } : {}) });
    }
    await element.click();
    await this.page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => undefined);
    return this.snapshot();
  }
  async scroll(direction: 'up' | 'down') {
    if (!this.page) throw Error('Open a browser page first.');
    if (this.recording) this.recording.events.push({ at: this.elapsed(), action: 'scroll', label: direction });
    await this.page.mouse.wheel(0, direction === 'down' ? 650 : -650);
    await this.page.waitForTimeout(180);
    return this.snapshot();
  }
  async inspect() { if (!this.page) throw Error('Open a browser page first.'); return this.snapshot(); }
  async capture(label: string) {
    if (!this.page) throw Error('Open a browser page first.');
    const observation = await this.snapshot();
    const bytes = await this.page.screenshot({ type: 'jpeg', quality: 86, animations: 'disabled' });
    const sha256 = createHash('sha256').update(bytes).digest('hex'), path = `research/assets/${sha256.slice(0, 16)}.jpg`;
    await mkdir(join(this.directory, 'research/assets'), { recursive: true });
    await writeFile(join(this.directory, path), bytes);
    const asset: WebsiteEvidenceAsset = { path, url: observation.url, document: observation.url, title: label.slice(0, 80),
      description: (label + ' · ' + observation.text.slice(0, 280)).slice(0, 400), sha256, capturedAt: new Date().toISOString(), method: 'browser_capture' };
    if (!this.assets.some(saved => saved.sha256 === sha256)) this.assets.push(asset);
    return { ...observation, captured: asset };
  }
  async image(url: string, label: string) {
    const document = [...this.observed.values()].find(page => page.images.some(image => image.url === url));
    if (!document) throw Error('Only an image observed on an official page can be collected.');
    const response = await this.reader(url, 12 * 1024 * 1024, this.signal);
    const bytes = response.bytes;
    const extension = bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png' : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!extension || response.status !== 200) throw Error('The resource is not a supported image.');
    const sha256 = createHash('sha256').update(bytes).digest('hex'), path = `research/assets/${sha256.slice(0, 16)}.${extension}`;
    await mkdir(join(this.directory, 'research/assets'), { recursive: true }); await writeFile(join(this.directory, path), bytes);
    const asset: WebsiteEvidenceAsset = { path, url, document: document.url, title: label.slice(0, 80), description: label.slice(0, 400), sha256,
      capturedAt: new Date().toISOString(), method: 'linked_image' };
    if (!this.assets.some(saved => saved.sha256 === sha256)) this.assets.push(asset);
    return asset;
  }
  /** Starts marking a real interaction to keep as a demonstration clip. */
  async startRecording(label: string) {
    if (!this.page) throw Error('Open a browser page first.');
    if (this.recording) throw Error('A recording is already in progress; stop it first.');
    if (this.recordings.length >= 3) throw Error('At most three recordings are kept per research task.');
    this.allowed(this.page.url());
    this.recording = { label: label.slice(0, 80), url: this.page.url(), start: this.elapsed(), events: [] };
    return { recording: 'started', label: this.recording.label, hint: 'Perform one to four browser_click or browser_scroll actions, then call browser_record_stop.' };
  }
  async stopRecording() {
    if (!this.recording) throw Error('No recording is in progress.');
    const recording = { ...this.recording, end: this.elapsed() + .8 };
    this.recording = undefined;
    if (!recording.events.length) throw Error('The recording contains no browser action; it was discarded.');
    this.recordings.push(recording);
    return { recording: 'saved', label: recording.label, actions: recording.events.length };
  }

  async close() {
    const video = this.page?.video();
    const raw = this.recordings.length && video ? await video.path().catch(() => undefined) : undefined;
    await this.context?.close().catch(() => undefined); await this.browser?.close().catch(() => undefined); this.page = undefined;
    if (!raw || this.signal?.aborted) { await rm(join(this.directory, 'research/raw-video'), { recursive: true, force: true }); return; }
    for (const recording of this.recordings.splice(0)) {
      try {
        const segments = recordingSegments(recording.events, recording.start, recording.end);
        const duration = clipDuration(segments);
        if (duration < 1.5) continue;
        const temporary = join(this.directory, 'research', `recording-${recording.start.toFixed(3)}.mp4`);
        await encodeRecording(raw, segments, temporary, this.signal);
        const bytes = await readFile(temporary);
        const sha256 = createHash('sha256').update(bytes).digest('hex'), path = `research/assets/${sha256.slice(0, 16)}.mp4`;
        await mkdir(join(this.directory, 'research/assets'), { recursive: true });
        await writeFile(join(this.directory, path), bytes);
        const events = remapEvents(recording.events, segments).slice(0, 12);
        this.assets.push({ path, url: recording.url, document: recording.url, title: recording.label,
          description: (recording.label + ' · ' + events.map(event => event.action === 'click' ? '点击「' + event.label + '」' : '滚动').join('，')).slice(0, 400),
          sha256, capturedAt: new Date().toISOString(), method: 'browser_recording', duration, events });
      } catch { /* A failed encode keeps the screenshots; the gap is visible in the asset list. */ }
    }
    await rm(join(this.directory, 'research/raw-video'), { recursive: true, force: true });
  }
}
