'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  getCurrentUser,
  listChannels,
  listContentProjects,
  listPublishJobs,
  listPublishPackages,
  type ChannelRecord
} from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, EmptyState, Skeleton } from '../../ui/primitives';
import { releasePlatformLabel } from '../creator-projects/release-kit-model';
import { buildPublishingWorks, type PublishingChannelStatus, type PublishingWork, type PublishingWorkChannel } from './publishing-workspace-model';

type PlatformEntry = {
  work: PublishingWork;
  channel: PublishingWorkChannel;
};

type StatusFilter = 'all' | PublishingChannelStatus;

function statusBadge(status: PublishingChannelStatus, zh: boolean): { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' } {
  switch (status) {
    case 'published':
      return { label: zh ? '已发布' : 'Published', tone: 'success' };
    case 'publishing':
      return { label: zh ? '发布/排期中' : 'Publishing', tone: 'info' };
    case 'failed':
      return { label: zh ? '发布失败' : 'Failed', tone: 'danger' };
    case 'ready':
      return { label: zh ? '待确认发布' : 'Ready to confirm', tone: 'warning' };
    default:
      return { label: zh ? '物料准备中' : 'Draft', tone: 'neutral' };
  }
}

export function PublishingPlatformView() {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [works, setWorks] = useState<PublishingWork[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [selectedPlatform, setSelectedPlatform] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const current = await getCurrentUser();
        const workspaceId = current.workspaces[0]?.id;
        if (!workspaceId) {
          if (active) setWorks([]);
          return;
        }
        const [projects, packages, jobs, workspaceChannels] = await Promise.all([
          listContentProjects(workspaceId),
          listPublishPackages(workspaceId),
          listPublishJobs(workspaceId),
          listChannels(workspaceId)
        ]);
        if (!active) return;
        setChannels(workspaceChannels);
        setWorks(buildPublishingWorks(projects, packages, jobs));
      } catch (caught) {
        if (!active) return;
        const message = caught instanceof Error ? caught.message : '';
        if ((caught instanceof DOMException && caught.name === 'AbortError') || /abort/i.test(message)) return;
        setError(message || (zh ? '加载平台视角失败。' : 'Could not load platform view.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [zh]);

  const entries = useMemo<PlatformEntry[]>(() => {
    return works.flatMap((work) => work.channels.map((channel) => ({ work, channel })));
  }, [works]);

  const platformSummaries = useMemo(() => {
    const map = new Map<string, { platform: string; total: number; ready: number; published: number; failed: number; connected: number }>();
    for (const channel of channels) {
      const current = map.get(channel.platform) ?? { platform: channel.platform, total: 0, ready: 0, published: 0, failed: 0, connected: 0 };
      current.connected += 1;
      map.set(channel.platform, current);
    }
    for (const entry of entries) {
      const key = entry.channel.platform;
      const current = map.get(key) ?? { platform: key, total: 0, ready: 0, published: 0, failed: 0, connected: 0 };
      current.total += 1;
      if (entry.channel.status === 'ready' || entry.channel.status === 'publishing') current.ready += 1;
      if (entry.channel.status === 'published') current.published += 1;
      if (entry.channel.status === 'failed') current.failed += 1;
      map.set(key, current);
    }
    return [...map.values()].sort((left, right) => right.total - left.total || left.platform.localeCompare(right.platform));
  }, [channels, entries]);

  const visibleEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (selectedPlatform !== 'all' && entry.channel.platform !== selectedPlatform) return false;
      if (statusFilter !== 'all' && entry.channel.status !== statusFilter) return false;
      return true;
    });
  }, [entries, selectedPlatform, statusFilter]);

  if (loading) {
    return (
      <section className="cw-platform-view" aria-label={zh ? '平台视角' : 'Platform view'}>
        <Skeleton className="ms-skeleton--line" />
        <Skeleton className="ms-skeleton--card" />
      </section>
    );
  }

  if (error) {
    return <p className="ms-inline-error" role="alert">{error}</p>;
  }

  return (
    <section className="cw-platform-view" aria-label={zh ? '平台视角' : 'Platform view'}>
      <div className="cw-platform-view__toolbar">
        <div className="cw-asset-filters" role="tablist" aria-label={zh ? '选择平台' : 'Select platform'}>
        <button
          type="button"
          role="tab"
          aria-selected={selectedPlatform === 'all'}
          className={selectedPlatform === 'all' ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
          onClick={() => setSelectedPlatform('all')}
        >
          {zh ? `全部平台 (${entries.length})` : `All platforms (${entries.length})`}
        </button>
        {platformSummaries.map((summary) => (
          <button
            key={summary.platform}
            type="button"
            role="tab"
            aria-selected={selectedPlatform === summary.platform}
            className={selectedPlatform === summary.platform ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
            onClick={() => setSelectedPlatform(summary.platform)}
          >
            {releasePlatformLabel(summary.platform, zh)} ({summary.total})
          </button>
        ))}
      </div>

      <div className="cw-asset-filters" aria-label={zh ? '按状态筛选' : 'Filter by status'}>
        {([
          ['all', zh ? '全部状态' : 'All'],
          ['draft', zh ? '物料准备中' : 'Draft'],
          ['ready', zh ? '待确认发布' : 'Ready'],
          ['publishing', zh ? '发布/排期中' : 'Publishing'],
          ['published', zh ? '已发布' : 'Published'],
          ['failed', zh ? '失败' : 'Failed'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={statusFilter === key}
            className={statusFilter === key ? 'cw-asset-control cw-asset-control--primary' : 'cw-asset-control'}
            onClick={() => setStatusFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      </div>

      {visibleEntries.length === 0 ? (
        <EmptyState
          title={zh ? '当前筛选下没有发布任务' : 'No releases match this filter'}
          description={zh ? '在「作品创作」审阅通过成片后，选择目标平台生成发布物料，就会汇总到这里。' : 'Approve a video in Creation and prepare platform materials to see them here.'}
        />
      ) : (
        <div className="cw-platform-view__list">
          {visibleEntries.map(({ work, channel }) => {
            const badge = statusBadge(channel.status, zh);
            const title = channel.packageItem?.title || work.project.title;
            const body = channel.packageItem?.body || '';
            return (
              <article key={`${work.id}:${channel.platform}`} className="cw-platform-view__card">
                <header className="cw-platform-view__card-header">
                  <div>
                    <div className="cw-platform-view__meta">
                      <Badge tone="neutral">{releasePlatformLabel(channel.platform, zh)}</Badge>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      <small>{work.project.title}</small>
                    </div>
                    <strong>{title}</strong>
                  </div>
                  <div className="ms-row-actions">
                    <Link className="ms-button ms-button--secondary ms-button--sm" href={`/projects?projectId=${encodeURIComponent(work.id)}`}>
                      {zh ? '调整物料与文案' : 'Edit materials'}
                    </Link>
                    <Link className="ms-button ms-button--primary ms-button--sm" href={`/publishing?workId=${encodeURIComponent(work.id)}`}>
                      {zh ? '进入发布处理' : 'Open release'}
                    </Link>
                  </div>
                </header>
                {body.trim() && <p className="cw-platform-view__excerpt">{body.trim().slice(0, 180)}{body.trim().length > 180 ? '…' : ''}</p>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
