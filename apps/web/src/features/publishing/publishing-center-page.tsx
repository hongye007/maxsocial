'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CalendarDays, CheckCircle2, Cloud, FolderKanban, Globe, Layers, Plus, Settings2 } from 'lucide-react';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { CalendarPage } from '../calendar/calendar-page';
import { CustomChannelsPanel } from './custom-channels-panel';
import { PublishCloudSyncPanel } from './publish-cloud-sync-panel';
import { PublishingPlatformView } from './publishing-platform-view';
import { PublishingWorkspacePage } from './publishing-workspace-page';
import { PublishedWorks } from './published-works';

type PublishingView = 'workspace' | 'platforms' | 'calendar' | 'receipts' | 'custom' | 'cloud';

export function PublishingCenterPage({ initialView = 'workspace' }: { initialView?: PublishingView }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const searchParams = useSearchParams();
  const viewParam = searchParams.get('view');
  const requestedView: PublishingView = viewParam === 'calendar'
    ? 'calendar'
    : viewParam === 'platforms'
      ? 'platforms'
      : viewParam === 'receipts'
        ? 'receipts'
        : viewParam === 'custom'
          ? 'custom'
          : viewParam === 'cloud'
            ? 'cloud'
            : searchParams.get('workId')
              ? 'workspace'
              : initialView;
  const [view, setView] = useState<PublishingView>(requestedView);
  const [mountedViews, setMountedViews] = useState<Record<PublishingView, boolean>>(() => ({
    workspace: requestedView === 'workspace',
    platforms: requestedView === 'platforms',
    calendar: requestedView === 'calendar',
    receipts: requestedView === 'receipts',
    custom: requestedView === 'custom',
    cloud: requestedView === 'cloud'
  }));

  useEffect(() => {
    setView(requestedView);
    setMountedViews((current) => (current[requestedView] ? current : { ...current, [requestedView]: true }));
  }, [requestedView]);

  function selectView(next: PublishingView) {
    setView(next);
    setMountedViews((current) => (current[next] ? current : { ...current, [next]: true }));
    const workId = searchParams.get('workId');
    const targetUrl = next === 'calendar'
      ? '/publishing?view=calendar'
      : next === 'platforms'
        ? '/publishing?view=platforms'
        : next === 'receipts'
          ? '/publishing?view=receipts'
          : next === 'custom'
            ? '/publishing?view=custom'
            : next === 'cloud'
              ? '/publishing?view=cloud'
              : workId
                ? `/publishing?workId=${encodeURIComponent(workId)}`
                : '/publishing';
    window.history.replaceState(null, '', targetUrl);
  }

  return (
    <div className="cw-publishing-center">
      <header className="cw-publishing-center__header">
        <div className="cw-publishing-center__heading-row">
          <div>
            <h1>{zh ? '发布中心' : 'Publishing Center'}</h1>
            <p>{zh ? '按作品、平台或日历视角统筹发布物料、排期与发布回执。' : 'Manage release materials, schedules, and receipts by work, platform, or calendar.'}</p>
          </div>
          <div className="ms-row-actions">
            <Link className="ms-button ms-button--secondary ms-button--sm" href="/settings#channels">
              <Settings2 size={14} aria-hidden="true" />
              <span>{zh ? '渠道账号' : 'Channels'}</span>
            </Link>
            <Link className="ms-button ms-button--primary ms-button--sm" href="/publishing/new">
              <Plus size={14} aria-hidden="true" />
              <span>{zh ? '新增发布' : 'New release'}</span>
            </Link>
          </div>
        </div>

        <nav className="cw-publishing-center__tabs" role="tablist" aria-label={zh ? '发布中心视角切换' : 'Publishing center view switcher'}>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'workspace'}
            data-active={view === 'workspace' ? 'true' : undefined}
            onClick={() => selectView('workspace')}
          >
            <FolderKanban size={15} aria-hidden="true" />
            <span>{zh ? '作品视角' : 'By Work'}</span>
            <span className="cw-sr-only">{zh ? '我的发布' : 'My Publishing'}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'platforms'}
            data-active={view === 'platforms' ? 'true' : undefined}
            onClick={() => selectView('platforms')}
          >
            <Layers size={15} aria-hidden="true" />
            <span>{zh ? '平台视角' : 'By Platform'}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'calendar'}
            data-active={view === 'calendar' ? 'true' : undefined}
            onClick={() => selectView('calendar')}
          >
            <CalendarDays size={15} aria-hidden="true" />
            <span>{zh ? '日历视角' : 'Calendar'}</span>
            <span className="cw-sr-only">{zh ? '发布日历' : 'Publishing Calendar'}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'receipts'}
            data-active={view === 'receipts' ? 'true' : undefined}
            onClick={() => selectView('receipts')}
          >
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{zh ? '已发布回执' : 'Receipts'}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'custom'}
            data-active={view === 'custom' ? 'true' : undefined}
            onClick={() => selectView('custom')}
          >
            <Globe size={15} aria-hidden="true" />
            <span>{zh ? '自定义渠道' : 'Custom Channels'}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="cw-publishing-center__tab"
            aria-selected={view === 'cloud'}
            data-active={view === 'cloud' ? 'true' : undefined}
            onClick={() => selectView('cloud')}
          >
            <Cloud size={15} aria-hidden="true" />
            <span>{zh ? '云端同步' : 'Cloud Sync'}</span>
          </button>
        </nav>
      </header>

      <div className="cw-publishing-center__body">
        {mountedViews.workspace && (
          <div className="cw-publishing-center__pane" hidden={view !== 'workspace'}>
            <PublishingWorkspacePage />
          </div>
        )}
        {mountedViews.platforms && (
          <div className="cw-publishing-center__pane cw-publishing-center__pane--padded" hidden={view !== 'platforms'}>
            <PublishingPlatformView />
          </div>
        )}
        {mountedViews.calendar && (
          <div className="cw-publishing-center__pane cw-publishing-center__pane--padded" hidden={view !== 'calendar'}>
            <CalendarPage embedded />
          </div>
        )}
        {mountedViews.receipts && (
          <div className="cw-publishing-center__pane cw-publishing-center__pane--padded" hidden={view !== 'receipts'}>
            <PublishedWorks />
          </div>
        )}
        {mountedViews.custom && (
          <div className="cw-publishing-center__pane cw-publishing-center__pane--padded" hidden={view !== 'custom'}>
            <CustomChannelsPanel />
          </div>
        )}
        {mountedViews.cloud && (
          <div className="cw-publishing-center__pane cw-publishing-center__pane--padded" hidden={view !== 'cloud'}>
            <PublishCloudSyncPanel />
          </div>
        )}
      </div>
    </div>
  );
}
