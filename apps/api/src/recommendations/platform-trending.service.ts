import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  ImportPlatformTrendItemInput,
  PlatformTrendingPlatform,
  PlatformTrendingQuery
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import {
  parseDouyinBillboardPayload,
  parseGenericTrendFeedPayload,
  parseInvidiousTrendingPayload,
  parseYouTubeDataApiPayload,
  type PlatformTrendItem,
  type PlatformTrendingPayload
} from './platform-trending.parsers.js';

const douyinBillboardUrl = 'https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/';
const youtubeDataApiTrendingUrl = 'https://www.googleapis.com/youtube/v3/videos';
const invidiousFallbackHosts = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be'
];
const cacheTtlMs = 5 * 60_000;
const requestTimeoutMs = 8_000;

export type PlatformTrendingResponse = {
  platform: PlatformTrendingPlatform;
  status: 'available' | 'unconfigured' | 'unavailable';
  message: string | null;
  source: {
    id: string;
    label: string;
    url: string | null;
    retrievalMethod: 'official_api' | 'public_chart' | 'third_party_api' | 'none';
  };
  updatedAt: string | null;
  fetchedAt: string;
  total: number;
  items: PlatformTrendItem[];
};

type CachedEntry = {
  expiresAt: number;
  value: PlatformTrendingResponse;
};

@Injectable()
export class PlatformTrendingService {
  private readonly cache = new Map<string, CachedEntry>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async list(userId: string, workspaceId: string, query: PlatformTrendingQuery): Promise<PlatformTrendingResponse> {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const region = (query.region ?? 'US').toUpperCase();
    const cacheKey = `${query.platform}:${region}`;
    const cached = this.cache.get(cacheKey);
    const snapshot = cached && cached.expiresAt > Date.now()
      ? cached.value
      : await this.fetchPlatformSnapshot(query.platform, region);

    if (snapshot.status === 'available' && (!cached || cached.expiresAt <= Date.now())) {
      this.cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value: snapshot });
    }

    const search = query.search?.trim().toLowerCase() ?? '';
    const filtered = search
      ? snapshot.items.filter((item) =>
          [item.title, item.summary, item.authorName, ...item.hashtags]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(search)
        )
      : snapshot.items;

    return {
      ...snapshot,
      total: filtered.length,
      items: filtered.slice(0, query.limit)
    };
  }

  async importAsInspiration(userId: string, input: ImportPlatformTrendItemInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.inspirationItem.findFirst({
      where: { workspaceId: input.workspaceId, sourceUrl: input.sourceUrl, archivedAt: null }
    });
    if (existing) {
      return { provider: 'platform_trending_import' as const, created: false, inspirationItem: existing };
    }

    const tags = Array.from(
      new Set([
        'platform-trending',
        input.platform,
        ...input.hashtags.map((tag) => tag.replace(/^#/, '').slice(0, 40)).filter(Boolean)
      ])
    ).slice(0, 12);

    const hook = input.heatValue
      ? `${platformDisplayName(input.platform)} · ${input.heatLabel ?? '热度'} ${input.heatValue.toLocaleString('zh-CN')}`
      : `${platformDisplayName(input.platform)} 热门榜单`;

    const inspirationItem = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: input.workspaceId,
        sourceType: 'url',
        sourceUrl: input.sourceUrl,
        platform: input.platform,
        authorName: input.authorName ?? undefined,
        title: (input.inspirationTitle ?? input.title).slice(0, 200),
        content: (input.summary || input.title).slice(0, 5000),
        hook: hook.slice(0, 500),
        category: `${platformDisplayName(input.platform)}热榜`,
        topic: input.hashtags[0]?.slice(0, 120) ?? '平台热点',
        tags,
        metricsSnapshot: {
          source: 'platform_trending',
          platform: input.platform,
          externalId: input.externalId,
          heatValue: input.heatValue ?? null,
          heatLabel: input.heatLabel ?? null,
          coverUrl: input.coverUrl ?? null,
          ...(input.metrics ?? {})
        } as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'platform_trending.imported',
        entityType: 'InspirationItem',
        entityId: inspirationItem.id,
        metadata: {
          platform: input.platform,
          externalId: input.externalId,
          sourceUrl: input.sourceUrl
        }
      }
    });

    return { provider: 'platform_trending_import' as const, created: true, inspirationItem };
  }

  private async fetchPlatformSnapshot(
    platform: PlatformTrendingPlatform,
    region: string
  ): Promise<PlatformTrendingResponse> {
    const fetchedAt = new Date().toISOString();

    if (platform === 'douyin') {
      const customUrl = process.env.DOUYIN_TRENDING_API_URL?.trim();
      if (customUrl) {
        return this.fetchCustomFeed(platform, customUrl, process.env.DOUYIN_TRENDING_API_KEY?.trim(), '抖音第三方榜单', fetchedAt);
      }
      try {
        const payload = await fetchJson(douyinBillboardUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Referer: 'https://www.douyin.com/hot'
          }
        });
        const parsed = parseDouyinBillboardPayload(payload);
        return {
          platform,
          status: 'available',
          message: null,
          source: {
            id: 'douyin-hotsearch',
            label: '抖音热点榜',
            url: 'https://www.douyin.com/hot',
            retrievalMethod: 'public_chart'
          },
          updatedAt: parsed.updatedAt,
          fetchedAt,
          total: parsed.total,
          items: parsed.items
        };
      } catch (caught) {
        return unavailableResponse(
          platform,
          'douyin-hotsearch',
          '抖音热点榜',
          'https://www.douyin.com/hot',
          caught instanceof Error ? caught.message : '抖音热点榜暂不可用，请稍后重试。',
          fetchedAt
        );
      }
    }

    if (platform === 'youtube') {
      const apiKey = process.env.YOUTUBE_API_KEY?.trim();
      if (apiKey) {
        try {
          const url = new URL(youtubeDataApiTrendingUrl);
          url.searchParams.set('part', 'snippet,statistics');
          url.searchParams.set('chart', 'mostPopular');
          url.searchParams.set('regionCode', region);
          url.searchParams.set('maxResults', '30');
          url.searchParams.set('key', apiKey);
          const payload = await fetchJson(url.toString());
          const parsed = parseYouTubeDataApiPayload(payload);
          return {
            platform,
            status: 'available',
            message: null,
            source: {
              id: 'youtube-data-api',
              label: `YouTube 官方热门 (${region})`,
              url: 'https://www.youtube.com/feed/trending',
              retrievalMethod: 'official_api'
            },
            updatedAt: parsed.updatedAt,
            fetchedAt,
            total: parsed.total,
            items: parsed.items
          };
        } catch {
          // Fall through to public mirror or graceful unavailable state.
        }
      }

      const customUrl = process.env.YOUTUBE_TRENDING_API_URL?.trim();
      if (customUrl) {
        return this.fetchCustomFeed(platform, customUrl, process.env.YOUTUBE_TRENDING_API_KEY?.trim(), 'YouTube 第三方榜单', fetchedAt);
      }

      for (const host of invidiousFallbackHosts) {
        try {
          const payload = await fetchJson(`${host}/api/v1/trending?region=${encodeURIComponent(region)}`, {
            timeoutMs: 5_000
          });
          const parsed = parseInvidiousTrendingPayload(payload);
          if (parsed.items.length > 0) {
            return {
              platform,
              status: 'available',
              message: null,
              source: {
                id: 'youtube-public-chart',
                label: `YouTube 公开热门 (${region})`,
                url: 'https://www.youtube.com/feed/trending',
                retrievalMethod: 'public_chart'
              },
              updatedAt: parsed.updatedAt,
              fetchedAt,
              total: parsed.total,
              items: parsed.items
            };
          }
        } catch {
          continue;
        }
      }

      return {
        platform,
        status: 'unconfigured',
        message: '当前网络无法直连公开 YouTube 热门镜像。请在服务端配置 YOUTUBE_API_KEY（免费 YouTube Data API v3）获取稳定官方热门视频榜，或使用「链接解析」直接导入 YouTube 视频。',
        source: {
          id: 'youtube-data-api',
          label: 'YouTube Data API v3',
          url: 'https://www.youtube.com/feed/trending',
          retrievalMethod: 'none'
        },
        updatedAt: null,
        fetchedAt,
        total: 0,
        items: []
      };
    }

    if (platform === 'tiktok') {
      const customUrl = process.env.TIKTOK_TRENDING_API_URL?.trim();
      if (customUrl) {
        return this.fetchCustomFeed(platform, customUrl, process.env.TIKTOK_TRENDING_API_KEY?.trim(), 'TikTok 第三方榜单', fetchedAt);
      }
      return {
        platform,
        status: 'unconfigured',
        message: 'TikTok 热门榜单尚未配置第三方数据源（可配置环境变量 TIKTOK_TRENDING_API_URL 接入 Creative Center / Apify / 商业数据 API），你也可以先使用「链接解析」直接录入 TikTok 短视频。',
        source: {
          id: 'tiktok-unconfigured',
          label: 'TikTok Creative Center / 第三方源',
          url: 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/pc/en',
          retrievalMethod: 'none'
        },
        updatedAt: null,
        fetchedAt,
        total: 0,
        items: []
      };
    }

    const xhsCustomUrl = process.env.XHS_TRENDING_API_URL?.trim();
    if (xhsCustomUrl) {
      return this.fetchCustomFeed(platform, xhsCustomUrl, process.env.XHS_TRENDING_API_KEY?.trim(), '小红书第三方榜单', fetchedAt);
    }
    return {
      platform,
      status: 'unconfigured',
      message: '小红书暂无免登录的稳定公开爆款榜，可配置环境变量 XHS_TRENDING_API_URL 接入商业数据 API；日常刷到的好笔记可直接用「链接解析」一键录入灵感库。',
      source: {
        id: 'xiaohongshu-unconfigured',
        label: '小红书第三方数据源',
        url: 'https://www.xiaohongshu.com/explore',
        retrievalMethod: 'none'
      },
      updatedAt: null,
      fetchedAt,
      total: 0,
      items: []
    };
  }

  private async fetchCustomFeed(
    platform: PlatformTrendingPlatform,
    url: string,
    apiKey: string | undefined,
    label: string,
    fetchedAt: string
  ): Promise<PlatformTrendingResponse> {
    try {
      const payload = await fetchJson(url, {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined
      });
      const parsed: PlatformTrendingPayload = parseGenericTrendFeedPayload(platform, payload);
      return {
        platform,
        status: 'available',
        message: null,
        source: {
          id: `${platform}-custom-api`,
          label,
          url,
          retrievalMethod: 'third_party_api'
        },
        updatedAt: parsed.updatedAt,
        fetchedAt,
        total: parsed.total,
        items: parsed.items
      };
    } catch (caught) {
      return unavailableResponse(
        platform,
        `${platform}-custom-api`,
        label,
        url,
        caught instanceof Error ? caught.message : `${label}暂不可用。`,
        fetchedAt
      );
    }
  }
}

function unavailableResponse(
  platform: PlatformTrendingPlatform,
  id: string,
  label: string,
  url: string,
  message: string,
  fetchedAt: string
): PlatformTrendingResponse {
  return {
    platform,
    status: 'unavailable',
    message,
    source: { id, label, url, retrievalMethod: 'public_chart' },
    updatedAt: null,
    fetchedAt,
    total: 0,
    items: []
  };
}

function platformDisplayName(platform: PlatformTrendingPlatform): string {
  if (platform === 'douyin') return '抖音';
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'tiktok') return 'TikTok';
  return '小红书';
}

async function fetchJson(
  url: string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {}
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? requestTimeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...(options.headers ?? {})
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
