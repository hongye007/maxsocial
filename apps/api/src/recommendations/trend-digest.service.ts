import { ConflictException, Inject, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { GithubTrendingService } from './github-trending.service.js';
import { PlatformTrendingService } from './platform-trending.service.js';
import { SocialTrendingService } from './social-trending.service.js';
import { RecommendationService } from './recommendation.service.js';

const key = 'trends.digest';
const editors = ['owner', 'admin', 'editor', 'operator'] as const;
const leaseMs = 5 * 60_000;

export const TREND_RADAR_SOURCES = ['douyin', 'github', 'x', 'youtube', 'hn'] as const;
export type TrendRadarSource = (typeof TREND_RADAR_SOURCES)[number];

export type TrendRadarFinding = {
  source: TrendRadarSource;
  title: string;
  url: string;
  summary: string;
  rank: number;
  signal: number;
  metricLabel?: string;
  matchedAreas?: string[];
};

export type TrendRadarAngle = {
  title: string;
  format: string;
  hook: string;
};

export type TrendRadarCluster = {
  id: string;
  topic: string;
  heatLevel: 'explosive' | 'rising' | 'steady';
  heatLabel: string;
  whyNow: string;
  summary: string;
  sources: TrendRadarSource[];
  matchedAreas?: string[];
  angles: TrendRadarAngle[];
  evidence: Array<{ source: TrendRadarSource; title: string; url: string; signal: number }>;
};

export type TrendRadarSchedule = {
  enabled: boolean;
  intervalHours: number;
  sources: TrendRadarSource[];
  focusAreas?: string[];
  keywords?: string[];
};

export type TrendRadarDigest = {
  schedule: TrendRadarSchedule;
  actor?: string;
  nextRunAt?: string;
  runningSince?: string;
  lastRunAt?: string;
  results?: {
    source: TrendRadarSource;
    status: 'available' | 'unavailable';
    items: TrendRadarFinding[];
    fetchedAt?: string;
  }[];
  trends?: TrendRadarCluster[];
  analyzedAt?: string;
};

const DEFAULT_FOCUS_AREAS = ['AI 与大模型', '科技与开源', '商业与效率'];

const FOCUS_AREA_LEXICON: Record<string, RegExp> = {
  'AI 与大模型': /\b(ai|llm|gpt|openai|claude|anthropic|gemini|deepseek|qwen|llama|mistral|agent|agents|mcp|rag|cursor|copilot|sora|veo|kling|seedance|midjourney|diffusion|transformer|neural|inference|benchmark|vllm|ollama|comfyui|multimodal|token|prompt)\b|人工智能|大模型|智能体|算力|具身智能|机器人|豆包|通义|文心|混元|可灵|即梦|开源模型|多模态|推理模型/i,
  '科技与开源': /\b(github|open[- ]?source|linux|rust|python|typescript|javascript|react|next\.?js|docker|kubernetes|k8s|postgres|sqlite|wasm|gpu|nvidia|cuda|apple|silicon|chip|semiconductor|cloud|browser|compiler|framework|sdk|cli|api|dev|developer|programming|software|code|coding|security|kernel|database)\b|开源|编程|代码|芯片|半导体|英伟达|华为|苹果|特斯拉|科技|软件|硬件|极客|开发者|云原生|框架|算法/i,
  '商业与效率': /\b(saas|startup|revenue|arr|mrr|funding|ipo|market|economy|stock|finance|business|productivity|workflow|automation|notion|linear|figma|stripe|shopify|ecommerce|growth|monetize|pricing|vc|valuation)\b|商业|财经|股市|美股|基金|赚钱|变现|增长|效率|工作流|自动化|创业|融资|裁员|职场|副业|电商|消费|财报|估值|垄断|行业/i,
  '独立开发与出海': /\b(indie|solopreneur|micro[- ]?saas|side[- ]?project|buildinpublic|producthunt|launch|ship|global|overseas|stripe|lemonsqueezy|seo|traffic|conversion|ugc|tiktok)\b|独立开发|一人公司|出海|海外|个人开发者|副业|产品上线|冷启动|获客|留存|变现/i,
  '影视与设计美学': /\b(cinema|film|movie|video|3d|blender|metal|shader|webgl|three\.?js|motion|animation|design|ui|ux|typography|editorial|color|lighting|render|photography|camera|aesthetic|vfx|remotion|gsap)\b|电影|影视|剪辑|摄影|构图|光影|调色|动画|动效|视觉|设计|审美|海报|封面|美学|镜头|运镜|短片|纪录片/i,
  '热点与社会观点': /热点|争议|热议|真相|现象|社会|教育|房价|就业|消费|年轻|趋势|反转|爆料|测评|实测|对比|盘点|深度|揭秘/i
};

// Hard-exclude official political propaganda / celebrity gossip unless user explicitly chose general social/politics.
const NON_TECH_NOISE_RE = /习近平|总书记|重要指示|中央政治局|国务院常务|全国两会|外交部回应|国防部|解放军|省委书记|市委书记|官宣恋情|离婚传闻|明星八卦|娱记爆料|热搜第一.*恋情/i;

function matchFocusAreas(item: Pick<TrendRadarFinding, 'title' | 'summary' | 'source'>, schedule: TrendRadarSchedule): string[] {
  const text = `${item.title} ${item.summary}`;
  const areas = schedule.focusAreas?.length ? schedule.focusAreas : DEFAULT_FOCUS_AREAS;
  const allowGeneralSocial = areas.includes('热点与社会观点');

  if (!allowGeneralSocial && NON_TECH_NOISE_RE.test(text)) {
    return [];
  }

  const matched = new Set<string>();
  for (const area of areas) {
    const rx = FOCUS_AREA_LEXICON[area];
    if (rx && rx.test(text)) {
      matched.add(area);
    }
  }

  // Custom user keywords always match
  for (const kw of schedule.keywords ?? []) {
    const clean = kw.trim().toLowerCase();
    if (clean && text.toLowerCase().includes(clean)) {
      matched.add(kw.trim());
    }
  }

  // GitHub repos inherently belong to 科技与开源 when that area is selected
  if (item.source === 'github' && areas.includes('科技与开源') && matched.size === 0) {
    matched.add('科技与开源');
  }

  return [...matched];
}

@Injectable()
export class TrendDigestService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly logger = new Logger(TrendDigestService.name);

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService,
    @Inject(GithubTrendingService) private readonly github: GithubTrendingService,
    @Inject(PlatformTrendingService) private readonly platformTrending: PlatformTrendingService,
    @Inject(SocialTrendingService) private readonly social: SocialTrendingService,
    @Inject(RecommendationService) private readonly recommendations: RecommendationService
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), 30_000);
    this.timer.unref();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  private defaults(): TrendRadarDigest {
    return {
      schedule: {
        enabled: false,
        intervalHours: 6,
        sources: ['douyin', 'github', 'x', 'hn'],
        focusAreas: [...DEFAULT_FOCUS_AREAS],
        keywords: []
      }
    };
  }

  private normalizeDigest(raw?: TrendRadarDigest): TrendRadarDigest {
    if (!raw?.schedule) return this.defaults();
    const validSources = (raw.schedule.sources ?? []).filter((s): s is TrendRadarSource =>
      (TREND_RADAR_SOURCES as readonly string[]).includes(s)
    );
    return {
      ...raw,
      schedule: {
        enabled: Boolean(raw.schedule.enabled),
        intervalHours: Number(raw.schedule.intervalHours) || 6,
        sources: validSources.length ? validSources : ['douyin', 'github', 'x', 'hn'],
        focusAreas: raw.schedule.focusAreas?.length ? raw.schedule.focusAreas : [...DEFAULT_FOCUS_AREAS],
        keywords: raw.schedule.keywords ?? []
      }
    };
  }

  private async row(workspaceId: string) {
    return this.db.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
  }

  async read(user: string, workspaceId: string) {
    await this.access.requireMembership(user, workspaceId);
    const digest = this.normalizeDigest((await this.row(workspaceId))?.value as TrendRadarDigest | undefined);
    const { actor, ...result } = digest;
    return result;
  }

  async configure(user: string, workspaceId: string, schedule: TrendRadarSchedule) {
    await this.access.requireRole(user, workspaceId, [...editors]);
    const row = await this.row(workspaceId);
    const previous = this.normalizeDigest(row?.value as TrendRadarDigest | undefined);
    if (this.isRunning(previous)) throw new ConflictException('热点雷达正在扫描中，请稍候。');
    const { runningSince, ...rest } = previous;
    const cleanSchedule: TrendRadarSchedule = {
      enabled: Boolean(schedule.enabled),
      intervalHours: Math.max(1, Math.min(168, Math.round(schedule.intervalHours || 6))),
      sources: schedule.sources,
      focusAreas: (schedule.focusAreas ?? DEFAULT_FOCUS_AREAS).slice(0, 8),
      keywords: (schedule.keywords ?? []).map(k => k.trim()).filter(Boolean).slice(0, 12)
    };
    const value = this.json({
      ...rest,
      schedule: cleanSchedule,
      actor: user,
      nextRunAt: cleanSchedule.enabled ? new Date(Date.now() + cleanSchedule.intervalHours * 3600_000).toISOString() : undefined
    });
    if (row) {
      const changed = await this.db.systemSetting.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { value } });
      if (!changed.count) throw new ConflictException('雷达配置已被更新，请刷新后重试。');
    } else {
      await this.db.systemSetting.create({ data: { workspaceId, scope: 'workspace:' + workspaceId, key, value } });
    }
    return this.read(user, workspaceId);
  }

  async run(user: string, workspaceId: string) {
    await this.access.requireRole(user, workspaceId, [...editors]);
    const row = await this.row(workspaceId) ?? await this.db.systemSetting.upsert({
      where: { workspaceId_key: { workspaceId, key } }, update: {},
      create: { workspaceId, scope: 'workspace:' + workspaceId, key, value: this.json(this.defaults()) }
    });
    if (!await this.collect(row, user)) throw new ConflictException('热点雷达正在扫描中，请等待本轮完成。');
    return this.read(user, workspaceId);
  }

  async saveFinding(user: string, workspaceId: string, payload: { url: string; title?: string; summary?: string; source?: string }) {
    await this.access.requireRole(user, workspaceId, [...editors]);
    const digest = this.normalizeDigest((await this.row(workspaceId))?.value as TrendRadarDigest | undefined);
    const finding = digest.results?.flatMap(source => source.items).find(item => item.url === payload.url);
    const title = (finding?.title ?? payload.title ?? '').trim();
    const summary = (finding?.summary ?? payload.summary ?? title).trim();
    const source = finding?.source ?? (payload.source as TrendRadarSource | undefined) ?? 'github';
    if (!title) throw new NotFoundException('该热点条目已过期，请重新扫描。');
    const existing = await this.db.inspirationItem.findFirst({ where: { workspaceId, sourceUrl: payload.url, archivedAt: null } });
    if (existing) return existing;
    return this.recommendations.createInspirationItem(user, {
      workspaceId,
      sourceType: 'url',
      sourceUrl: payload.url,
      title: title.slice(0, 200),
      content: summary || title,
      tags: ['trend-radar', source],
      ...(source === 'x' || source === 'douyin' || source === 'youtube' ? { platform: source } : {})
    });
  }

  private json(digest: TrendRadarDigest): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(digest));
  }

  private isRunning(digest: TrendRadarDigest) {
    return Boolean(digest.runningSince && Date.now() - Date.parse(digest.runningSince) < leaseMs);
  }

  private async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const rows = await this.db.systemSetting.findMany({ where: { key, workspaceId: { not: null } } });
      for (const row of rows) {
        const digest = this.normalizeDigest(row.value as TrendRadarDigest);
        if (!digest.schedule.enabled || !digest.actor || !digest.nextRunAt || Date.parse(digest.nextRunAt) > Date.now()) continue;
        await this.collect(row, digest.actor).catch(() => this.logger.warn('Scheduled trend radar scan failed.'));
      }
    } catch {
      this.logger.warn('Unable to check scheduled trend radar scans.');
    } finally { this.sweeping = false; }
  }

  private async fetchHackerNews(): Promise<TrendRadarFinding[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const idsRes = await fetch('https://hacker-news.firebaseio.com/v0/topstories.json', { signal: controller.signal });
      if (!idsRes.ok) return [];
      const ids = ((await idsRes.json()) as number[]).slice(0, 20);
      const stories = await Promise.all(
        ids.map(async (id, idx) => {
          try {
            const res = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, { signal: controller.signal });
            if (!res.ok) return null;
            const item = (await res.json()) as { title?: string; url?: string; score?: number; descendants?: number };
            if (!item?.title) return null;
            return {
              source: 'hn' as const,
              title: item.title.slice(0, 140),
              url: item.url || `https://news.ycombinator.com/item?id=${id}`,
              summary: `${item.title}（${item.score ?? 0} 赞 · ${item.descendants ?? 0} 讨论）`,
              rank: idx + 1,
              signal: item.score ?? 0,
              metricLabel: 'points'
            };
          } catch {
            return null;
          }
        })
      );
      return stories.filter((s): s is NonNullable<typeof s> => Boolean(s)).slice(0, 16);
    } finally {
      clearTimeout(timer);
    }
  }

  private async collect(row: NonNullable<Awaited<ReturnType<TrendDigestService['row']>>>, user: string) {
    const digest = this.normalizeDigest(row.value as TrendRadarDigest);
    if (!row.workspaceId || this.isRunning(digest)) return false;
    const workspaceId = row.workspaceId;
    await this.access.requireRole(user, workspaceId, [...editors]);
    const runningSince = new Date().toISOString();
    const claim = await this.db.systemSetting.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt }, data: { value: this.json({ ...digest, runningSince }) }
    });
    if (!claim.count) return false;

    const results = await Promise.all(digest.schedule.sources.map(async source => {
      try {
        if (source === 'github') {
          const data = await this.github.list(user, workspaceId, { period: 'daily', aiOnly: false });
          return {
            source,
            status: data.sources.some(item => item.status === 'available') ? 'available' : 'unavailable',
            fetchedAt: data.fetchedAt,
            items: data.items.slice(0, 14).map(item => ({
              source,
              title: `${item.owner}/${item.name}`,
              url: item.url,
              summary: item.mainFunction || item.description,
              rank: item.rank,
              signal: item.starsPeriod,
              metricLabel: '新增星标'
            }))
          } as const;
        }
        if (source === 'douyin' || source === 'youtube') {
          const data = await this.platformTrending.list(user, workspaceId, {
            platform: source,
            region: source === 'douyin' ? 'CN' : 'US',
            limit: 25
          });
          return {
            source,
            status: data.status === 'available' ? 'available' : 'unavailable',
            fetchedAt: data.fetchedAt,
            items: data.items.slice(0, 25).map((item, idx) => ({
              source,
              title: item.title.slice(0, 120),
              url: item.url,
              summary: item.summary || item.title,
              rank: item.rank ?? idx + 1,
              signal: item.heatValue ?? 0,
              metricLabel: source === 'douyin' ? '热度' : '播放'
            }))
          } as const;
        }
        if (source === 'hn') {
          const items = await this.fetchHackerNews();
          return {
            source,
            status: items.length > 0 ? 'available' : 'unavailable',
            fetchedAt: new Date().toISOString(),
            items
          } as const;
        }
        const data = await this.social.list(user, workspaceId, { page: 1, pageSize: 15, hours: 0, maxFollowers: 0, minHotCount: 0 });
        return {
          source,
          status: data.items.length > 0 ? 'available' : 'unavailable',
          fetchedAt: data.fetchedAt,
          items: data.items.slice(0, 15).map(item => ({
            source,
            title: item.content.trim().slice(0, 110) || '@' + item.authorHandle,
            url: item.url,
            summary: item.content.slice(0, 800),
            rank: item.rank,
            signal: item.viewsPerMin,
            metricLabel: '浏览/分'
          }))
        } as const;
      } catch (err) {
        this.logger.warn(`Trend radar source ${source} failed: ${(err as Error).message}`);
        return { source, status: 'unavailable' as const, items: [] as TrendRadarFinding[] };
      }
    }));

    // Tag & filter findings by the user's selected focusAreas + keywords so off-topic noise (e.g. politics/gossip) is stripped.
    const filteredResults = results.map(result => {
      const tagged = result.items.map(item => ({
        ...item,
        matchedAreas: matchFocusAreas(item, digest.schedule)
      }));
      const matched = tagged.filter(item => item.matchedAreas.length > 0);
      return { ...result, items: matched.slice(0, 10) };
    });

    const allFindings = filteredResults.flatMap(r => r.items);
    const trends = await this.synthesizeTrends(allFindings, digest.schedule);
    const lastRunAt = new Date().toISOString();

    await this.db.systemSetting.updateMany({
      where: { id: row.id, value: { path: ['runningSince'], equals: runningSince } },
      data: {
        value: this.json({
          ...digest,
          runningSince: undefined,
          lastRunAt,
          analyzedAt: lastRunAt,
          results: filteredResults.map(result => ({ ...result, items: [...result.items] })),
          trends,
          nextRunAt: digest.schedule.enabled ? new Date(Date.now() + digest.schedule.intervalHours * 3600_000).toISOString() : undefined
        })
      }
    });
    return true;
  }

  private async synthesizeTrends(findings: TrendRadarFinding[], schedule: TrendRadarSchedule): Promise<TrendRadarCluster[]> {
    if (!findings.length) return [];
    const llmClusters = await this.synthesizeWithLlm(findings, schedule).catch(err => {
      this.logger.warn(`Trend radar LLM analysis fallback: ${(err as Error).message}`);
      return null;
    });
    if (llmClusters?.length) return llmClusters;
    return this.buildFallbackClusters(findings);
  }

  private async synthesizeWithLlm(findings: TrendRadarFinding[], schedule: TrendRadarSchedule): Promise<TrendRadarCluster[] | null> {
    const rawBase = process.env.ATOMFLOW_URL?.trim() || process.env.OPENAI_BASE_URL?.trim();
    const apiKey = process.env.ATOMFLOW_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return null;
    const base = rawBase
      ? (rawBase.endsWith('/v1') ? rawBase : `${rawBase.replace(/\/+$/, '')}/v1`)
      : 'https://api.openai.com/v1';
    const model = process.env.TREND_RADAR_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';

    const focusLine = [
      ...(schedule.focusAreas ?? []),
      ...(schedule.keywords ?? [])
    ].filter(Boolean).join('、') || 'AI、科技、商业与大众热点';

    const compactFeed = findings.slice(0, 28).map((item, idx) =>
      `[${idx}] (${item.source.toUpperCase()} #${item.rank}, 信号=${item.signal}) ${item.title} — ${item.summary.slice(0, 140)}`
    ).join('\n');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22_000);
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: '你是顶级短视频与新媒体主编。你的任务是从多平台实时热榜中，严格围绕【用户关注领域】提炼出 4 到 6 个当下最值得做内容的爆款热点趋势，并为每个趋势给出可直接开拍的中文创作方向。严禁输出任何与用户关注领域无关的时政通稿、政务新闻或娱乐八卦。严格返回 JSON：{"trends":[{"topic":"简明有力的中文热点标题(<=24字)","heatLevel":"explosive|rising|steady","heatLabel":"如 跨平台爆发 / 极速升温 / 持续热议","matchedAreas":["从用户关注领域中选择1-2个最匹配的"],"whyNow":"一句话点透为什么此刻会火(<=50字)","summary":"两句话讲清核心事件与争议点(<=90字)","itemIndexes":[0,3],"angles":[{"title":"可直接当视频标题的创作方向","format":"观点快评|实测拆解|深度科普|故事复盘","hook":"前3秒开场钩子(<=35字)"}]}]}。'
            },
            {
              role: 'user',
              content: `用户关注领域：${focusLine}\n\n以下是刚抓取到的多平台实时热榜（共 ${findings.length} 条）：\n${compactFeed}`
            }
          ]
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const rawText = data.choices?.[0]?.message?.content?.trim();
      if (!rawText) return null;
        const parsed = JSON.parse(rawText) as {
        trends?: Array<{
          topic?: string;
          heatLevel?: string;
          heatLabel?: string;
          matchedAreas?: string[];
          whyNow?: string;
          summary?: string;
          itemIndexes?: number[];
          angles?: Array<{ title?: string; format?: string; hook?: string }>;
        }>;
      };
      if (!Array.isArray(parsed.trends) || !parsed.trends.length) return null;

      return parsed.trends.slice(0, 6).map((t, idx): TrendRadarCluster => {
        const picked = (t.itemIndexes ?? [])
          .map(i => findings[i])
          .filter((item): item is TrendRadarFinding => Boolean(item));
        const evidenceItems = picked.length ? picked.slice(0, 4) : findings.slice(idx * 2, idx * 2 + 2);
        const sources = [...new Set(evidenceItems.map(e => e.source))];
        const derivedAreas = [...new Set(evidenceItems.flatMap(e => e.matchedAreas ?? []))];
        const matchedAreas = (t.matchedAreas?.length ? t.matchedAreas : derivedAreas).slice(0, 2);
        const heatLevel = t.heatLevel === 'explosive' || t.heatLevel === 'rising' ? t.heatLevel : 'steady';
        return {
          id: `trend-${idx + 1}`,
          topic: (t.topic || evidenceItems[0]?.title || '实时热点趋势').slice(0, 60),
          heatLevel,
          heatLabel: t.heatLabel || (heatLevel === 'explosive' ? '全网爆发' : heatLevel === 'rising' ? '极速升温' : '持续热议'),
          whyNow: (t.whyNow || '多平台讨论度快速上升，适合第一时间切入解读。').slice(0, 120),
          summary: (t.summary || evidenceItems[0]?.summary || '').slice(0, 220),
          sources: sources.length ? sources : ['github'],
          matchedAreas,
          angles: (t.angles ?? []).slice(0, 3).map(a => ({
            title: (a.title || t.topic || '深度拆解这个热点').slice(0, 80),
            format: a.format || '观点快评',
            hook: (a.hook || '为什么全网都在讨论这件事？30 秒讲清底层逻辑。').slice(0, 80)
          })),
          evidence: evidenceItems.map(e => ({ source: e.source, title: e.title, url: e.url, signal: e.signal }))
        };
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private buildFallbackClusters(findings: TrendRadarFinding[]): TrendRadarCluster[] {
    // Group top findings across sources into clean actionable trend cards when no LLM key is configured.
    const bySource = new Map<TrendRadarSource, TrendRadarFinding[]>();
    for (const item of findings) {
      const list = bySource.get(item.source) ?? [];
      list.push(item);
      bySource.set(item.source, list);
    }
    const picked: TrendRadarFinding[] = [];
    for (let rank = 0; rank < 3; rank++) {
      for (const list of bySource.values()) {
        if (list[rank]) picked.push(list[rank]);
      }
    }
    return picked.slice(0, 6).map((item, idx): TrendRadarCluster => {
      const isCode = item.source === 'github' || item.source === 'hn';
      return {
        id: `trend-${idx + 1}`,
        topic: item.title.slice(0, 60),
        heatLevel: item.rank <= 2 ? 'explosive' : 'rising',
        heatLabel: item.rank <= 2 ? '榜单前列' : '快速升温',
        whyNow: isCode
          ? `技术社区冲榜 #${item.rank}，开发者与 AI 创作者关注度激增。`
          : `平台实时热榜 #${item.rank}，大众讨论度正处于上升窗口期。`,
        summary: item.summary.slice(0, 180),
        sources: [item.source],
        matchedAreas: item.matchedAreas?.slice(0, 2) ?? [],
        angles: isCode
          ? [
              { title: `3 分钟实测：${item.title} 到底解决了什么痛点？`, format: '实测拆解', hook: '别只看 star 数，直接跑一个真实场景看它值不值得用。' },
              { title: `从 ${item.title} 爆火看接下来的行业趋势`, format: '观点快评', hook: '这个项目突然冲榜背后，藏着一个很多人忽略的信号。' }
            ]
          : [
              { title: `为什么「${item.title.slice(0, 22)}」突然火了？底层逻辑拆解`, format: '观点快评', hook: '全网都在刷这件事，但 90% 的人其实看错了重点。' },
              { title: `普通人如何借「${item.title.slice(0, 20)}」找到自己的机会？`, format: '深度科普', hook: '热闹看完之后，真正跟普通人有关的是这 3 点。' }
            ],
        evidence: [{ source: item.source, title: item.title, url: item.url, signal: item.signal }]
      };
    });
  }
}
