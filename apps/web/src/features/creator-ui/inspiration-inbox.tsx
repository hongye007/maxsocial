'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Camera, ChevronLeft, ChevronRight, Clapperboard, Download, Play, RefreshCw, ScanFace, Sparkles, Trash2, UserSquare2, X } from 'lucide-react';
import {
  inferInspirationIntent,
  type InspirationIntent,
  type InspirationSmartThumbnail
} from '@maxsocial/shared';
import {
  apiRequest,
  archiveInspirationItem,
  createInspirationItem,
  deleteInspirationItem,
  extractInspirationThumbnail,
  fetchCapturedMediaBlob,
  getApiBaseUrl,
  getStoredAuthToken,
  listInspirationItems,
  prepareInspirationMedia,
  selectInspirationThumbnail,
  updateInspirationIntent,
  uploadBlobToCharacterSwapLibrary,
  uploadInspirationThumbnails,
  uploadInspirationVideoCache,
  type ExternalMediaCaptureRecord,
  type InspirationItemRecord
} from '../../lib/api/client';
import {
  extractCandidateFramesFromVideoBlob,
  InspirationThumbnail
} from './inspiration-thumbnail';
import { getMaxSocialDesktop, type DesktopMediaCaptureResult } from '../../lib/desktop/client';
import {
  deleteCachedLocalVideo,
  getCachedLocalVideo,
  putCachedLocalVideo
} from '../../lib/media/local-video-lru-cache';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Drawer, Input } from '../../ui/primitives';
import { WorkspaceAssetPicker, type WorkspacePickerAsset } from '../character-swap/workspace-asset-picker';
import { inferMediaSubTag, loadTaxonomyOverrides } from './media-taxonomy';
import { inspirationSources } from './inspiration-sources';

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function buildPageTokens(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const tokens: Array<number | 'ellipsis'> = [1];
  if (current <= 4) {
    tokens.push(2, 3, 4, 5, 'ellipsis', total);
  } else if (current >= total - 3) {
    tokens.push('ellipsis', total - 4, total - 3, total - 2, total - 1, total);
  } else {
    tokens.push('ellipsis', current - 1, current, current + 1, 'ellipsis', total);
  }
  return tokens;
}
const createHref = (ids: string[], intent: string) => '/projects?new=1&' + new URLSearchParams({
  sources: ids.join(','),
  autoStart: '1',
  intent
});

type CollectionPlatformKey =
  | 'all'
  | 'douyin'
  | 'tiktok'
  | 'youtube'
  | 'xiaohongshu'
  | 'wechat_channels'
  | 'kuaishou'
  | 'other';

type IntentFilterKey = 'all' | InspirationIntent;

const INTENT_TABS: Array<{ key: IntentFilterKey; zh: string; en: string }> = [
  { key: 'all', zh: '全部用途', en: 'All intents' },
  { key: 'replicate_subject', zh: '人物/动作复刻', en: 'Subject Replicate' },
  { key: 'deconstruct_style', zh: '风格/爆款复盘', en: 'Style Breakdown' },
  { key: 'topic_source', zh: '选题与证据', en: 'Topic & Evidence' },
  { key: 'raw_broll', zh: '素材参考', en: 'Raw B-roll' }
];

function resolveItemIntent(item: InspirationItemRecord): InspirationIntent {
  const snapshot =
    item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
      ? (item.metricsSnapshot as Record<string, unknown>)
      : null;
  return inferInspirationIntent({
    explicitIntent: snapshot?.intent,
    title: item.title,
    content: item.content,
    tags: item.tags,
    category: item.category,
    platform: item.platform ?? (typeof snapshot?.platform === 'string' ? snapshot.platform : null)
  });
}

function getItemSmartThumbnail(item: InspirationItemRecord): InspirationSmartThumbnail | null {
  const snapshot =
    item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
      ? (item.metricsSnapshot as Record<string, unknown>)
      : null;
  const raw = snapshot?.smartThumbnail;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.status !== 'ready' && record.status !== 'cover_fallback') return null;
  return raw as InspirationSmartThumbnail;
}

const PLATFORM_TABS: Array<{ key: CollectionPlatformKey; zh: string; en: string }> = [
  { key: 'all', zh: '全部平台', en: 'All' },
  { key: 'douyin', zh: '抖音', en: 'Douyin' },
  { key: 'tiktok', zh: 'TikTok', en: 'TikTok' },
  { key: 'youtube', zh: 'YouTube', en: 'YouTube' },
  { key: 'xiaohongshu', zh: '小红书', en: 'Xiaohongshu' },
  { key: 'wechat_channels', zh: '视频号', en: 'WeChat Channels' },
  { key: 'kuaishou', zh: '快手', en: 'Kuaishou' },
  { key: 'other', zh: '网页 / 笔记', en: 'Web / Notes' }
];

function resolveItemPlatform(item: InspirationItemRecord): Exclude<CollectionPlatformKey, 'all'> {
  const snapshot =
    item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
      ? (item.metricsSnapshot as Record<string, unknown>)
      : null;
  const raw = String(item.platform ?? snapshot?.platform ?? '').toLowerCase();
  if (raw === 'douyin') return 'douyin';
  if (raw === 'tiktok') return 'tiktok';
  if (raw === 'youtube') return 'youtube';
  if (raw === 'xiaohongshu') return 'xiaohongshu';
  if (raw === 'wechat_channels' || raw === 'shipinhao' || raw === 'weixin_channels' || raw === 'wechat_video') {
    return 'wechat_channels';
  }
  if (raw === 'kuaishou') return 'kuaishou';

  const url = (item.sourceUrl ?? '').toLowerCase();
  if (url.includes('douyin.com') || url.includes('iesdouyin.com')) return 'douyin';
  if (url.includes('tiktok.com')) return 'tiktok';
  if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
  if (url.includes('xiaohongshu.com') || url.includes('xhslink.com') || url.includes('xhslink.cn')) return 'xiaohongshu';
  if (url.includes('channels.weixin.qq.com') || url.includes('finder.video.qq.com') || url.includes('weixin.qq.com/sph/')) {
    return 'wechat_channels';
  }
  if (url.includes('kuaishou.com') || url.includes('gifshow.com') || url.includes('chenzhongtech.com')) {
    return 'kuaishou';
  }
  return 'other';
}

function getPlatformBadgeLabel(platform: Exclude<CollectionPlatformKey, 'all'>, zh: boolean): string {
  const found = PLATFORM_TABS.find((tab) => tab.key === platform);
  return found ? (zh ? found.zh : found.en) : platform;
}

function hasVideoPlatformLink(item: InspirationItemRecord): boolean {
  const platform = resolveItemPlatform(item);
  if (
    platform === 'douyin' ||
    platform === 'tiktok' ||
    platform === 'youtube' ||
    platform === 'xiaohongshu' ||
    platform === 'wechat_channels' ||
    platform === 'kuaishou'
  ) {
    return Boolean(item.sourceUrl || /https?:\/\/\S+/i.test(item.content));
  }
  return false;
}

function getSnapshotString(item: InspirationItemRecord, key: string): string | null {
  const snapshot =
    item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
      ? (item.metricsSnapshot as Record<string, unknown>)
      : null;
  const val = snapshot?.[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function sanitizeFileStem(title: string, fallback: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 42);
  return cleaned || fallback;
}

const IGNORED_DISPLAY_TAGS = new Set([
  '平台收藏',
  'platform_collection',
  'media-capture',
  'mobile-capture',
  'mobile-shortcut',
  'telegram-bot',
  'douyin',
  '抖音',
  'tiktok',
  'youtube',
  'xiaohongshu',
  '小红书',
  'xhs',
  'kuaishou',
  '快手',
  'wechat_channels',
  '视频号',
  'telegram'
]);

function dedupeDisplayTags(rawTags: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags) {
    const tag = raw.trim();
    if (!tag || tag.startsWith('research:')) continue;
    const key = tag.toLowerCase();
    if (IGNORED_DISPLAY_TAGS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function isPlatformCollectedItem(item: InspirationItemRecord): boolean {
  if (item.sourceUrl) return true;
  if (item.tags.some((t) => ['media-capture', 'mobile-capture', 'mobile-shortcut', 'telegram-bot'].includes(t))) {
    return true;
  }
  const snap = item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
    ? (item.metricsSnapshot as Record<string, unknown>)
    : null;
  return snap?.source === 'media_capture';
}

function formatCompactCount(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(value);
}

function extractInlineMetrics(item: InspirationItemRecord): {
  publishedDate: string | null;
  likeText: string | null;
  collectText: string | null;
} {
  const snap = item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
    ? (item.metricsSnapshot as Record<string, unknown>)
    : null;
  const metrics = snap?.metrics && typeof snap.metrics === 'object' && !Array.isArray(snap.metrics)
    ? (snap.metrics as Record<string, unknown>)
    : null;

  let likeText: string | null = null;
  let collectText: string | null = null;
  let publishedDate: string | null = null;

  const rawLike = typeof metrics?.likeCount === 'number' ? metrics.likeCount : typeof snap?.likeCount === 'number' ? snap.likeCount : null;
  if (rawLike && rawLike > 0) likeText = formatCompactCount(rawLike);

  const rawCollect = typeof metrics?.collectCount === 'number' ? metrics.collectCount : typeof snap?.collectCount === 'number' ? snap.collectCount : null;
  if (rawCollect && rawCollect > 0) collectText = formatCompactCount(rawCollect);

  const rawPublished = typeof snap?.publishedAt === 'string' ? snap.publishedAt : null;
  if (rawPublished) {
    const parsed = new Date(rawPublished);
    if (!Number.isNaN(parsed.getTime())) {
      publishedDate = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    }
  }

  // Fallback: extract Douyin share-text date & like count if structured metrics were absent
  const text = `${item.title ?? ''}\n${item.content ?? ''}`;
  if (!publishedDate) {
    const dateMatch = text.match(/于\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日发布/u);
    if (dateMatch) {
      publishedDate = `${dateMatch[1]}-${dateMatch[2]!.padStart(2, '0')}-${dateMatch[3]!.padStart(2, '0')}`;
    }
  }
  if (!likeText) {
    const likeMatch = text.match(/已经?收获了\s*([\d.]+[万亿wW]?)\s*个?(?:喜欢|赞)/u);
    if (likeMatch?.[1]) likeText = likeMatch[1];
  }

  return { publishedDate, likeText, collectText };
}

function stripShareBoilerplate(body: string): string {
  return body
    .replace(/[^\n]*?于\s*\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日发布在抖音[^\n]*/gu, '')
    .replace(/来抖音[，,]?\s*记录美好生活[!！]?/gu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function InspirationInbox({ workspaceId, initialItems, openNew, embedded = false, collectionsOnly = false, onItemsChange, focusItemId }: {
  workspaceId: string;
  initialItems: InspirationItemRecord[];
  openNew: boolean;
  embedded?: boolean;
  collectionsOnly?: boolean;
  focusItemId?: string;
  onItemsChange?: (items: InspirationItemRecord[]) => void;
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const text = (cn: string, en: string) => zh ? cn : en;
  const [items, setItems] = useState(initialItems);
  const [archived, setArchived] = useState(false);
  const [intentFilter, setIntentFilter] = useState<IntentFilterKey>('all');
  const [reclassifying, setReclassifying] = useState(false);
  const [platformFilter, setPlatformFilter] = useState<CollectionPlatformKey>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [jumpInput, setJumpInput] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(openNew);
  const [busy, setBusy] = useState(false);
  const [itemActionBusy, setItemActionBusy] = useState<Record<string, string>>({});
  const [itemThumbError, setItemThumbError] = useState<Record<string, string>>({});
  const [autoSyncProgress, setAutoSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const autoSyncedIdsRef = useRef<Set<string>>(new Set());
  const autoSyncRunningRef = useRef(false);
  const [preparedCache, setPreparedCache] = useState<Record<string, ExternalMediaCaptureRecord>>({});
  const [desktopMediaCache, setDesktopMediaCache] = useState<Record<string, DesktopMediaCaptureResult>>({});
  const [previewVideos, setPreviewVideos] = useState<Record<string, { videoUrl: string; coverUrl?: string }>>({});
  const [motionModalItem, setMotionModalItem] = useState<InspirationItemRecord | null>(null);
  const [motionModalPortraits, setMotionModalPortraits] = useState<WorkspacePickerAsset[]>([]);
  const [motionModalLoadingPortraits, setMotionModalLoadingPortraits] = useState(false);
  const [motionModalCharId, setMotionModalCharId] = useState('');
  const [motionModalAutoSchedule, setMotionModalAutoSchedule] = useState(true);
  const [motionModalStyling, setMotionModalStyling] = useState('');
  const [motionModalBusy, setMotionModalBusy] = useState(false);
  const [motionModalUploadingChar, setMotionModalUploadingChar] = useState(false);
  const [motionModalError, setMotionModalError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeActionHref, setNoticeActionHref] = useState('');
  const pending = useRef(false);
  const previewVideosRef = useRef(previewVideos);
  previewVideosRef.current = previewVideos;
  const resolvedVideoCacheRef = useRef<Record<string, { blob: Blob; filename: string; coverUrl?: string }>>({});

  useEffect(() => setItems(initialItems), [initialItems]);

  // Automatic background sync on Desktop: fetch missing original videos, save to cloud,
  // extract 6 keyframes, and run vision auto-classification & tagging without manual clicking.
  useEffect(() => {
    const hasDesktopCapture = Boolean(getMaxSocialDesktop()?.materialCapture?.media);
    if (!hasDesktopCapture || autoSyncRunningRef.current) return;

    const missing = items.filter(
      (item) =>
        !item.archivedAt &&
        hasVideoPlatformLink(item) &&
        !getItemSmartThumbnail(item) &&
        !autoSyncedIdsRef.current.has(item.id)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    autoSyncRunningRef.current = true;
    setAutoSyncProgress({ done: 0, total: missing.length });

    void (async () => {
      let done = 0;
      for (const item of missing) {
        if (cancelled) break;
        autoSyncedIdsRef.current.add(item.id);
        try {
          const resolved = await resolveVideoBlobForItem(item, false);
          if (cancelled) break;
          let updated: InspirationItemRecord;
          try {
            updated = await uploadInspirationVideoCache(workspaceId, item.id, resolved.blob);
          } catch {
            const intent = resolveItemIntent(item);
            const extracted = await extractCandidateFramesFromVideoBlob(resolved.blob, intent);
            updated = await uploadInspirationThumbnails(workspaceId, item.id, extracted);
          }
          if (!cancelled) {
            setItems((prev) => {
              const next = prev.map((row) => row.id === item.id ? updated : row);
              onItemsChange?.(next);
              return next;
            });
          }
        } catch {
          // Skip individual item failures silently in background sync
        } finally {
          done += 1;
          if (!cancelled) {
            setAutoSyncProgress({ done, total: missing.length });
          }
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      autoSyncRunningRef.current = false;
      if (!cancelled) {
        setAutoSyncProgress(null);
      }
    })();

    return () => {
      cancelled = true;
      autoSyncRunningRef.current = false;
    };
  }, [items.length, workspaceId]);

  useEffect(() => {
    return () => {
      for (const entry of Object.values(previewVideosRef.current)) {
        URL.revokeObjectURL(entry.videoUrl);
      }
    };
  }, []);

  const search = query.trim().toLocaleLowerCase();
  const baseItems = useMemo(
    () =>
      collectionsOnly
        ? items.filter(
            (item) =>
              item.sourceType === 'url' ||
              Boolean(item.sourceUrl) ||
              item.tags.some((t) => ['media-capture', 'mobile-capture', 'mobile-shortcut', 'telegram-bot'].includes(t))
          )
        : items,
    [items, collectionsOnly]
  );
  const activeItems = useMemo(() => baseItems.filter(item => !item.archivedAt), [baseItems]);
  const activeCount = activeItems.length;
  const archivedCount = baseItems.length - activeCount;

  const untaggedActiveCount = useMemo(
    () => activeItems.filter((item) => {
      const snap = item.metricsSnapshot && typeof item.metricsSnapshot === 'object' && !Array.isArray(item.metricsSnapshot)
        ? (item.metricsSnapshot as Record<string, unknown>)
        : null;
      return !snap?.visionTaggedAt && (hasVideoPlatformLink(item) || Boolean(snap?.coverUrl) || Boolean(snap?.smartThumbnail));
    }).length,
    [activeItems]
  );

  const statusScopedItems = useMemo(
    () => baseItems.filter(item => focusItemId ? item.id === focusItemId : Boolean(item.archivedAt) === archived),
    [baseItems, focusItemId, archived]
  );

  const platformCounts = useMemo(() => {
    const counts: Record<CollectionPlatformKey, number> = {
      all: statusScopedItems.length,
      douyin: 0,
      tiktok: 0,
      youtube: 0,
      xiaohongshu: 0,
      wechat_channels: 0,
      kuaishou: 0,
      other: 0
    };
    for (const item of statusScopedItems) {
      counts[resolveItemPlatform(item)] += 1;
    }
    return counts;
  }, [statusScopedItems]);

  const intentCounts = useMemo(() => {
    const counts: Record<IntentFilterKey, number> = {
      all: activeItems.length,
      replicate_subject: 0,
      deconstruct_style: 0,
      topic_source: 0,
      raw_broll: 0
    };
    for (const item of activeItems) {
      counts[resolveItemIntent(item)] += 1;
    }
    return counts;
  }, [activeItems]);

  const rows = statusScopedItems.filter(item => {
    if (!focusItemId && intentFilter !== 'all' && resolveItemIntent(item) !== intentFilter) {
      return false;
    }
    if (!focusItemId && platformFilter !== 'all' && resolveItemPlatform(item) !== platformFilter) {
      return false;
    }
    if (!search) return true;
    return [item.title, item.content, item.sourceUrl, item.authorName, item.platform, ...item.tags]
      .some(value => value?.toLocaleLowerCase().includes(search));
  });

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const today = day.format(new Date());
  const groups = new Map<string, InspirationItemRecord[]>();
  for (const item of rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)) {
    const key = day.format(new Date(item.capturedAt));
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  async function mutate(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text('更新灵感失败。', 'Could not update the idea.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function ensurePreparedMedia(item: InspirationItemRecord, refresh = false): Promise<ExternalMediaCaptureRecord> {
    const cached = preparedCache[item.id];
    if (cached && !refresh) return cached;
    const prepared = await prepareInspirationMedia(workspaceId, item.id, refresh);
    setPreparedCache(prev => ({ ...prev, [item.id]: prepared }));
    return prepared;
  }

  async function tryDesktopCapture(item: InspirationItemRecord, forceRefresh = false): Promise<DesktopMediaCaptureResult | null> {
    const mediaCapture = getMaxSocialDesktop()?.materialCapture?.media;
    const targetUrl = item.sourceUrl?.trim() || item.content.match(/https?:\/\/\S+/i)?.[0] || '';
    if (!mediaCapture || !targetUrl) return null;
    const cached = desktopMediaCache[item.id];
    if (!forceRefresh && cached?.ok && (cached.videoBytes?.length || cached.coverBytes?.length)) {
      return cached;
    }
    const captured = await mediaCapture(targetUrl);
    if (captured?.ok) {
      setDesktopMediaCache(prev => ({ ...prev, [item.id]: captured }));
      return captured;
    }
    return captured ?? null;
  }

  async function resolveVideoBlobForItem(
    item: InspirationItemRecord,
    forceRefresh = false
  ): Promise<{ blob: Blob; filename: string; coverUrl?: string }> {
    const cacheKey = `${workspaceId}:${item.id}`;
    if (!forceRefresh) {
      if (resolvedVideoCacheRef.current[item.id]) {
        return resolvedVideoCacheRef.current[item.id]!;
      }
      const persisted = await getCachedLocalVideo(cacheKey);
      if (persisted) {
        resolvedVideoCacheRef.current[item.id] = persisted;
        return persisted;
      }
    }
    const desktopCaptured = await tryDesktopCapture(item, forceRefresh).catch(() => null);
    if (desktopCaptured?.videoBytes && desktopCaptured.videoBytes.length > 0) {
      const bytes = new Uint8Array(desktopCaptured.videoBytes);
      const result = {
        blob: new Blob([bytes], { type: desktopCaptured.videoContentType || 'video/mp4' }),
        filename: desktopCaptured.filename || `${sanitizeFileStem(item.title, desktopCaptured.platform)}.mp4`,
        coverUrl: desktopCaptured.coverUrl ?? undefined
      };
      resolvedVideoCacheRef.current[item.id] = result;
      void putCachedLocalVideo(cacheKey, result);
      return result;
    }

    let prepared = await ensurePreparedMedia(item, forceRefresh);
    if (!prepared.videoDownloadToken && !forceRefresh) {
      prepared = await ensurePreparedMedia(item, true);
    }
    if (!prepared.videoDownloadToken) {
      throw new Error(
        desktopCaptured?.error ||
        text('暂未解析到可播放的无水印视频流（建议在最新桌面客户端内打开或配置解析服务）。', 'No playable watermark-free video stream found.')
      );
    }
    const blob = await fetchCapturedMediaBlob(workspaceId, prepared.videoDownloadToken, false);
    const result = {
      blob,
      filename: `${sanitizeFileStem(item.title, prepared.platform)}.mp4`,
      coverUrl: prepared.coverUrl ?? undefined
    };
    resolvedVideoCacheRef.current[item.id] = result;
    void putCachedLocalVideo(cacheKey, result);
    return result;
  }

  async function handleRefetchVideo(item: InspirationItemRecord) {
    closeVideoPreview(item.id);
    delete resolvedVideoCacheRef.current[item.id];
    setDesktopMediaCache(prev => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setPreparedCache(prev => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    await runItemAction(item.id, 'refetch', async () => {
      const resolved = await resolveVideoBlobForItem(item, true);
      const videoUrl = URL.createObjectURL(resolved.blob);
      setPreviewVideos(prev => {
        if (prev[item.id]) URL.revokeObjectURL(prev[item.id].videoUrl);
        return { ...prev, [item.id]: { videoUrl, coverUrl: resolved.coverUrl } };
      });
      try {
        window.localStorage.removeItem(`maxsocial:inbox-video-ver:v1:${workspaceId}:${item.id}`);
      } catch {
        // ignore storage errors
      }
      setNotice(text('已重新拉取最新无水印视频。', 'Re-fetched latest watermark-free video.'));
    });
  }

  async function runItemAction(itemId: string, actionKey: string, task: () => Promise<void>) {
    setItemActionBusy(prev => ({ ...prev, [itemId]: actionKey }));
    setError('');
    setNotice('');
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text('操作失败，请稍后重试。', 'Action failed.'));
    } finally {
      setItemActionBusy(prev => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get('title') ?? '').trim();
    const content = String(fields.get('content') ?? '').trim();
    const rawIntent = String(fields.get('intent') ?? '').trim();
    const intent = (['replicate_subject', 'deconstruct_style', 'topic_source', 'raw_broll'].includes(rawIntent)
      ? rawIntent
      : undefined) as InspirationIntent | undefined;
    if (!title || !content) {
      setError(text('请填写标题和内容。', 'Enter a title and some content.'));
      return;
    }
    void mutate(async () => {
      const item = await createInspirationItem({ workspaceId, sourceType: 'note', title, content, intent });
      const next = [item, ...items];
      setItems(next);
      onItemsChange?.(next);
      setAdding(false);
      setArchived(false);
      setIntentFilter('all');
      setPlatformFilter('all');
      setQuery('');
      setPage(1);
    });
  }

  async function handleChangeIntent(item: InspirationItemRecord, nextIntent: InspirationIntent) {
    await runItemAction(item.id, 'intent', async () => {
      const updated = await updateInspirationIntent(workspaceId, item.id, nextIntent);
      const next = items.map(row => row.id === item.id ? updated : row);
      setItems(next);
      onItemsChange?.(next);
    });
  }

  async function handleExtractThumbnail(item: InspirationItemRecord) {
    setItemThumbError(prev => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    await runItemAction(item.id, 'thumbnail', async () => {
      try {
        const updated = await extractInspirationThumbnail(workspaceId, item.id, true);
        const next = items.map(row => row.id === item.id ? updated : row);
        setItems(next);
        onItemsChange?.(next);
        setNotice(text('已抽取智能关键帧并更新缩略图，点击“换帧”可切换其他候选帧。', 'Smart keyframe thumbnail extracted.'));
        return;
      } catch {
        // Fallback: use client/Electron captured video blob + Canvas keyframe extraction
      }

      try {
        const resolved = await resolveVideoBlobForItem(item, false);
        let updated: InspirationItemRecord;
        try {
          updated = await uploadInspirationVideoCache(workspaceId, item.id, resolved.blob);
        } catch {
          const intent = resolveItemIntent(item);
          const extracted = await extractCandidateFramesFromVideoBlob(resolved.blob, intent);
          updated = await uploadInspirationThumbnails(workspaceId, item.id, extracted);
        }
        const next = items.map(row => row.id === item.id ? updated : row);
        setItems(next);
        onItemsChange?.(next);
        setNotice(text('已缓存原始视频、抽取 6 张关键帧并完成视觉智能打标。', 'Cached video, extracted 6 keyframes, and vision-tagged.'));
      } catch (fallbackErr) {
        const msg = fallbackErr instanceof Error
          ? fallbackErr.message
          : text('暂未能获取视频流，请先点“预览播放”确认视频可读取。', 'Could not fetch video stream.');
        setItemThumbError(prev => ({ ...prev, [item.id]: msg }));
        throw new Error(msg);
      }
    });
  }

  async function handleSelectThumbnailCandidate(item: InspirationItemRecord, candidateIndex: number) {
    await runItemAction(item.id, 'thumbnail', async () => {
      const updated = await selectInspirationThumbnail(workspaceId, item.id, candidateIndex);
      const next = items.map(row => row.id === item.id ? updated : row);
      setItems(next);
      onItemsChange?.(next);
    });
  }

  function changeArchive(item: InspirationItemRecord) {
    void mutate(async () => {
      const updated = await archiveInspirationItem(workspaceId, item, !item.archivedAt);
      const next = items.map(row => row.id === item.id ? updated : row);
      setItems(next);
      onItemsChange?.(next);
      setSelected(current => current.filter(id => id !== item.id));
      setPage(currentPage);
    });
  }

  function handleDelete(item: InspirationItemRecord) {
    const confirmed = window.confirm(
      text(`确定永久删除「${item.title}」吗？此操作不可撤销。`, `Permanently delete "${item.title}"? This cannot be undone.`)
    );
    if (!confirmed) return;
    void mutate(async () => {
      await deleteInspirationItem(workspaceId, item.id);
      closeVideoPreview(item.id);
      delete resolvedVideoCacheRef.current[item.id];
      void deleteCachedLocalVideo(`${workspaceId}:${item.id}`);
      const next = items.filter(row => row.id !== item.id);
      setItems(next);
      onItemsChange?.(next);
      setSelected(current => current.filter(id => id !== item.id));
      setNotice(text('已删除收藏条目。', 'Collection item deleted.'));
    });
  }

  function closeVideoPreview(itemId: string) {
    setPreviewVideos(prev => {
      const existing = prev[itemId];
      if (!existing) return prev;
      URL.revokeObjectURL(existing.videoUrl);
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }

  async function handlePreviewVideo(item: InspirationItemRecord) {
    if (previewVideos[item.id]) {
      closeVideoPreview(item.id);
      return;
    }
    await runItemAction(item.id, 'preview', async () => {
      const resolved = await resolveVideoBlobForItem(item);
      const videoUrl = URL.createObjectURL(resolved.blob);
      setPreviewVideos(prev => {
        if (prev[item.id]) URL.revokeObjectURL(prev[item.id].videoUrl);
        return { ...prev, [item.id]: { videoUrl, coverUrl: resolved.coverUrl } };
      });
      if (!getItemSmartThumbnail(item)) {
        const intent = resolveItemIntent(item);
        void extractCandidateFramesFromVideoBlob(resolved.blob, intent)
          .then((extracted) => uploadInspirationThumbnails(workspaceId, item.id, extracted))
          .then((updated) => {
            setItems((prev) => {
              const next = prev.map((row) => row.id === item.id ? updated : row);
              onItemsChange?.(next);
              return next;
            });
          })
          .catch(() => {});
      }
    });
  }

  async function handleDownloadVideo(item: InspirationItemRecord) {
    await runItemAction(item.id, 'download', async () => {
      const resolved = await resolveVideoBlobForItem(item);
      const url = URL.createObjectURL(resolved.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = resolved.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice(text('已开始下载无水印原视频。', 'Started downloading watermark-free video.'));
    });
  }

  async function ensureItemVideoVersionId(item: InspirationItemRecord): Promise<string> {
    const cacheKey = `maxsocial:inbox-video-ver:v1:${workspaceId}:${item.id}`;
    try {
      const cached = window.localStorage.getItem(cacheKey) || '';
      if (cached) return cached;
    } catch {
      // ignore storage errors
    }
    const resolved = await resolveVideoBlobForItem(item);
    const uploaded = await uploadBlobToCharacterSwapLibrary(workspaceId, resolved.blob, resolved.filename, 'footage');
    try {
      window.localStorage.setItem(cacheKey, uploaded.versionId);
    } catch {
      // ignore storage quota errors
    }
    return uploaded.versionId;
  }

  async function handleExtractPoseTemplate(item: InspirationItemRecord) {
    await runItemAction(item.id, 'template', async () => {
      const motionVideoVersionId = await ensureItemVideoVersionId(item);
      await apiRequest<{ versionId: string; filename: string; dataUrl: string }>(
        `/workspaces/${workspaceId}/character-swap/extract-template-frame`,
        {
          method: 'POST',
          timeoutMs: 45_000,
          body: { motionVideoVersionId }
        }
      );
      setNotice(text('已抽取高清帧并存入资产库「构图母版」，可在动作复刻定妆时直接选用。', 'Extracted frame saved to Pose Templates in Asset Library.'));
    });
  }

  async function loadPortraitAssetsForModal() {
    setMotionModalLoadingPortraits(true);
    try {
      const all = await apiRequest<WorkspacePickerAsset[]>(`/workspaces/${workspaceId}/reusable-media`).catch(() => []);
      const overrides = loadTaxonomyOverrides(workspaceId);
      const portraits = (Array.isArray(all) ? all : []).filter(
        (asset) =>
          asset.version.contentType.startsWith('image/') &&
          inferMediaSubTag(asset as never, overrides) === 'portrait'
      );
      setMotionModalPortraits(portraits);
      setMotionModalCharId((prev) =>
        prev && portraits.some((p) => p.versionId === prev) ? prev : (portraits[0]?.versionId ?? '')
      );
    } finally {
      setMotionModalLoadingPortraits(false);
    }
  }

  function openMotionReplicateModal(item: InspirationItemRecord) {
    setMotionModalItem(item);
    setMotionModalAutoSchedule(true);
    setMotionModalStyling('');
    setMotionModalError('');
    void loadPortraitAssetsForModal();
  }

  async function handleMotionModalUploadPortrait(file: File) {
    setMotionModalUploadingChar(true);
    setMotionModalError('');
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      form.append('category', 'character');
      form.append('subTag', 'portrait');
      const token = getStoredAuthToken();
      const res = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/character-swap/library/upload`, {
        method: 'POST',
        headers: token ? { authorization: `Bearer ${token}` } : undefined,
        body: form
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(detail.slice(0, 180) || `HTTP ${res.status}`);
      }
      const saved = (await res.json()) as { versionId?: string };
      await loadPortraitAssetsForModal();
      if (saved.versionId) setMotionModalCharId(saved.versionId);
    } catch (err) {
      setMotionModalError(err instanceof Error ? err.message : text('上传人像失败，请稍后重试。', 'Failed to upload portrait.'));
    } finally {
      setMotionModalUploadingChar(false);
    }
  }

  async function handleConfirmMotionModal() {
    if (!motionModalItem || !motionModalCharId || motionModalBusy) return;
    setMotionModalBusy(true);
    setMotionModalError('');
    setError('');
    setNotice('');
    setNoticeActionHref('');
    try {
      const videoVersionId = await ensureItemVideoVersionId(motionModalItem);
      if (motionModalAutoSchedule) {
        await apiRequest(`/workspaces/${workspaceId}/character-swap/motion-transfer-jobs`, {
          method: 'POST',
          timeoutMs: 95_000,
          body: {
            motionVideoVersionId: videoVersionId,
            characterSheetVersionId: motionModalCharId,
            autoGenerateRef: true,
            scheduleOnly: true,
            outfit: motionModalStyling.trim() || undefined,
            preset: '736p',
            durationSeconds: 8,
            enableFaceLock: true,
            delivery1080p: true,
            consentConfirmed: true
          }
        });
        setMotionModalItem(null);
        setNotice(text('已加入全自动排产队列（自动生成 9:16 定妆照并等待 GPU 排产），可继续挑选下一条视频。', 'Added to full-auto production schedule.'));
        setNoticeActionHref('/character-swap?tool=motion');
      } else {
        const params = new URLSearchParams({
          tool: 'motion',
          videoVersionId,
          charVersionId: motionModalCharId
        });
        setMotionModalItem(null);
        window.location.assign(`/character-swap?${params.toString()}`);
      }
    } catch (err) {
      setMotionModalError(err instanceof Error ? err.message : text('提交失败，请稍后重试。', 'Submission failed.'));
    } finally {
      setMotionModalBusy(false);
    }
  }

  async function handleSendToVideoTool(item: InspirationItemRecord, tool: 'swap' | 'motion') {
    await runItemAction(item.id, tool, async () => {
      const videoVersionId = await ensureItemVideoVersionId(item);
      const params = new URLSearchParams({
        tool,
        videoVersionId
      });
      window.location.assign(`/character-swap?${params.toString()}`);
    });
  }

  async function handleSendToCharacterSheet(item: InspirationItemRecord) {
    await runItemAction(item.id, 'sheet', async () => {
      const styleParts = [
        item.title,
        item.tags.filter(t => !['media-capture', 'mobile-capture', 'mobile-shortcut', 'telegram-bot'].includes(t)).slice(0, 5).map(t => `#${t}`).join(' ')
      ].filter(Boolean);
      const styleNote = `参考风格：${styleParts.join(' ')}`.slice(0, 360);
      const params = new URLSearchParams({
        tool: 'sheet',
        styleNote
      });

      if (hasVideoPlatformLink(item)) {
        try {
          const desktopCaptured = await tryDesktopCapture(item).catch(() => null);
          if (desktopCaptured?.coverBytes && desktopCaptured.coverBytes.length > 0) {
            const coverBlob = new Blob([new Uint8Array(desktopCaptured.coverBytes)], {
              type: desktopCaptured.coverContentType || 'image/jpeg'
            });
            const filename = `${sanitizeFileStem(item.title, desktopCaptured.platform)}-style.jpg`;
            const uploaded = await uploadBlobToCharacterSwapLibrary(workspaceId, coverBlob, filename, 'brand_media');
            params.set('outfitVersionId', uploaded.versionId);
          } else {
            let prepared = await ensurePreparedMedia(item, false);
            if (!prepared.coverDownloadToken) {
              prepared = await ensurePreparedMedia(item, true);
            }
            if (prepared.coverDownloadToken) {
              const coverBlob = await fetchCapturedMediaBlob(workspaceId, prepared.coverDownloadToken, false);
              const filename = `${sanitizeFileStem(item.title, prepared.platform)}-style.jpg`;
              const uploaded = await uploadBlobToCharacterSwapLibrary(workspaceId, coverBlob, filename, 'brand_media');
              params.set('outfitVersionId', uploaded.versionId);
            }
          }
        } catch {
          // Proceed with styleNote even if cover download is unavailable.
        }
      }

      window.location.assign(`/character-swap?${params.toString()}`);
    });
  }

  function beginCreation(ids: string[]) {
    window.location.assign(createHref(ids, crypto.randomUUID()));
  }

  async function handleBatchReclassify() {
    if (reclassifying) return;
    setReclassifying(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ scanned: number; classified: number; remaining: number }>(
        `/workspaces/${encodeURIComponent(workspaceId)}/media-capture/reclassify-untagged`,
        { method: 'POST', body: { limit: 25 } }
      );
      const refreshed = await listInspirationItems(workspaceId);
      setItems(refreshed);
      onItemsChange?.(refreshed);
      if (res.classified > 0) {
        setNotice(
          text(
            `已 AI 自动分类 ${res.classified} 条灵感${res.remaining > 0 ? `（还有 ${res.remaining} 条待分类，可再次点击）` : ''}。`,
            `Auto-classified ${res.classified} items${res.remaining > 0 ? ` (${res.remaining} remaining)` : ''}.`
          )
        );
      } else {
        setNotice(text('没有新的可识别缩略图条目，请先确保视频已完成抽帧或配置了多模态模型。', 'No new items with thumbnails could be classified.'));
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text('自动分类失败。', 'Auto-classification failed.'));
    } finally {
      setReclassifying(false);
    }
  }

  return <div className="cw-inspiration-inbox" data-embedded={embedded || undefined}>
    {!embedded && <header className="cw-home-intro">
      <div><h1>{text('灵感', 'Inspiration')}</h1>
        <p>{text('统一管理各平台收藏与灵感，支持无水印预览下载，一键发起人物复刻与三视图生成。', 'Manage collected videos and ideas across platforms with watermark-free preview/download and 1-click character replicate or 3-view sheet generation.')}</p></div>
      <Button variant="primary" disabled={busy} onClick={() => { setError(''); setAdding(true); }}>
        {text('＋ 记录灵感', '+ Record idea')}
      </Button>
    </header>}

    {!focusItemId && <div className="cw-inspiration-toolbar" style={{ flexWrap: 'wrap', gap: '10px' }}>
      <div className="ms-trend-radar-tabs" role="group" aria-label={text('按用途筛选', 'Filter by intent')}>
        {INTENT_TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={!archived && intentFilter === tab.key}
            onClick={() => { setArchived(false); setIntentFilter(tab.key); setSelected([]); setPage(1); setError(''); }}
          >
            {zh ? tab.zh : tab.en} <span>{intentCounts[tab.key]}</span>
          </button>
        ))}
        <button
          key="archived"
          type="button"
          aria-pressed={archived}
          onClick={() => { setArchived(true); setIntentFilter('all'); setSelected([]); setPage(1); setError(''); }}
        >
          {text('已归档', 'Archived')} <span>{archivedCount}</span>
        </button>
      </div>

      {!archived && untaggedActiveCount > 0 && (
        <Button size="sm" variant="secondary" disabled={reclassifying || busy} onClick={() => void handleBatchReclassify()}>
          <Sparkles size={13} aria-hidden="true" />
          <span>{reclassifying ? text('AI 分类中…', 'Classifying…') : text(`AI 自动分类 (${untaggedActiveCount})`, `AI Classify (${untaggedActiveCount})`)}</span>
        </Button>
      )}

      {collectionsOnly && (
        <div className="ms-trend-radar-tabs" role="group" aria-label={text('按平台筛选', 'Filter by platform')}>
          {PLATFORM_TABS.map(tab => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={platformFilter === tab.key}
              onClick={() => { setPlatformFilter(tab.key); setPage(1); setError(''); }}
            >
              {zh ? tab.zh : tab.en} <span>{platformCounts[tab.key]}</span>
            </button>
          ))}
        </div>
      )}

      <input className="ms-input" aria-label={text('搜索收藏', 'Search collections')} placeholder={text('搜索标题、作者、内容或链接', 'Search title, author, content or URL')}
        type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} />
    </div>}

    {autoSyncProgress && (
      <p className="cw-discovery-saved" role="status">
        {text(
          `正在后台自动同步原始视频、抽取关键帧并看图打标（${autoSyncProgress.done} / ${autoSyncProgress.total}）…`,
          `Auto-syncing original videos, keyframes & vision tags (${autoSyncProgress.done} / ${autoSyncProgress.total})…`
        )}
      </p>
    )}
    {error && !adding && <p className="ms-inline-error" role="alert">{error}</p>}
    {notice && !adding && (
      <p className="cw-discovery-saved" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <span>{notice}</span>
        {noticeActionHref ? (
          <Link href={noticeActionHref} style={{ color: '#15803d', fontWeight: 600, textDecoration: 'underline', whiteSpace: 'nowrap' }}>
            {text('前往查看排产队列 →', 'View schedule →')}
          </Link>
        ) : null}
      </p>
    )}

    {[...groups].map(([date, entries]) => <section className="cw-inspiration-day" key={date} aria-label={date}>
      <h2>{date === today ? text('今天 · ', 'Today · ') + date : date}</h2>
      {entries.map(item => {
        const platform = resolveItemPlatform(item);
        const itemIntent = resolveItemIntent(item);
        const smartThumbnail = getItemSmartThumbnail(item);
        const canCaptureMedia = hasVideoPlatformLink(item);
        const coverUrl = getSnapshotString(item, 'coverUrl');
        const showThumbnail = canCaptureMedia || Boolean(smartThumbnail) || Boolean(coverUrl);
        const activeAction = itemActionBusy[item.id];
        const preview = previewVideos[item.id];
        const tags = dedupeDisplayTags(item.tags);
        const fromCollection = isPlatformCollectedItem(item);
        const inlineMetrics = extractInlineMetrics(item);
        const sources = inspirationSources(item).filter(source => source.url);

        return <article className="cw-inspiration-item" key={item.id}>
          {!item.archivedAt && <input type="checkbox" checked={selected.includes(item.id)}
            aria-label={text('选择 ', 'Select ') + item.title}
            onChange={event => {
              const checked = event.target.checked;
              setSelected(current => checked ? [...current, item.id] : current.filter(id => id !== item.id));
            }} />}
          {showThumbnail && (
            <InspirationThumbnail
              workspaceId={workspaceId}
              itemId={item.id}
              title={item.title}
              smartThumbnail={smartThumbnail}
              fallbackCoverUrl={coverUrl}
              extracting={activeAction === 'thumbnail'}
              statusError={itemThumbError[item.id]}
              onExtract={() => void handleExtractThumbnail(item)}
              onSelectCandidate={(idx) => void handleSelectThumbnailCandidate(item, idx)}
              zh={zh}
            />
          )}
          <div className="cw-inspiration-content">
            <div className="cw-inspiration-top-row">
              <div className="cw-inspiration-title-group">
                <h3>{item.title}</h3>
                <select
                  className="cw-intent-select"
                  data-intent={itemIntent}
                  aria-label={text('切换用途分类', 'Change usage intent')}
                  value={itemIntent}
                  disabled={activeAction === 'intent'}
                  onChange={(e) => void handleChangeIntent(item, e.target.value as InspirationIntent)}
                >
                  <option value="replicate_subject">{text('人物/动作复刻', 'Subject Replicate')}</option>
                  <option value="deconstruct_style">{text('风格/爆款复盘', 'Style Breakdown')}</option>
                  <option value="topic_source">{text('选题与证据', 'Topic & Evidence')}</option>
                  <option value="raw_broll">{text('素材参考', 'Raw B-roll')}</option>
                </select>
              </div>
              <div className="cw-inspiration-actions">
                {!item.archivedAt && <Button size="sm" variant="secondary" onClick={() => beginCreation([item.id])}>{text('开始创作', 'Start creating')}</Button>}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => changeArchive(item)}>
                  {item.archivedAt ? text('恢复', 'Restore') : text('归档', 'Archive')}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => handleDelete(item)} aria-label={text('删除', 'Delete')}>
                  <Trash2 size={13} aria-hidden="true" />
                  <span>{text('删除', 'Delete')}</span>
                </Button>
              </div>
            </div>

            <div className="cw-inspiration-meta-row">
              <div className="cw-tags">
                <span className="cw-inspiration-source-badge">
                  {fromCollection
                    ? text(`来源：${getPlatformBadgeLabel(platform, zh)}`, `From ${getPlatformBadgeLabel(platform, zh)}`)
                    : getPlatformBadgeLabel(platform, zh)}
                </span>
                {item.authorName && <span>@{item.authorName}</span>}
                {tags.slice(0, 5).map(tag => <span key={tag}>{tag}</span>)}
              </div>
              <time className="cw-inspiration-time" dateTime={item.capturedAt}>{time.format(new Date(item.capturedAt))}</time>
            </div>

            {(() => {
              const cleanBody = stripShareBoilerplate(cleanInspirationExcerpt(item.content, sources.length > 0));
              const isBareDuplicateUrl =
                sources.length > 0 &&
                /^https?:\/\/\S+$/i.test(cleanBody.trim()) &&
                sources.some(s => s.url === cleanBody.trim());
              if (!cleanBody.trim() || isBareDuplicateUrl) return null;
              return (
                <div className="cw-inspiration-excerpt">
                  {cleanBody.length > 160 ? <details>
                    <summary><span className="cw-inspiration-preview">{cleanBody.slice(0, 160).trimEnd()}… <strong>{text('展开', 'More')}</strong></span>
                      <span className="cw-inspiration-collapse">{text('收起', 'Less')}</span></summary>
                    <p>{cleanBody}</p>
                  </details> : <p>{cleanBody}</p>}
                </div>
              );
            })()}

            {preview ? (
              <div style={{ marginTop: '10px', maxWidth: '360px', position: 'relative' }}>
                <video
                  controls
                  playsInline
                  autoPlay
                  poster={preview.coverUrl ?? coverUrl ?? undefined}
                  src={preview.videoUrl}
                  style={{ width: '100%', maxHeight: '420px', borderRadius: '10px', background: '#000' }}
                />
                <div style={{ marginTop: '6px' }}>
                  <Button size="sm" variant="ghost" onClick={() => closeVideoPreview(item.id)}>
                    <X size={13} aria-hidden="true" />
                    <span>{text('收起预览', 'Close preview')}</span>
                  </Button>
                </div>
              </div>
            ) : null}

            {(sources.length > 0 || inlineMetrics.publishedDate || inlineMetrics.likeText || inlineMetrics.collectText) && (
              <div className="cw-inspiration-source-row">
                {sources.length > 0 && <InspirationSourceChips sources={sources} zh={zh} />}
                {inlineMetrics.publishedDate && (
                  <span className="cw-inspiration-metric-pill">{inlineMetrics.publishedDate}</span>
                )}
                {inlineMetrics.likeText && (
                  <span className="cw-inspiration-metric-pill">{text('赞', 'Likes')} {inlineMetrics.likeText}</span>
                )}
                {inlineMetrics.collectText && (
                  <span className="cw-inspiration-metric-pill">{text('藏', 'Saves')} {inlineMetrics.collectText}</span>
                )}
              </div>
            )}

            {canCaptureMedia && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                {itemIntent === 'deconstruct_style' && !item.archivedAt && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={Boolean(activeAction)}
                    onClick={() => beginCreation([item.id])}
                  >
                    <Clapperboard size={13} aria-hidden="true" />
                    <span>{text('拆解复盘 / 复刻风格', 'Deconstruct & Replicate Style')}</span>
                  </Button>
                )}
                {itemIntent === 'replicate_subject' && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={Boolean(activeAction)}
                    onClick={() => openMotionReplicateModal(item)}
                  >
                    <ScanFace size={13} aria-hidden="true" />
                    <span>{text('人物复刻', 'Character replicate')}</span>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(activeAction)}
                  isLoading={activeAction === 'preview'}
                  onClick={() => void handlePreviewVideo(item)}
                >
                  <Play size={13} aria-hidden="true" />
                  <span>{preview ? text('收起播放', 'Hide player') : text('预览播放', 'Preview')}</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(activeAction)}
                  isLoading={activeAction === 'download'}
                  onClick={() => void handleDownloadVideo(item)}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>{text('下载无水印视频', 'Download video')}</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={Boolean(activeAction)}
                  isLoading={activeAction === 'refetch'}
                  onClick={() => void handleRefetchVideo(item)}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  <span>{text('重新拉取', 'Re-fetch')}</span>
                </Button>
                {itemIntent !== 'replicate_subject' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(activeAction)}
                    onClick={() => openMotionReplicateModal(item)}
                  >
                    <ScanFace size={13} aria-hidden="true" />
                    <span>{text('人物复刻', 'Character replicate')}</span>
                  </Button>
                )}
                {itemIntent === 'replicate_subject' && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={Boolean(activeAction)}
                      isLoading={activeAction === 'sheet'}
                      onClick={() => void handleSendToCharacterSheet(item)}
                    >
                      <UserSquare2 size={13} aria-hidden="true" />
                      <span>{text('参考风格生三视图', '3-view from style')}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={Boolean(activeAction)}
                      isLoading={activeAction === 'template'}
                      onClick={() => void handleExtractPoseTemplate(item)}
                    >
                      <Camera size={13} aria-hidden="true" />
                      <span>{text('抽构图母版', 'Save Pose Template')}</span>
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </article>;
      })}
    </section>)}

    {!rows.length && <p className="cw-empty">{focusItemId ? text('这条灵感已不可用。', 'This inspiration is unavailable.') : search ? text('没有匹配的收藏', 'No matching items') : archived ? text('还没有归档收藏', 'No archived items') : text('当前平台还没有收藏', 'No items in this platform yet')}</p>}

    <footer className="cw-inspiration-footer">
      <div className="cw-inspiration-footer__summary">
        <span>
          {rows.length > 0
            ? text(
                `共 ${rows.length} 条灵感 · 显示 ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, rows.length)}`,
                `${rows.length} items · ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, rows.length)}`
              )
            : text('共 0 条灵感', '0 items')}
        </span>
        {rows.length > PAGE_SIZE_OPTIONS[0] && (
          <select
            className="cw-pagination__size"
            aria-label={text('每页条数', 'Items per page')}
            value={pageSize}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(1);
            }}
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {text(`${size} 条/页`, `${size} / page`)}
              </option>
            ))}
          </select>
        )}
      </div>

      {pageCount > 1 && (
        <nav className="cw-pagination" aria-label={text('分页导航', 'Pagination')}>
          <button
            type="button"
            className="cw-pagination__btn cw-pagination__nav"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
            aria-label={text('上一页', 'Previous page')}
          >
            <ChevronLeft size={14} aria-hidden="true" />
            <span>{text('上一页', 'Prev')}</span>
          </button>

          <div className="cw-pagination__pages">
            {buildPageTokens(currentPage, pageCount).map((token, idx) =>
              token === 'ellipsis' ? (
                <span key={`e-${idx}`} className="cw-pagination__ellipsis" aria-hidden="true">…</span>
              ) : (
                <button
                  key={token}
                  type="button"
                  className="cw-pagination__btn cw-pagination__num"
                  aria-current={token === currentPage ? 'page' : undefined}
                  onClick={() => setPage(token)}
                >
                  {token}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            className="cw-pagination__btn cw-pagination__nav"
            disabled={currentPage >= pageCount}
            onClick={() => setPage(currentPage + 1)}
            aria-label={text('下一页', 'Next page')}
          >
            <span>{text('下一页', 'Next')}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>

          {pageCount > 7 && (
            <form
              className="cw-pagination__jump"
              onSubmit={(event) => {
                event.preventDefault();
                const target = Number.parseInt(jumpInput.trim(), 10);
                if (Number.isFinite(target) && target >= 1 && target <= pageCount) {
                  setPage(target);
                }
                setJumpInput('');
              }}
            >
              <span>{text('跳至', 'Go')}</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={text('跳转到页码', 'Jump to page')}
                placeholder={String(currentPage)}
                value={jumpInput}
                onChange={(event) => setJumpInput(event.target.value.replace(/[^\d]/g, ''))}
              />
              <span>{text('页', '')}</span>
            </form>
          )}
        </nav>
      )}
      {!embedded && <Link href="/discovery">{text('返回灵感洞察', 'Back to Inspiration Insights')} →</Link>}
      {focusItemId && <Link href="/discovery">{text('查看全部灵感', 'View all inspiration')} →</Link>}
    </footer>

    {selected.length > 0 && <div className="cw-inspiration-selection">
      <span role="status">{text(`已选 ${selected.length} 条收藏`, `${selected.length} selected`)}</span>
      <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{text('清空选择', 'Clear selection')}</Button>
      <Button className="cw-create" size="sm" variant="primary" onClick={() => beginCreation(selected)}>{text('用所选收藏开始创作', 'Create with selected')}</Button>
    </div>}

    <Drawer className="cw-discovery-drawer" title={text('记录灵感', 'Record idea')} isOpen={adding}
      onClose={() => { if (!pending.current) { setAdding(false); setError(''); } }}>
      <form className="cw-discovery-save" onSubmit={save}>
        <Input name="title" label={text('标题', 'Title')} placeholder={text('给这条灵感起个名字', 'Name this idea')} required maxLength={200} />
        <label className="ms-field">
          <span className="ms-field__label">{text('使用用途', 'Usage intent')}</span>
          <select className="ms-input" name="intent" defaultValue="topic_source">
            <option value="replicate_subject">{text('人物/动作复刻（模特、姿态、动作参考）', 'Subject / Motion Replicate')}</option>
            <option value="deconstruct_style">{text('风格/爆款复盘（知识类内容拆解、风格复刻）', 'Style / Viral Breakdown')}</option>
            <option value="topic_source">{text('选题与证据（热点、观点素材）', 'Topic & Evidence')}</option>
            <option value="raw_broll">{text('素材参考（画面、转场、BGM）', 'Raw B-roll / Audio')}</option>
          </select>
        </label>
        <label className="ms-field">
          <span className="ms-field__label">{text('内容', 'Content')}</span>
          <textarea className="ms-input ms-textarea" name="content" required maxLength={5000} rows={7}
            placeholder={text('写下想法，也可以贴上参考链接。', 'Write down an idea or paste a reference link.')} />
        </label>
        {error && <p className="ms-inline-error" role="alert">{error}</p>}
        <div className="cw-discovery-drawer-actions">
          <Button variant="secondary" disabled={busy} onClick={() => { setAdding(false); setError(''); }}>{text('取消', 'Cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy} isLoading={busy}>{text('保存灵感', 'Save idea')}</Button>
        </div>
      </form>
    </Drawer>

    {motionModalItem ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={text('人物复刻设置', 'Character Replicate Setup')}
        onClick={(e) => { if (e.target === e.currentTarget && !motionModalBusy) setMotionModalItem(null); }}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1000,
          background: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(2px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 540,
            maxHeight: '90vh',
            overflowY: 'auto',
            borderRadius: 14,
            background: 'var(--color-surface, #ffffff)',
            border: '1px solid var(--color-border, #e2e8f0)',
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.22)',
            padding: 20,
            display: 'grid',
            gap: 16
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'grid', gap: 4 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--color-text, #0f172a)' }}>
                {text('人物复刻 · 选择人物与排产方式', 'Character Replicate · Pick Character')}
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--color-text-muted, #64748b)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 440 }}>
                {motionModalItem.title}
              </p>
            </div>
            <button
              type="button"
              disabled={motionModalBusy}
              aria-label={text('关闭', 'Close')}
              onClick={() => setMotionModalItem(null)}
              style={{
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: 'var(--color-text-muted, #64748b)',
                padding: 4,
                borderRadius: 6
              }}
            >
              <X size={18} />
            </button>
          </div>

          {motionModalLoadingPortraits ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-muted, #64748b)' }}>
              {text('正在加载人物人像…', 'Loading portraits…')}
            </p>
          ) : (
            <WorkspaceAssetPicker
              workspaceId={workspaceId}
              kind="image"
              label={text('选择人物人像（仅展示人像，第 1 格可直接上传）', 'Pick Portrait (click + to upload)')}
              emptyLabel={text('取消选择', 'Clear')}
              assets={motionModalPortraits}
              value={motionModalCharId}
              onChange={setMotionModalCharId}
              uploadSlot={{
                accept: 'image/png,image/jpeg,image/webp',
                label: text('上传人像', 'Upload Portrait'),
                uploading: motionModalUploadingChar,
                onSelect: (file) => void handleMotionModalUploadPortrait(file)
              }}
            />
          )}

          <Input
            label={text('定妆要求（可选，留空自动重设计穿搭、背景与发型）', 'Styling & Scene (Optional)')}
            placeholder={text('如：奶白蕾丝吊带、现代洞石电梯厅、微卷长发', 'e.g., cream camisole, modern gallery…')}
            value={motionModalStyling}
            onChange={(e) => setMotionModalStyling(e.target.value)}
          />

          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              border: motionModalAutoSchedule ? '1.5px solid #16a34a' : '1px solid var(--color-border, #e2e8f0)',
              background: motionModalAutoSchedule ? 'rgba(22, 163, 74, 0.06)' : 'var(--color-bg, #f8fafc)',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={motionModalAutoSchedule}
              onChange={(e) => setMotionModalAutoSchedule(e.target.checked)}
              style={{ marginTop: 3, accentColor: '#16a34a', width: 16, height: 16 }}
            />
            <div style={{ display: 'grid', gap: 2 }}>
              <strong style={{ fontSize: 13, color: 'var(--color-text, #0f172a)' }}>
                {text('全自动排产（推荐）', 'Full-Auto Production Schedule (Recommended)')}
              </strong>
              <span style={{ fontSize: 12, color: 'var(--color-text-muted, #64748b)' }}>
                {motionModalAutoSchedule
                  ? text('直接入队：后台自动生成 9:16 定妆照并等待 GPU 开机自动跑成片，不打断当前页面浏览。', 'Queues directly without leaving this page: auto-generates 9:16 ref & runs when GPU is online.')
                  : text('取消勾选将跳转到「人物复刻」页面，可先手动预览并确认 9:16 定妆照或人服替换后再排产。', 'Unchecked: opens Character Replicate page to preview the 9:16 ref before scheduling.')}
              </span>
            </div>
          </label>

          {motionModalError ? <p className="ms-inline-error" role="alert" style={{ margin: 0 }}>{motionModalError}</p> : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" disabled={motionModalBusy} onClick={() => setMotionModalItem(null)}>
              {text('取消', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!motionModalCharId || motionModalBusy}
              isLoading={motionModalBusy}
              onClick={() => void handleConfirmMotionModal()}
            >
              {motionModalAutoSchedule
                ? text('确认并加入全自动排产', 'Add to Full-Auto Schedule')
                : text('前往人物复刻页定妆', 'Open Character Replicate')}
            </Button>
          </div>
        </div>
      </div>
    ) : null}
  </div>;
}

function cleanInspirationExcerpt(raw: string, hasSources: boolean) {
  if (!hasSources) return raw.trim();
  const stripped = raw.replace(/\s*https?:\/\/\S+/gi, '').replace(/\s{2,}/g, ' ').replace(/[：:]\s*([。，,.!?！？]|$)/g, '$1').trim();
  return stripped || raw.trim();
}

function formatSourceLabel(url: string, fallback: string): { kind: 'x' | 'github' | 'web'; label: string } {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);
    if ((host === 'x.com' || host === 'twitter.com') && segments[0]) {
      return { kind: 'x', label: `@${segments[0]}` };
    }
    if (host === 'github.com' && segments.length >= 2) {
      return { kind: 'github', label: `${segments[0]}/${segments[1]}` };
    }
    const shortPath = segments[0] ? `/${segments[0]}` : '';
    return { kind: 'web', label: `${host}${shortPath}` };
  } catch {
    return { kind: 'web', label: fallback };
  }
}

function InspirationSourceChips({ sources, zh }: { sources: Array<{ url: string | null; title: string }>; zh: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const hasFullX = sources.some(s => s.url && /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\//i.test(s.url));
  const filtered = sources.filter(s => {
    if (!s.url) return false;
    if (hasFullX && /^https?:\/\/t\.co\//i.test(s.url)) return false;
    return true;
  });
  const list = filtered.length ? filtered : sources;
  const visible = expanded ? list : list.slice(0, 3);
  const hiddenCount = list.length - visible.length;

  return <div className="cw-inspiration-sources">
    {visible.map(source => {
      if (!source.url) return null;
      const chip = formatSourceLabel(source.url, source.title);
      return <a key={source.url} href={source.url} target="_blank" rel="noreferrer" title={source.url}>
        {chip.kind === 'x' ? (
          <svg className="cw-source-chip-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M9.4 6.8 14.5 1h-1.2L8.9 6 5.4 1H1.3l5.3 7.6L1.3 15h1.2l4.7-5.3L10.9 15H15L9.4 6.8Zm-1.6 1.9-.5-.8L3 1.9h1.8l3.5 5 .5.8 4.5 6.4h-1.8L7.8 8.7Z" />
          </svg>
        ) : chip.kind === 'github' ? (
          <svg className="cw-source-chip-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M8 1a7 7 0 0 0-2.2 13.6c.4.1.5-.2.5-.4v-1.4c-2 .4-2.4-.9-2.4-.9-.3-.8-.8-1-.8-1-.7-.4.1-.4.1-.4.7.1 1.1.7 1.1.7.6 1.1 1.7.8 2.1.6.1-.5.3-.8.5-1-1.6-.2-3.3-.8-3.3-3.6 0-.8.3-1.4.8-1.9-.1-.2-.3-.9.1-1.9 0 0 .6-.2 2 .7a7 7 0 0 1 3.6 0c1.4-.9 2-.7 2-.7.4 1 .2 1.7.1 1.9.5.5.8 1.1.8 1.9 0 2.8-1.7 3.4-3.3 3.6.3.2.5.7.5 1.4v2c0 .2.1.5.5.4A7 7 0 0 0 8 1Z" />
          </svg>
        ) : (
          <svg className="cw-source-chip-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <circle cx="8" cy="8" r="6" />
            <path d="M2.5 8h11M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12" />
          </svg>
        )}
        <span>{chip.label}</span>
        <span className="cw-source-chip-arrow" aria-hidden="true">↗</span>
      </a>;
    })}
    {hiddenCount > 0 && (
      <button type="button" className="cw-inspiration-sources__more" onClick={() => setExpanded(true)}>
        +{hiddenCount} {zh ? '个来源' : 'more'}
      </button>
    )}
    {expanded && list.length > 3 && (
      <button type="button" className="cw-inspiration-sources__more" onClick={() => setExpanded(false)}>
        {zh ? '收起' : 'Less'}
      </button>
    )}
  </div>;
}
