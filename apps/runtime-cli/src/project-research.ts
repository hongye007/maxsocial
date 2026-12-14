import { githubResearchTarget, projectRepositoryName, projectResearchResultSchema, repositoryMatchesProjectName, type ProjectResearchResult } from '@maxsocial/shared';
import type { RuntimeExecutionOptions } from './mock-executor.js';

const maxBytes = 256 * 1024;

type Repository = { html_url?: string; default_branch?: string; stargazers_count?: number; owner?: { type?: string; login?: string }; fork?: boolean };

async function readPublicDocument(url: string, accept: string, signal?: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([AbortSignal.timeout(7000), ...(signal ? [signal] : [])]),
    headers: { accept, 'user-agent': 'MaxSocial public project research' }, redirect: 'error'
  });
  if (!response.ok || !response.body) throw new Error('Document unavailable');
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let received = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += value.length;
      if (received > maxBytes) throw new Error('Public document exceeds the limit');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readEvidence(requestedUrl: string, options: RuntimeExecutionOptions): Promise<ProjectResearchResult['sources'][number] | null> {
  const target = githubResearchTarget(requestedUrl);
  if (!target) return null;
  const path = target.repository.slice('https://github.com/'.length).split('/').map(encodeURIComponent).join('/');
  const document = target.file && target.ref
    ? `contents/${encodeURIComponent(target.file)}?ref=${encodeURIComponent(target.ref)}` : 'readme';
  const primary = { url: `https://api.github.com/repos/${path}/${document}`, method: 'github_api' as const };
  const alternatives = target.file && target.ref
    ? [{ url: `https://raw.githubusercontent.com/${path}/${encodeURIComponent(target.ref)}/${encodeURIComponent(target.file)}`, method: 'raw' as const }, primary]
    : [primary, ...['HEAD/README.md', 'HEAD/readme.md', 'HEAD/README'].map(branch => ({
      url: `https://raw.githubusercontent.com/${path}/${branch}`, method: 'raw' as const
    }))];
  for (const [index, attempt] of alternatives.entries()) {
    options.signal?.throwIfAborted();
    if (index === 1) await options.onEvent?.({
      level: 'info', message: 'Trying a second official GitHub endpoint.',
      metadata: { progress: true, category: 'plan', kind: 'source_fallback', status: 'completed', label: '正在换一个 GitHub 入口读取官方 README。' }
    });
    try {
      const response = await readPublicDocument(attempt.url, attempt.method === 'github_api' ? 'application/vnd.github.raw+json' : 'text/plain', options.signal);
      const content = response.replace(/<!--[^]*?-->/g, '').trim().slice(0, 5000);
      if (content.length < 40 || /^\s*(?:<!doctype|<html|\{\s*"(?:message|download_url)"\s*:)/iu.test(content)) continue;
      return { requestedUrl, url: target.url, content, method: attempt.method, capturedAt: new Date().toISOString() };
    } catch {
      options.signal?.throwIfAborted();
    }
  }
  return null;
}

export async function collectProjectEvidence(urls: readonly string[], options: RuntimeExecutionOptions): Promise<ProjectResearchResult> {
  const itemId = 'project_source_research';
  const report = (status: 'running' | 'completed' | 'failed') => options.onEvent?.({
    level: status === 'failed' ? 'warning' : 'info',
    message: 'Official project research ' + status + '.',
    metadata: { progress: true, category: 'tool', kind: 'project_sources', status, label: 'Official project sources', itemId }
  });
  await report('running');
  const results = await Promise.all(urls.map(url => readEvidence(url, options)));
  const result = projectResearchResultSchema.parse({
    sources: results.flatMap(source => source ? [source] : []),
    missing: urls.filter((_, index) => !results[index])
  });
  await report(result.sources.length ? 'completed' : 'failed');
  return result;
}

export async function discoverProjectRepository(subject: string, chinese: boolean, options: RuntimeExecutionOptions) {
  const name = projectRepositoryName(subject);
  if (!name) return [];
  const search = new URL('https://api.github.com/search/repositories');
  search.search = new URLSearchParams({ q: `${name} in:name fork:false`, sort: 'stars', per_page: '12' }).toString();
  const report = (status: 'running' | 'completed' | 'failed', label: string) => options.onEvent?.({
    level: status === 'failed' ? 'warning' : 'info', message: label,
    metadata: { progress: true, category: 'tool', kind: 'project_discovery', status, label, itemId: 'project_discovery' }
  });
  await report('running', `正在查找「${subject}」的官方仓库。`);
  try {
    const { items } = JSON.parse(await readPublicDocument(search.href, 'application/vnd.github+json', options.signal)) as { items?: Repository[] };
    const exact = (items ?? []).filter(item => !item.fork && item.html_url && repositoryMatchesProjectName(subject, item.html_url));
    const requestedOwner = subject.slice(0, subject.lastIndexOf(name)).trim().toLowerCase();
    const [first, next] = exact;
    const repo = requestedOwner ? exact.find(item => item.owner?.login?.toLowerCase() === requestedOwner)
      : exact.length === 1 ? first : first?.owner?.type === 'Organization' &&
        (first.stargazers_count ?? 0) >= Math.max(30, (next?.stargazers_count ?? 0) * 4) ? first : undefined;
    if (repo?.html_url) {
      const branch = repo.default_branch;
      const localized = chinese && branch && /^[\w.-]+$/u.test(branch) ? `${repo.html_url}/blob/${branch}/README.zh-CN.md` : null;
      await report('completed', `找到项目仓库 ${repo.html_url.slice('https://github.com/'.length)}，正在读取官方文档。`);
      return localized ? [localized, repo.html_url] : [repo.html_url];
    }
  } catch {
    options.signal?.throwIfAborted();
  }
  await report('failed', '尚未找到能明确对应这个名称的官方仓库。');
  return [];
}

export type WebResearchConfig = {
  provider?: string;
  baseUrl?: string;
  apiKey?: string;
  depth?: 'basic' | 'advanced';
  extractTopN?: number;
};

export type TopicBackgroundBrief = {
  query: string;
  summaries: Array<{ title: string; url: string; extract: string }>;
  guidance?: string;
};

export function extractBackgroundQuery(raw: string): string {
  const afterMarker = raw.includes('User request:') ? raw.slice(raw.lastIndexOf('User request:') + 'User request:'.length) : raw;
  const cleaned = afterMarker
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/Feedback on the (?:current )?project video preview[\s\S]*?\n\n/gi, ' ')
    .replace(/[.。…·,，、\s]*(?:呃+|嗯+|啊+|哦+|那个|就是说?|然后呢?)[.。…·,，、\s]*/gu, ' ')
    .replace(/(?:帮我|请你|请|我想|我要|做一个|做一期|做一条|制作一期|制作一个|制作一条|写一个|拍一个|生成|重新起草一版|起草一版|结合|给我|关于|竖屏|横屏|短视频|视频|口播|脚本|分镜|回顾|拆解|介绍|分析一下|分析|解读|科普|快节奏|温暖叙事|高信息密度|节奏克制|大概|左右|偏暖色杂志质感|暗色科技|可直接确认制作|草稿卡片|用\s*\d+\s*秒(?:讲清楚|看懂|说清)?|\d+\s*秒(?:看懂|讲清楚|左右)?|先盯这三件事|最近今天刚发布的|今天刚发布的|最近刚发布的|刚刚发布的|刚发布的|新发布的|最新发布的|的一个热点的|一个热点的|的热点|热点|然后我们|看看|找个角度|这种|追热|就是它发布了一个|的一个东西)/g, ' ')
    .replace(/[？?！!。，,、：:；;“”"'（）()【】[\]#《》「」…·]+/g, ' ')
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 48);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssNewsItems(xml: string, limit = 5): Array<{ title: string; url: string; extract: string }> {
  const items: Array<{ title: string; url: string; extract: string }> = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  for (const rawItem of itemMatches) {
    if (items.length >= limit) break;
    const titleRaw = rawItem.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const linkRaw = rawItem.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? '';
    const descRaw = rawItem.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ?? '';
    const pubDateRaw = rawItem.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '';
    const sourceRaw = rawItem.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? '';
    const title = decodeXmlEntities(titleRaw);
    const url = decodeXmlEntities(linkRaw);
    const desc = decodeXmlEntities(descRaw);
    const source = decodeXmlEntities(sourceRaw);
    const pubDate = decodeXmlEntities(pubDateRaw);
    if (!title || !url) continue;
    const prefix = [source, pubDate].filter(Boolean).join(' · ');
    const body = desc && desc !== title ? desc : title;
    items.push({
      title,
      url,
      extract: `${prefix ? `[${prefix}] ` : ''}${body}`.slice(0, 900)
    });
  }
  return items;
}

export function buildBackgroundSearchQueries(raw: string): string[] {
  const base = extractBackgroundQuery(raw);
  if (base.length < 2) return [];
  const candidates: string[] = [];
  const push = (value: string) => {
    const normalized = value
      .replace(/^(?:为什么|为何|如何|怎么|怎样|到底|讲清楚)\s*/u, '')
      .replace(/\s*(?:这么|那么)(?:快|强|贵|火|红|难|好|低|高)?$/u, '')
      .replace(/\s*(?:做到极致|到底|是什么|怎么样|的)$/u, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (normalized.length >= 2 && !candidates.includes(normalized)) {
      candidates.push(normalized.slice(0, 32));
    }
  };

  // Strip leading interrogatives before splitting on internal pivots
  const body = base.replace(/^(?:为什么|为何|如何|怎么|怎样|到底|讲清楚)\s*/u, '').trim();

  // 1. Subject/entity phrase before interrogative or verb pivots (e.g. "詹姆斯·韦伯太空望远镜如何看到..." -> "詹姆斯·韦伯太空望远镜")
  const pivotMatch = body.split(/(?:如何|怎么|怎样|为什么|为何|是什么|正在|能把|能否|看到|接管|做到|这么|那么)/u)[0]?.trim() ?? '';
  if (pivotMatch.length >= 2) {
    const entity = pivotMatch.replace(/的/g, ' ').replace(/\s+/g, ' ').trim();
    push(entity);
  }

  // 2. Clause with question/filler words stripped (e.g. "为什么苹果芯片的统一内存这么快" -> "苹果芯片 统一内存")
  const stripped = body
    .replace(/(?:为什么|为何|如何|怎么|怎样|到底|讲清楚|一个|(?:这么|那么)(?:快|强|贵|火|红|难|好|低|高)?|能把|做到极致|看到|的)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length >= 2) push(stripped);

  // 3. Fallback: first two meaningful tokens or the full base query
  const tokens = stripped.split(/\s+/).filter(token => token.length >= 2);
  if (tokens.length >= 2) push(tokens.slice(0, 2).join(' '));
  else if (tokens.length === 1) push(tokens[0]);
  push(body || base);

  return candidates.slice(0, 3);
}

/**
 * Lightweight, read-only public encyclopedia lookup for idea-first topics (people, companies, historical events)
 * using parallel bounded tracks with straggler-stall cancellation (adapted from Deep Research Apache-2.0)
 * so the writer gets grounded milestones & timeline facts fast without blocking on a stalled host.
 */
export async function researchTopicBackground(
  topic: string,
  chinese: boolean,
  options: RuntimeExecutionOptions,
  webResearch?: WebResearchConfig
): Promise<TopicBackgroundBrief | null> {
  if (process.env.MAXSOCIAL_TOPIC_RESEARCH === 'off') return null;
  const queries = buildBackgroundSearchQueries(topic);
  const primaryQuery = queries[0];
  if (!primaryQuery) return null;
  const report = (status: 'running' | 'completed', label: string) => options.onEvent?.({
    level: 'info', message: label,
    metadata: { progress: true, category: 'plan', kind: 'topic_research', status, label, itemId: 'topic_research' }
  });

  // Primary track: Qianfang deep web research (/v1/research) when configured — returns full Markdown bodies in one call.
  const qfApiKey = (webResearch?.apiKey ?? process.env.QIANFANG_RESEARCH_API_KEY ?? '').trim();
  const qfBaseUrl = (webResearch?.baseUrl ?? process.env.QIANFANG_RESEARCH_BASE_URL ?? 'https://qianfang.infranic.cn').trim().replace(/\/+$/, '');
  if (qfApiKey && (!webResearch?.provider || webResearch.provider === 'qianfang')) {
    await report('running', `正在通过千方深度搜抓检索「${primaryQuery}」的最新报道与网页正文。`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    const onParentAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const response = await fetch(`${qfBaseUrl}/v1/research`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': qfApiKey
        },
        body: JSON.stringify({
          query: primaryQuery,
          maxResults: 5,
          extractTopN: Math.max(1, Math.min(5, webResearch?.extractTopN ?? 3)),
          maxMarkdownChars: 2500,
          depth: webResearch?.depth === 'basic' ? 'basic' : 'advanced'
        }),
        signal: controller.signal
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          data?: {
            results?: Array<{ title?: string; url?: string; snippet?: string; markdown?: string }>;
          };
        };
        const qfSummaries: Array<{ title: string; url: string; extract: string }> = [];
        for (const item of payload.data?.results ?? []) {
          const title = (item.title ?? '').trim();
          const url = (item.url ?? '').trim();
          const extract = (item.markdown?.trim() || item.snippet?.trim() || '').slice(0, 2400);
          if (!title || !url || extract.length < 30) continue;
          if (qfSummaries.some(existing => existing.url === url || existing.title === title)) continue;
          qfSummaries.push({ title, url, extract });
          if (qfSummaries.length >= 5) break;
        }
        if (qfSummaries.length > 0) {
          const extractedCount = qfSummaries.filter(s => s.extract.length >= 250).length;
          await report(
            'completed',
            `已通过千方深度搜抓获取 ${qfSummaries.length} 条结果（含 ${extractedCount} 篇完整正文：${qfSummaries.slice(0, 3).map(s => s.title).join('、')}），正在提炼硬核内容。`
          );
          return {
            query: primaryQuery,
            summaries: qfSummaries,
            guidance: 'Full article markdown from Qianfang deep web research was retrieved. Ground >= 75% of the script in these verified concrete capabilities, exact official product/tool names (correcting any voice-transcription typos), real workflows, and limitations — do NOT pad with generic fictional stories.'
          };
        }
      }
    } catch {
      options.signal?.throwIfAborted();
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  await report('running', `正在并行检索「${primaryQuery}」的公开背景资料与关键时间线。`);
  const hosts = chinese ? ['zh.wikipedia.org', 'en.wikipedia.org'] : ['en.wikipedia.org', 'zh.wikipedia.org'];
  const summaries: Array<{ title: string; url: string; extract: string }> = [];
  let matchedQuery = primaryQuery;

  // Bounded parallel tracks (max 4 tracks, 6s per-track straggler timeout) to prevent slow-host stalls.
  const trackBudgetMs = 6000;
  const tracks = queries.slice(0, 2).flatMap(query => hosts.map(host => ({ query, host }))).slice(0, 4);

  const runTrack = async (query: string, host: string): Promise<Array<{ query: string; title: string; url: string; extract: string }>> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), trackBudgetMs);
    const onParentAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });
    const found: Array<{ query: string; title: string; url: string; extract: string }> = [];
    try {
      const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&utf8=1&format=json`;
      const searchRaw = await readPublicDocument(searchUrl, 'application/json', controller.signal);
      const searchData = JSON.parse(searchRaw) as { query?: { search?: Array<{ title?: string }> } };
      const titles = (searchData.query?.search ?? []).map(item => item.title).filter((t): t is string => Boolean(t)).slice(0, 3);
      for (const title of titles) {
        if (found.length >= 2) break;
        const summaryUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
        const raw = await readPublicDocument(summaryUrl, 'application/json', controller.signal);
        const page = JSON.parse(raw) as { type?: string; title?: string; extract?: string; content_urls?: { desktop?: { page?: string } } };
        if (page.type === 'disambiguation') continue;
        const extract = page.extract?.trim();
        if (extract && extract.length >= 40) {
          found.push({
            query,
            title: page.title ?? title,
            url: page.content_urls?.desktop?.page ?? `https://${host}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
            extract: extract.slice(0, 1400)
          });
        }
      }
    } catch {
      options.signal?.throwIfAborted();
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
    return found;
  };

  const runNewsTrack = async (query: string): Promise<Array<{ query: string; title: string; url: string; extract: string }>> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), trackBudgetMs);
    const onParentAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const localeParams = chinese ? 'hl=zh-CN&gl=CN&ceid=CN:zh-Hans' : 'hl=en-US&gl=US&ceid=US:en';
      const newsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${localeParams}`;
      const xml = await readPublicDocument(newsUrl, 'application/rss+xml, application/xml, text/xml', controller.signal);
      return parseRssNewsItems(xml, 5).map(item => ({ query, ...item }));
    } catch {
      options.signal?.throwIfAborted();
      return [];
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
  };

  // Run live news tracks in parallel with Wikipedia tracks so newly released products & breaking events are grounded immediately.
  const newsQueries = Array.from(new Set([
    primaryQuery,
    ...queries.slice(1, 2),
    primaryQuery.replace(/([A-Za-z])(\p{Script=Han})/gu, '$1 $2').replace(/(\p{Script=Han})([A-Za-z])/gu, '$1 $2').trim()
  ].filter(q => q.length >= 2))).slice(0, 2);

  const [newsResults, trackResults] = await Promise.all([
    Promise.all(newsQueries.map(q => runNewsTrack(q))),
    Promise.all(tracks.map(track => runTrack(track.query, track.host)))
  ]);
  for (const list of [...newsResults, ...trackResults]) {
    for (const item of list) {
      if (summaries.length >= 5) break;
      if (summaries.some(existing => existing.title === item.title || existing.url === item.url)) continue;
      summaries.push({ title: item.title, url: item.url, extract: item.extract });
      matchedQuery = item.query;
    }
    if (summaries.length >= 5) break;
  }

  await report('completed', summaries.length
    ? `已并行整理 ${summaries.length} 份公开背景与最新资讯（${summaries.slice(0, 3).map(s => s.title).join('、')}），正在提炼观点与叙事角度。`
    : '未检索到直接公开报道或百科词条，将结合已有知识提炼多角度叙事观点。');
  const hasNews = newsResults.some(list => list.length > 0);
  return summaries.length
    ? {
        query: matchedQuery,
        summaries,
        ...(hasNews ? { guidance: 'Live news headlines were retrieved. Use web_search if available to verify full official product capabilities, exact official naming, target users, and real limitations before writing.' } : {})
      }
    : null;
}
