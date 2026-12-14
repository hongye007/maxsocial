import { load } from 'cheerio';
import type { ExternalMediaPlatform } from '@maxsocial/shared';

export type ParsedLivePhotoItem = {
  videoUrl: string;
  coverUrl: string | null;
};

export type ParsedExternalMedia = {
  platform: ExternalMediaPlatform;
  externalId: string | null;
  sourceUrl: string;
  title: string;
  description: string;
  hashtags: string[];
  authorName: string | null;
  coverUrl: string | null;
  videoUrl: string | null;
  /** Live photos / 实况动图 clips extracted from note/carousel posts (Douyin & Xiaohongshu). */
  livePhotos?: ParsedLivePhotoItem[];
  durationSeconds: number | null;
  metrics: {
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
    collectCount?: number;
  };
  limitations: string[];
};

const platformHosts: Record<ExternalMediaPlatform, readonly string[]> = {
  douyin: ['v.douyin.com', 'douyin.com', 'www.douyin.com', 'm.douyin.com', 'iesdouyin.com', 'www.iesdouyin.com'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
  xiaohongshu: ['xiaohongshu.com', 'www.xiaohongshu.com', 'xhslink.com', 'xhslink.cn'],
  wechat_channels: ['channels.weixin.qq.com', 'finder.video.qq.com'],
  kuaishou: [
    'kuaishou.com',
    'www.kuaishou.com',
    'm.kuaishou.com',
    'v.kuaishou.com',
    'c.kuaishou.com',
    'gifshow.com',
    'www.gifshow.com',
    'm.gifshow.com',
    'v.m.chenzhongtech.com',
    'chenzhongtech.com'
  ]
};

export function extractUrlFromShareText(rawInput: string): string | null {
  const match = rawInput.match(/https?:\/\/[^\s<>"'`\u3002\uff0c\uff1b\uff01\uff1f\u3001\u3010\u3011（）()]+/i);
  if (!match) return null;
  return match[0].replace(/[.,;!?)\]]+$/, '');
}

export function detectPlatformFromUrl(rawUrl: string): { platform: ExternalMediaPlatform; url: URL } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (isBlockedHost(host)) return null;

  if ((host === 'weixin.qq.com' || host === 'www.weixin.qq.com') && /^\/sph\/[^/]+/i.test(parsed.pathname)) {
    return { platform: 'wechat_channels', url: parsed };
  }

  for (const [platform, allowed] of Object.entries(platformHosts) as Array<[ExternalMediaPlatform, readonly string[]]>) {
    if (allowed.some((candidate) => host === candidate || host.endsWith(`.${candidate}`))) {
      return { platform, url: parsed };
    }
  }
  return null;
}

export function isAllowedMediaDownloadUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return !isBlockedHost(parsed.hostname.toLowerCase());
}

export function extractHashtags(text: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  const regex = /#([\p{L}\p{N}_-]{1,40})/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const tag = match[1]?.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
}

export function extractDouyinVideoId(url: URL): string | null {
  const pathMatch = url.pathname.match(/\/(?:video|note|share\/video|share\/note)\/(\d{10,25})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const modalId = url.searchParams.get('modal_id');
  if (modalId && /^\d{10,25}$/.test(modalId)) return modalId;
  return null;
}

export function isDouyinNoteUrl(url: URL): boolean {
  return /\/(?:share\/)?note\/\d{10,25}/.test(url.pathname);
}

export function extractYouTubeVideoId(url: URL): string | null {
  if (url.hostname.toLowerCase() === 'youtu.be') {
    const id = url.pathname.replace(/^\/+/, '').split('/')[0];
    return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  const v = url.searchParams.get('v');
  if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;
  const shortsMatch = url.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{6,20})/);
  return shortsMatch?.[1] ?? null;
}

export function extractWechatChannelsId(url: URL): string | null {
  const sphMatch = url.pathname.match(/^\/sph\/([a-zA-Z0-9_-]{4,64})/i);
  if (sphMatch?.[1]) return sphMatch[1];
  const exportId = url.searchParams.get('exportId') || url.searchParams.get('objectId') || url.searchParams.get('feedId');
  if (exportId && /^[a-zA-Z0-9_-]{4,120}$/.test(exportId)) return exportId;
  return null;
}

export function extractKuaishouPhotoId(url: URL): string | null {
  const pathMatch = url.pathname.match(/\/(?:short-video|fw\/photo|photo\/[^/]+)\/([a-zA-Z0-9_-]{6,40})/i);
  if (pathMatch?.[1]) return pathMatch[1];
  const photoId = url.searchParams.get('photoId') || url.searchParams.get('fid');
  if (photoId && /^[a-zA-Z0-9_-]{6,40}$/.test(photoId)) return photoId;
  return null;
}

export function parseKuaishouShareHtml(html: string, canonicalUrl: string, externalId: string | null): ParsedExternalMedia | null {
  const og = parseOpenGraphHtml(html, 'kuaishou', canonicalUrl, externalId);
  const unescaped = html.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  const directVideoMatch =
    unescaped.match(/"(?:srcNoMark|photoUrl|playUrl)"\s*:\s*"(https?:\/\/[^"]+)"/i) ||
    unescaped.match(/"mainMvUrls"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"(https?:\/\/[^"]+)"/i) ||
    unescaped.match(/https?:\/\/[^"'\s<>\\]*(?:kwaicdn\.com|kwimgs\.com|yximgs\.com)[^"'\s<>\\]*\.mp4[^"'\s<>\\]*/i) ||
    unescaped.match(/<video[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  const rawVideoUrl = (directVideoMatch?.[1] ?? directVideoMatch?.[0])?.replace(/&amp;/gi, '&') ?? null;
  const videoUrl = nullableHttpUrl(rawVideoUrl) ?? og?.videoUrl ?? null;

  if (og) {
    return {
      ...og,
      videoUrl,
      limitations: videoUrl ? [] : og.limitations
    };
  }
  if (!videoUrl) return null;
  return {
    platform: 'kuaishou',
    externalId,
    sourceUrl: canonicalUrl,
    title: externalId ? `快手视频 ${externalId}` : '快手短视频',
    description: externalId ? `快手视频 ${externalId}` : '快手短视频',
    hashtags: [],
    authorName: null,
    coverUrl: null,
    videoUrl,
    durationSeconds: null,
    metrics: {},
    limitations: []
  };
}

export function parseDouyinShareHtml(html: string, canonicalUrl: string, externalId: string | null): ParsedExternalMedia | null {
  const routerMatch = html.match(/window\._ROUTER_DATA\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/);
  if (routerMatch?.[1]) {
    try {
      const routerData = JSON.parse(routerMatch[1]) as Record<string, unknown>;
      const item = findDouyinItemInfo(routerData);
      if (item) {
        const desc = stringValue(item.desc);
        const author = asRecord(item.author);
        const video = asRecord(item.video);
        const stats = asRecord(item.statistics);
        const coverList = asRecord(video?.cover)?.url_list ?? asRecord(video?.origin_cover)?.url_list;
        const playList = asRecord(video?.play_addr)?.url_list ?? asRecord(video?.download_addr)?.url_list;
        const livePhotos = extractDouyinLivePhotos(item.images);
        const firstImageCover = extractFirstDouyinImageCover(item.images);
        const rawCover = firstHttpUrl(coverList) ?? livePhotos[0]?.coverUrl ?? firstImageCover;
        const rawVideo = firstHttpUrl(playList);
        const directVideoUrl = rawVideo ? rawVideo.replace('/playwm/', '/play/') : null;
        const videoUrl = directVideoUrl ?? livePhotos[0]?.videoUrl ?? null;

        const extraTags = Array.isArray(item.text_extra)
          ? item.text_extra
              .map((entry) => stringValue(asRecord(entry)?.hashtag_name))
              .filter(Boolean)
          : [];
        const hashtags = dedupeStrings([...extraTags, ...extractHashtags(desc)]).slice(0, 20);
        const title = firstLine(desc, 120) || (author ? `${stringValue(author.nickname)} 的抖音视频` : '抖音短视频');
        const durationMs = nonNegativeNumber(video?.duration);

        return {
          platform: 'douyin',
          externalId: stringValue(item.aweme_id) || externalId,
          sourceUrl: canonicalUrl,
          title,
          description: desc || title,
          hashtags,
          authorName: nullableString(author?.nickname),
          coverUrl: rawCover,
          videoUrl,
          ...(livePhotos.length > 0 ? { livePhotos } : {}),
          durationSeconds: durationMs > 0 ? Math.round(durationMs / 1000) : null,
          metrics: {
            likeCount: nonNegativeInteger(stats?.digg_count) || undefined,
            commentCount: nonNegativeInteger(stats?.comment_count) || undefined,
            shareCount: nonNegativeInteger(stats?.share_count) || undefined,
            collectCount: nonNegativeInteger(stats?.collect_count) || undefined
          },
          limitations: videoUrl ? [] : ['未从公开分享页获取到直链视频流，可先查看文案和封面。']
        };
      }
    } catch {
      // Fallback to OpenGraph parsing below.
    }
  }

  return parseOpenGraphHtml(html, 'douyin', canonicalUrl, externalId);
}

export function parseYouTubeMetadata(
  oembed: unknown,
  watchHtml: string | null,
  canonicalUrl: string,
  videoId: string | null
): ParsedExternalMedia {
  const oembedRecord = asRecord(oembed);
  let title = stringValue(oembedRecord?.title);
  let authorName = nullableString(oembedRecord?.author_name);
  let coverUrl = nullableHttpUrl(oembedRecord?.thumbnail_url);
  let description = '';
  let durationSeconds: number | null = null;
  let viewCount: number | undefined;
  let keywords: string[] = [];

  if (watchHtml) {
    const $ = load(watchHtml);
    title ||= $('meta[property="og:title"]').attr('content')?.trim() || '';
    coverUrl ||= nullableHttpUrl($('meta[property="og:image"]').attr('content'));
    description = $('meta[property="og:description"]').attr('content')?.trim() || '';

    const playerMatch = watchHtml.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});/);
    if (playerMatch?.[1]) {
      try {
        const player = JSON.parse(playerMatch[1]) as Record<string, unknown>;
        const details = asRecord(player.videoDetails);
        if (details) {
          title = stringValue(details.title) || title;
          description = stringValue(details.shortDescription) || description;
          authorName = nullableString(details.author) ?? authorName;
          const lengthSec = parseIntSafe(details.lengthSeconds);
          if (lengthSec > 0) durationSeconds = lengthSec;
          const views = parseIntSafe(details.viewCount);
          if (views > 0) viewCount = views;
          if (Array.isArray(details.keywords)) {
            keywords = details.keywords
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              .map((item) => item.trim().slice(0, 60))
              .slice(0, 12);
          }
        }
      } catch {
        // Keep oEmbed + OG fields.
      }
    }
  }

  const hashtags = dedupeStrings([...extractHashtags(`${title}\n${description}`), ...keywords]).slice(0, 20);
  return {
    platform: 'youtube',
    externalId: videoId,
    sourceUrl: canonicalUrl,
    title: title || 'YouTube 视频',
    description: description || title || 'YouTube 视频',
    hashtags,
    authorName,
    coverUrl,
    videoUrl: null,
    durationSeconds,
    metrics: { viewCount },
    limitations: ['YouTube 视频流受版权与签名保护，当前支持提取标题、完整简介、话题词与高清封面下载；原视频可前往原链接或桌面端素材工具处理。']
  };
}

export function parseOpenGraphHtml(
  html: string,
  platform: ExternalMediaPlatform,
  canonicalUrl: string,
  externalId: string | null
): ParsedExternalMedia | null {
  const $ = load(html);
  const title =
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('meta[name="twitter:title"]').attr('content')?.trim() ||
    $('title').text().trim();
  const description =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    '';
  const coverUrl =
    nullableHttpUrl($('meta[property="og:image"]').attr('content')) ||
    nullableHttpUrl($('meta[name="twitter:image"]').attr('content'));
  const videoUrl =
    nullableHttpUrl($('meta[property="og:video:secure_url"]').attr('content')) ||
    nullableHttpUrl($('meta[property="og:video"]').attr('content'));
  const authorName =
    nullableString($('meta[name="author"]').attr('content')) ||
    nullableString($('meta[property="og:site_name"]').attr('content'));

  if (!title && !description && !coverUrl) return null;

  const combined = `${title}\n${description}`;
  const hashtags = extractHashtags(combined);
  return {
    platform,
    externalId,
    sourceUrl: canonicalUrl,
    title: (title || firstLine(description, 120) || `${platform} 内容`).slice(0, 300),
    description: (description || title).slice(0, 5000),
    hashtags,
    authorName,
    coverUrl,
    videoUrl,
    durationSeconds: null,
    metrics: {},
    limitations: videoUrl
      ? []
      : ['公开页面未直接暴露无水印视频地址（可能受平台风控或登录限制），已提取可用文案、话题与封面。']
  };
}

export function parseXiaohongshuHtml(
  html: string,
  canonicalUrl: string,
  noteId: string | null
): ParsedExternalMedia | null {
  const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/);
  if (stateMatch?.[1]) {
    try {
      const normalizedJson = stateMatch[1].replace(/:\s*undefined\b/g, ':null');
      const state = JSON.parse(normalizedJson) as Record<string, unknown>;
      const noteRoot = asRecord(state.note);
      const detailMap = asRecord(noteRoot?.noteDetailMap);
      const detailEntry =
        (noteId && detailMap ? asRecord(detailMap[noteId]) : null) ??
        (detailMap ? Object.values(detailMap).map(asRecord).find((entry) => Boolean(asRecord(entry?.note))) ?? null : null);
      const note = asRecord(detailEntry?.note) ?? asRecord(noteRoot?.note);
      if (note) {
        const titleText = stringValue(note.title);
        const descText = stringValue(note.desc);
        const user = asRecord(note.user);
        const interact = asRecord(note.interactInfo);

        const videoObj = asRecord(note.video);
        const mediaObj = asRecord(videoObj?.media);
        const directVideoUrl = extractXhsStreamUrl(asRecord(mediaObj?.stream));

        const livePhotos: ParsedLivePhotoItem[] = [];
        let firstImageCover: string | null = null;
        if (Array.isArray(note.imageList)) {
          for (const rawImg of note.imageList) {
            const img = asRecord(rawImg);
            if (!img) continue;
            const imgCover =
              nullableHttpUrl(img.urlDefault) ??
              nullableHttpUrl(img.urlPre) ??
              nullableHttpUrl(img.url) ??
              null;
            if (!firstImageCover && imgCover) firstImageCover = imgCover;
            const liveUrl = extractXhsStreamUrl(asRecord(img.stream));
            if (liveUrl) {
              livePhotos.push({ videoUrl: liveUrl, coverUrl: imgCover });
            }
          }
        }

        const videoUrl = directVideoUrl ?? livePhotos[0]?.videoUrl ?? null;
        const coverUrl = livePhotos[0]?.coverUrl ?? firstImageCover;
        const tagNames = Array.isArray(note.tagList)
          ? note.tagList.map((entry) => stringValue(asRecord(entry)?.name)).filter(Boolean)
          : [];
        const hashtags = dedupeStrings([...tagNames, ...extractHashtags(`${titleText}\n${descText}`)]).slice(0, 20);
        const title = firstLine(titleText || descText, 120) || (noteId ? `小红书笔记 ${noteId}` : '小红书笔记');
        const durationSec = nonNegativeNumber(asRecord(videoObj?.capa)?.duration ?? videoObj?.duration);

        return {
          platform: 'xiaohongshu',
          externalId: stringValue(note.noteId) || noteId,
          sourceUrl: canonicalUrl,
          title,
          description: descText || title,
          hashtags,
          authorName: nullableString(user?.nickname),
          coverUrl,
          videoUrl,
          ...(livePhotos.length > 0 ? { livePhotos } : {}),
          durationSeconds: durationSec > 0 ? Math.round(durationSec) : null,
          metrics: {
            likeCount: parseIntSafe(interact?.likedCount) || undefined,
            commentCount: parseIntSafe(interact?.commentCount) || undefined,
            shareCount: parseIntSafe(interact?.shareCount) || undefined,
            collectCount: parseIntSafe(interact?.collectedCount) || undefined
          },
          limitations: videoUrl ? [] : ['未从公开页获取到直链视频或实况动图流，可先查看文案和封面。']
        };
      }
    } catch {
      // Fallback to OpenGraph parsing below.
    }
  }

  return parseOpenGraphHtml(html, 'xiaohongshu', canonicalUrl, noteId);
}

function extractDouyinLivePhotos(images: unknown): ParsedLivePhotoItem[] {
  if (!Array.isArray(images)) return [];
  const results: ParsedLivePhotoItem[] = [];
  const seen = new Set<string>();
  for (const rawEntry of images) {
    const entry = asRecord(rawEntry);
    if (!entry) continue;
    const imgVideo = asRecord(entry.video) ?? asRecord(entry.live_photo_video);
    const playList =
      asRecord(imgVideo?.play_addr)?.url_list ??
      asRecord(imgVideo?.play_addr_h264)?.url_list ??
      asRecord(imgVideo?.download_addr)?.url_list;
    const rawVideo = firstHttpUrl(playList);
    if (!rawVideo) continue;
    const videoUrl = rawVideo.replace('/playwm/', '/play/');
    if (seen.has(videoUrl)) continue;
    seen.add(videoUrl);
    const coverUrl =
      firstHttpUrl(entry.url_list) ??
      firstHttpUrl(entry.download_url_list) ??
      firstHttpUrl(asRecord(imgVideo?.cover)?.url_list) ??
      null;
    results.push({ videoUrl, coverUrl });
  }
  return results;
}

function extractFirstDouyinImageCover(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (const rawEntry of images) {
    const entry = asRecord(rawEntry);
    if (!entry) continue;
    const cover = firstHttpUrl(entry.url_list) ?? firstHttpUrl(entry.download_url_list);
    if (cover) return cover;
  }
  return null;
}

function extractXhsStreamUrl(stream: Record<string, unknown> | null): string | null {
  if (!stream) return null;
  for (const codec of ['h264', 'h265', 'av1'] as const) {
    const tracks = stream[codec];
    if (!Array.isArray(tracks)) continue;
    for (const rawTrack of tracks) {
      const track = asRecord(rawTrack);
      if (!track) continue;
      const master = nullableHttpUrl(track.masterUrl);
      if (master) return master;
      const backup = firstHttpUrl(track.backupUrls);
      if (backup) return backup;
    }
  }
  return null;
}

function findDouyinItemInfo(routerData: Record<string, unknown>): Record<string, unknown> | null {
  const loaderData = asRecord(routerData.loaderData);
  if (!loaderData) return null;
  for (const value of Object.values(loaderData)) {
    const entry = asRecord(value);
    const videoInfoRes = asRecord(entry?.videoInfoRes);
    const itemList = videoInfoRes?.item_list;
    if (Array.isArray(itemList) && itemList.length > 0) {
      const first = asRecord(itemList[0]);
      if (first) return first;
    }
  }
  return null;
}

function isBlockedHost(host: string): boolean {
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true;
  return false;
}

function firstHttpUrl(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const item of value) {
    if (typeof item === 'string' && /^https?:\/\//i.test(item.trim())) {
      return item.trim();
    }
  }
  return null;
}

function firstLine(text: string, maxLen: number): string {
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? '';
  return line.slice(0, maxLen);
}

function dedupeStrings(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const cleaned = raw.trim().replace(/^#/, '');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableString(value: unknown): string | null {
  const s = stringValue(value);
  return s || null;
}

function nullableHttpUrl(value: unknown): string | null {
  const s = stringValue(value);
  return /^https?:\/\//i.test(s) ? s : null;
}

function nonNegativeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function nonNegativeInteger(value: unknown): number {
  return Math.trunc(nonNegativeNumber(value));
}

function parseIntSafe(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}
