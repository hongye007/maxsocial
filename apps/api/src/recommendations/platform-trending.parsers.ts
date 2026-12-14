import type { PlatformTrendingPlatform } from '@maxsocial/shared';

export type PlatformTrendBadge = {
  label: string;
  tone: 'danger' | 'warning' | 'info' | 'neutral';
};

export type PlatformTrendItem = {
  rank: number;
  externalId: string;
  platform: PlatformTrendingPlatform;
  kind: 'topic' | 'video' | 'post';
  title: string;
  summary: string;
  url: string;
  authorName: string | null;
  coverUrl: string | null;
  heatValue: number | null;
  heatLabel: string | null;
  badge: PlatformTrendBadge | null;
  hashtags: string[];
  publishTime: string | null;
  metrics: {
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
  };
};

export type PlatformTrendingPayload = {
  updatedAt: string | null;
  items: PlatformTrendItem[];
  total: number;
};

type UnknownRecord = Record<string, unknown>;

export function parseDouyinBillboardPayload(payload: unknown): PlatformTrendingPayload {
  const record = asRecord(payload);
  const rawList = Array.isArray(record?.word_list)
    ? record.word_list
    : Array.isArray(asRecord(record?.data)?.word_list)
      ? (asRecord(record?.data)?.word_list as unknown[])
      : null;
  if (!rawList) {
    throw new Error('Douyin hotsearch billboard payload is invalid.');
  }

  const items: PlatformTrendItem[] = [];
  for (const entry of rawList) {
    const item = asRecord(entry);
    const word = stringValue(item?.word);
    if (!word) continue;

    const hotValue = nonNegativeInteger(item?.hot_value);
    const labelCode = nonNegativeInteger(item?.label);
    const rank = items.length + 1;
    const sentenceId = stringValue(item?.sentence_id) || `douyin-word-${rank}`;
    const coverList = asRecord(item?.word_cover)?.url_list;
    const coverUrl = Array.isArray(coverList) && typeof coverList[0] === 'string' && /^https?:\/\//.test(coverList[0])
      ? coverList[0]
      : null;

    items.push({
      rank,
      externalId: sentenceId,
      platform: 'douyin',
      kind: 'topic',
      title: word,
      summary: `抖音实时热点词 · 热度 ${hotValue.toLocaleString('zh-CN')}`,
      url: `https://www.douyin.com/search/${encodeURIComponent(word)}`,
      authorName: null,
      coverUrl,
      heatValue: hotValue,
      heatLabel: '热度',
      badge: douyinLabelBadge(labelCode),
      hashtags: [word.slice(0, 60)],
      publishTime: nullableString(item?.event_time) ?? nullableString(record?.active_time),
      metrics: {
        viewCount: nonNegativeInteger(item?.view_count) || undefined
      }
    });
  }

  return {
    updatedAt: nullableString(record?.active_time),
    items,
    total: items.length
  };
}

export function parseYouTubeDataApiPayload(payload: unknown): PlatformTrendingPayload {
  const record = asRecord(payload);
  if (!record || !Array.isArray(record.items)) {
    throw new Error('YouTube Data API trending payload is invalid.');
  }

  const items: PlatformTrendItem[] = [];
  for (const entry of record.items) {
    const item = asRecord(entry);
    const id = stringValue(item?.id);
    const snippet = asRecord(item?.snippet);
    const stats = asRecord(item?.statistics);
    const title = stringValue(snippet?.title);
    if (!id || !title) continue;

    const thumbnails = asRecord(snippet?.thumbnails);
    const coverUrl =
      stringValue(asRecord(thumbnails?.high)?.url) ||
      stringValue(asRecord(thumbnails?.medium)?.url) ||
      stringValue(asRecord(thumbnails?.default)?.url) ||
      null;
    const rawTags = Array.isArray(snippet?.tags) ? snippet.tags : [];
    const hashtags = rawTags
      .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
      .map((tag) => tag.trim().slice(0, 60))
      .slice(0, 8);
    const viewCount = parseNumericString(stats?.viewCount);
    const likeCount = parseNumericString(stats?.likeCount);
    const commentCount = parseNumericString(stats?.commentCount);

    items.push({
      rank: items.length + 1,
      externalId: id,
      platform: 'youtube',
      kind: 'video',
      title,
      summary: stringValue(snippet?.description).slice(0, 400) || title,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
      authorName: nullableString(snippet?.channelTitle),
      coverUrl,
      heatValue: viewCount,
      heatLabel: '播放',
      badge: viewCount >= 1_000_000 ? { label: '百万热播', tone: 'danger' } : { label: '热门', tone: 'warning' },
      hashtags,
      publishTime: nullableString(snippet?.publishedAt),
      metrics: {
        viewCount,
        likeCount: likeCount || undefined,
        commentCount: commentCount || undefined
      }
    });
  }

  return {
    updatedAt: new Date().toISOString(),
    items,
    total: items.length
  };
}

export function parseInvidiousTrendingPayload(payload: unknown): PlatformTrendingPayload {
  if (!Array.isArray(payload)) {
    throw new Error('Invidious trending payload is invalid.');
  }

  const items: PlatformTrendItem[] = [];
  for (const entry of payload) {
    const item = asRecord(entry);
    const videoId = stringValue(item?.videoId);
    const title = stringValue(item?.title);
    if (!videoId || !title) continue;

    const thumbnails = Array.isArray(item?.videoThumbnails) ? item.videoThumbnails : [];
    const thumb = thumbnails
      .map((t) => asRecord(t))
      .find((t) => t && (t.quality === 'high' || t.quality === 'medium' || t.url));
    const coverUrl = nullableString(thumb?.url);
    const viewCount = nonNegativeInteger(item?.viewCount);
    const published = nonNegativeInteger(item?.published);

    items.push({
      rank: items.length + 1,
      externalId: videoId,
      platform: 'youtube',
      kind: 'video',
      title,
      summary: stringValue(item?.description).slice(0, 400) || title,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      authorName: nullableString(item?.author),
      coverUrl,
      heatValue: viewCount,
      heatLabel: '播放',
      badge: viewCount >= 1_000_000 ? { label: '百万热播', tone: 'danger' } : { label: '热门', tone: 'warning' },
      hashtags: [],
      publishTime: published > 0 ? new Date(published * 1000).toISOString() : null,
      metrics: {
        viewCount
      }
    });
  }

  return {
    updatedAt: new Date().toISOString(),
    items,
    total: items.length
  };
}

export function parseGenericTrendFeedPayload(
  platform: PlatformTrendingPlatform,
  payload: unknown
): PlatformTrendingPayload {
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)?.items)
      ? (asRecord(payload)?.items as unknown[])
      : Array.isArray(asRecord(payload)?.data)
        ? (asRecord(payload)?.data as unknown[])
        : null;

  if (!rawList) {
    throw new Error(`Third-party ${platform} trending payload is invalid.`);
  }

  const items: PlatformTrendItem[] = [];
  for (const entry of rawList) {
    const item = asRecord(entry);
    const title = stringValue(item?.title) || stringValue(item?.word) || stringValue(item?.desc);
    const url = stringValue(item?.url) || stringValue(item?.sourceUrl) || stringValue(item?.link);
    if (!title || !url || !/^https?:\/\//.test(url)) continue;

    const rank = items.length + 1;
    const externalId = stringValue(item?.id) || stringValue(item?.externalId) || `${platform}-${rank}`;
    const heatValue = parseNumericValue(item?.heatValue ?? item?.hot_value ?? item?.viewCount ?? item?.views ?? item?.hot);
    const rawTags = Array.isArray(item?.hashtags) ? item.hashtags : Array.isArray(item?.tags) ? item.tags : [];
    const hashtags = rawTags
      .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
      .map((tag) => tag.trim().replace(/^#/, '').slice(0, 60))
      .slice(0, 8);

    items.push({
      rank,
      externalId,
      platform,
      kind: item?.kind === 'topic' || item?.kind === 'video' || item?.kind === 'post' ? item.kind : 'post',
      title,
      summary: stringValue(item?.summary) || stringValue(item?.description) || stringValue(item?.content) || title,
      url,
      authorName: nullableString(item?.authorName) ?? nullableString(item?.author),
      coverUrl: nullableHttpUrl(item?.coverUrl ?? item?.cover ?? item?.thumbnail),
      heatValue,
      heatLabel: nullableString(item?.heatLabel) ?? '热度',
      badge: nullableString(item?.badgeLabel) ? { label: stringValue(item?.badgeLabel), tone: 'warning' } : null,
      hashtags,
      publishTime: nullableString(item?.publishTime ?? item?.publishedAt),
      metrics: {
        viewCount: parseNumericValue(item?.viewCount ?? item?.views) ?? undefined,
        likeCount: parseNumericValue(item?.likeCount ?? item?.likes) ?? undefined,
        commentCount: parseNumericValue(item?.commentCount ?? item?.comments) ?? undefined,
        shareCount: parseNumericValue(item?.shareCount ?? item?.shares) ?? undefined
      }
    });
  }

  return {
    updatedAt: nullableString(asRecord(payload)?.updatedAt) ?? new Date().toISOString(),
    items,
    total: items.length
  };
}

function douyinLabelBadge(code: number): PlatformTrendBadge | null {
  if (code === 3) return { label: '热', tone: 'danger' };
  if (code === 4 || code === 5) return { label: '爆', tone: 'danger' };
  if (code === 1) return { label: '新', tone: 'info' };
  if (code === 2) return { label: '荐', tone: 'warning' };
  return null;
}

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : null;
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableString(value: unknown): string | null {
  const normalized = stringValue(value);
  return normalized || null;
}

function nullableHttpUrl(value: unknown): string | null {
  const normalized = stringValue(value);
  return /^https?:\/\//i.test(normalized) ? normalized : null;
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function parseNumericString(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}

function parseNumericValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = parseNumericString(value);
  return parsed > 0 ? parsed : null;
}
