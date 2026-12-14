'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { TrendDigest } from './trend-digest';
import { TrendingSourceDrawer, type TrendingSource } from './trending-source-drawer';
import { inspirationSources } from '../creator-ui/inspiration-sources';
import { InspirationInbox } from '../creator-ui/inspiration-inbox';

import { FormEvent, useEffect, useMemo, useState } from 'react';

import {
  ApiError,
  createContentSourceMonitor,
  createInspirationItem,
  archiveRecommendationRun,
  saveCandidateInspiration,
  getApiBaseUrl,
  getCurrentUser,
  getStoredWorkspaceId,
  listContentSourceMonitors,
  listInspirationItems,
  listRecommendationRuns,
  runContentSourceMonitor,
  runRecommendation,
  updateContentSourceMonitor,
  type ContentSourceMonitorRecord,
  type CurrentUserResponse,
  type InspirationItemRecord,
  type RecommendationRunRecord,
  type TopicCandidateRecord
} from '../../lib/api/client';
import {useI18n} from '../../lib/i18n/i18n-provider';
import { t } from '../../lib/i18n';
import { Badge, Button, Drawer, EmptyState, Input, Skeleton } from '../../ui/primitives';
import { SocialTrendingPanel } from './social-trending-panel';

type TrendRadarState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | {
      status: 'ready';
      contentSourceMonitors: ContentSourceMonitorRecord[];
      inspirationItems: InspirationItemRecord[];
      recommendationRuns: RecommendationRunRecord[];
      session: CurrentUserResponse;
      workspaceId: string;
    }
  | { status: 'error'; message: string };

export function TrendRadarPage({ openNew = false }: { openNew?: boolean }) {
  const router = useRouter();
  const{locale}=useI18n();const text=(cn:string,en:string)=>locale==='zh-CN'?cn:en;
  const views = [
    ['scheduled','热点雷达','Trend radar'],
    ['inspiration','灵感','Inspiration'],
    ['subscriptions','热点订阅','Hotspot feeds'],
    ['social','平台热榜','Platform charts']
  ] as const;
  type ViewKey = (typeof views)[number][0];
  const validViewKeys = new Set<string>(views.map(([key]) => key));
  const params = useSearchParams();
  const requestedView = params.get('view');
  const inspirationId = params.get('inspirationId');
  const resolveView = (raw: string | null): ViewKey => {
    if (raw === 'radar') return 'scheduled';
    if (raw === 'analysis' || raw === 'research') return 'subscriptions';
    if (raw === 'github') return 'social';
    if (raw && validViewKeys.has(raw)) return raw as ViewKey;
    return 'scheduled';
  };
  const [activeView, setActiveView] = useState<ViewKey>(() => {
    if (inspirationId) return 'inspiration';
    return resolveView(requestedView);
  });
  function selectView(nextView: ViewKey) {
    setActiveView(nextView);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', nextView);
      if (nextView !== 'inspiration') url.searchParams.delete('inspirationId');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }
  useEffect(() => {
    if (requestedView === 'capture') {
      router.replace('/character-swap?tool=capture');
      return;
    }
    if (inspirationId) setActiveView('inspiration');
    else if (requestedView) setActiveView(resolveView(requestedView));
  }, [requestedView, inspirationId, router]);
  const [state, setState] = useState<TrendRadarState>({ status: 'loading' });
  const [selectedSource, setSelectedSource] = useState<{ mode: 'view' | 'save'; source: TrendingSource } | null>(null);
  const [researchSource, setResearchSource] = useState<TrendingSource | null>(null);
  const [savedNotice, setSavedNotice] = useState('');
  const savedUrls = useMemo(() => new Set(state.status === 'ready'
    ? state.inspirationItems.filter(item => !item.archivedAt).flatMap(item => inspirationSources(item).flatMap(source => source.url ? [source.url] : []))
    : []), [state]);

  function openSource(mode: 'view' | 'save' | 'research', source: TrendingSource) {
    setSavedNotice('');
    if (mode === 'research') {
      setResearchSource(source);
      setActiveView('subscriptions');
    } else {
      setSelectedSource({ mode, source });
    }
  }
  const [formError, setFormError] = useState<string | null>(null);
  const [isAddingInspiration, setIsAddingInspiration] = useState(false);
  const [isCreatingSourceMonitor, setIsCreatingSourceMonitor] = useState(false);
  const [isInspirationDrawerOpen, setIsInspirationDrawerOpen] = useState(openNew);
  const [isSourceMonitorDrawerOpen, setIsSourceMonitorDrawerOpen] = useState(false);
  const [isRunningRecommendation, setIsRunningRecommendation] = useState(false);
  const [runningSourceMonitorId, setRunningSourceMonitorId] = useState<string | null>(null);
  const [creatingProjectCandidateId, setCreatingProjectCandidateId] = useState<string | null>(null);

  useEffect(() => {
    void loadTrendRadar();
  }, []);

  async function loadTrendRadar() {
    try {
      setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
      const session = await getCurrentUser();
      const workspaceId = (session.workspaces.find(w=>w.id===getStoredWorkspaceId())??session.workspaces[0])?.id;

      if (!workspaceId) {
        setState({ status: 'error', message: t('trendRadar.error.noWorkspace') });
        return;
      }

      const [
        inspirationItems,
        contentSourceMonitors,
        recommendationRuns,
      ] = await Promise.all([
        listInspirationItems(workspaceId),
        listContentSourceMonitors(workspaceId),
        listRecommendationRuns(workspaceId),
      ]);

      setState({
        status: 'ready',
        session,
        workspaceId,
        contentSourceMonitors,
        inspirationItems,
        recommendationRuns,
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setState({ status: 'anonymous' });
        return;
      }

      setState({
        status: 'error',
        message: caught instanceof Error ? caught.message : t('trendRadar.error.loadFailed')
      });
    }
  }

  async function handleCreateInspiration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (state.status !== 'ready') {
      return;
    }

    const form = event.currentTarget;
    const formData = new FormData(form);
    setFormError(null);
    setIsAddingInspiration(true);

    try {
      await createInspirationItem({
        workspaceId: state.workspaceId,
        sourceType: 'manual',
        title: String(formData.get('title') ?? ''),
        content: String(formData.get('content') ?? ''),
        tags: ['web', 'trend-radar']
      });

      form.reset();
      await loadTrendRadar();
      setIsInspirationDrawerOpen(false);
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.error.createFailed'));
    } finally {
      setIsAddingInspiration(false);
    }
  }

  async function handleCreateSourceMonitor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (state.status !== 'ready') {
      return;
    }

    const form = event.currentTarget;
    const formData = new FormData(form);
    const kind = String(formData.get('kind') ?? 'url') as ContentSourceMonitorRecord['kind'];
    const sourceUrl = String(formData.get('sourceUrl') ?? '').trim();
    const query = String(formData.get('query') ?? '').trim();

    setFormError(null);
    setIsCreatingSourceMonitor(true);

    try {
      await createContentSourceMonitor({
        workspaceId: state.workspaceId,
        name: String(formData.get('name') ?? ''),
        kind,
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(query ? { query } : {}),
        platform: String(formData.get('platform') ?? 'xiaohongshu'),
        status: 'enabled'
      });

      form.reset();
      await loadTrendRadar();
      setIsSourceMonitorDrawerOpen(false);
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.sourceMonitors.error.createFailed'));
    } finally {
      setIsCreatingSourceMonitor(false);
    }
  }

  async function handleRunSourceMonitor(monitor: ContentSourceMonitorRecord) {
    if (state.status !== 'ready') {
      return;
    }

    setFormError(null);
    setRunningSourceMonitorId(monitor.id);

    try {
      await runContentSourceMonitor(state.workspaceId, monitor.id);
      await loadTrendRadar();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.sourceMonitors.error.runFailed'));
    } finally {
      setRunningSourceMonitorId(null);
    }
  }

  async function handleToggleSourceMonitor(monitor: ContentSourceMonitorRecord) {
    if (state.status !== 'ready') {
      return;
    }

    setFormError(null);
    setRunningSourceMonitorId(monitor.id);

    try {
      await updateContentSourceMonitor(state.workspaceId, monitor.id, {
        status: monitor.status === 'enabled' ? 'paused' : 'enabled'
      });
      await loadTrendRadar();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.sourceMonitors.error.updateFailed'));
    } finally {
      setRunningSourceMonitorId(null);
    }
  }

  async function handleRunRecommendation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (state.status !== 'ready') {
      return;
    }

    const formData = new FormData(event.currentTarget);
    setFormError(null);
    setIsRunningRecommendation(true);

    try {
      const selected = researchSource
        ? state.inspirationItems.find(item => !item.archivedAt &&
            inspirationSources(item).some(source => source.url === researchSource.url)) ??
          (await researchSource.save()).inspirationItem
        : null;
      if (selected?.archivedAt) throw new Error(text('请先恢复该来源对应的灵感。', 'Restore the inspiration for this source first.'));
      await runRecommendation({
        workspaceId: state.workspaceId,
        query: String(formData.get('query') ?? ''),
        inspirationItemIds: selected ? [selected.id] : state.inspirationItems.filter(item => !item.archivedAt).slice(0, 5).map(item => item.id),
        selectedChannelIds: []
      });

      await loadTrendRadar();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.error.runFailed'));
    } finally {
      setIsRunningRecommendation(false);
    }
  }

  async function handleUseResearchResult(candidate: TopicCandidateRecord, create: boolean) {
    if (state.status !== 'ready' || creatingProjectCandidateId) return;
    setFormError(null);
    setCreatingProjectCandidateId(candidate.id);
    try {
      const item = await saveCandidateInspiration(state.workspaceId, candidate.id);
      setState(current => current.status === 'ready' ? {
        ...current, inspirationItems: [item, ...current.inspirationItems.filter(existing => existing.id !== item.id)]
      } : current);
      if (create) {
        const available = new Set(state.inspirationItems.filter(source => !source.archivedAt).map(source => source.id));
        const sources = [item.id, ...candidate.sourceInspirationIds.filter(id => available.has(id))];
        window.location.href = '/projects?new=1&sources=' + [...new Set(sources)].join(',');
      }
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.error.projectFailed'));
    } finally {
      setCreatingProjectCandidateId(null);
    }
  }

  async function handleArchiveResearch(run: RecommendationRunRecord, archived: boolean) {
    setFormError(null);
    try {
      const updated = await archiveRecommendationRun(run, archived);
      setState(current => current.status === 'ready' ? {
        ...current, recommendationRuns: current.recommendationRuns.map(item => item.id === updated.id ? updated : item)
      } : current);
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : t('trendRadar.error.runFailed'));
    }
  }

  return (
    <div className="ms-resource-page cw-discovery">
      <header className="cw-home-intro cw-discovery-intro">
        <div>
          <p className="cw-discovery-eyebrow">{text('创作工作区', 'Creator Workspace')}</p>
          <h1>{text('灵感洞察', 'Inspiration Insights')}</h1>
          <p>{text('收集灵感、观察趋势，准备好再开始创作。', 'Collect ideas, observe trends, and create when ready.')}</p>
        </div>
        {state.status === 'ready' && <Button variant="secondary" onClick={() => {
          setFormError(null);
          setIsInspirationDrawerOpen(true);
        }}>{text('＋ 记录灵感', '+ Record inspiration')}</Button>}
      </header>

      <div className="ms-trend-radar-tabs cw-discovery-tabs" role="tablist" aria-label={text('发现栏目','Discovery sections')}>
        {views.map(([id,cn,en])=><button id={'discovery-tab-'+id} key={id} aria-selected={activeView===id} aria-controls={'discovery-'+id} onClick={()=>selectView(id)} role="tab" type="button">{text(cn,en)}</button>)}
      </div>

      {state.status === 'loading' ? <LoadingRadar /> : null}
      {state.status === 'anonymous' ? <AnonymousRadar /> : null}
      {state.status === 'error' ? <ErrorRadar message={state.message} /> : null}
      {state.status === 'ready' ? (
        <>
          {formError ? <p className="ms-inline-error">{formError}</p> : null}
          {savedNotice && <p className="cw-discovery-saved" role="status">{savedNotice}</p>}
          {selectedSource && <TrendingSourceDrawer key={selectedSource.mode + selectedSource.source.url}
            {...selectedSource} items={state.inspirationItems} onClose={() => setSelectedSource(null)}
            onSaved={item => {
              setState(current => current.status === 'ready' ? {
                ...current, inspirationItems: [item, ...current.inspirationItems.filter(existing => existing.id !== item.id)]
              } : current);
              setSavedNotice(text('已收藏到「' + item.title + '」', 'Saved to “' + item.title + '”'));
              setSelectedSource(null);
            }} />}
          <div role="tabpanel" id={'discovery-'+activeView} aria-labelledby={'discovery-tab-'+activeView}>
          {activeView === 'inspiration' ? <InspirationInbox
            embedded
            focusItemId={inspirationId ?? undefined}
            initialItems={state.inspirationItems}
            onItemsChange={(items) => setState((current) => current.status === 'ready' ? { ...current, inspirationItems: items } : current)}
            openNew={false}
            workspaceId={state.workspaceId}
          /> : null}
          {activeView==='social'?<SocialTrendingPanel initialPlatform={requestedView === 'github' ? 'GitHub' : 'X'} workspaceId={state.workspaceId} savedUrls={savedUrls} onSource={openSource} onImported={()=>void loadTrendRadar()} onOpenCapture={()=>router.push('/character-swap?tool=capture')}/>:null}
          {activeView === 'subscriptions' && <HotspotSubscriptionsPanel
            workspaceId={state.workspaceId}
            monitors={state.contentSourceMonitors}
            savedUrls={savedUrls}
            onSaved={() => void loadTrendRadar()}
            onOpenCreateMonitor={() => { setFormError(null); setIsSourceMonitorDrawerOpen(true); }}
            onOpenScheduled={() => selectView('scheduled')}
            text={text}
          />}
          {activeView === 'scheduled' && <section className="ms-section cw-radar-page-wrap">
            <TrendDigest
              workspaceId={state.workspaceId}
              mode="schedule"
              savedUrls={savedUrls}
              onSaved={() => void loadTrendRadar()}
            />
            <details className="cw-radar-monitors-fold">
              <summary>
                <span>{text('自定义来源监控', 'Custom source monitors')}</span>
                <span className="cw-radar-monitors-count">{state.contentSourceMonitors.length}</span>
              </summary>
              <SourceMonitorPanel isCreating={isCreatingSourceMonitor}
                onOpenCreate={() => { setFormError(null); setIsSourceMonitorDrawerOpen(true); }}
                onRun={handleRunSourceMonitor} onToggle={handleToggleSourceMonitor}
                runningMonitorId={runningSourceMonitorId} monitors={state.contentSourceMonitors} />
            </details>
          </section>}
          </div>
          <Drawer
            className="cw-discovery-drawer"
            isOpen={isInspirationDrawerOpen}
            onClose={() => setIsInspirationDrawerOpen(false)}
            title={t('trendRadar.createInspiration.title')}
          >
            {formError && <p role="alert" className="ms-inline-error">{formError}</p>}
            <InspirationForm isSubmitting={isAddingInspiration} onSubmit={handleCreateInspiration} />
          </Drawer>
          <Drawer
            description={t('trendRadar.sourceMonitors.description')}
            isOpen={isSourceMonitorDrawerOpen}
            onClose={() => setIsSourceMonitorDrawerOpen(false)}
            title={t('trendRadar.sourceMonitors.title')}
          >
            <SourceMonitorCreateForm isCreating={isCreatingSourceMonitor} onCreate={handleCreateSourceMonitor} />
          </Drawer>
        </>
      ) : null}
    </div>
  );
}

function LoadingRadar() {
  return (
    <section className="ms-section">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </section>
  );
}

function AnonymousRadar() {
  return (
    <EmptyState
      title={t('trendRadar.authRequired.title')}
      description={t('trendRadar.authRequired.description')}
      actions={
        <>
          <Button variant="primary" onClick={() => (window.location.href = '/login')}>
            {t('auth.login.submit')}
          </Button>
          <Button variant="secondary" onClick={() => (window.location.href = '/register')}>
            {t('auth.register.submit')}
          </Button>
        </>
      }
    />
  );
}

function ErrorRadar({ message }: { message: string }) {
  return (
    <EmptyState title={t('trendRadar.error.title')} description={t('trendRadar.error.loadFailed')}>
      <p className="ms-inline-error">{message}</p>
    </EmptyState>
  );
}

function SourceMonitorPanel({
  isCreating,
  monitors,
  onOpenCreate,
  onRun,
  onToggle,
  runningMonitorId
}: {
  isCreating: boolean;
  monitors: ContentSourceMonitorRecord[];
  onOpenCreate: () => void;
  onRun: (monitor: ContentSourceMonitorRecord) => void;
  onToggle: (monitor: ContentSourceMonitorRecord) => void;
  runningMonitorId: string | null;
}) {
  return (
    <section className="ms-section" aria-labelledby="source-monitor-heading">
      <div className="ms-section__header">
        <div>
          <h2 id="source-monitor-heading">{t('trendRadar.sourceMonitors.title')}</h2>
          <p>{t('trendRadar.sourceMonitors.description')}</p>
        </div>
        <Badge tone={monitors.some((monitor) => monitor.status === 'enabled') ? 'success' : 'neutral'}>
          {monitors.length}
        </Badge>
      </div>

      <Button disabled={isCreating} variant="secondary" onClick={onOpenCreate}>
        {t('trendRadar.sourceMonitors.create')}
      </Button>

      {monitors.length > 0 ? (
        <div className="ms-list">
          {monitors.map((monitor) => (
            <article className="ms-list__row" key={monitor.id}>
              <div>
                <h3>{monitor.name}</h3>
                <p>
                  {sourceMonitorKindLabel(monitor.kind)} · {sourceMonitorStatusLabel(monitor.status)} ·{' '}
                  {monitor.query ?? monitor.sourceUrl ?? t('trendRadar.sourceMonitors.noSource')}
                </p>
                <p className="ms-muted-line">
                  {monitor.lastRunMessage ?? t('trendRadar.sourceMonitors.neverRun')}
                </p>
              </div>
              <span className="ms-row-actions">
                <Button
                  disabled={monitor.status !== 'enabled'}
                  isLoading={runningMonitorId === monitor.id && monitor.status === 'enabled'}
                  onClick={() => onRun(monitor)}
                  size="sm"
                  type="button"
                  variant="primary"
                >
                  {t('trendRadar.sourceMonitors.runOnce')}
                </Button>
                <Button
                  isLoading={runningMonitorId === monitor.id && monitor.status !== 'enabled'}
                  onClick={() => onToggle(monitor)}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  {monitor.status === 'enabled'
                    ? t('trendRadar.sourceMonitors.pause')
                    : t('trendRadar.sourceMonitors.enable')}
                </Button>
              </span>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title={t('trendRadar.sourceMonitors.emptyTitle')}
          description={t('trendRadar.sourceMonitors.emptyDescription')}
        />
      )}
    </section>
  );
}

function SourceMonitorCreateForm({
  isCreating,
  onCreate
}: {
  isCreating: boolean;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="ms-trend-form" onSubmit={onCreate}>
      <Input
        defaultValue="Weekly competitor watch"
        label={t('trendRadar.sourceMonitors.name')}
        name="name"
        required
      />
      <label className="ms-field">
        <span className="ms-field__label">{t('trendRadar.sourceMonitors.kind')}</span>
        <select className="ms-input" defaultValue="url" name="kind">
          <option value="url">{t('trendRadar.sourceMonitors.kind.url')}</option>
          <option value="keyword">{t('trendRadar.sourceMonitors.kind.keyword')}</option>
          <option value="rss">{t('trendRadar.sourceMonitors.kind.rss')}</option>
        </select>
      </label>
      <Input
        defaultValue="https://example.com/source"
        label={t('trendRadar.sourceMonitors.sourceUrl')}
        name="sourceUrl"
      />
      <Input
        defaultValue="creator operations workflow"
        label={t('trendRadar.sourceMonitors.query')}
        name="query"
      />
      <label className="ms-field">
        <span className="ms-field__label">{t('trendRadar.createInspiration.platform')}</span>
        <select className="ms-input" defaultValue="xiaohongshu" name="platform">
          <option value="xiaohongshu">{t('channels.platform.xiaohongshu')}</option>
          <option value="telegram">{t('channels.platform.telegram')}</option>
          <option value="youtube">{t('channels.platform.youtube')}</option>
          <option value="x">{t('channels.platform.x')}</option>
        </select>
      </label>
      <Button isLoading={isCreating} type="submit" variant="primary">
        {t('trendRadar.sourceMonitors.create')}
      </Button>
    </form>
  );
}

function sourceMonitorKindLabel(kind: ContentSourceMonitorRecord['kind']) {
  if (kind === 'keyword') {
    return t('trendRadar.sourceMonitors.kind.keyword');
  }

  if (kind === 'rss') {
    return t('trendRadar.sourceMonitors.kind.rss');
  }

  return t('trendRadar.sourceMonitors.kind.url');
}

function sourceMonitorStatusLabel(status: ContentSourceMonitorRecord['status']) {
  return status === 'enabled'
    ? t('trendRadar.sourceMonitors.status.enabled')
    : t('trendRadar.sourceMonitors.status.paused');
}

function InspirationForm({ isSubmitting, onSubmit }: {
  isSubmitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <form className="cw-discovery-save" id="inspiration-form" onSubmit={onSubmit}>
    <Input label={t('trendRadar.createInspiration.titleField')} name="title" required maxLength={200} />
    <label className="ms-field">
      <span className="ms-field__label">{t('trendRadar.createInspiration.content')}</span>
      <textarea className="ms-input ms-textarea" name="content" required maxLength={5000} rows={6} />
    </label>
    <div className="cw-discovery-drawer-actions">
      <Button isLoading={isSubmitting} type="submit" variant="primary">{t('trendRadar.createInspiration.submit')}</Button>
    </div>
  </form>;
}


function HotspotSubscriptionsPanel({
  workspaceId,
  monitors,
  savedUrls,
  onSaved,
  onOpenCreateMonitor,
  onOpenScheduled,
  text
}: {
  workspaceId: string;
  monitors: ContentSourceMonitorRecord[];
  savedUrls: Set<string>;
  onSaved: () => void;
  onOpenCreateMonitor: () => void;
  onOpenScheduled: () => void;
  text: (cn: string, en: string) => string;
}) {
  const [copied, setCopied] = useState(false);
  const ingestUrl = `${getApiBaseUrl()}/workspaces/${workspaceId}/inspirations`;
  const activeMonitorCount = monitors.filter((m) => m.status === 'enabled').length;

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(ingestUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
  }

  return (
    <div className="cw-hotspot-subs">
      <section className="cw-hotspot-sub-card" aria-label={text('Muse 每日热点投稿接入', 'Muse daily hotspot feed')}>
        <header className="cw-hotspot-sub-card__head">
          <div>
            <h2>{text('Muse 每日热点订阅与投稿', 'Muse Daily Hotspot Feed')}</h2>
            <p>
              {text(
                '由 Muse 每日定时采集全网热点并向 MaxSocial 自动投稿，投稿内容直接进入「灵感」待选题；也可在此查看每日热点摘要与已启用的信源监控。',
                'Muse collects daily hotspots and submits them into MaxSocial Inspiration automatically. Manage active source monitors and review daily digests below.'
              )}
            </p>
          </div>
          <div className="cw-hotspot-sub-card__actions">
            <Button size="sm" variant="secondary" onClick={onOpenCreateMonitor}>
              {text('＋ 添加信源订阅', '+ Add source')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenScheduled}>
              {text(`定时采集 (${activeMonitorCount})`, `Schedules (${activeMonitorCount})`)}
            </Button>
          </div>
        </header>

        <div className="cw-hotspot-sub-card__endpoint">
          <div>
            <small>{text('外部投稿接口（Muse Webhook / POST）', 'External submission endpoint (Muse POST)')}</small>
            <code>POST {ingestUrl}</code>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void copyEndpoint()}>
            {copied ? text('已复制', 'Copied') : text('复制接口地址', 'Copy endpoint')}
          </Button>
        </div>
      </section>

      <div className="cw-trend-analysis">
        <TrendDigest workspaceId={workspaceId} mode="analysis" savedUrls={savedUrls} onSaved={onSaved} />
      </div>
    </div>
  );
}
