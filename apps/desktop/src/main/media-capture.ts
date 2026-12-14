import { BrowserWindow, screen, session } from 'electron';
import { setTimeout as delay } from 'node:timers/promises';

import type { DesktopMediaCaptureResult } from '../shared/desktop-api';

const desktopUserAgent =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const mobileUserAgent =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const maxVideoBytes = 120 * 1024 * 1024;
const maxCoverBytes = 10 * 1024 * 1024;
const silentSniffMs = 11_000;
const interactiveSniffMs = 90_000;

type SniffedMedia = {
  url: string;
  contentType: string;
  contentLength: number;
  requestHeaders: Record<string, string>;
};

function detectPlatform(
  url: URL
): 'douyin' | 'tiktok' | 'youtube' | 'xiaohongshu' | 'wechat_channels' | 'kuaishou' | 'web' {
  const host = url.hostname.toLowerCase();
  if (host.includes('douyin.com') || host.includes('iesdouyin.com')) return 'douyin';
  if (host.includes('tiktok.com')) return 'tiktok';
  if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
  if (host.includes('xiaohongshu.com') || host.includes('xhslink.com') || host.includes('xhslink.cn')) return 'xiaohongshu';
  if (
    host.includes('channels.weixin.qq.com') ||
    host.includes('finder.video.qq.com') ||
    ((host === 'weixin.qq.com' || host === 'www.weixin.qq.com') && /^\/sph\/[^/]+/i.test(url.pathname))
  ) {
    return 'wechat_channels';
  }
  if (host.includes('kuaishou.com') || host.includes('gifshow.com') || host.includes('chenzhongtech.com')) {
    return 'kuaishou';
  }
  return 'web';
}

function extractDouyinVideoId(url: URL): string | null {
  const pathMatch = url.pathname.match(/\/(?:video|note|share\/video|share\/note)\/(\d{10,25})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const modalId = url.searchParams.get('modal_id');
  if (modalId && /^\d{10,25}$/.test(modalId)) return modalId;
  return null;
}

function toDesktopPlayerUrl(url: URL, platform: ReturnType<typeof detectPlatform>): { targetUrl: string; expectedVideoId: string | null } {
  if (platform === 'douyin') {
    const videoId = extractDouyinVideoId(url);
    if (videoId) {
      const isNote = /\/(?:share\/)?note\/\d{10,25}/.test(url.pathname);
      return {
        targetUrl: isNote ? `https://www.douyin.com/note/${videoId}` : `https://www.douyin.com/video/${videoId}`,
        expectedVideoId: videoId
      };
    }
  }
  return { targetUrl: url.toString(), expectedVideoId: null };
}

function isStaticOrPromoAssetUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return (
    lower.includes('preview_sprite') ||
    lower.includes('.ts?') ||
    lower.includes('ttwstatic') ||
    lower.includes('sf16-website') ||
    lower.includes('eden-sg') ||
    lower.includes('eden-cn') ||
    lower.includes('redpacket') ||
    lower.includes('red_packet') ||
    lower.includes('activity') ||
    lower.includes('logo') ||
    lower.includes('loading') ||
    lower.includes('splash') ||
    lower.includes('webapp-desktop')
  );
}

function isLikelyVideoResponse(rawUrl: string, contentType: string, contentLength: number): boolean {
  if (isStaticOrPromoAssetUrl(rawUrl)) return false;
  const lowerUrl = rawUrl.toLowerCase();
  const lowerCt = contentType.toLowerCase();

  // Exclude audio-only DASH/MSE tracks
  if (lowerUrl.includes('mime_type=audio') || lowerUrl.includes('media_type=audio') || lowerCt.startsWith('audio/')) {
    return false;
  }

  if (lowerCt.startsWith('video/') || lowerCt === 'image/gif') {
    return contentLength === 0 || contentLength >= 40_000;
  }
  const onVideoCdn =
    lowerUrl.includes('douyinvod.com') ||
    lowerUrl.includes('ixigua.com') ||
    lowerUrl.includes('toutiaovod.com') ||
    lowerUrl.includes('bytevcloudcdn.com') ||
    lowerUrl.includes('bytecdn') ||
    lowerUrl.includes('zjcdn.com/obj/tos-cn') ||
    lowerUrl.includes('aweme/v1/play') ||
    lowerUrl.includes('aweme/v1/playwm') ||
    (lowerUrl.includes('sns-video-') && lowerUrl.includes('xhscdn.com')) ||
    (lowerUrl.includes('tiktok.com/video/tos') || (lowerUrl.includes('tiktokcdn') && lowerUrl.includes('/video/'))) ||
    lowerUrl.includes('finder.video.qq.com') ||
    lowerUrl.includes('findermp.video.qq.com') ||
    lowerUrl.includes('vweixinf.tc.qq.com') ||
    lowerUrl.includes('wxapp.tc.qq.com') ||
    lowerUrl.includes('mpvideo.qpic.cn') ||
    lowerUrl.includes('kwaicdn.com') ||
    lowerUrl.includes('kwimgs.com') ||
    lowerUrl.includes('yximgs.com');

  if (onVideoCdn && (lowerCt.includes('octet-stream') || lowerUrl.includes('.mp4') || contentLength === 0 || contentLength >= 40_000)) {
    return true;
  }
  return false;
}

function normalizeWatermarkFreeUrl(rawUrl: string, platform: string): string {
  if (platform === 'douyin') {
    return rawUrl.replace(/\/playwm\//gi, '/play/');
  }
  return rawUrl;
}

function sanitizeFileStem(title: string, fallback: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 42);
  return cleaned || fallback;
}

function sanitizeDownloadHeaders(
  capturedHeaders: Record<string, string> | undefined,
  fallbackReferer: string
): Record<string, string> {
  const out: Record<string, string> = {
    'User-Agent': desktopUserAgent,
    Referer: fallbackReferer
  };
  if (!capturedHeaders) return out;
  for (const [k, v] of Object.entries(capturedHeaders)) {
    const lower = k.toLowerCase();
    if (lower === 'range' || lower === 'if-range' || lower === 'if-none-match' || lower === 'if-modified-since' || lower === 'host' || lower === 'content-length') {
      continue;
    }
    if (lower === 'user-agent' || lower === 'referer' || lower === 'origin' || lower === 'cookie' || lower === 'accept') {
      out[k] = v;
    }
  }
  return out;
}

async function fetchMediaBytes(
  captureSession: Electron.Session,
  targetUrl: string,
  headers: Record<string, string>,
  maxBytes: number
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await captureSession.fetch(targetUrl, {
      headers,
      redirect: 'follow',
      signal: controller.signal
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || 'video/mp4';
    const contentLength = Number.parseInt(response.headers.get('content-length') || '0', 10);
    if (contentLength > maxBytes) return null;
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > maxBytes) return null;
    return {
      bytes: new Uint8Array(arrayBuffer),
      contentType
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function buildDetailHookScript(expectedVideoId: string | null): string {
  const idJson = JSON.stringify(expectedVideoId);
  return `(() => {
    if (window.__msCaptureHooked) return;
    window.__msCaptureHooked = true;
    window.__msDetailMatch = null;
    const expectedId = ${idJson};

    function inspectAwemeJson(data) {
      try {
        const detail = data?.aweme_detail || (Array.isArray(data?.aweme_list) ? data.aweme_list.find((a) => !expectedId || String(a?.aweme_id) === expectedId) : null);
        if (!detail) return;
        if (expectedId && String(detail.aweme_id || '') !== expectedId) return;
        const urlList = detail?.video?.play_addr?.url_list || detail?.video?.download_addr?.url_list || [];
        let videoUrl = urlList.find((u) => typeof u === 'string' && u.startsWith('http')) || null;
        const coverList = detail?.video?.origin_cover?.url_list || detail?.video?.cover?.url_list || [];
        let coverUrl = coverList.find((u) => typeof u === 'string' && u.startsWith('http')) || null;
        if (!videoUrl && Array.isArray(detail?.images)) {
          for (const img of detail.images) {
            const iv = img?.video || img?.live_photo_video;
            const ilist = iv?.play_addr?.url_list || iv?.play_addr_h264?.url_list || iv?.download_addr?.url_list || [];
            const cand = ilist.find((u) => typeof u === 'string' && u.startsWith('http'));
            if (cand) {
              videoUrl = cand;
              coverUrl = coverUrl || (img?.url_list || []).find((u) => typeof u === 'string' && u.startsWith('http')) || null;
              break;
            }
          }
        }
        if (videoUrl) {
          window.__msDetailMatch = {
            title: String(detail.desc || '').trim(),
            videoUrl,
            coverUrl
          };
        }
      } catch {}
    }

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = async function(...args) {
        const res = await origFetch.apply(this, args);
        try {
          const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
          if (reqUrl.includes('/aweme/v1/web/aweme/detail')) {
            res.clone().json().then(inspectAwemeJson).catch(() => {});
          }
        } catch {}
        return res;
      };
    }

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      this.__msUrl = typeof url === 'string' ? url : '';
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function(...args) {
      if (this.__msUrl && this.__msUrl.includes('/aweme/v1/web/aweme/detail')) {
        this.addEventListener('load', () => {
          try {
            inspectAwemeJson(JSON.parse(this.responseText));
          } catch {}
        });
      }
      return origSend.apply(this, args);
    };
  })();`;
}

function computeTopRightBounds(parentWindow: BrowserWindow | null | undefined) {
  const width = 420;
  const height = 520;
  if (parentWindow && !parentWindow.isDestroyed()) {
    const bounds = parentWindow.getBounds();
    return {
      x: Math.max(bounds.x + bounds.width - width - 24, bounds.x + 16),
      y: bounds.y + 64,
      width,
      height
    };
  }
  const workArea = screen.getPrimaryDisplay().workArea;
  return {
    x: workArea.x + workArea.width - width - 24,
    y: workArea.y + 48,
    width,
    height
  };
}

export async function captureExternalMediaLocally(
  rawValue: unknown,
  parentWindow?: BrowserWindow | null
): Promise<DesktopMediaCaptureResult> {
  const rawUrl = typeof rawValue === 'string' ? rawValue.trim() : '';
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('请输入有效的 http/https 链接。');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('仅支持 http/https 媒体链接。');
  }

  const platform = detectPlatform(parsedUrl);
  const { targetUrl: targetPlayerUrl, expectedVideoId } = toDesktopPlayerUrl(parsedUrl, platform);
  const fallbackReferer =
    platform === 'douyin'
      ? 'https://www.douyin.com/'
      : platform === 'tiktok'
        ? 'https://www.tiktok.com/'
        : platform === 'xiaohongshu'
          ? 'https://www.xiaohongshu.com/'
          : platform === 'wechat_channels'
            ? 'https://channels.weixin.qq.com/'
            : platform === 'kuaishou'
              ? 'https://www.kuaishou.com/'
              : parsedUrl.origin + '/';

  const captureSession = session.fromPartition('persist:maxsocial-media-capture');
  captureSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  captureSession.setPermissionCheckHandler(() => false);

  const requestHeadersByUrl = new Map<string, Record<string, string>>();
  const sniffedVideos: SniffedMedia[] = [];

  const onBeforeSendHeaders = (
    details: Electron.OnBeforeSendHeadersListenerDetails,
    callback: (response: Electron.BeforeSendResponse) => void
  ) => {
    if (details.requestHeaders) {
      requestHeadersByUrl.set(details.url, { ...details.requestHeaders });
      if (requestHeadersByUrl.size > 500) {
        const firstKey = requestHeadersByUrl.keys().next().value;
        if (firstKey) requestHeadersByUrl.delete(firstKey);
      }
    }
    callback({ requestHeaders: details.requestHeaders });
  };

  const onResponseStarted = (details: Electron.OnResponseStartedListenerDetails) => {
    if (details.statusCode < 200 || details.statusCode >= 400) return;
    const headers = details.responseHeaders ?? {};
    const ctKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
    const clKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-length');
    const contentType = ctKey ? headers[ctKey]?.[0] ?? '' : '';
    const contentLength = clKey ? Number.parseInt(headers[clKey]?.[0] ?? '0', 10) || 0 : 0;

    if (isLikelyVideoResponse(details.url, contentType, contentLength)) {
      if (!sniffedVideos.some((entry) => entry.url === details.url)) {
        sniffedVideos.push({
          url: details.url,
          contentType: contentType || 'video/mp4',
          contentLength,
          requestHeaders: requestHeadersByUrl.get(details.url) ?? {}
        });
      }
    }
  };

  captureSession.webRequest.onBeforeSendHeaders(onBeforeSendHeaders);
  captureSession.webRequest.onResponseStarted(onResponseStarted);

  const floatingBounds = computeTopRightBounds(parentWindow);
  const win = new BrowserWindow({
    ...floatingBounds,
    minWidth: 360,
    minHeight: 420,
    show: false,
    resizable: true,
    maximizable: true,
    alwaysOnTop: true,
    parent: parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined,
    title: 'MaxSocial · 本地解析（可点左上角绿色按钮放大）',
    webPreferences: {
      session: captureSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  const contents = win.webContents;
  const activeUserAgent = platform === 'kuaishou' ? mobileUserAgent : desktopUserAgent;
  contents.setAudioMuted(true);
  contents.setUserAgent(activeUserAgent);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const domState: {
    title: string;
    detailVideoUrl: string | null;
    videoUrl: string | null;
    coverUrl: string | null;
    onTargetPage: boolean;
  } = {
    title: '',
    detailVideoUrl: null,
    videoUrl: null,
    coverUrl: null,
    onTargetPage: !expectedVideoId
  };

  let userClosedWindow = false;
  win.on('closed', () => {
    userClosedWindow = true;
  });

  // CDP Network interception: reliably captures Douyin /aweme/v1/web/aweme/detail JSON
  // BEFORE any page JS executes (immune to dom-ready race & blob: MSE players).
  let debuggerAttached = false;
  const pendingDetailRequestIds = new Set<string>();
  if (platform === 'douyin') {
    try {
      contents.debugger.attach('1.3');
      debuggerAttached = true;
      void contents.debugger.sendCommand('Network.enable').catch(() => undefined);
      contents.debugger.on('message', (_event, method, params) => {
        if (method === 'Network.responseReceived') {
          const url = String(params?.response?.url || '');
          const reqId = String(params?.requestId || '');
          if (reqId && (url.includes('/aweme/v1/web/aweme/detail') || url.includes('/web/api/v2/aweme/iteminfo'))) {
            pendingDetailRequestIds.add(reqId);
          }
        } else if (method === 'Network.loadingFinished') {
          const reqId = String(params?.requestId || '');
          if (!reqId || !pendingDetailRequestIds.has(reqId)) return;
          pendingDetailRequestIds.delete(reqId);
          void contents.debugger
            .sendCommand('Network.getResponseBody', { requestId: reqId })
            .then((res: { body?: string; base64Encoded?: boolean }) => {
              if (!res?.body) return;
              const rawText = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
              const data = JSON.parse(rawText) as {
                aweme_detail?: Record<string, unknown>;
                aweme_list?: Array<Record<string, unknown>>;
                item_list?: Array<Record<string, unknown>>;
              };
              const list = data.aweme_list ?? data.item_list ?? [];
              const detail = (data.aweme_detail ??
                list.find((a) => !expectedVideoId || String(a?.aweme_id ?? '') === expectedVideoId) ??
                list[0]) as
                | {
                    aweme_id?: string | number;
                    desc?: string;
                    video?: {
                      play_addr?: { url_list?: string[] };
                      download_addr?: { url_list?: string[] };
                      origin_cover?: { url_list?: string[] };
                      cover?: { url_list?: string[] };
                    };
                    images?: Array<{
                      url_list?: string[];
                      video?: { play_addr?: { url_list?: string[] }; play_addr_h264?: { url_list?: string[] }; download_addr?: { url_list?: string[] } };
                      live_photo_video?: { play_addr?: { url_list?: string[] }; download_addr?: { url_list?: string[] } };
                    }>;
                  }
                | undefined;
              if (!detail) return;
              if (expectedVideoId && detail.aweme_id && String(detail.aweme_id) !== expectedVideoId) return;
              const urlList = detail.video?.play_addr?.url_list ?? detail.video?.download_addr?.url_list ?? [];
              let videoUrl = urlList.find((u) => typeof u === 'string' && u.startsWith('http')) ?? null;
              const coverList = detail.video?.origin_cover?.url_list ?? detail.video?.cover?.url_list ?? [];
              let coverUrl = coverList.find((u) => typeof u === 'string' && u.startsWith('http')) ?? null;
              if (!videoUrl && Array.isArray(detail.images)) {
                for (const img of detail.images) {
                  const iv = img?.video ?? img?.live_photo_video;
                  const ilist = iv?.play_addr?.url_list ?? (iv as { play_addr_h264?: { url_list?: string[] } })?.play_addr_h264?.url_list ?? iv?.download_addr?.url_list ?? [];
                  const cand = ilist.find((u) => typeof u === 'string' && u.startsWith('http'));
                  if (cand) {
                    videoUrl = cand;
                    coverUrl = coverUrl ?? img?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ?? null;
                    break;
                  }
                }
              }
              if (videoUrl) {
                domState.detailVideoUrl = videoUrl;
                if (detail.desc) domState.title = String(detail.desc).trim();
                if (coverUrl) domState.coverUrl = coverUrl;
              }
            })
            .catch(() => undefined);
        }
      });
    } catch {
      debuggerAttached = false;
    }
  }

  contents.on('dom-ready', () => {
    if (!win.isDestroyed()) {
      void contents.executeJavaScript(buildDetailHookScript(expectedVideoId), true).catch(() => undefined);
    }
  });

  async function readDomMedia() {
    if (win.isDestroyed()) return;
    const currentUrl = contents.getURL() || '';
    domState.onTargetPage = !expectedVideoId || currentUrl.includes(expectedVideoId);

    await contents.executeJavaScript(buildDetailHookScript(expectedVideoId), true).catch(() => undefined);

    const domInfo = (await contents
      .executeJavaScript(
        `(() => {
          let detailMatch = window.__msDetailMatch || null;

          // Douyin RENDER_DATA SSR extraction (covers blob: MSE players after QR login)
          if (!detailMatch && location.hostname.includes('douyin.com')) {
            try {
              const renderEl = document.getElementById('RENDER_DATA');
              if (renderEl?.textContent) {
                const decoded = decodeURIComponent(renderEl.textContent);
                const parsed = JSON.parse(decoded);
                const stack = [parsed];
                while (stack.length && !detailMatch) {
                  const node = stack.pop();
                  if (!node || typeof node !== 'object') continue;
                  if (node.awemeId || node.aweme_id) {
                    const idStr = String(node.awemeId || node.aweme_id);
                    const expectedId = ${JSON.stringify(expectedVideoId)};
                    if (!expectedId || idStr === expectedId) {
                      let playList =
                        node?.video?.playApi ||
                        node?.video?.playAddr?.[0]?.src ||
                        node?.video?.play_addr?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ||
                        null;
                      let liveCover = null;
                      if (!playList && Array.isArray(node?.images)) {
                        for (const img of node.images) {
                          const iv = img?.video || img?.live_photo_video;
                          const cand =
                            iv?.playApi ||
                            iv?.playAddr?.[0]?.src ||
                            iv?.play_addr?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ||
                            iv?.download_addr?.url_list?.find((u) => typeof u === 'string' && u.startsWith('http')) ||
                            null;
                          if (cand) {
                            playList = cand;
                            liveCover = img?.url || img?.urlList?.[0] || img?.url_list?.[0] || null;
                            break;
                          }
                        }
                      }
                      const normalized = typeof playList === 'string' && playList.startsWith('//') ? 'https:' + playList : playList;
                      if (normalized && typeof normalized === 'string' && normalized.startsWith('http')) {
                        const coverCand =
                          node?.video?.originCover ||
                          node?.video?.cover ||
                          node?.video?.origin_cover?.url_list?.[0] ||
                          liveCover ||
                          null;
                        detailMatch = {
                          title: String(node.desc || '').trim(),
                          videoUrl: normalized,
                          coverUrl: typeof coverCand === 'string' && coverCand.startsWith('//') ? 'https:' + coverCand : (typeof coverCand === 'string' ? coverCand : null)
                        };
                        break;
                      }
                    }
                  }
                  for (const val of Object.values(node)) {
                    if (val && typeof val === 'object') stack.push(val);
                  }
                }
              }
            } catch {}
          }

          // TikTok exact video extraction from __UNIVERSAL_DATA_FOR_REHYDRATION__
          if (!detailMatch) {
            try {
              const uniEl = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
              if (uniEl?.textContent) {
                const uni = JSON.parse(uniEl.textContent);
                const itemStruct =
                  uni?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct ||
                  uni?.__DEFAULT_SCOPE__?.['webapp.reflow.video.detail']?.itemInfo?.itemStruct;
                if (itemStruct?.video) {
                  const v = itemStruct.video;
                  const bitUrl = Array.isArray(v.bitrateInfo)
                    ? v.bitrateInfo[0]?.PlayAddr?.UrlList?.find((u) => typeof u === 'string' && u.startsWith('http'))
                    : null;
                  const candidate = v.playAddr || v.downloadAddr || bitUrl || null;
                  if (candidate && typeof candidate === 'string' && candidate.startsWith('http')) {
                    detailMatch = {
                      title: String(itemStruct.desc || '').trim(),
                      videoUrl: candidate,
                      coverUrl: v.originCover || v.cover || null
                    };
                  }
                }
              }
            } catch {}
          }

          // Xiaohongshu video & Live Photo (实况动图) extraction from window.__INITIAL_STATE__
          if (!detailMatch && location.hostname.includes('xiaohongshu.com')) {
            try {
              const initState = window.__INITIAL_STATE__;
              const detailMap = initState?.note?.noteDetailMap;
              const entry = detailMap ? Object.values(detailMap).find((e) => e && e.note) : null;
              const note = entry?.note || initState?.note?.note;
              if (note) {
                const pickStream = (stream) => {
                  if (!stream) return null;
                  for (const codec of ['h264', 'h265', 'av1']) {
                    const tracks = stream[codec];
                    if (!Array.isArray(tracks)) continue;
                    for (const t of tracks) {
                      if (typeof t?.masterUrl === 'string' && t.masterUrl.startsWith('http')) return t.masterUrl;
                      const bk = Array.isArray(t?.backupUrls) ? t.backupUrls.find((u) => typeof u === 'string' && u.startsWith('http')) : null;
                      if (bk) return bk;
                    }
                  }
                  return null;
                };
                let videoUrl = pickStream(note?.video?.media?.stream);
                let coverUrl = null;
                if (Array.isArray(note.imageList)) {
                  for (const img of note.imageList) {
                    const imgCover = img?.urlDefault || img?.urlPre || img?.url || null;
                    if (!coverUrl && imgCover) coverUrl = imgCover;
                    if (!videoUrl) {
                      const liveUrl = pickStream(img?.stream);
                      if (liveUrl) {
                        videoUrl = liveUrl;
                        coverUrl = imgCover || coverUrl;
                      }
                    }
                  }
                }
                if (videoUrl) {
                  detailMatch = {
                    title: String(note.title || note.desc || '').trim(),
                    videoUrl,
                    coverUrl
                  };
                }
              }
            } catch {}
          }

          // Kuaishou direct mp4 extraction from mobile share HTML
          if (!detailMatch && (location.hostname.includes('kuaishou') || location.hostname.includes('chenzhongtech') || location.hostname.includes('gifshow'))) {
            try {
              const rawHtml = (document.documentElement?.innerHTML || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
              const ksMatch =
                rawHtml.match(/"mainMvUrls"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"(https?:\/\/[^"]+)"/i) ||
                rawHtml.match(/https?:\/\/[^"'\s<>\\]*(?:kwaicdn\.com|kwimgs\.com|yximgs\.com)[^"'\s<>\\]*\.mp4[^"'\s<>\\]*/i);
              const candidate = (ksMatch?.[1] || ksMatch?.[0] || '').replace(/&amp;/gi, '&');
              if (candidate && candidate.startsWith('http')) {
                detailMatch = {
                  title: (document.querySelector('meta[property="og:title"]')?.getAttribute('content') || document.title || '').trim(),
                  videoUrl: candidate,
                  coverUrl: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || null
                };
              }
            } catch {}
          }

          const title = (
            detailMatch?.title ||
            document.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
            document.querySelector('h1')?.textContent ||
            document.title ||
            ''
          ).trim();
          const cover =
            detailMatch?.coverUrl ||
            document.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
            document.querySelector('video')?.getAttribute('poster') ||
            null;

          // Pick the MAIN visible <video> player (never small logo/promo clips)
          const videos = Array.from(document.querySelectorAll('video'));
          let bestVideoSrc = null;
          let bestArea = 0;
          for (const v of videos) {
            try {
              if (v.paused && v.readyState >= 1) {
                v.muted = true;
                void v.play().catch(() => {});
              }
            } catch {}
            const candidate = v.currentSrc || v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || null;
            if (!candidate || candidate.startsWith('blob:')) continue;
            const rect = v.getBoundingClientRect();
            if (rect.width < 200 || rect.height < 200) continue;
            const area = Math.max(0, rect.width) * Math.max(0, rect.height);
            if (area >= bestArea) {
              bestArea = area;
              bestVideoSrc = candidate.startsWith('//') ? 'https:' + candidate : candidate;
            }
          }
          if (!bestVideoSrc && typeof performance?.getEntriesByType === 'function') {
            try {
              const entries = performance.getEntriesByType('resource');
              for (let i = entries.length - 1; i >= 0; i--) {
                const name = String(entries[i]?.name || '');
                const lower = name.toLowerCase();
                if (
                  (lower.includes('douyinvod.com') || lower.includes('ixigua.com') || lower.includes('toutiaovod.com') || lower.includes('aweme/v1/play')) &&
                  !lower.includes('mime_type=audio') &&
                  !lower.includes('media_type=audio')
                ) {
                  bestVideoSrc = name;
                  break;
                }
              }
            } catch {}
          }
          return {
            title,
            cover,
            detailVideoUrl: detailMatch?.videoUrl || null,
            videoSrc: bestVideoSrc
          };
        })()`,
        true
      )
      .catch(() => null)) as {
        title?: string;
        cover?: string | null;
        detailVideoUrl?: string | null;
        videoSrc?: string | null;
      } | null;

    if (domInfo?.title) domState.title = domInfo.title;
    if (domInfo?.cover) domState.coverUrl = domInfo.cover;
    if (domInfo?.detailVideoUrl) domState.detailVideoUrl = domInfo.detailVideoUrl;
    if (domInfo?.videoSrc && domState.onTargetPage && !isStaticOrPromoAssetUrl(domInfo.videoSrc)) {
      domState.videoUrl = domInfo.videoSrc;
    }
  }

  function hasExactMatch(): boolean {
    if (domState.detailVideoUrl) return true;
    if (domState.onTargetPage && domState.videoUrl) return true;
    if (domState.onTargetPage && sniffedVideos.length > 0) return true;
    return false;
  }

  async function hasDouyinAuthCookie(): Promise<boolean> {
    if (platform !== 'douyin') return false;
    try {
      const cookies = await captureSession.cookies.get({ domain: 'douyin.com' });
      return cookies.some(
        (c) => (c.name === 'sessionid' || c.name === 'sessionid_ss' || c.name === 'sid_tt') && Boolean(c.value)
      );
    } catch {
      return false;
    }
  }

  try {
    const hadDouyinAuthAtStart = await hasDouyinAuthCookie();
    let reloadedAfterDouyinLogin = false;

    void win.loadURL(targetPlayerUrl, { userAgent: activeUserAgent }).catch(() => undefined);

    // Phase 1: Silent background sniffing
    const silentDeadline = Date.now() + silentSniffMs;
    while (Date.now() < silentDeadline && !win.isDestroyed()) {
      await readDomMedia();
      if (hasExactMatch()) break;
      await delay(500);
    }

    // Phase 2: Show compact top-right floating window (user can enlarge via green button)
    if (!hasExactMatch() && !win.isDestroyed()) {
      win.setBounds(computeTopRightBounds(parentWindow));
      win.show();
      win.focus();
      const interactiveDeadline = Date.now() + interactiveSniffMs;
      while (Date.now() < interactiveDeadline && !win.isDestroyed() && !userClosedWindow) {
        if (platform === 'douyin' && !reloadedAfterDouyinLogin) {
          const loggedInNow = await hasDouyinAuthCookie();
          const currentUrl = contents.getURL() || '';
          const driftedOffTarget = Boolean(expectedVideoId && currentUrl.includes('douyin.com') && !currentUrl.includes(expectedVideoId));
          if ((!hadDouyinAuthAtStart && loggedInNow) || (loggedInNow && driftedOffTarget)) {
            reloadedAfterDouyinLogin = true;
            sniffedVideos.length = 0;
            domState.detailVideoUrl = null;
            domState.videoUrl = null;
            await delay(600);
            if (!win.isDestroyed()) {
              void win.loadURL(targetPlayerUrl, { userAgent: activeUserAgent }).catch(() => undefined);
              await delay(1500);
            }
          }
        }
        await readDomMedia();
        if (hasExactMatch()) break;
        await delay(700);
      }
      if (!win.isDestroyed()) {
        win.hide();
      }
    }

    // Strict priority: exact detail JSON -> main visible <video> element -> largest real video stream on target page
    const sortedSniffed = [...sniffedVideos].sort((a, b) => b.contentLength - a.contentLength);
    const candidateVideoUrl =
      domState.detailVideoUrl ||
      domState.videoUrl ||
      (domState.onTargetPage ? sortedSniffed[0]?.url ?? null : null);

    const matchedSniffed = candidateVideoUrl
      ? sniffedVideos.find((entry) => entry.url === candidateVideoUrl) ??
        sniffedVideos.find((entry) => {
          try {
            return new URL(entry.url).pathname === new URL(candidateVideoUrl).pathname;
          } catch {
            return false;
          }
        }) ??
        sortedSniffed[0]
      : null;

    const normalizedVideoUrl = candidateVideoUrl ? normalizeWatermarkFreeUrl(candidateVideoUrl, platform) : null;

    let videoResult: { bytes: Uint8Array; contentType: string } | null = null;
    if (normalizedVideoUrl) {
      const headers = sanitizeDownloadHeaders(
        requestHeadersByUrl.get(normalizedVideoUrl) ?? matchedSniffed?.requestHeaders,
        fallbackReferer
      );
      videoResult = await fetchMediaBytes(captureSession, normalizedVideoUrl, headers, maxVideoBytes);
      if (!videoResult && candidateVideoUrl && candidateVideoUrl !== normalizedVideoUrl) {
        videoResult = await fetchMediaBytes(captureSession, candidateVideoUrl, headers, maxVideoBytes);
      }
    }

    let coverResult: { bytes: Uint8Array; contentType: string } | null = null;
    if (domState.coverUrl && (domState.coverUrl.startsWith('http://') || domState.coverUrl.startsWith('https://'))) {
      coverResult = await fetchMediaBytes(
        captureSession,
        domState.coverUrl,
        { 'User-Agent': desktopUserAgent, Referer: fallbackReferer },
        maxCoverBytes
      );
    }

    const title = domState.title || `${platform} 视频`;
    return {
      ok: Boolean(videoResult || coverResult),
      platform,
      title,
      sourceUrl: win.isDestroyed() ? targetPlayerUrl : contents.getURL() || targetPlayerUrl,
      videoUrl: normalizedVideoUrl,
      coverUrl: domState.coverUrl,
      filename: `${sanitizeFileStem(title, platform)}.mp4`,
      videoBytes: videoResult?.bytes,
      videoContentType: videoResult?.contentType,
      coverBytes: coverResult?.bytes,
      coverContentType: coverResult?.contentType,
      error: videoResult
        ? undefined
        : userClosedWindow
          ? '已取消验证窗口，未捕获到目标视频流。'
          : '未能捕获到目标视频的可下载流，请确认视频公开可播或完成验证后重试。'
    };
  } finally {
    captureSession.webRequest.onBeforeSendHeaders(null);
    captureSession.webRequest.onResponseStarted(null);
    if (debuggerAttached && !win.isDestroyed()) {
      try {
        contents.debugger.detach();
      } catch {
        // ignore
      }
    }
    if (!win.isDestroyed()) win.destroy();
  }
}
