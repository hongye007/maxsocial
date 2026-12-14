import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { publicGitHubRepository } from '@maxsocial/shared';
import type { GithubTrendingQuery, ImportGithubTrendingItemInput } from '@maxsocial/shared';
import { load } from 'cheerio';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import {
  parseGithubTrendingHtml,
  parseTl1Bootstrap,
  parseTl1Items,
  type GithubTrendingItem,
  type GithubTrendingSource
} from './github-trending.parsers.js';

const githubTrendingUrl = 'https://github.com/trending';
const tl1TrendingUrl = 'https://tl1.com/github-trending';
const tl1ApiUrl = 'https://tl1.com/api/github-trending';
const cacheTtlMs = 5 * 60 * 1000;
const requestTimeoutMs = 8_000;

type SourceStatus = {
  id: GithubTrendingSource;
  label: string;
  url: string;
  status: 'available' | 'unavailable';
  itemCount: number;
  message: string | null;
};

type GithubTrendingSnapshot = {
  items: GithubTrendingItem[];
  latestDate: string | null;
  availableDates: Array<{ date: string; count: number; aiCount: number }>;
  stats: {
    totalProjects: number;
    collectedDays: number;
    aiProjects: number;
  };
  sources: SourceStatus[];
  fetchedAt: string;
};

@Injectable()
export class GithubTrendingService {
  private readonly cache = new Map<string, { expiresAt: number; value: GithubTrendingSnapshot }>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async roundup(period: 'daily' | 'weekly') {
    const snapshot = await this.getSnapshot(period);
    const seen = new Set<string>();
    const candidates = snapshot.items.filter(item => item.sources.includes('github'))
      .sort((a, b) => a.rank - b.rank)
      .flatMap(item => {
        const url = publicGitHubRepository(item.url);
        if (!url || seen.has(url.toLowerCase())) return [];
        seen.add(url.toLowerCase());
        return [{ url, title: item.owner + '/' + item.name, content: item.description || '', githubRank: item.rank,
          totalStars: item.totalStars, starsPeriod: item.starsPeriod }];
      }).slice(0, 10);
    const researchedAll = await Promise.all(candidates.map(async entry => {
      const readme = await readRepositoryOverview(entry.url);
      const excerpt = readme?.excerpt ?? '';
      const isArchived = /^\s*#?\s*this repository has been archived\b/i.test(excerpt);
      const content = entry.content || excerpt.split('\n').map(l => l.trim()).find(l => l.length >= 12) || entry.title;
      return { ...entry, content, readme, isArchived };
    }));
    const active = researchedAll.filter(entry => !entry.isArchived).slice(0, 5);
    const entries = (active.length >= 5 ? active : researchedAll.slice(0, 5)).map(({ isArchived: _ignored, ...rest }) => rest);
    if (entries.length < 5) throw new ServiceUnavailableException('当前 GitHub 官方榜单未提供足够的可核验项目，请稍后重试。');
    return { entries, capturedAt: snapshot.fetchedAt, url: githubTrendingUrl + '?since=' + period };
  }

  async list(userId: string, workspaceId: string, query: GithubTrendingQuery) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const snapshot = await this.getSnapshot(query.period, query.date);
    const search = query.search?.toLocaleLowerCase() ?? '';
    const language = query.language?.toLocaleLowerCase() ?? '';
    const items = snapshot.items
      .filter((item) => !language || item.language?.toLocaleLowerCase() === language)
      .filter((item) => !query.aiOnly || item.isAi)
      .filter((item) => {
        if (!search) return true;
        return [
          item.owner,
          item.name,
          item.description,
          item.mainFunction,
          item.techFeatures,
          item.useCases
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase()
          .includes(search);
      })
      .sort((left, right) => right.starsPeriod - left.starsPeriod)
      .map((item, index) => ({ ...item, rank: index + 1 }));

    const languages = [...new Set(snapshot.items.map((item) => item.language).filter(Boolean) as string[])].sort(
      (left, right) => left.localeCompare(right)
    );

    return {
      ...snapshot,
      items,
      languages,
      query,
      periodLabel: query.period === 'daily' ? 'today' : query.period === 'weekly' ? 'this week' : 'this month'
    };
  }

  async importAsInspiration(userId: string, input: ImportGithubTrendingItemInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.inspirationItem.findFirst({
      where: { workspaceId: input.workspaceId, sourceUrl: input.url }
    });

    if (existing) {
      return { provider: 'github_trending_import', created: false, inspirationItem: existing };
    }

    const content = [
      input.description,
      input.mainFunction ? `功能：${input.mainFunction}` : '',
      input.techFeatures ? `技术：${input.techFeatures}` : '',
      input.useCases ? `场景：${input.useCases}` : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    const inspirationItem = await this.prisma.inspirationItem.create({
      data: {
        workspaceId: input.workspaceId,
        sourceType: 'url',
        sourceUrl: input.url,
        authorName: input.owner,
        title: input.inspirationTitle ?? `${input.owner}/${input.name}`,
        content: content || `${input.owner}/${input.name} entered GitHub Trending.`,
        hook: `${input.owner}/${input.name} 获得 ${input.starsPeriod} 个${periodLabel(input.period)} Star。`,
        category: 'GitHub Trending',
        topic: input.isAi ? 'AI 开源项目' : '开源项目',
        tags: ['github-trending', input.period, ...(input.isAi ? ['ai'] : []), ...(input.language ? [input.language] : [])],
        metricsSnapshot: {
          period: input.period,
          date: input.date ?? null,
          starsPeriod: input.starsPeriod,
          totalStars: input.totalStars,
          sources: input.sources
        } as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'github_trending.imported',
        entityType: 'InspirationItem',
        entityId: inspirationItem.id,
        metadata: {
          repository: `${input.owner}/${input.name}`,
          period: input.period,
          starsPeriod: input.starsPeriod,
          sources: input.sources
        }
      }
    });

    return { provider: 'github_trending_import', created: true, inspirationItem };
  }

  private async getSnapshot(period: GithubTrendingQuery['period'], date?: string) {
    const cacheKey = `${period}:${date ?? 'current'}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const [githubResult, tl1Result] = await Promise.allSettled([
      date ? Promise.resolve([]) : this.fetchGithub(period),
      this.fetchTl1(date)
    ]);

    const githubItems = githubResult.status === 'fulfilled' ? githubResult.value : [];
    const tl1Data = tl1Result.status === 'fulfilled' ? tl1Result.value : null;
    const tl1Items = tl1Data?.items ?? [];

    if (githubItems.length === 0 && tl1Items.length === 0) {
      throw new ServiceUnavailableException('GitHub Trending sources are temporarily unavailable.');
    }

    const items = mergeItems(githubItems, tl1Items, period === 'daily' || Boolean(date));
    const sources: SourceStatus[] = [
      {
        id: 'github',
        label: 'GitHub Trending',
        url: githubTrendingUrl,
        status: githubResult.status === 'fulfilled' && githubItems.length > 0 ? 'available' : 'unavailable',
        itemCount: githubItems.length,
        message: githubResult.status === 'rejected' ? errorMessage(githubResult.reason) : null
      },
      {
        id: 'tl1',
        label: 'TL1 GitHub 榜',
        url: tl1TrendingUrl,
        status: tl1Data ? 'available' : 'unavailable',
        itemCount: tl1Items.length,
        message: tl1Result.status === 'rejected' ? errorMessage(tl1Result.reason) : null
      }
    ];

    const bootstrap = tl1Data?.bootstrap ?? null;
    const value: GithubTrendingSnapshot = {
      items,
      latestDate: date ?? bootstrap?.stats.latestDate ?? null,
      availableDates: bootstrap?.dates.slice(0, 90) ?? [],
      stats: {
        totalProjects: bootstrap?.stats.total ?? items.length,
        collectedDays: bootstrap?.stats.dates ?? 1,
        aiProjects: bootstrap?.stats.aiCount ?? items.filter((item) => item.isAi).length
      },
      sources,
      fetchedAt: new Date().toISOString()
    };

    this.cache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value });
    return value;
  }

  private async fetchGithub(period: GithubTrendingQuery['period']) {
    const url = new URL(githubTrendingUrl);
    url.searchParams.set('since', period);
    const response = await fetchWithTimeout(url);
    return parseGithubTrendingHtml(await response.text());
  }

  private async fetchTl1(date?: string) {
    const landingResponse = await fetchWithTimeout(new URL(tl1TrendingUrl));
    const bootstrap = parseTl1Bootstrap(await landingResponse.text());
    const selectedDate = date ?? bootstrap.stats.latestDate;
    const apiUrl = new URL(tl1ApiUrl);
    apiUrl.searchParams.set('sort', 'starsPeriod');
    apiUrl.searchParams.set('dir', 'desc');
    apiUrl.searchParams.set('date', selectedDate);
    apiUrl.searchParams.set('page', '1');
    apiUrl.searchParams.set('pageSize', '100');
    const apiResponse = await fetchWithTimeout(apiUrl);
    const payload = (await apiResponse.json()) as unknown;
    return { bootstrap, items: parseTl1Items(payload) };
  }
}

async function readRepositoryOverview(repoUrl: string) {
  try {
    const response = await fetch(repoUrl, {
      headers: { accept: 'text/html', 'user-agent': 'MaxSocial/0.1 GitHub research' },
      redirect: 'error',
      signal: AbortSignal.timeout(6_000)
    });
    if (!response.ok) return null;
    const $ = load(await response.text());
    const readme = $('article.markdown-body').first();
    readme.find('pre, script, style, svg, img').remove();
    const excerpt = readme.find('p, li, h2, h3').toArray()
      .map(element => $(element).text().replace(/\s+/g, ' ').trim())
      .filter(Boolean).join('\n').slice(0, 3200);
    return excerpt ? { url: repoUrl + '#readme', excerpt, capturedAt: new Date().toISOString() } : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: URL) {
  const response = await fetch(url, {
    headers: {
      accept: 'text/html,application/json',
      'user-agent': 'MaxSocial/0.1 GitHub Trending research'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(requestTimeoutMs)
  });

  if (!response.ok) {
    throw new Error(`${url.hostname} returned HTTP ${response.status}.`);
  }

  return response;
}

function mergeItems(githubItems: GithubTrendingItem[], tl1Items: GithubTrendingItem[], appendTl1: boolean) {
  const tl1ByUrl = new Map(tl1Items.map((item) => [normalizeRepositoryUrl(item.url), item]));
  const merged = githubItems.map((item) => {
    const enhancement = tl1ByUrl.get(normalizeRepositoryUrl(item.url));
    if (!enhancement) return item;
    tl1ByUrl.delete(normalizeRepositoryUrl(item.url));
    return {
      ...item,
      date: enhancement.date,
      mainFunction: enhancement.mainFunction,
      techFeatures: enhancement.techFeatures,
      useCases: enhancement.useCases,
      isAi: item.isAi || enhancement.isAi,
      importedAt: enhancement.importedAt,
      sources: ['github', 'tl1'] as GithubTrendingSource[]
    };
  });

  if (appendTl1) merged.push(...tl1ByUrl.values());
  return merged.sort((left, right) => right.starsPeriod - left.starsPeriod);
}

function normalizeRepositoryUrl(value: string) {
  return value.replace(/\/$/, '').toLocaleLowerCase();
}

function errorMessage(value: unknown) {
  return value instanceof Error ? value.message : 'Unknown source error.';
}

function periodLabel(period: ImportGithubTrendingItemInput['period']) {
  return period === 'daily' ? '今日' : period === 'weekly' ? '本周' : '本月';
}
