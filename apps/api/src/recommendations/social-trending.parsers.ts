import type { SocialTrendStatus } from '@maxsocial/shared';

export type SocialTrendingItem = {
  rank: number;
  tweetId: string;
  authorHandle: string;
  displayName: string;
  content: string;
  url: string;
  status: SocialTrendStatus;
  viewsPerMin: number;
  publishTime: string | null;
  followersCount: number;
  currentStats: {
    viewCount: number;
    likeCount: number;
    retweetCount: number;
    replyCount: number;
  };
  snapshotCount: number;
  lastCheckTime: string | null;
  tweetAge: string | null;
  hotCount: number;
  history: number[];
};

export type SocialTrendingPayload = {
  updatedAt: string | null;
  scanCount: number;
  effectiveHours: number;
  items: SocialTrendingItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type SocialTrendingStats = {
  burst: number;
  rising: number;
  stable: number;
  cool: number;
  total: number;
  totalAll: number;
};

type UnknownRecord = Record<string, unknown>;

export function parseSocialTrendingPayload(payload: unknown): SocialTrendingPayload {
  const record = asRecord(payload);
  if (!record || !Array.isArray(record.items)) {
    throw new Error('TL1 social trending response is invalid.');
  }

  const page = positiveInteger(record.page, 1);
  const pageSize = positiveInteger(record.pageSize, Math.max(record.items.length, 1));
  const items = record.items
    .map((value, index) => parseSocialTrendingItem(value, (page - 1) * pageSize + index + 1))
    .filter((item): item is SocialTrendingItem => item !== null);

  return {
    updatedAt: nullableString(record.updatedAt),
    scanCount: nonNegativeInteger(record.scanCount),
    effectiveHours: nonNegativeInteger(record.effectiveHours),
    items,
    total: nonNegativeInteger(record.total),
    page,
    pageSize
  };
}

export function parseSocialTrendingStats(payload: unknown): SocialTrendingStats {
  const record = asRecord(payload);
  if (!record) throw new Error('TL1 social trending stats response is invalid.');

  return {
    burst: nonNegativeInteger(record.burst),
    rising: nonNegativeInteger(record.rising),
    stable: nonNegativeInteger(record.stable),
    cool: nonNegativeInteger(record.cool),
    total: nonNegativeInteger(record.total),
    totalAll: nonNegativeInteger(record.totalAll)
  };
}

function parseSocialTrendingItem(value: unknown, rank: number): SocialTrendingItem | null {
  const item = asRecord(value);
  if (!item) return null;

  const tweetId = stringValue(item.tweetId);
  const authorHandle = stringValue(item.authorHandle);
  const content = stringValue(item.content);
  if (!tweetId || !authorHandle || !content) return null;

  const stats = asRecord(item.currentStats) ?? {};
  const history = Array.isArray(item.history)
    ? item.history.map((entry) => nonNegativeInteger(entry)).filter((entry) => entry > 0)
    : [];

  return {
    rank,
    tweetId,
    authorHandle,
    displayName: stringValue(item.displayName),
    content,
    url: `https://x.com/${authorHandle}/status/${tweetId}`,
    status: normalizeStatus(item.status),
    viewsPerMin: nonNegativeNumber(item.viewsPerMin),
    publishTime: nullableString(item.publishTime),
    followersCount: nonNegativeInteger(item.followersCount),
    currentStats: {
      viewCount: nonNegativeInteger(stats.viewCount),
      likeCount: nonNegativeInteger(stats.likeCount),
      retweetCount: nonNegativeInteger(stats.retweetCount),
      replyCount: nonNegativeInteger(stats.replyCount)
    },
    snapshotCount: nonNegativeInteger(item.snapshotCount),
    lastCheckTime: nullableString(item.lastCheckTime),
    tweetAge: nullableString(item.tweetAge),
    hotCount: nonNegativeInteger(item.hotCount),
    history
  };
}

function normalizeStatus(value: unknown): SocialTrendStatus {
  return value === 'fire' || value === 'hot' || value === 'cooling' || value === 'stopped' ? value : 'normal';
}

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : null;
}

function stringValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableString(value: unknown) {
  const normalized = stringValue(value);
  return normalized || null;
}

function nonNegativeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function nonNegativeInteger(value: unknown) {
  return Math.trunc(nonNegativeNumber(value));
}

function positiveInteger(value: unknown, fallback: number) {
  const parsed = nonNegativeInteger(value);
  return parsed > 0 ? parsed : fallback;
}
