import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type { ImportSocialTrendItemInput, SocialTrendingQuery } from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import {
  parseSocialTrendingPayload,
  parseSocialTrendingStats,
  type SocialTrendingPayload,
  type SocialTrendingStats
} from './social-trending.parsers.js';

const tl1TrendingUrl = 'https://tl1.com/trending';
const tl1TrendingApiUrl = 'https://tl1.com/api/trending';
const tl1TrendingStatsUrl = 'https://tl1.com/api/trending/stats';
const cacheTtlMs = 30_000;
const requestTimeoutMs = 8_000;

type SocialTrendingSnapshot = {
  trending: SocialTrendingPayload;
  stats: SocialTrendingStats;
  fetchedAt: string;
};

@Injectable()
export class SocialTrendingService {
  private readonly cache = new Map<string, { expiresAt: number; value: SocialTrendingSnapshot }>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async list(userId: string, workspaceId: string, query: SocialTrendingQuery) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const cacheKey = `${query.page}:${query.pageSize}:${query.hours}:${query.maxFollowers}:${query.minHotCount}`;
    const cached = this.cache.get(cacheKey);
    const snapshot = cached && cached.expiresAt > Date.now() ? cached.value : await this.fetchSnapshot(query);

    if (!cached || cached.expiresAt <= Date.now()) {
      this.cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value: snapshot });
    }

    return {
      ...snapshot.trending,
      stats: snapshot.stats,
      source: {
        id: 'tl1',
        label: 'TL1 趋势热帖',
        url: tl1TrendingUrl,
        status: 'available' as const
      },
      query,
      fetchedAt: snapshot.fetchedAt
    };
  }

  async importAsInspiration(userId: string, input: ImportSocialTrendItemInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.inspirationItem.findFirst({
      where: { workspaceId: input.workspaceId, sourceUrl: input.sourceUrl }
    });
    if (existing) return { provider: 'social_trending_import', created: false, inspirationItem: existing };

    const inspirationItem = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: input.workspaceId,
        sourceType: 'url',
        sourceUrl: input.sourceUrl,
        platform: 'x',
        authorName: input.displayName || `@${input.authorHandle}`,
        title: input.inspirationTitle ?? `${input.displayName || input.authorHandle} 的趋势热帖`,
        content: input.content,
        hook: `${statusLabel(input.status)} · ${input.viewsPerMin.toFixed(1)} 次浏览/分钟`,
        category: '趋势热帖',
        topic: '社交热点',
        tags: ['social-trending', 'x', input.status],
        metricsSnapshot: {
          source: 'tl1',
          tweetId: input.tweetId,
          viewsPerMin: input.viewsPerMin,
          followersCount: input.followersCount,
          viewCount: input.viewCount,
          likeCount: input.likeCount,
          retweetCount: input.retweetCount,
          replyCount: input.replyCount,
          snapshotCount: input.snapshotCount,
          hotCount: input.hotCount,
          publishTime: input.publishTime ?? null,
          lastCheckTime: input.lastCheckTime ?? null
        } as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'social_trending.imported',
        entityType: 'InspirationItem',
        entityId: inspirationItem.id,
        metadata: {
          tweetId: input.tweetId,
          authorHandle: input.authorHandle,
          status: input.status,
          viewsPerMin: input.viewsPerMin
        }
      }
    });

    return { provider: 'social_trending_import', created: true, inspirationItem };
  }

  private async fetchSnapshot(query: SocialTrendingQuery): Promise<SocialTrendingSnapshot> {
    const dataUrl = new URL(tl1TrendingApiUrl);
    dataUrl.searchParams.set('page', String(query.page));
    dataUrl.searchParams.set('pageSize', String(query.pageSize));
    if (query.hours > 0) dataUrl.searchParams.set('hours', String(query.hours));
    if (query.maxFollowers > 0) dataUrl.searchParams.set('maxFans', String(query.maxFollowers));
    if (query.minHotCount > 0) dataUrl.searchParams.set('minHotCount', String(query.minHotCount));

    try {
      const [trendingResponse, statsResult] = await Promise.all([
        fetchJson(dataUrl),
        fetchJson(new URL(tl1TrendingStatsUrl)).catch(() => null)
      ]);
      const trending = parseSocialTrendingPayload(trendingResponse);
      const stats = statsResult
        ? parseSocialTrendingStats(statsResult)
        : deriveStats(trending);

      return { trending, stats, fetchedAt: new Date().toISOString() };
    } catch (error) {
      throw new ServiceUnavailableException(
        error instanceof Error ? `TL1 trend source is temporarily unavailable: ${error.message}` : 'TL1 trend source is unavailable.'
      );
    }
  }
}

async function fetchJson(url: URL) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'MaxSocial/0.1 social trend research' },
    redirect: 'follow',
    signal: AbortSignal.timeout(requestTimeoutMs)
  });
  if (!response.ok) throw new Error(`${url.hostname} returned HTTP ${response.status}.`);
  return response.json() as Promise<unknown>;
}

function deriveStats(trending: SocialTrendingPayload): SocialTrendingStats {
  return {
    burst: trending.items.filter((item) => item.status === 'fire').length,
    rising: trending.items.filter((item) => item.status === 'hot').length,
    stable: trending.items.filter((item) => item.status === 'normal').length,
    cool: trending.items.filter((item) => item.status === 'cooling').length,
    total: trending.total,
    totalAll: trending.total
  };
}

function statusLabel(status: ImportSocialTrendItemInput['status']) {
  if (status === 'fire') return '暴热';
  if (status === 'hot') return '升温';
  if (status === 'cooling') return '冷却';
  if (status === 'stopped') return '停止追踪';
  return '正常';
}
