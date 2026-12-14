'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  createWorkFromInspiration,
  getGithubTrending,
  importGithubTrendingItem,
  type GithubTrendingItemRecord,
  type GithubTrendingPeriod,
  type GithubTrendingRecord
} from '../../lib/api/client';
import type { TrendingSource } from './trending-source-drawer';
import { getRuntimeLocale } from '../../lib/i18n';
import { Badge, Button, EmptyState, Skeleton } from '../../ui/primitives';

const pageSize = 12;

export function GithubTrendingPanel({ workspaceId, savedUrls, onSource, onImported }: {
  workspaceId: string;
  savedUrls: ReadonlySet<string>;
  onSource: (mode: 'view' | 'save' | 'research', source: TrendingSource) => void;
  onImported: () => void;
}) {
  const [data, setData] = useState<GithubTrendingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<GithubTrendingPeriod>('daily');
  const [date, setDate] = useState('');
  const [language, setLanguage] = useState('');
  const [aiOnly, setAiOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [creatingWorkUrl, setCreatingWorkUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    void getGithubTrending(workspaceId, { period, ...(date ? { date } : {}) })
      .then((record) => {
        if (!cancelled) setData(record);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'GitHub 热榜暂不可用。');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date, period, reloadKey, workspaceId]);

  const filteredItems = useMemo(() => (data?.items ?? []).filter(item =>
    (!language || item.language?.toLocaleLowerCase() === language.toLocaleLowerCase()) &&
    (!aiOnly || item.isAi)
  ), [aiOnly, data?.items, language]);

  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const visibleItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => setPage(1), [aiOnly, date, language, period]);

  function sourceFor(item: GithubTrendingItemRecord): TrendingSource {
    return {
      title: item.owner + "/" + item.name,
      url: item.url,
      description: [item.description, item.mainFunction, item.techFeatures, item.useCases].filter(Boolean).join("\n\n"),
      origin: 'GitHub',
      save: title => importGithubTrendingItem(workspaceId, item, period, title),
      createWork: () => void handleCreateWork(item)
    };
  }

  async function handleCreateWork(item: GithubTrendingItemRecord) {
    setCreatingWorkUrl(item.url);
    setError(null);
    try {
      const imported = await importGithubTrendingItem(workspaceId, item, period);
      onImported();
      const intake = await createWorkFromInspiration({
        workspaceId,
        inspirationItemId: imported.inspirationItem.id,
        contentGoal: 'reach'
      });
      window.location.assign(`/works?workId=${encodeURIComponent(intake.project.id)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '创建作品失败。');
      setCreatingWorkUrl(null);
    }
  }

  if (isLoading && !data) {
    return (
      <section className="ms-github-trending" aria-label="GitHub 热榜加载中">
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (error && !data) {
    return (
      <EmptyState title="GitHub 热榜暂不可用" description={error}>
        <Button onClick={() => setReloadKey((current) => current + 1)} variant="secondary">
          重试
        </Button>
      </EmptyState>
    );
  }

  if (!data) return null;

  return (
    <section className="ms-github-trending" aria-label="GitHub 热榜">
      <div className="cw-github-filter-row">
        <div className="cw-github-filters" role="group" aria-label="榜单筛选">
          {(['daily', 'weekly', 'monthly'] as const).map((value, index) => (
            <button key={value} type="button" aria-pressed={period === value && !date}
              onClick={() => { setDate(''); setPeriod(value); }}>
              {['今日', '本周', '本月'][index]}
            </button>
          ))}
          <select className="ms-input" aria-label="历史日期" value={date} onChange={event => setDate(event.target.value)}>
            <option value="">历史日期</option>
            {data.availableDates.map(item => <option key={item.date} value={item.date}>{item.date} · {item.count} 项</option>)}
          </select>
          <select className="ms-input" aria-label="编程语言" value={language} onChange={event => setLanguage(event.target.value)}>
            <option value="">语言：全部</option>
            {data.languages.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="cw-github-sources" role="group" aria-label="数据来源">
          <span>数据来源</span>
          {data.sources.map(source => (
            <a href={source.url} key={source.id} rel="noreferrer" target="_blank">
              <Badge tone={source.status !== 'available' ? 'warning' : source.id === 'github' ? 'success' : 'neutral'}>
                {source.id === 'github' ? 'GitHub Trending' : 'TL1 中文分析'}
                {source.status === 'available' ? '' : ' · 降级'}
              </Badge>
            </a>
          ))}
        </div>
      </div>

      {error ? <p className="ms-inline-error">{error}</p> : null}
      {isLoading ? <p className="ms-github-trending__refreshing">正在更新榜单...</p> : null}

      {visibleItems.length > 0 ? (
        <div className="ms-github-trending__list cw-discovery-list">
          <div className="cw-discovery-list-heading"><span>#</span><span>项目 / 简介</span><span>语言 / 来源</span>
            <div className="cw-github-list-actions"><span>操作</span>
              <label className="ms-github-trending__toggle">
                <input checked={aiOnly} onChange={event => setAiOnly(event.target.checked)} type="checkbox" />仅 AI
              </label>
            </div>
          </div>
          {visibleItems.map((item) => (
            <GithubTrendingRow
              creatingWork={creatingWorkUrl === item.url}
              imported={savedUrls.has(item.url)}
              item={item}
              key={`${item.url}:${item.date ?? period}`}
              onImport={() => onSource('save', sourceFor(item))}
              onView={() => onSource('view', sourceFor(item))}
              onResearch={() => onSource('research', sourceFor(item))}
              period={period}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="没有匹配项目" description="调整语言或 AI 筛选后再试。">
          {aiOnly && <Button size="sm" variant="secondary" onClick={() => setAiOnly(false)}>显示所有项目</Button>}
        </EmptyState>
      )}

      {pageCount > 1 ? (
        <div className="ms-github-trending__pagination">
          <span>第 {page} / {pageCount} 页，共 {filteredItems.length} 个项目</span>
          <div>
            <Button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} size="sm" variant="secondary">上一页</Button>
            <Button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} size="sm" variant="secondary">下一页</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function GithubTrendingRow({
  creatingWork,
  imported,
  item,
  onImport,
  onView,
  onResearch,
  period
}: {
  creatingWork: boolean;
  imported: boolean;
  item: GithubTrendingItemRecord;
  onImport: () => void;
  onView: () => void;
  onResearch: () => void;
  period: GithubTrendingPeriod;
}) {
  return (
    <article className="ms-github-trending__row">
      <span className="ms-github-trending__rank">{item.rank}</span>
      <div className="ms-github-trending__content">
        <div className="ms-github-trending__repo-header">
          <div>
            <h3>{item.owner}/{item.name}</h3>
            {item.description ? <p>{item.description}</p> : null}
          </div>
          <strong className="ms-github-trending__stars">+{formatCompactNumber(item.starsPeriod)} {periodStarLabel(period)}</strong>
        </div>
      </div>
      <div className="cw-discovery-row-meta">
        {item.language ? <Badge tone="info">{item.language}</Badge> : null}
        <small>{item.sources.map(source => source === 'github' ? 'GitHub' : 'TL1').join(' · ')}</small>
      </div>
      <div className="ms-github-trending__actions">
        <Button onClick={onView} size="sm" variant="secondary">查看</Button>
        <Button disabled={creatingWork} onClick={onImport} size="sm" variant="secondary">
          {imported ? '已收藏' : '收藏'}
        </Button>
        <Button disabled={creatingWork} onClick={onResearch} size="sm" variant="secondary">挖掘</Button>
      </div>
    </article>
  );
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat(getRuntimeLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function periodStarLabel(period: GithubTrendingPeriod) {
  return period === 'daily' ? '今日' : period === 'weekly' ? '本周' : '本月';
}
