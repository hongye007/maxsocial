'use client';

import { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, ExternalLink, RefreshCw } from 'lucide-react';

import {
  createWorkFromInspiration,
  getPlatformTrending,
  getSocialTrending,
  importPlatformTrendingItem,
  importSocialTrendingItem,
  type PlatformTrendingItemRecord,
  type PlatformTrendingPlatformKey,
  type PlatformTrendingRecord,
  type SocialTrendingItemRecord,
  type SocialTrendingRecord,
  type SocialTrendStatus
} from '../../lib/api/client';
import type { TrendingSource } from './trending-source-drawer';
import { GithubTrendingPanel } from './github-trending-panel';
import { getRuntimeLocale } from '../../lib/i18n';
import { Badge, Button, EmptyState, Skeleton } from '../../ui/primitives';

const refreshIntervalSeconds = 30;
const pageSize = 20;
type FilterKey = 'hours' | 'maxFollowers' | 'minHotCount';
type PlatformTab = 'X' | '抖音' | 'GitHub' | 'YouTube' | 'TikTok' | '小红书' | '视频号' | '公众号';

const platformTabToKey: Partial<Record<PlatformTab, PlatformTrendingPlatformKey>> = {
  抖音: 'douyin',
  YouTube: 'youtube',
  TikTok: 'tiktok',
  小红书: 'xiaohongshu'
};

export function SocialTrendingPanel({ workspaceId, savedUrls, onSource, onImported, onOpenCapture, initialPlatform = 'X' }: {
  workspaceId: string;
  savedUrls: ReadonlySet<string>;
  onSource: (mode: 'view' | 'save' | 'research', source: TrendingSource) => void;
  onImported: () => void;
  onOpenCapture?: () => void;
  initialPlatform?: PlatformTab;
}) {
  const [platform, setPlatform] = useState<PlatformTab>(initialPlatform);
  const [data, setData] = useState<SocialTrendingRecord | null>(null);
  const [platformData, setPlatformData] = useState<PlatformTrendingRecord | null>(null);
  const [platformSearch, setPlatformSearch] = useState('');
  const [youtubeRegion, setYoutubeRegion] = useState<'US' | 'JP' | 'TW' | 'GB'>('US');
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState(0);
  const [maxFollowers, setMaxFollowers] = useState(0);
  const [minHotCount, setMinHotCount] = useState(0);
  const [expandedFilter, setExpandedFilter] = useState<FilterKey | null>(null);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshIn, setRefreshIn] = useState(refreshIntervalSeconds);
  const [isLoading, setIsLoading] = useState(true);
  const [creatingWorkUrl, setCreatingWorkUrl] = useState<string | null>(null);

  useEffect(() => {
    if (platform !== 'X') return;
    const timer = window.setInterval(() => {
      setRefreshIn((current) => {
        if (current <= 1) {
          setReloadKey((key) => key + 1);
          return refreshIntervalSeconds;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [platform]);

  useEffect(() => {
    let cancelled = false;
    setError(null);

    if (platform === 'X') {
      setIsLoading(true);
      setRefreshIn(refreshIntervalSeconds);

      void getSocialTrending(workspaceId, { page, pageSize, hours, maxFollowers, minHotCount })
        .then((record) => {
          if (!cancelled) setData(record);
        })
        .catch((caught) => {
          if (!cancelled) setError(caught instanceof Error ? caught.message : '趋势热帖暂不可用。');
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    const mappedKey = platformTabToKey[platform];
    if (!mappedKey) {
      setPlatformData(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPlatformData(null);
    void getPlatformTrending(workspaceId, {
      platform: mappedKey,
      region: mappedKey === 'youtube' ? youtubeRegion : undefined,
      search: platformSearch
    })
      .then((record) => {
        if (!cancelled) setPlatformData(record);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : `${platform}热榜暂不可用。`);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hours, maxFollowers, minHotCount, page, platform, platformSearch, reloadKey, workspaceId, youtubeRegion]);

  function sourceForPlatformItem(item: PlatformTrendingItemRecord): TrendingSource {
    return {
      title: item.title.slice(0, 100),
      url: item.url,
      description: item.summary,
      origin: `${platform}${item.authorName ? ` · ${item.authorName}` : ''}`,
      save: (title) => importPlatformTrendingItem(workspaceId, item, title),
      createWork: () => void handleCreateWorkFromPlatform(item)
    };
  }

  async function handleCreateWorkFromPlatform(item: PlatformTrendingItemRecord) {
    setCreatingWorkUrl(item.url);
    setError(null);
    try {
      const imported = await importPlatformTrendingItem(workspaceId, item);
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

  function sourceFor(item: SocialTrendingItemRecord): TrendingSource {
    return {
      title: item.content.trim().split(/\r?\n/)[0]?.slice(0, 100) || item.authorHandle,
      url: item.url,
      description: item.content,
      origin: `X · @${item.authorHandle}`,
      save: title => importSocialTrendingItem(workspaceId, item, title),
      createWork: () => void handleCreateWork(item)
    };
  }

  async function handleCreateWork(item: SocialTrendingItemRecord) {
    setCreatingWorkUrl(item.url);
    setError(null);
    try {
      const imported = await importSocialTrendingItem(workspaceId, item);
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

  function applyFilters(next: Partial<Record<FilterKey, number>>) {
    if (next.hours !== undefined) setHours(next.hours);
    if (next.maxFollowers !== undefined) setMaxFollowers(next.maxFollowers);
    if (next.minHotCount !== undefined) setMinHotCount(next.minHotCount);
    setExpandedFilter(null);
    setPage(1);
  }

  const filters = [
    { key: 'hours', label: '时间', current: hours, options: [0, 1, 2, 3, 4, 5, 6, 7, 8],
      format: (value: number) => value ? value + 'h' : '全部' },
    { key: 'maxFollowers', label: '粉丝', current: maxFollowers, options: [0, 5000, 10000, 20000, 50000, 100000],
      format: (value: number) => value ? '≤' + formatFollowerLimit(value) : '不限' },
    { key: 'minHotCount', label: '历史热帖', current: minHotCount, options: [0, 2, 3, 5, 10],
      format: (value: number) => value ? '≥' + value + ' 次' : '不限' }
  ] as const;

  const platformControls = <div className="cw-discovery-platforms" role="group" aria-label="平台来源">
    {(['X', '抖音', 'GitHub', 'YouTube', 'TikTok', '小红书', '视频号', '公众号'] as const).map(name => <button key={name}
      type="button" aria-pressed={platform === name} onClick={() => { setPlatform(name); setExpandedFilter(null); setPlatformSearch(''); }}>
      <PlatformGlyph name={name} />
      <span>{name}</span>
    </button>)}
  </div>;

  if (platform === 'GitHub') {
    return (
      <section className="ms-social-trending" aria-label="GitHub 热榜">
        <div className="cw-discovery-topbar">{platformControls}</div>
        <GithubTrendingPanel workspaceId={workspaceId} savedUrls={savedUrls} onSource={onSource} onImported={onImported} />
      </section>
    );
  }

  if (platform !== 'X') {
    const mappedKey = platformTabToKey[platform];
    if (!mappedKey) {
      return <section>{platformControls}
        <EmptyState title={platform + '热榜尚未接入'} description="可切换到 X、抖音或 YouTube 查看已接入的热门榜单。" />
      </section>;
    }

    if (isLoading && !platformData) {
      return (
        <section className="ms-social-trending" aria-label={`${platform}热榜加载中`}>
          {platformControls}
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </section>
      );
    }

    if (error && !platformData) {
      return (
        <section>{platformControls}<EmptyState title={`${platform}热榜暂不可用`} description={error}>
          <Button onClick={() => setReloadKey((current) => current + 1)} variant="secondary">重试</Button>
        </EmptyState></section>
      );
    }

    if (!platformData || platformData.status !== 'available') {
      return (
        <section className="ms-social-trending" aria-label={`${platform}热榜`}>
          <div className="cw-discovery-topbar">{platformControls}</div>
          <EmptyState
            title={platformData?.status === 'unconfigured' ? `${platform}榜单源待配置` : `${platform}热榜暂不可用`}
            description={platformData?.message ?? '可先使用「链接解析」工具导入该平台的爆款内容。'}
            actions={
              <>
                {onOpenCapture ? <Button onClick={onOpenCapture} variant="primary">去解析该平台链接</Button> : null}
                <Button onClick={() => setReloadKey((current) => current + 1)} variant="secondary">重试</Button>
              </>
            }
          />
        </section>
      );
    }

    return (
      <section className="ms-social-trending" aria-label={`${platform}热榜`}>
        <div className="cw-discovery-topbar">
          {platformControls}
          <div className="cw-discovery-scan" title={formatDateTime(platformData.updatedAt ?? platformData.fetchedAt)}>
            {platformData.source.url ? (
              <a href={platformData.source.url} rel="noreferrer" target="_blank" className="cw-discovery-status-link">
                <i className="cw-discovery-status-dot" aria-hidden="true" />
                <span>{platformData.source.label}</span>
              </a>
            ) : (
              <span className="cw-discovery-status-link">
                <i className="cw-discovery-status-dot" aria-hidden="true" />
                <span>{platformData.source.label}</span>
              </span>
            )}
            <button
              aria-label={`刷新${platform}热榜`}
              className="ms-social-trending__refresh"
              onClick={() => setReloadKey((current) => current + 1)}
              type="button"
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{isLoading ? '更新中' : '刷新'}</span>
            </button>
          </div>
        </div>

        <div className="cw-discovery-filters" role="group" aria-label={`${platform}热榜筛选`}>
          <input
            aria-label={`搜索${platform}热点`}
            className="ms-input cw-platform-search"
            onChange={(event) => setPlatformSearch(event.target.value)}
            placeholder={`筛选${platform}热点关键词...`}
            type="search"
            value={platformSearch}
          />
          {mappedKey === 'youtube' ? (
            <div className="cw-discovery-filter" role="group" aria-label="地区">
              {(['US', 'JP', 'TW', 'GB'] as const).map((region) => (
                <button
                  data-active={youtubeRegion === region || undefined}
                  key={region}
                  onClick={() => setYoutubeRegion(region)}
                  type="button"
                >
                  {region}
                </button>
              ))}
            </div>
          ) : null}
          <span className="cw-discovery-total">{formatNumber(platformData.total)} 条</span>
        </div>

        {error ? <p className="ms-inline-error">{error}</p> : null}

        {platformData.items.length > 0 ? (
          <div className="ms-social-trending__list cw-discovery-list">
            <div className="cw-discovery-list-heading"><span>#</span><span>热点 / 内容</span><span>热度</span><span>操作</span></div>
            {platformData.items.map((item) => (
              <PlatformTrendingRow
                creatingWork={creatingWorkUrl === item.url}
                imported={savedUrls.has(item.url)}
                item={item}
                key={`${item.platform}-${item.externalId}`}
                onImport={() => onSource('save', sourceForPlatformItem(item))}
                onResearch={() => onSource('research', sourceForPlatformItem(item))}
                onView={() => onSource('view', sourceForPlatformItem(item))}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="当前筛选暂无热点" description="清空关键词或刷新后再试。" />
        )}
      </section>
    );
  }

  if (isLoading && !data) {
    return (
      <section className="ms-social-trending" aria-label="趋势热帖加载中">
        {platformControls}
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </section>
    );
  }

  if (error && !data) {
    return (
      <section>{platformControls}<EmptyState title="趋势热帖暂不可用" description={error}>
        <Button onClick={() => setReloadKey((current) => current + 1)} variant="secondary">重试</Button>
      </EmptyState></section>
    );
  }

  if (!data) return null;

  const pageCount = Math.min(50, Math.max(1, Math.ceil(data.total / pageSize)));

  return (
    <section className="ms-social-trending" aria-label="平台热榜">
      <div className="cw-discovery-topbar">
        {platformControls}
        <div className="cw-discovery-scan" title={`${formatDateTime(data.updatedAt)} · 第 ${formatNumber(data.scanCount)} 次扫描`}>
          <a href={data.source.url} rel="noreferrer" target="_blank" className="cw-discovery-status-link">
            <i className="cw-discovery-status-dot" aria-hidden="true" />
            <span>{data.source.label}</span>
          </a>
          <button
            aria-label="立即刷新趋势热帖"
            className="ms-social-trending__refresh"
            onClick={() => setReloadKey(current => current + 1)}
            type="button"
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>{isLoading ? '更新中' : `${refreshIn}s`}</span>
          </button>
        </div>
      </div>

      <div className="cw-discovery-filters" role="group" aria-label="热榜筛选">
        {filters.map(filter => {
          const expanded = expandedFilter === filter.key;
          const visibleOptions = expanded ? filter.options : [filter.current];
          return <div className="cw-discovery-filter" key={filter.key} role="group" aria-label={filter.label}
            onKeyDown={event => {
              if (event.key !== 'Escape' || !expanded) return;
              event.stopPropagation();
              event.currentTarget.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
              setExpandedFilter(null);
            }}>
            {visibleOptions.map(value => <button type="button" key={value}
              aria-expanded={expanded ? undefined : false}
              aria-pressed={filter.current === value}
              data-active={(filter.current === value && value > 0) || undefined}
              onClick={() => {
                if (expanded) applyFilters({ [filter.key]: value });
                else setExpandedFilter(filter.key);
              }}>{filter.current === value && filter.label + ' · '}{filter.format(value)}</button>)}
          </div>;
        })}
        <button
          type="button"
          className="cw-discovery-preset"
          data-active={(hours === 4 && maxFollowers === 10000) || undefined}
          onClick={() => applyFilters(hours === 4 && maxFollowers === 10000 ? { hours: 0, maxFollowers: 0 } : { hours: 4, maxFollowers: 10000 })}
        >5M 蹭楼</button>
        <span className="cw-discovery-total">{formatNumber(data.total)} 条</span>
      </div>

      {error ? <p className="ms-inline-error">{error}</p> : null}
      {isLoading ? <p className="ms-social-trending__loading">正在更新趋势...</p> : null}

      {data.items.length > 0 ? (
        <div className="ms-social-trending__list cw-discovery-list">
          <div className="cw-discovery-list-heading"><span>#</span><span>热帖 / 作者</span><span>热度</span><span>操作</span></div>
          {data.items.map((item) => (
            <SocialTrendingRow
              creatingWork={creatingWorkUrl === item.url}
              imported={savedUrls.has(item.url)}
              item={item}
              key={item.tweetId}
              onImport={() => onSource('save', sourceFor(item))}
              onView={() => onSource('view', sourceFor(item))}
              onResearch={() => onSource('research', sourceFor(item))}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="当前筛选暂无热点" description="调整时间、粉丝量或热帖次数后再试。" />
      )}

      {pageCount > 1 ? (
        <div className="ms-social-trending__pagination">
          <span>第 {page} / {pageCount} 页，共 {formatNumber(data.total)} 条</span>
          <div>
            <Button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} size="sm" variant="secondary">上一页</Button>
            <Button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} size="sm" variant="secondary">下一页</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SocialTrendingRow({
  creatingWork,
  imported,
  item,
  onImport,
  onView,
  onResearch
}: {
  creatingWork: boolean;
  imported: boolean;
  item: SocialTrendingItemRecord;
  onImport: () => void;
  onView: () => void;
  onResearch: () => void;
}) {
  const status = statusPresentation(item.status);
  const cleanedText = cleanPostText(item.content);
  const age = item.tweetAge ?? formatDateTime(item.publishTime);

  return (
    <article className="ms-social-trending__row">
      <span className={item.rank <= 3 ? 'ms-social-trending__rank is-top' : 'ms-social-trending__rank'}>{item.rank}</span>
      <div className="ms-social-trending__content">
        <div className="ms-social-trending__post-header">
          <div>
            <strong className="cw-discovery-post">{cleanedText}</strong>
            <span className="cw-discovery-author-line">
              <span>{item.displayName || item.authorHandle} · @{item.authorHandle} · {age}</span>
              {item.hotCount > 0 && <em className="cw-discovery-hot-pill">历史热帖 {formatNumber(item.hotCount)}</em>}
            </span>
          </div>
        </div>
        <div className="ms-social-trending__meta">
          <span>浏览 {formatCompactNumber(item.currentStats.viewCount)}</span>
          <span>喜欢 {formatCompactNumber(item.currentStats.likeCount)}</span>
          <span>转发 {formatCompactNumber(item.currentStats.retweetCount)}</span>
          <span>回复 {formatCompactNumber(item.currentStats.replyCount)}</span>
          <span>粉丝 {formatCompactNumber(item.followersCount)}</span>
        </div>
      </div>
      <div className="cw-discovery-row-meta">
        <Badge tone={status.tone}>{status.label}</Badge>
        <strong className="cw-discovery-velocity">{formatNumber(item.viewsPerMin)}<small> /min</small></strong>
      </div>
      <div className="ms-social-trending__actions">
        <button type="button" className="cw-discovery-icon-btn" onClick={onView} aria-label="查看原帖" title="查看原帖">
          <ExternalLink size={14} aria-hidden="true" />
        </button>
        <button type="button" className="cw-discovery-icon-btn" data-active={imported || undefined} disabled={creatingWork} onClick={onImport}
          aria-label={imported ? '已收藏' : '收藏'} title={imported ? '已收藏' : '收藏'}>
          {imported ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
        </button>
        <Button disabled={creatingWork} onClick={onResearch} size="sm" variant="secondary">挖掘</Button>
      </div>
    </article>
  );
}

function cleanPostText(raw: string) {
  const cleaned = raw.replace(/\s*https?:\/\/t\.co\/\S+/gi, '').replace(/\s{2,}/g, ' ').trim();
  return cleaned || raw.trim();
}

function PlatformTrendingRow({
  creatingWork,
  imported,
  item,
  onImport,
  onView,
  onResearch
}: {
  creatingWork: boolean;
  imported: boolean;
  item: PlatformTrendingItemRecord;
  onImport: () => void;
  onView: () => void;
  onResearch: () => void;
}) {
  return (
    <article className="ms-social-trending__row">
      <span className={item.rank <= 3 ? 'ms-social-trending__rank is-top' : 'ms-social-trending__rank'}>{item.rank}</span>
      <div className="ms-social-trending__content">
        <div className="ms-social-trending__post-header">
          <div>
            <strong className="cw-discovery-post">{item.title}</strong>
            <span className="cw-discovery-author-line">
              {item.authorName ? <span>{item.authorName}</span> : null}
              {item.publishTime ? <span>{formatDateTime(item.publishTime)}</span> : null}
              {item.hashtags.slice(0, 3).map((tag) => <em className="cw-discovery-hot-pill" key={tag}>#{tag}</em>)}
            </span>
          </div>
        </div>
        {item.summary && item.summary !== item.title ? (
          <div className="ms-social-trending__meta">
            <span>{item.summary.slice(0, 140)}</span>
          </div>
        ) : null}
        {(item.metrics.viewCount || item.metrics.likeCount || item.metrics.commentCount) ? (
          <div className="ms-social-trending__meta">
            {item.metrics.viewCount ? <span>播放 {formatCompactNumber(item.metrics.viewCount)}</span> : null}
            {item.metrics.likeCount ? <span>点赞 {formatCompactNumber(item.metrics.likeCount)}</span> : null}
            {item.metrics.commentCount ? <span>评论 {formatCompactNumber(item.metrics.commentCount)}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="cw-discovery-row-meta">
        {item.badge ? <Badge tone={item.badge.tone}>{item.badge.label}</Badge> : null}
        {item.heatValue ? (
          <strong className="cw-discovery-velocity">
            {formatCompactNumber(item.heatValue)}
            <small> {item.heatLabel ?? '热度'}</small>
          </strong>
        ) : null}
      </div>
      <div className="ms-social-trending__actions">
        <button type="button" className="cw-discovery-icon-btn" onClick={onView} aria-label="查看原帖" title="查看原帖">
          <ExternalLink size={14} aria-hidden="true" />
        </button>
        <button type="button" className="cw-discovery-icon-btn" data-active={imported || undefined} disabled={creatingWork} onClick={onImport}
          aria-label={imported ? '已收藏' : '收藏'} title={imported ? '已收藏' : '收藏'}>
          {imported ? <BookmarkCheck size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
        </button>
        <Button disabled={creatingWork} onClick={onResearch} size="sm" variant="secondary">挖掘</Button>
      </div>
    </article>
  );
}

function PlatformGlyph({ name }: { name: PlatformTab }) {
  if (name === 'X') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.4 6.8 14.5 1h-1.2L8.9 6 5.4 1H1.3l5.3 7.6L1.3 15h1.2l4.7-5.3L10.9 15H15L9.4 6.8Zm-1.6 1.9-.5-.8L3 1.9h1.8l3.5 5 .5.8 4.5 6.4h-1.8L7.8 8.7Z" />
    </svg>;
  }
  if (name === 'YouTube') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M14.7 4.4a1.9 1.9 0 0 0-1.3-1.3C12.2 2.8 8 2.8 8 2.8s-4.2 0-5.4.3a1.9 1.9 0 0 0-1.3 1.3C1 5.6 1 8 1 8s0 2.4.3 3.6a1.9 1.9 0 0 0 1.3 1.3c1.2.3 5.4.3 5.4.3s4.2 0 5.4-.3a1.9 1.9 0 0 0 1.3-1.3c.3-1.2.3-3.6.3-3.6s0-2.4-.3-3.6ZM6.6 10.2V5.8L10.4 8l-3.8 2.2Z" />
    </svg>;
  }
  if (name === 'GitHub') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.2a6.8 6.8 0 0 0-2.15 13.25c.34.06.46-.15.46-.33v-1.2c-1.88.41-2.28-.8-2.28-.8-.31-.78-.75-.99-.75-.99-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.61 1.04 1.6.74 1.99.57.06-.44.24-.74.43-.91-1.5-.17-3.08-.75-3.08-3.34 0-.74.26-1.34.7-1.82-.07-.17-.3-.86.07-1.79 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.93.14 1.62.07 1.79.44.48.7 1.08.7 1.82 0 2.6-1.58 3.17-3.09 3.34.24.21.46.63.46 1.27v1.88c0 .18.12.4.47.33A6.8 6.8 0 0 0 8 1.2Z" />
    </svg>;
  }
  if (name === '抖音' || name === 'TikTok') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M10.5 1.5h-1.9v8.4a2.1 2.1 0 1 1-1.5-2V6a4 4 0 1 0 3.4 3.9V5.7a5 5 0 0 0 3 1V4.8a3.1 3.1 0 0 1-3-3.3Z" />
    </svg>;
  }
  if (name === '小红书') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.8" />
      <path d="M5.2 6.2h5.6M5.2 9.8h3.8" strokeLinecap="round" />
    </svg>;
  }
  if (name === '视频号') {
    return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M6.7 5.7 10.6 8l-3.9 2.3V5.7Z" fill="currentColor" stroke="none" />
    </svg>;
  }
  return <svg className="cw-platform-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M3 4.2A1.7 1.7 0 0 1 4.7 2.5h6.6A1.7 1.7 0 0 1 13 4.2v7.6a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 11.8V4.2Z" />
    <path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" strokeLinecap="round" />
  </svg>;
}

function statusPresentation(status: SocialTrendStatus): { label: string; tone: 'danger' | 'warning' | 'neutral' | 'info' } {
  if (status === 'fire') return { label: '暴热', tone: 'danger' };
  if (status === 'hot') return { label: '升温', tone: 'warning' };
  if (status === 'cooling') return { label: '冷却', tone: 'info' };
  if (status === 'stopped') return { label: '停止追踪', tone: 'neutral' };
  return { label: '正常', tone: 'neutral' };
}

function formatNumber(value: number) {
  return new Intl.NumberFormat(getRuntimeLocale(), { maximumFractionDigits: 1 }).format(value);
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat(getRuntimeLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function formatFollowerLimit(value: number) {
  return value >= 1000 ? `${value / 1000}K` : String(value);
}

function formatDateTime(value: string | null) {
  if (!value) return '等待采样';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getRuntimeLocale(), { dateStyle: 'medium', timeStyle: 'medium' }).format(date);
}
