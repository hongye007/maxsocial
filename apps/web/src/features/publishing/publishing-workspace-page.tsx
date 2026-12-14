'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { channelPlatformSchema } from '@maxsocial/shared';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  Image as ImageIcon,
  Link2,
  Maximize2,
  Minimize2,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  UploadCloud,
  Video,
  X
} from 'lucide-react';

import {
  ApiError,
  addReleaseTargets,
  createPublishJob,
  createPublishPackage,
  fetchProductionAsset,
  generateContentVariants,
  getApiBaseUrl,
  getCurrentUser,
  getManualHandoff,
  getPublishPackage,
  getStoredAuthToken,
  getWorkDetail,
  listChannelProviders,
  listChannels,
  listContentProjects,
  listPublishJobs,
  listPublishMetricSnapshots,
  listPublishPackages,
  prepareManualHandoff,
  recordManualHandoff,
  requestWorkRevision,
  reviewCopyVersion,
  runPublishJobExternalDelivery,
  runPublishJobProviderPreflight,
  saveContentVersion,
  validateContentVariants,
  updatePublishJob,
  type ChannelRecord,
  type ChannelProviderRecord,
  type ContentProjectRecord,
  type ContentValidationRecord,
  type ManualHandoffRecord,
  type PublishMetricSnapshotRecord,
  type PublishJobRecord,
  type PublishPackageRecord
} from '../../lib/api/client';
import { getMaxSocialDesktop, isPublishingBrowserPlatform, type PublishingBrowserStatus } from '../../lib/desktop/client';
import { AiCoverGenerator } from '../creator-projects/ai-cover-generator';
import { getCachedLocalVideo, putCachedLocalVideo } from '../../lib/media/local-video-lru-cache';
import { t } from '../../lib/i18n';
import { Badge, Button, Drawer, EmptyState, Input, Select, Skeleton } from '../../ui/primitives';
import {
  activePublishingChannels,
  buildPublishingWorks,
  createPublishingDraftChannel,
  publishingWorkspaceStage,
  type PublishingChannelStatus,
  type PublishingWorkspaceStage,
  type PublishingWork,
  type PublishingWorkChannel
} from './publishing-workspace-model';

type WorkspaceState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      workspaceId: string;
      channels: ChannelRecord[];
      providers: ChannelProviderRecord[];
      metrics: PublishMetricSnapshotRecord[];
      works: PublishingWork[];
    };

const supportedPlatforms = channelPlatformSchema.options;

type ChannelSetupDraft = {
  workId: string;
  platform: string;
  accountId: string;
  contentType: 'video' | 'image' | 'text';
  deliveryMode: 'manual' | 'automatic';
};

type PublishingJobView = PublishJobRecord | NonNullable<ManualHandoffRecord['targets'][number]['job']>;

export function PublishingWorkspacePage() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [state, setState] = useState<WorkspaceState>({ status: 'loading' });
  const [search, setSearch] = useState('');
  const [directoryOpen, setDirectoryOpen] = useState(true);
  const [groups, setGroups] = useState<Record<PublishingWorkspaceStage, boolean>>({ preparing: true, publishing: true, published: false });
  const [addChannelOpen, setAddChannelOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [channelSetupDraft, setChannelSetupDraft] = useState<ChannelSetupDraft | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const selectedWorkId = searchParams.get('workId');
  const selectedPlatform = searchParams.get('channel');

  useEffect(() => {
    let disposed = false;
    async function load() {
      try {
        const session = await getCurrentUser();
        const workspaceId = session.workspaces[0]?.id;
        if (!workspaceId) throw new Error(t('publishing.error.noWorkspace'));
        const [projects, packages, jobs, channels, providers, metrics] = await Promise.all([
          listContentProjects(workspaceId, { includeArchived: true }),
          listPublishPackages(workspaceId, { includeArchived: true }),
          listPublishJobs(workspaceId),
          listChannels(workspaceId),
          listChannelProviders(),
          listPublishMetricSnapshots(workspaceId)
        ]);
        if (!disposed) {
          setState({ status: 'ready', workspaceId, channels, providers, metrics, works: buildPublishingWorks(projects, packages, jobs) });
        }
      } catch (caught) {
        if (disposed) return;
        if (caught instanceof ApiError && caught.status === 401) setState({ status: 'anonymous' });
        else setState({ status: 'error', message: caught instanceof Error ? caught.message : t('publishing.error.loadFailed') });
      }
    }
    void load();
    return () => { disposed = true; };
  }, [refreshKey]);

  const visibleWorks = useMemo(() => {
    if (state.status !== 'ready') return [];
    const handedOff = state.works.filter(
      (work) => work.id === selectedWorkId || work.packages.length > 0 || activePublishingChannels(work).length > 0
    );
    const query = search.trim().toLocaleLowerCase();
    if (!query) return handedOff;
    return handedOff.filter((work) => [work.project.title, work.projectLabel, ...activePublishingChannels(work).map((channel) => platformLabel(channel.platform))]
      .some((value) => value.toLocaleLowerCase().includes(query)));
  }, [search, selectedWorkId, state]);

  const preparingWorks = visibleWorks.filter((work) => publishingWorkspaceStage(work) === 'preparing');
  const publishingWorks = visibleWorks.filter((work) => publishingWorkspaceStage(work) === 'publishing');
  const publishedWorks = visibleWorks.filter((work) => publishingWorkspaceStage(work) === 'published');
  const selectedWork = visibleWorks.find((work) => work.id === selectedWorkId)
    ?? publishingWorks[0]
    ?? preparingWorks[0]
    ?? publishedWorks[0]
    ?? null;
  const draftChannel = selectedWork && channelSetupDraft?.workId === selectedWork.id
    ? createPublishingDraftChannel(channelSetupDraft.platform)
    : null;
  const activeChannels = selectedWork
    ? activePublishingChannels(selectedWork)
    : [];
  const selectedChannel = activeChannels.find((channel) => channel.platform === selectedPlatform)
    ?? (draftChannel?.platform === selectedPlatform ? draftChannel : null)
    ?? activeChannels[0]
    ?? draftChannel;
  const selectedVariantVersionId = selectedWork?.project.variants.find((variant) => variant.platform === selectedChannel?.platform)?.currentVersionId ?? null;
  const selectedStage = selectedWork ? publishingWorkspaceStage(selectedWork) : null;

  useEffect(() => {
    if (!selectedStage) return;
    setGroups((current) => current[selectedStage] ? current : { ...current, [selectedStage]: true });
  }, [selectedStage]);

  useEffect(() => {
    if (!selectedWork || !selectedChannel) return;
    if (selectedWork.id === selectedWorkId && selectedChannel.platform === selectedPlatform) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('workId', selectedWork.id);
    params.set('channel', selectedChannel.platform);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router, searchParams, selectedChannel, selectedPlatform, selectedWork, selectedWorkId]);

  function select(workId: string, platform?: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('workId', workId);
    if (platform) params.set('channel', platform);
    else params.delete('channel');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  if (state.status === 'loading') return <PublishingWorkspaceLoading />;
  if (state.status === 'anonymous') return <EmptyState title={t('publishing.authRequired.title')} description={t('publishing.authRequired.description')} />;
  if (state.status === 'error') return <EmptyState title={t('publishing.error.title')} description={state.message} actions={<Button onClick={() => setRefreshKey((value) => value + 1)}>{t('common.refresh')}</Button>} />;

  return (
    <div className="ms-release-workspace" data-directory={directoryOpen ? 'expanded' : 'collapsed'}>
      <aside className="ms-release-directory" aria-label={t('publishing.workspace.directory')} id="ms-release-directory">
        <header className="ms-release-directory__header">
          <h1>{t('publishing.workspace.title')}</h1>
          <Button
            aria-controls="ms-release-directory"
            aria-expanded={directoryOpen}
            aria-label={directoryOpen ? t('publishing.workspace.collapseDirectory') : t('publishing.workspace.expandDirectory')}
            className="ms-release-directory__toggle"
            onClick={() => setDirectoryOpen((value) => !value)}
            size="icon"
            title={directoryOpen ? t('publishing.workspace.collapseDirectory') : t('publishing.workspace.expandDirectory')}
            variant="ghost"
          >
            {directoryOpen ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
          </Button>
        </header>
        {directoryOpen ? (
          <Button variant="primary" onClick={() => router.push('/publishing/new')}>
            {t('publishing.external.new')}
          </Button>
        ) : null}
        {directoryOpen ? <a href="/publishing/new#external-packages">{t('publishing.external.packages')}</a> : null}
        <Input
          label={t('publishing.workspace.search')}
          name="releaseSearch"
          onChange={(event) => {
            const query = event.target.value;
            setSearch(query);
            setGroups(query.trim()
              ? { preparing: true, publishing: true, published: true }
              : { preparing: true, publishing: true, published: false });
          }}
          placeholder={t('publishing.workspace.searchPlaceholder')}
          type="search"
          value={search}
        />
        <div
          className="cw-project-group-stack ms-release-directory__groups"
          style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {([
              ['preparing', t('publishing.workspace.preparing'), preparingWorks, 'drafts', t('publishing.workspace.noPreparing')],
              ['publishing', t('publishing.workspace.publishing'), publishingWorks, 'publishing', t('publishing.workspace.noPublishing')]
            ] as const).map(([stage, label, works, colorGroup, emptyLabel]) => {
              const expanded = groups[stage];
              return (
                <section className="cw-project-group" data-group={colorGroup} key={stage}>
                  <h2>
                    <button
                      aria-controls={`ms-release-group-${stage}`}
                      aria-expanded={expanded}
                      className="cw-project-group-heading"
                      onClick={() => setGroups((current) => ({ ...current, [stage]: !current[stage] }))}
                      type="button"
                    >
                      <span className="cw-project-glyph" data-icon={expanded ? 'group-open' : 'group-closed'} aria-hidden="true" />
                      <span>{label}</span><span className="cw-project-count">{works.length}</span>
                    </button>
                  </h2>
                  <div className="cw-project-group-rows" hidden={!expanded} id={`ms-release-group-${stage}`} role="list">
                    {works.map((work) => <PublishingWorkRow key={work.id} work={work} selectedWorkId={selectedWork?.id ?? null} selectedPlatform={selectedChannel?.platform ?? null} onSelect={select} />)}
                    {works.length === 0 ? <p className="cw-project-group-empty">{emptyLabel}</p> : null}
                  </div>
                </section>
              );
            })}
          </div>
          <section
            className="cw-project-group"
            data-group="archived"
            style={{
              marginTop: 'auto',
              paddingTop: 12,
              borderTop: '1px solid var(--ms-border, rgba(255, 255, 255, 0.08))',
              flexShrink: 0
            }}
          >
            <h2>
              <button
                aria-controls="ms-release-group-published"
                aria-expanded={groups.published}
                className="cw-project-group-heading"
                onClick={() => setGroups((current) => ({ ...current, published: !current.published }))}
                type="button"
              >
                <span className="cw-project-glyph" data-icon={groups.published ? 'group-open' : 'group-closed'} aria-hidden="true" />
                <span>{t('publishing.workspace.published')}</span><span className="cw-project-count">{publishedWorks.length}</span>
              </button>
            </h2>
            <div className="cw-project-group-rows" hidden={!groups.published} id="ms-release-group-published" role="list" style={{ maxHeight: 260, overflowY: 'auto' }}>
              {publishedWorks.map((work) => <PublishingWorkRow key={work.id} work={work} selectedWorkId={selectedWork?.id ?? null} selectedPlatform={selectedChannel?.platform ?? null} onSelect={select} />)}
              {publishedWorks.length === 0 ? <p className="cw-project-group-empty">{t('publishing.workspace.noPublished')}</p> : null}
            </div>
          </section>
        </div>
      </aside>

      <main className="ms-release-detail">
        {selectedWork ? (
          <>
            <header className="ms-release-detail__header">
              <div>
                <div className="ms-release-detail__title-row">
                  <h2>{selectedWork.project.title}</h2>
                  {selectedWork.project.revisionRequestedAt ? (
                    <span className="ms-release-master-badge" data-tone="revising">
                      修改中 · 基于 v{selectedWork.project.finalizedVersion ?? 1}
                    </span>
                  ) : selectedWork.project.finalizedAt ? (
                    <span className="ms-release-master-badge" data-tone="finalized">
                      定稿 v{selectedWork.project.finalizedVersion ?? 1}
                    </span>
                  ) : null}
                </div>
                <p>
                  {t('publishing.workspace.project')} · {selectedWork.projectLabel}
                  {selectedWork.project.revisionRequestedAt && selectedWork.project.revisionRequestNote ? (
                    <> · <a className="ms-release-revision-link" href={`/projects?projectId=${encodeURIComponent(selectedWork.id)}`}>查看修改进度 →</a></>
                  ) : null}
                </p>
              </div>
              <div className="ms-release-detail__actions">
                {selectedWork.project.finalizedAt && !selectedWork.project.revisionRequestedAt ? (
                  <Button size="sm" variant="ghost" onClick={() => setRevisionOpen(true)}>要求修改成片</Button>
                ) : null}
                <Button className="ms-release-add-channel-button" size="sm" variant="secondary" onClick={() => setAddChannelOpen(true)}>{t('publishing.workspace.addChannel')}</Button>
              </div>
            </header>
            {selectedChannel ? <nav className="ms-release-channel-tabs" aria-label={t('publishing.workspace.channels')}>
              {[...activeChannels, ...(draftChannel && !activeChannels.some((channel) => channel.platform === draftChannel.platform) ? [draftChannel] : [])].map((channel) => (
                <button
                  aria-current={channel.platform === selectedChannel.platform ? 'page' : undefined}
                  key={channel.platform}
                  onClick={() => select(selectedWork.id, channel.platform)}
                  type="button"
                >
                  <span>{platformLabel(channel.platform)}</span>
                  <ChannelStatus status={channel.status} />
                </button>
              ))}
            </nav> : null}
            {selectedChannel ? <PublishingChannelEditor
              key={`${selectedWork.id}:${selectedChannel.platform}:${selectedChannel.currentPackage?.id ?? 'none'}:${selectedVariantVersionId ?? 'none'}`}
              accounts={state.channels.filter((channel) => channel.platform === selectedChannel.platform && channel.authStatus !== 'disabled')}
              channel={selectedChannel}
              initialSetup={channelSetupDraft?.workId === selectedWork.id && channelSetupDraft.platform === selectedChannel.platform ? channelSetupDraft : null}
              metrics={state.metrics}
              onChanged={() => setRefreshKey((value) => value + 1)}
              provider={state.providers.find((provider) => provider.id === selectedChannel.platform) ?? null}
              work={selectedWork}
              workspaceId={state.workspaceId}
            /> : <section className="ms-release-channel-empty">
              <div>
                <small>{t('publishing.workspace.preparing')}</small>
                <h3>{t('publishing.workspace.emptyChannelTitle')}</h3>
                <p>{t('publishing.workspace.emptyChannelDescription')}</p>
              </div>
              <Button variant="primary" onClick={() => setAddChannelOpen(true)}>{t('publishing.workspace.addChannel')}</Button>
            </section>}
            <AddChannelDrawer
              key={selectedWork.id}
              accounts={state.channels}
              providers={state.providers}
              isOpen={addChannelOpen}
              onClose={() => setAddChannelOpen(false)}
              onCreated={(setup) => {
                setAddChannelOpen(false);
                setChannelSetupDraft(setup);
                setRefreshKey((value) => value + 1);
                select(selectedWork.id, setup.platform);
              }}
              work={selectedWork}
              workspaceId={state.workspaceId}
            />
            <RevisionRequestDrawer
              isOpen={revisionOpen}
              onClose={() => setRevisionOpen(false)}
              onSubmitted={() => {
                setRevisionOpen(false);
                setRefreshKey((value) => value + 1);
              }}
              platform={selectedChannel?.platform}
              work={selectedWork}
              workspaceId={state.workspaceId}
            />
          </>
        ) : (
          <EmptyState title={t('publishing.workspace.empty')} description={t('publishing.workspace.emptyDescription')} />
        )}
      </main>
    </div>
  );
}

function PublishingWorkRow({ work, selectedWorkId, selectedPlatform, onSelect }: {
  work: PublishingWork;
  selectedWorkId: string | null;
  selectedPlatform: string | null;
  onSelect: (workId: string, platform?: string) => void;
}) {
  const active = activePublishingChannels(work);
  const platform = selectedWorkId === work.id && selectedPlatform && active.some((channel) => channel.platform === selectedPlatform)
    ? selectedPlatform
    : active[0]?.platform;
  const publishedCount = active.filter((channel) => channel.status === 'published').length;
  const hasFailed = active.some((channel) => channel.status === 'failed');
  const progressMeta = active.length > 1 && publishedCount > 0 && publishedCount < active.length
    ? ` · ${publishedCount}/${active.length} ${t('publishing.workspace.status.published')}`
    : hasFailed
      ? ` · ${t('publishing.workspace.status.failed')}`
      : '';

  return (
    <article className="ms-release-work cw-project-row" data-current={work.id === selectedWorkId || undefined} role="listitem">
      <button
        aria-current={work.id === selectedWorkId ? 'true' : undefined}
        aria-label={work.project.title}
        className="cw-project-row-main"
        onClick={() => onSelect(work.id, platform)}
        title={work.project.title}
        type="button"
      >
        <span className="cw-project-row-title"><strong className="cw-project-row-title-text">{work.project.title}</strong></span>
        <small>
          <time dateTime={work.updatedAt}>{formatDate(work.updatedAt)}</time>
          {progressMeta ? <span className="ms-release-work__progress">{progressMeta}</span> : null}
        </small>
      </button>
    </article>
  );
}

function PublishingChannelEditor({ accounts, channel, initialSetup, metrics, onChanged, provider, work, workspaceId }: {
  accounts: ChannelRecord[];
  channel: PublishingWorkChannel;
  initialSetup: ChannelSetupDraft | null;
  metrics: PublishMetricSnapshotRecord[];
  onChanged: () => void;
  provider: ChannelProviderRecord | null;
  work: PublishingWork;
  workspaceId: string;
}) {
  const variant = work.project.variants.find((entry) => entry.platform === channel.platform) ?? null;
  const [title, setTitle] = useState(variant?.title ?? channel.packageItem?.title ?? '');
  const [body, setBody] = useState(variant?.body ?? channel.packageItem?.body ?? '');
  useEffect(() => {
    if (!variant) return;
    setTitle(variant.title);
    setBody(variant.body);
  }, [variant?.id, variant?.currentVersionId]);
  const [contentType, setContentType] = useState(initialSetup?.contentType ?? inferContentType(channel.packageItem, work.project.assets));
  const contentTypes = useMemo(() => availableContentTypes(provider), [provider]);
  const [accountId, setAccountId] = useState(channel.currentJob?.channelId ?? initialSetup?.accountId ?? accounts[0]?.id ?? '');
  const account = accounts.find((entry) => entry.id === accountId) ?? null;
  const desktopBrowser = getMaxSocialDesktop()?.publishingBrowser ?? null;
  const canUseDesktopBrowser = Boolean(desktopBrowser) && isPublishingBrowserPlatform(channel.platform);
  const [deliveryMode, setDeliveryMode] = useState<'manual' | 'browser' | 'automatic'>(
    initialSetup?.deliveryMode
      ?? (account?.publishingMode === 'automatic'
        ? 'automatic'
        : canUseDesktopBrowser
          ? 'browser'
          : 'manual')
  );
  const [validation, setValidation] = useState<ContentValidationRecord | null>(null);
  const [handoff, setHandoff] = useState<ManualHandoffRecord | null>(null);
  const [note, setNote] = useState<string>(t('publishing.workspace.defaultNote'));
  const [releaseUrl, setReleaseUrl] = useState(channel.currentJob?.releaseUrl ?? '');
  const externalId = channel.currentJob?.externalId ?? '';
  const [failureReason, setFailureReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [regeneratingCopy, setRegeneratingCopy] = useState(false);
  const [editingReopen, setEditingReopen] = useState(false);
  const [editingReceiptUrl, setEditingReceiptUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const autoBoundReceiptRef = useRef<string | null>(null);
  const [coverStudioOpen, setCoverStudioOpen] = useState(false);
  const [extractingCover, setExtractingCover] = useState(false);
  const [savedCoverThumbUrl, setSavedCoverThumbUrl] = useState<string | null>(null);
  const [autoClickPublish, setAutoClickPublish] = useState(true);
  const [viewportMode, setViewportMode] = useState<'closed' | 'docked' | 'expanded' | 'collapsed'>('closed');
  const [browserLiveStatus, setBrowserLiveStatus] = useState<PublishingBrowserStatus | null>(null);
  const [browserChecked, setBrowserChecked] = useState(false);
  const [contextWidth, setContextWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 320;
    const saved = Number(window.localStorage.getItem('maxsocial:publishing-context-width'));
    return Number.isFinite(saved) && saved >= 280 && saved <= 680 ? saved : 320;
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const viewportSlotRef = useRef<HTMLDivElement | null>(null);
  const contextAsideRef = useRef<HTMLElement | null>(null);
  const currentTarget = handoff?.targets.find((target) => target.platform === channel.platform) ?? null;
  const currentJob = currentTarget?.job ?? channel.currentJob;
  const isHoldJob = channel.currentJob?.provider === 'project_release_hold';
  const activeJob = isHoldJob ? null : currentJob;
  const isManualJob = !isHoldJob && (Boolean(currentTarget?.job) || channel.currentJob?.provider === 'manual_handoff');
  const localIssues = account ? validateLocalChannel(title, body, contentType, account, channel.packageItem, work.project.assets) : [];
  const requestKey = useRef<string | null>(null);
  const candidateMedia = channel.packageItem?.media.length
    ? channel.packageItem.media
    : approvedAssetMedia(work.project.assets, contentType);
  const coverAssets = useMemo(
    () => work.project.assets.filter((asset) => asset.kind === 'cover' || asset.contentType.startsWith('image/')),
    [work.project.assets]
  );
  const latestCoverAsset = coverAssets[0] ?? null;
  const showSetupForm = !activeJob || editingReopen;

  useEffect(() => {
    if (!latestCoverAsset) {
      setSavedCoverThumbUrl(null);
      return;
    }
    let disposed = false;
    let objectUrl: string | null = null;
    void fetchProductionAsset(workspaceId, work.id, latestCoverAsset.id)
      .then((blob) => {
        if (disposed) return;
        objectUrl = URL.createObjectURL(blob);
        setSavedCoverThumbUrl(objectUrl);
      })
      .catch(() => {
        if (!disposed) setSavedCoverThumbUrl(null);
      });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [latestCoverAsset, work.id, workspaceId]);

  useEffect(() => {
    if (!contentTypes.includes(contentType)) setContentType(contentTypes[0] ?? 'text');
  }, [contentType, contentTypes]);

  function invalidateValidation() {
    setValidation(null);
    setError(null);
    setNotice(null);
  }

  useEffect(() => {
    if (!channel.currentPackage || isHoldJob) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await getManualHandoff(workspaceId, channel.currentPackage!.id);
        if (!disposed) { setHandoff(next); setError(null); }
      } catch (caught) {
        if (!disposed) setError(caught instanceof Error ? caught.message : t('handoff.loadFailed'));
      } finally {
        if (!disposed && activeJob?.status === 'publishing') timer = setTimeout(() => { void load(); }, 3000);
      }
    }
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [channel.currentPackage, activeJob?.status, isHoldJob, workspaceId]);

  useEffect(() => {
    if (!desktopBrowser || !isPublishingBrowserPlatform(channel.platform) || !account) {
      setBrowserChecked(true);
      return;
    }
    let disposed = false;
    setBrowserChecked(false);
    const targetAccount = { workspaceId, channelId: account.id, platform: channel.platform };
    void desktopBrowser.status(targetAccount).then((next) => {
      if (disposed) return;
      if (next.isOpen) {
        setBrowserLiveStatus(next);
        setViewportMode((current) => (current === 'closed' ? 'docked' : current));
      }
      if (next.capturedUrl) {
        setReleaseUrl((current) => current.trim() ? current : next.capturedUrl!);
      }
    }).catch(() => undefined).finally(() => {
      if (!disposed) setBrowserChecked(true);
    });
    return () => {
      disposed = true;
    };
  }, [account, channel.platform, desktopBrowser, workspaceId]);

  useEffect(() => {
    if (!desktopBrowser || !isPublishingBrowserPlatform(channel.platform) || !account || (activeJob?.status !== 'publishing' && viewportMode === 'closed')) {
      setBrowserLiveStatus(null);
      return;
    }
    let disposed = false;
    const targetAccount = { workspaceId, channelId: account.id, platform: channel.platform };
    const check = () => {
      void desktopBrowser.status(targetAccount).then((next) => {
        if (disposed) return;
        setBrowserLiveStatus(next);
        if (next.capturedUrl) {
          setReleaseUrl((current) => current.trim() ? current : next.capturedUrl!);
          const bindKey = activeJob ? `${activeJob.id}:${next.capturedUrl}` : null;
          if (
            activeJob?.status === 'publishing'
            && !activeJob.releaseUrl
            && isManualJob
            && bindKey
            && autoBoundReceiptRef.current !== bindKey
          ) {
            autoBoundReceiptRef.current = bindKey;
            void recordManualHandoff(workspaceId, activeJob.id, {
              action: 'published',
              note: note.trim() || '已自动发布并捕获平台作品链接。',
              releaseUrl: next.capturedUrl
            }).then(async () => {
              if (disposed) return;
              setViewportMode('closed');
              setBrowserLiveStatus(null);
              await desktopBrowser.close?.(targetAccount).catch(() => undefined);
              setNotice('已自动捕获作品链接并确认发布完成，如需修改可在下方调整回执链接。');
              onChanged();
            }).catch(() => {
              autoBoundReceiptRef.current = null;
            });
          }
        }
      }).catch(() => undefined);
    };
    check();
    const timer = window.setInterval(check, 1500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [account, activeJob, activeJob?.id, activeJob?.releaseUrl, activeJob?.status, channel.platform, desktopBrowser, isManualJob, note, onChanged, viewportMode, workspaceId]);

  function computeViewportBounds(mode: 'docked' | 'expanded') {
    const slot = viewportSlotRef.current;
    if (!slot) {
      return { x: 0, y: 0, width: 0, height: 0, visible: false, zoomFactor: 1 };
    }
    const rect = slot.getBoundingClientRect();
    const boxWidth = Math.max(0, Math.round(rect.width));
    const boxHeight = Math.max(0, Math.round(rect.height));
    if (mode === 'expanded') {
      return {
        x: Math.max(0, Math.round(rect.left)),
        y: Math.max(0, Math.round(rect.top)),
        width: boxWidth,
        height: boxHeight,
        visible: boxWidth > 24 && boxHeight > 24,
        zoomFactor: 1
      };
    }
    // centerInside: fit logical 1280x800 desktop viewport centered strictly inside the docked preview box
    const logicalWidth = 1280;
    const logicalHeight = 800;
    const scale = Math.max(0.2, Math.min(1, Math.min(boxWidth / logicalWidth, boxHeight / logicalHeight)));
    const fittedWidth = Math.min(boxWidth, Math.round(logicalWidth * scale));
    const fittedHeight = Math.min(boxHeight, Math.round(logicalHeight * scale));
    const offsetX = Math.max(0, Math.floor((boxWidth - fittedWidth) / 2));
    const offsetY = Math.max(0, Math.floor((boxHeight - fittedHeight) / 2));
    return {
      x: Math.max(0, Math.round(rect.left) + offsetX),
      y: Math.max(0, Math.round(rect.top) + offsetY),
      width: fittedWidth,
      height: fittedHeight,
      visible: fittedWidth > 24 && fittedHeight > 24,
      zoomFactor: Number(scale.toFixed(3))
    };
  }

  useEffect(() => {
    if (!desktopBrowser?.setBounds || !isPublishingBrowserPlatform(channel.platform) || !account) return;
    const targetAccount = { workspaceId, channelId: account.id, platform: channel.platform };
    const syncBounds = () => {
      if (viewportMode !== 'docked' && viewportMode !== 'expanded') {
        void desktopBrowser.setBounds?.(targetAccount, { x: 0, y: 0, width: 0, height: 0, visible: false, zoomFactor: 1 }).catch(() => undefined);
        return;
      }
      const next = computeViewportBounds(viewportMode);
      void desktopBrowser.setBounds?.(targetAccount, next).catch(() => undefined);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && viewportMode === 'expanded') {
        setViewportMode('docked');
      }
    };

    syncBounds();
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      syncBounds();
      raf2 = window.requestAnimationFrame(syncBounds);
    });
    const slot = viewportSlotRef.current;
    const aside = contextAsideRef.current;
    const observer = slot || aside ? new ResizeObserver(syncBounds) : null;
    if (slot && observer) observer.observe(slot);
    if (aside && observer) observer.observe(aside);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('scroll', syncBounds, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      observer?.disconnect();
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('scroll', syncBounds, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [account, browserLiveStatus?.issue, browserLiveStatus?.statusMessage, channel.platform, desktopBrowser, viewportMode, workspaceId]);

  useEffect(() => {
    if (!desktopBrowser?.setBounds || !isPublishingBrowserPlatform(channel.platform) || !account) return;
    const targetAccount = { workspaceId, channelId: account.id, platform: channel.platform };
    return () => {
      void desktopBrowser.setBounds?.(targetAccount, { x: 0, y: 0, width: 0, height: 0, visible: false, zoomFactor: 1 }).catch(() => undefined);
    };
  }, [account, channel.platform, desktopBrowser, workspaceId]);

  async function launchEmbeddedPublishWindow(options?: { autoSubmit?: boolean }) {
    if (!desktopBrowser || !isPublishingBrowserPlatform(channel.platform) || !account) return null;
    setViewportMode('docked');
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });
    const bounds = computeViewportBounds('docked');
    const firstMedia =
      (contentType === 'video'
        ? candidateMedia.find((item) => item.contentType?.startsWith('video/') || /\.mp4$|\.mov$|\.webm$/i.test(item.filename))
        : undefined) ?? candidateMedia[0];
    const videoUrl = firstMedia
      ? `${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${work.id}/assets/${firstMedia.assetId}/content`
      : undefined;
    const coverUrl = latestCoverAsset
      ? `${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${work.id}/assets/${latestCoverAsset.id}/content`
      : undefined;
    const targetAccount = { workspaceId, channelId: account.id, platform: channel.platform };
    const status = await desktopBrowser.status(targetAccount);
    if (status.state !== 'confirmed') {
      await desktopBrowser.open(targetAccount, 'login', bounds);
      return '已在右侧打开内置登录页，点击「放大」完成登录后即可自动填充发布。';
    }
    if (activeJob?.status === 'published' && !editingReopen) {
      await desktopBrowser.open(targetAccount, 'publish', bounds);
      return '当前作品已发布，已以查看模式打开平台页面（不会重复上传）。';
    }
    if (desktopBrowser.preparePublish) {
      const prep = await desktopBrowser.preparePublish(
        targetAccount,
        {
          title: title.trim(),
          body: body.trim(),
          videoUrl,
          coverUrl,
          coverFilename: latestCoverAsset?.filename,
          autoSubmit: Boolean(options?.autoSubmit),
          apiBaseUrl: getApiBaseUrl(),
          authToken: getStoredAuthToken() ?? undefined,
          filename: firstMedia?.filename
        },
        bounds
      );
      return prep.message;
    }
    await desktopBrowser.open(targetAccount, 'publish', bounds);
    return null;
  }

  async function submitAndValidate() {
    if (!variant || !account) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      if (title.trim() !== variant.title || body.trim() !== variant.body) {
        await saveContentVersion({ workspaceId, variantId: variant.id, expectedVersionId: variant.currentVersionId, title: title.trim(), body: body.trim(), editorNote: 'Updated in publishing channel workspace.' });
      }
      const [result] = await validateContentVariants({ workspaceId, variantIds: [variant.id] });
      setValidation(result);
      if (result.status === 'blocked' || localIssues.length > 0) setError(localIssues[0] ?? result.issues?.[0]?.message ?? t('publishing.workspace.validationFailed'));
      else setNotice(t('publishing.workspace.validationPassed'));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('publishing.workspace.validationFailed'));
    } finally { setBusy(false); }
  }

  async function confirmAndStart() {
    if (!variant || !account || !validation || validation.status === 'blocked' || localIssues.length > 0) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      let detail = await getWorkDetail(workspaceId, work.id);
      let currentVariant = detail.work.variants.find((entry) => entry.id === variant.id);
      if (!currentVariant) throw new Error(t('publishing.workspace.variantMissing'));
      if (currentVariant.status === 'draft' || currentVariant.status === 'editing') {
        await reviewCopyVersion(workspaceId, currentVariant.id, 'ready_for_review', currentVariant.currentVersionId, 'Validated in publishing channel workspace.');
        detail = await getWorkDetail(workspaceId, work.id);
        currentVariant = detail.work.variants.find((entry) => entry.id === variant.id)!;
      }
      if (currentVariant.status === 'ready_for_review') {
        await reviewCopyVersion(workspaceId, currentVariant.id, 'approved', currentVariant.currentVersionId, 'Confirmed for this channel release.');
      }

      requestKey.current ??= crypto.randomUUID();
      const reusablePackage = !isHoldJob
        && !editingReopen
        && channel.currentPackage?.status === 'ready'
        && channel.packageItem?.variantVersionId === currentVariant.currentVersionId
        ? channel.currentPackage
        : null;
      const publishPackage = reusablePackage
        ? await getPublishPackage(workspaceId, reusablePackage.id)
        : await createPublishPackage({ workspaceId, projectId: work.id, variantIds: [currentVariant.id], requestKey: requestKey.current });
      if (!publishPackage) throw new Error(t('publishing.workspace.packageMissing'));
      requestKey.current = null;

      let startMessage: string = t('publishing.workspace.started');
      if (deliveryMode === 'manual' || deliveryMode === 'browser') {
        const prepared = await prepareManualHandoff(workspaceId, publishPackage.id, [{ platform: channel.platform, channelId: account.id }]);
        const target = prepared.targets.find((entry) => entry.platform === channel.platform);
        if (!target?.job) throw new Error(t('publishing.workspace.jobMissing'));
        await recordManualHandoff(workspaceId, target.job.id, {
          action: 'start',
          note: note.trim() || (deliveryMode === 'browser' ? 'Started via MaxSocial in-app browser RPA.' : 'Confirmed for manual publishing.')
        });
        if (deliveryMode === 'browser' && desktopBrowser && isPublishingBrowserPlatform(channel.platform)) {
          const message = await launchEmbeddedPublishWindow({ autoSubmit: autoClickPublish });
          if (message) startMessage = message;
        }
      } else {
        const job = await createPublishJob({ workspaceId, publishPackageId: publishPackage.id, channelId: account.id });
        await runPublishJobProviderPreflight(workspaceId, job.id);
        await runPublishJobExternalDelivery(workspaceId, job.id, { note: note.trim() });
      }
      if (channel.currentJob && ['scheduled', 'publishing'].includes(channel.currentJob.status)) {
        await updatePublishJob(workspaceId, channel.currentJob.id, { cancel: true }).catch(() => undefined);
      }
      setEditingReopen(false);
      setNotice(startMessage);
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('publishing.workspace.startFailed'));
    } finally { setBusy(false); }
  }

  async function startManualJob() {
    if (!currentJob || !isManualJob || !['scheduled', 'failed'].includes(currentJob.status) || !note.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await recordManualHandoff(workspaceId, currentJob.id, {
        action: 'start',
        note: note.trim()
      });
      setNotice(t('publishing.workspace.started'));
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('publishing.workspace.startFailed'));
    } finally { setBusy(false); }
  }

  async function recordResult(action: 'published' | 'failed') {
    if (!currentJob) return;
    setBusy(true); setError(null);
    try {
      await recordManualHandoff(workspaceId, currentJob.id, {
        action,
        note: note.trim() || (action === 'published' ? '已确认平台发布链接。' : '已标记发布失败。'),
        ...(action === 'published' ? { releaseUrl: releaseUrl.trim(), ...(externalId.trim() ? { externalId: externalId.trim() } : {}) } : { failureReason: failureReason.trim() })
      });
      if (action === 'published') {
        setEditingReceiptUrl(false);
        if (desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account) {
          setViewportMode('closed');
          setBrowserLiveStatus(null);
          await desktopBrowser.close?.({ workspaceId, channelId: account.id, platform: channel.platform }).catch(() => undefined);
        }
      }
      onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { setBusy(false); }
  }

  async function fetchProductionVideoWithCache(assetId: string, filename: string): Promise<Blob> {
    const cacheKey = `prod-asset:${workspaceId}:${assetId}`;
    const cached = await getCachedLocalVideo(cacheKey);
    if (cached?.blob && cached.blob.size > 0) return cached.blob;
    const blob = await fetchProductionAsset(workspaceId, work.id, assetId);
    if (blob.type.startsWith('video/') || /\.mp4$|\.mov$|\.webm$/i.test(filename)) {
      void putCachedLocalVideo(cacheKey, { blob, filename });
    }
    return blob;
  }

  async function download(assetId: string, filename: string) {
    setBusy(true); setError(null);
    try {
      const blob = /\.mp4$|\.mov$|\.webm$/i.test(filename)
        ? await fetchProductionVideoWithCache(assetId, filename)
        : await fetchProductionAsset(workspaceId, work.id, assetId);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { setBusy(false); }
  }

  async function cancelScheduledJob() {
    if (!channel.currentJob || channel.currentJob.status !== 'scheduled' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await updatePublishJob(workspaceId, channel.currentJob.id, { cancel: true });
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('calendar.error.cancelFailed'));
    } finally { setBusy(false); }
  }

  const [copiedCopy, setCopiedCopy] = useState(false);

  async function copyChannelCopy() {
    const text = [title.trim(), body.trim()].filter(Boolean).join('\n\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCopy(true);
      window.setTimeout(() => setCopiedCopy(false), 2000);
    } catch {
      setError('复制失败，请手动选中复制。');
    }
  }

  async function handleRegenerateCopy() {
    if (regeneratingCopy || busy) return;
    setRegeneratingCopy(true);
    setError(null);
    setNotice(null);
    try {
      await generateContentVariants({ workspaceId, projectId: work.id, platforms: [channel.platform] });
      const detail = await getWorkDetail(workspaceId, work.id);
      const nextVariant = detail.work.variants.find((entry) => entry.platform === channel.platform);
      if (nextVariant) {
        setTitle(nextVariant.title);
        setBody(nextVariant.body);
        invalidateValidation();
        setNotice('已按当前作品主题重新生成标题、正文与话题标签，请核对后重新校验。');
      }
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '重新生成文案失败，请稍后重试。');
    } finally {
      setRegeneratingCopy(false);
    }
  }

  async function handleExtractCoverFromVideo() {
    if (extractingCover || busy) return;
    const videoItem = candidateMedia.find(
      (item) => item.contentType?.startsWith('video/') || /\.mp4$|\.mov$|\.webm$/i.test(item.filename)
    );
    if (!videoItem) {
      setError('当前作品暂无可提取封面的视频素材。');
      return;
    }
    setExtractingCover(true);
    setError(null);
    setNotice(null);
    let videoObjUrl: string | null = null;
    try {
      const videoBlob = await fetchProductionVideoWithCache(videoItem.assetId, videoItem.filename);
      videoObjUrl = URL.createObjectURL(videoBlob);
      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        const videoEl = document.createElement('video');
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.preload = 'auto';
        videoEl.src = videoObjUrl!;
        const cleanup = () => {
          videoEl.removeAttribute('src');
          videoEl.load();
        };
        videoEl.onerror = () => {
          cleanup();
          reject(new Error('无法解码当前视频以提取首帧。'));
        };
        videoEl.onloadeddata = () => {
          const targetTime = Number.isFinite(videoEl.duration) && videoEl.duration > 0.3 ? 0.15 : 0;
          const capture = () => {
            try {
              const vw = videoEl.videoWidth || 720;
              const vh = videoEl.videoHeight || 1280;
              const scale = Math.min(1, 1440 / Math.max(vw, vh));
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(2, Math.round(vw * scale));
              canvas.height = Math.max(2, Math.round(vh * scale));
              const ctx = canvas.getContext('2d');
              if (!ctx) throw new Error('浏览器不支持 Canvas 帧提取。');
              ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
              canvas.toBlob(
                (blob) => {
                  cleanup();
                  if (!blob) reject(new Error('生成封面图片失败。'));
                  else resolve(blob);
                },
                'image/jpeg',
                0.92
              );
            } catch (err) {
              cleanup();
              reject(err);
            }
          };
          if (targetTime > 0) {
            videoEl.onseeked = capture;
            videoEl.currentTime = targetTime;
          } else {
            capture();
          }
        };
      });

      const token = getStoredAuthToken();
      const form = new FormData();
      form.append(
        'file',
        new File([jpegBlob], `cover-frame-${Date.now()}.jpg`, { type: 'image/jpeg' })
      );
      form.append('kind', 'cover');
      const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${work.id}/library/uploads`, {
        method: 'POST',
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'idempotency-key': crypto.randomUUID()
        },
        body: form
      });
      if (!response.ok) throw new Error(`保存提取的封面失败（${response.status}）`);
      setNotice('已从视频首帧提取并保存为作品封面（其他平台也可直接复用）。');
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '从视频提取封面失败，请稍后重试。');
    } finally {
      if (videoObjUrl) URL.revokeObjectURL(videoObjUrl);
      setExtractingCover(false);
    }
  }

  async function handleReopenForEdit() {
    if (desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account) {
      setViewportMode('closed');
      setBrowserLiveStatus(null);
      await desktopBrowser.close?.({ workspaceId, channelId: account.id, platform: channel.platform }).catch(() => undefined);
    }
    setEditingReopen(true);
    invalidateValidation();
  }

  function handleSplitResizeStart(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const container = splitContainerRef.current;
    if (!container) return;
    event.preventDefault();
    setIsResizingSplit(true);
    const minLeft = 440;
    const minRight = 280;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const maxRight = Math.max(minRight, Math.floor(rect.width - minLeft));
      const nextRight = Math.max(minRight, Math.min(maxRight, Math.round(rect.right - moveEvent.clientX)));
      setContextWidth(nextRight);
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      setIsResizingSplit(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      const rect = container.getBoundingClientRect();
      const maxRight = Math.max(minRight, Math.floor(rect.width - minLeft));
      const finalRight = Math.max(minRight, Math.min(maxRight, Math.round(rect.right - upEvent.clientX)));
      try {
        window.localStorage.setItem('maxsocial:publishing-context-width', String(finalRight));
      } catch {
        // ignore storage errors
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  return (
    <div
      className={`ms-release-channel${isResizingSplit ? ' ms-release-channel--resizing' : ''}`}
      data-channel-state={channel.status}
      ref={splitContainerRef}
      style={{ '--release-context-width': `${contextWidth}px` } as React.CSSProperties}
    >
      <section className="ms-release-channel__form" aria-labelledby="release-channel-heading">
        <div className="ms-release-channel__section-heading">
          <div>
            <h3 id="release-channel-heading">
              {!showSetupForm
                ? `${channel.status === 'published' ? t('publishing.workspace.publishedTo') : t('publishing.workspace.publishingTo')} ${platformLabel(channel.platform)}`
                : `${platformLabel(channel.platform)} · ${contentTypeLabel(contentType)}`}
            </h3>
            <p>{!showSetupForm
              ? (isManualJob ? t('publishing.workspace.manualProgressDescription') : t('publishing.workspace.adapterProgressDescription'))
              : t('publishing.workspace.channelSettings')}</p>
          </div>
          <div className="ms-row-actions">
            <ChannelStatus status={channel.status} />
            {!showSetupForm && activeJob && activeJob.status !== 'published' ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => { void handleReopenForEdit(); }}>
                <Pencil aria-hidden="true" />
                修改内容并重发
              </Button>
            ) : null}
            {editingReopen && activeJob ? (
              <Button size="sm" variant="ghost" onClick={() => setEditingReopen(false)}>
                返回当前进度
              </Button>
            ) : null}
            {isHoldJob && channel.currentJob?.status === 'scheduled' ? (
              <Button className="ms-release-remove-platform" size="sm" disabled={busy} variant="ghost" onClick={() => { void cancelScheduledJob(); }}>
                移除发布平台
              </Button>
            ) : null}
          </div>
        </div>

        {showSetupForm ? (
          <>
            {editingReopen ? (
              <p className="ms-release-reedit-banner" role="status">
                正在基于当前内容重新修改：调整文案或封面后，点「提交并校验」→「确认并开始发布」即可生成新版本发布包并重新启动发布（旧尝试会保留在右侧发布历史中）。
              </p>
            ) : null}

            {/* Card 1: Channel account, content type, delivery method & optional note */}
            <section className="ms-release-card" aria-label="渠道与发布方式">
              <header className="ms-release-card__head">
                <div className="ms-release-card__title">
                  <span className="ms-release-card__step" aria-hidden="true">1</span>
                  <div>
                    <h4>渠道与发布方式</h4>
                    <p>选择发布账号、内容形态与执行方式</p>
                  </div>
                </div>
              </header>

              <div className="ms-release-channel__setup">
                <Select label={t('publishing.workspace.account')} name="releaseAccount" value={accountId} onChange={(event) => {
                  setAccountId(event.target.value);
                  const next = accounts.find((entry) => entry.id === event.target.value);
                  setDeliveryMode(next?.publishingMode === 'automatic' ? 'automatic' : 'manual');
                  invalidateValidation();
                }}>
                  <option value="">{t('publishing.workspace.selectAccount')}</option>
                  {accounts.map((entry) => <option key={entry.id} value={entry.id}>{entry.accountName}{entry.accountHandle ? ` · ${entry.accountHandle}` : ''}</option>)}
                </Select>
                <Select label={t('publishing.workspace.contentType')} name="releaseContentType" value={contentType} onChange={(event) => {
                  setContentType(event.target.value as 'video' | 'image' | 'text');
                  invalidateValidation();
                }}>
                  {contentTypes.map((entry) => <option key={entry} value={entry}>{contentTypeLabel(entry)}</option>)}
                </Select>
              </div>
              {!accounts.length ? (
                <p className="ms-release-account-empty">
                  <span>尚未配置 {platformLabel(channel.platform)} 发布账号，</span>
                  <a href="/settings#channels">前往配置发布账号</a>
                </p>
              ) : null}

              <DeliveryMethodSelector
                account={account}
                deliveryMode={deliveryMode}
                onChange={(nextMode) => { setDeliveryMode(nextMode); invalidateValidation(); }}
                provider={provider}
              />

              <details className="ms-release-note-fold">
                <summary>
                  <span>{t('publishing.workspace.note')}</span>
                  <small>{note.trim() || '可选，用于记录本次发布的备注说明'}</small>
                </summary>
                <textarea
                  aria-label={t('publishing.workspace.note')}
                  className="ms-input"
                  rows={2}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </details>
            </section>

            {/* Card 2: Copy (left) + Cover & bound media preview (right) */}
            <section className="ms-release-card" aria-label="文案与封面">
              <header className="ms-release-card__head">
                <div className="ms-release-card__title">
                  <span className="ms-release-card__step" aria-hidden="true">2</span>
                  <div>
                    <h4>文案与封面</h4>
                    <p>左侧编辑平台标题与正文，右侧管理封面与成片素材</p>
                  </div>
                </div>
                <div className="ms-release-copy-tools">
                  <button
                    className="ms-release-copy-btn"
                    disabled={regeneratingCopy || busy}
                    onClick={() => { void handleRegenerateCopy(); }}
                    type="button"
                  >
                    <RefreshCw aria-hidden="true" />
                    <span>{regeneratingCopy ? '正在重新生成…' : '重新生成文案'}</span>
                  </button>
                  <button className="ms-release-copy-btn" onClick={() => { void copyChannelCopy(); }} type="button">
                    {copiedCopy ? '已复制' : '复制文案'}
                  </button>
                </div>
              </header>

              {!variant ? <p className="ms-inline-error">{t('publishing.workspace.variantMissing')}</p> : null}

              <div className={contentType === 'text' ? 'ms-release-compose-grid ms-release-compose-grid--single' : 'ms-release-compose-grid'}>
                <div className="ms-release-compose-copy">
                  <Input label={t('publishing.workspace.copyTitle')} name="releaseTitle" value={title} onChange={(event) => {
                    setTitle(event.target.value);
                    invalidateValidation();
                  }} disabled={!variant} />
                  <label className="ms-field">
                    <span className="ms-field__label">{t('publishing.workspace.copyBody')}</span>
                    <textarea className="ms-input" rows={7} value={body} onChange={(event) => {
                      setBody(event.target.value);
                      invalidateValidation();
                    }} disabled={!variant} />
                  </label>
                </div>

                {contentType !== 'text' ? (
                  <BoundMedia
                    busy={busy}
                    contentType={contentType}
                    coverAsset={latestCoverAsset}
                    coverPreviewUrl={savedCoverThumbUrl}
                    coverStudioOpen={coverStudioOpen}
                    extractingCover={extractingCover}
                    media={candidateMedia}
                    onDownload={download}
                    onExtractVideoCover={() => { void handleExtractCoverFromVideo(); }}
                    onToggleCoverStudio={() => setCoverStudioOpen((open) => !open)}
                  />
                ) : null}
              </div>

              {coverStudioOpen ? (
                <AiCoverGenerator
                  workspaceId={workspaceId}
                  projectId={work.id}
                  platform={channel.platform}
                  platformLabel={platformLabel(channel.platform)}
                  contentType={contentType}
                  title={title}
                  body={body}
                  initialCoverUrl={savedCoverThumbUrl}
                  onSaved={() => {
                    onChanged();
                  }}
                />
              ) : null}
            </section>

            {validation ? <ValidationSummary localIssues={localIssues} validation={validation} /> : null}
            {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
            {notice ? <p className="ms-release-notice" role="status">{notice}</p> : null}

            {deliveryMode === 'browser' ? (
              <label className="ms-release-auto-submit">
                <input
                  checked={autoClickPublish}
                  onChange={(event) => setAutoClickPublish(event.target.checked)}
                  type="checkbox"
                />
                <span>上传成片、替换作品封面并填充文案后，自动点击平台「发布」按钮</span>
              </label>
            ) : null}

            <div className="ms-release-channel__actions ms-release-channel__actions--sticky">
              <span>{t('publishing.workspace.draftSaved')}</span>
              <Button variant="secondary" isLoading={busy} disabled={!variant || !accountId || !title.trim() || !body.trim()} onClick={() => { void submitAndValidate(); }}>{t('publishing.workspace.submitValidate')}</Button>
              <Button variant="primary" isLoading={busy} disabled={!variant || !accountId || !validation || validation.status === 'blocked' || localIssues.length > 0} onClick={() => { void confirmAndStart(); }}>{t('publishing.workspace.confirmStart')}</Button>
            </div>
          </>
        ) : (
          <>
            <PublishingProgress
              account={account}
              body={body}
              browserLiveStatus={browserLiveStatus}
              candidateMedia={candidateMedia}
              channel={channel}
              coverPreviewUrl={savedCoverThumbUrl}
              currentJob={activeJob}
              isManualJob={isManualJob}
              onEditAndRepublish={activeJob.status !== 'published' ? () => { void handleReopenForEdit(); } : undefined}
              title={title}
            />
            {activeJob.status === 'publishing' && !activeJob.releaseUrl && desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account ? (
              browserLiveStatus?.isOpen ? (
                <LiveBrowserChecklist
                  busy={busy}
                  showSnapshot={viewportMode === 'collapsed' || viewportMode === 'closed'}
                  onRetry={() => {
                    if (!desktopBrowser.retryPublish || !isPublishingBrowserPlatform(channel.platform)) return;
                    setBusy(true);
                    setError(null);
                    void desktopBrowser.retryPublish({ workspaceId, channelId: account.id, platform: channel.platform })
                      .then((res) => { if (res.message) setNotice(res.message); })
                      .catch((caught) => setError(caught instanceof Error ? caught.message : '重试失败'))
                      .finally(() => setBusy(false));
                  }}
                  status={browserLiveStatus}
                />
              ) : browserChecked ? (
                <div className="ms-release-recovery" role="status">
                  <div>
                    <AlertTriangle aria-hidden="true" />
                    <div>
                      <strong>上次发布尚未拿到平台回执，内置浏览器会话已断开</strong>
                      <p>未能自动恢复之前的发布窗口。你可以直接点「重新发起发布」自动传片、换封面并提交，或先修改内容再重发。</p>
                    </div>
                  </div>
                  <div className="ms-row-actions">
                    <Button
                      size="sm"
                      variant="primary"
                      isLoading={busy}
                      onClick={() => {
                        setBusy(true);
                        setError(null);
                        void launchEmbeddedPublishWindow({ autoSubmit: autoClickPublish })
                          .then((message) => { if (message) setNotice(message); })
                          .catch((caught) => setError(caught instanceof Error ? caught.message : '重新发起发布失败'))
                          .finally(() => setBusy(false));
                      }}
                    >
                      <RefreshCw aria-hidden="true" />
                      重新发起发布
                    </Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => { void handleReopenForEdit(); }}>
                      修改内容并重发
                    </Button>
                  </div>
                </div>
              ) : null
            ) : null}
          </>
        )}

        {error && !showSetupForm ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        {notice && !showSetupForm ? <p className="ms-release-notice" role="status">{notice}</p> : null}

        {!showSetupForm && isManualJob && activeJob && ['scheduled', 'failed'].includes(activeJob.status) ? (
          <div className="ms-release-manual-start">
            <label className="ms-field">
              <span className="ms-field__label">{t('publishing.workspace.note')}</span>
              <textarea className="ms-input" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <Button variant="primary" isLoading={busy} disabled={!note.trim()} onClick={() => { void startManualJob(); }}>
              {activeJob.status === 'failed' ? t('publishing.workspace.restartManual') : t('handoff.start')}
            </Button>
          </div>
        ) : null}

        {!showSetupForm && isManualJob && activeJob?.status === 'publishing' ? (
          <div className="ms-release-result-form">
            <div className="ms-release-result-form__heading">
              <div>
                <h4>{t('publishing.workspace.receipt')}</h4>
                <p>发布完成后将自动捕获链接并确认已发布，也可手动粘贴修改。</p>
              </div>
            </div>
            <div className="ms-release-result-form__inline">
              <Input label="作品链接" name="releaseUrl" placeholder="https://..." type="url" value={releaseUrl} onChange={(event) => setReleaseUrl(event.target.value)} />
              <Button variant="primary" isLoading={busy} disabled={busy || !/^https?:\/\//i.test(releaseUrl.trim())} onClick={() => { void recordResult('published'); }}>
                <Link2 aria-hidden="true" />
                确认已发布
              </Button>
            </div>
            <details className="ms-release-result-form__failure-details">
              <summary>发布失败？标记为失败</summary>
              <div className="ms-release-result-form__failure">
                <Input label="失败原因" name="releaseFailure" placeholder="简要说明失败原因" value={failureReason} onChange={(event) => setFailureReason(event.target.value)} />
                <Button variant="secondary" disabled={busy || !failureReason.trim()} onClick={() => { void recordResult('failed'); }}>{t('handoff.fail')}</Button>
              </div>
            </details>
          </div>
        ) : null}

        {!showSetupForm && activeJob?.status === 'published' && activeJob.releaseUrl ? (
          <div className="ms-release-published">
            <div className="ms-release-published__head">
              <div><CheckCircle2 aria-hidden="true" /><strong>{t('publishing.workspace.published')}</strong></div>
              {isManualJob ? (
                <button
                  className="ms-release-copy-btn"
                  onClick={() => {
                    setReleaseUrl(activeJob.releaseUrl ?? '');
                    setEditingReceiptUrl((current) => !current);
                  }}
                  type="button"
                >
                  {editingReceiptUrl ? '取消修改' : '修改回执链接'}
                </button>
              ) : null}
            </div>
            {editingReceiptUrl ? (
              <div className="ms-release-result-form__inline">
                <Input label="作品链接" name="editReleaseUrl" placeholder="https://..." type="url" value={releaseUrl} onChange={(event) => setReleaseUrl(event.target.value)} />
                <Button size="sm" variant="primary" isLoading={busy} disabled={busy || !/^https?:\/\//i.test(releaseUrl.trim())} onClick={() => { void recordResult('published'); }}>
                  保存链接
                </Button>
              </div>
            ) : (
              <a href={activeJob.releaseUrl} target="_blank" rel="noopener noreferrer">{activeJob.releaseUrl}</a>
            )}
            <span>{t('publishing.workspace.publishedAt')} · {formatDate(channel.currentJob?.publishedAt ?? channel.currentJob?.updatedAt ?? work.updatedAt)}</span>
          </div>
        ) : null}
      </section>

      <div
        aria-label="拖动调整左右栏宽度"
        aria-orientation="vertical"
        className="ms-release-channel__resizer"
        onPointerDown={handleSplitResizeStart}
        role="separator"
        tabIndex={0}
      />

      <aside className={`ms-release-channel__context${desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account ? ' ms-release-channel__context--pinned-preview' : ''}`} ref={contextAsideRef}>
        {desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account ? (
          <>
            {viewportMode === 'expanded' ? (
              <div
                aria-hidden="true"
                className="ms-release-embedded-backdrop"
                onClick={() => setViewportMode('docked')}
              />
            ) : null}
            <section className={`ms-release-embedded-browser ms-release-embedded-browser--${viewportMode}`} aria-label="内置发布窗口">
              <header className="ms-release-embedded-browser__bar">
                <span className="ms-release-embedded-browser__title">
                  <i
                    aria-hidden="true"
                    data-active={viewportMode !== 'closed' ? 'true' : undefined}
                    data-phase={browserLiveStatus?.phase}
                  />
                  <strong>{platformLabel(channel.platform)} · 实时预览</strong>
                </span>
                <div className="ms-release-embedded-browser__controls">
                  {viewportMode === 'docked' || viewportMode === 'expanded' ? (
                    <button
                      aria-label={viewportMode === 'expanded' ? '缩小回右侧' : '弹窗放大'}
                      className="ms-release-embedded-browser__expand-btn"
                      title={viewportMode === 'expanded' ? '缩小回右侧' : '弹窗放大'}
                      onClick={() => setViewportMode((current) => current === 'expanded' ? 'docked' : 'expanded')}
                      type="button"
                    >
                      {viewportMode === 'expanded' ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                      <span>{viewportMode === 'expanded' ? '缩小' : '放大'}</span>
                    </button>
                  ) : null}
                  {viewportMode === 'docked' || viewportMode === 'collapsed' ? (
                    <>
                      <button
                        aria-label={viewportMode === 'collapsed' ? '展开预览' : '收起预览'}
                        title={viewportMode === 'collapsed' ? '展开预览' : '收起预览'}
                        onClick={() => setViewportMode((current) => current === 'collapsed' ? 'docked' : 'collapsed')}
                        type="button"
                      >
                        {viewportMode === 'collapsed' ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
                      </button>
                      <button
                        aria-label="关闭预览"
                        title="关闭预览"
                        onClick={() => {
                          setViewportMode('closed');
                          if (isPublishingBrowserPlatform(channel.platform)) {
                            void desktopBrowser.close?.({ workspaceId, channelId: account.id, platform: channel.platform }).catch(() => undefined);
                          }
                        }}
                        type="button"
                      >
                        <X aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
              </header>
              {viewportMode !== 'closed' && browserLiveStatus?.issue ? (
                <div className="ms-release-embedded-browser__alert" role="alert">
                  <AlertTriangle aria-hidden="true" />
                  <span>{browserLiveStatus.issue}</span>
                  {viewportMode !== 'expanded' ? (
                    <button onClick={() => setViewportMode('expanded')} type="button">去登录</button>
                  ) : null}
                </div>
              ) : viewportMode !== 'closed' && browserLiveStatus?.statusMessage ? (
                <div className="ms-release-embedded-browser__status" role="status">
                  <span>{browserLiveStatus.statusMessage}</span>
                </div>
              ) : null}
              {viewportMode === 'closed' ? (
                <button
                  className="ms-release-embedded-browser__placeholder"
                  disabled={busy}
                  onClick={() => {
                    void launchEmbeddedPublishWindow({
                      autoSubmit: activeJob?.status === 'publishing' ? autoClickPublish : false
                    })
                      .then((message) => { if (message) setNotice(message); })
                      .catch((caught) => setError(caught instanceof Error ? caught.message : t('publishing.workspace.startFailed')));
                  }}
                  type="button"
                >
                  <span className="ms-release-embedded-browser__eye">
                    <Eye aria-hidden="true" />
                  </span>
                  <strong>{activeJob?.status === 'published' ? '打开平台查看' : '点击开启实时预览'}</strong>
                  <small>{activeJob?.status === 'published' ? '当前作品已发布，仅以查看模式打开（不会重复上传）' : '按需加载独立浏览器会话，支持放大操作'}</small>
                </button>
              ) : viewportMode !== 'collapsed' ? (
                <div className="ms-release-embedded-browser__stage" ref={viewportSlotRef} />
              ) : null}
            </section>
          </>
        ) : null}
        <div className="ms-release-channel__context-scroll">
          {!activeJob ? (
            <ChannelRequirementsPanel
              account={account}
              channel={channel}
              deliveryMode={deliveryMode}
              hasCover={Boolean(savedCoverThumbUrl || latestCoverAsset)}
              localIssues={localIssues}
              mediaCount={candidateMedia.length}
              validation={validation}
            />
          ) : null}
          <ChannelHistory
            activeJobId={activeJob?.id}
            browserChecked={browserChecked}
            browserLiveStatus={browserLiveStatus}
            canRelaunchBrowser={Boolean(desktopBrowser && isPublishingBrowserPlatform(channel.platform) && account)}
            channel={channel}
            metrics={metrics}
            onRelaunchPublish={() => {
              setBusy(true);
              setError(null);
              void launchEmbeddedPublishWindow({ autoSubmit: autoClickPublish })
                .then((message) => { if (message) setNotice(message); })
                .catch((caught) => setError(caught instanceof Error ? caught.message : '重新发起发布失败'))
                .finally(() => setBusy(false));
            }}
            work={work}
          />
        </div>
      </aside>
    </div>
  );
}

function DeliveryMethodSelector({ account, deliveryMode, onChange, provider }: {
  account: ChannelRecord | null;
  deliveryMode: 'manual' | 'browser' | 'automatic';
  onChange: (mode: 'manual' | 'browser' | 'automatic') => void;
  provider: ChannelProviderRecord | null;
}) {
  const automaticAvailable = Boolean(
    provider?.capabilities.automaticPublishing
      && provider.adapter.externalDelivery
      && account?.publishingMode === 'automatic'
  );
  const browserAvailable = Boolean(getMaxSocialDesktop()?.publishingBrowser)
    && Boolean(provider && isPublishingBrowserPlatform(provider.id));

  return (
    <fieldset className="ms-release-methods">
      <legend>{t('publishing.workspace.deliveryMode')}</legend>
      <button aria-pressed={deliveryMode === 'manual'} onClick={() => onChange('manual')} type="button">
        <span className="ms-release-methods__head"><FileText aria-hidden="true" /><strong>{t('publishing.workspace.manualHandoff')}</strong></span>
        <small>{t('publishing.workspace.manualHandoffHint')}</small>
      </button>
      <button aria-pressed={deliveryMode === 'browser'} disabled={!browserAvailable} onClick={() => onChange('browser')} type="button">
        <span className="ms-release-methods__head"><Monitor aria-hidden="true" /><strong>{t('publishing.workspace.browserExecution')}</strong></span>
        <small>{browserAvailable ? '应用内独立浏览器自动传片填文案' : t('publishing.workspace.browserUnavailable')}</small>
      </button>
      <button aria-pressed={deliveryMode === 'automatic'} disabled={!automaticAvailable} onClick={() => onChange('automatic')} type="button">
        <span className="ms-release-methods__head"><UploadCloud aria-hidden="true" /><strong>{t('publishing.workspace.apiDelivery')}</strong></span>
        <small>{automaticAvailable ? t('publishing.workspace.controlledAdapter') : t('publishing.workspace.apiUnavailable')}</small>
      </button>
    </fieldset>
  );
}

function BoundMedia({
  busy,
  contentType,
  coverAsset,
  coverPreviewUrl,
  coverStudioOpen,
  extractingCover,
  media,
  onDownload,
  onExtractVideoCover,
  onToggleCoverStudio
}: {
  busy: boolean;
  contentType: 'video' | 'image' | 'text';
  coverAsset: ContentProjectRecord['assets'][number] | null;
  coverPreviewUrl: string | null;
  coverStudioOpen: boolean;
  extractingCover: boolean;
  media: PublishPackageRecord['packageItems'][number]['media'];
  onDownload: (assetId: string, filename: string) => Promise<void>;
  onExtractVideoCover: () => void;
  onToggleCoverStudio: () => void;
}) {
  if (contentType === 'text') return null;
  const hasVideo = media.some((item) => item.contentType?.startsWith('video/') || /\.mp4$|\.mov$|\.webm$/i.test(item.filename));

  return (
    <div className="ms-release-visual-pane">
      <div className="ms-release-cover-stage">
        {coverPreviewUrl ? (
          <img alt="当前作品封面" className="ms-release-cover-stage__img" src={coverPreviewUrl} />
        ) : (
          <div className="ms-release-cover-stage__empty">
            <ImageIcon aria-hidden="true" />
            <span>{contentType === 'video' ? '未单独设置封面 · 默认取视频首帧' : '尚未配置作品封面'}</span>
          </div>
        )}
      </div>

      <div className="ms-release-cover-actions">
        {contentType === 'video' && hasVideo ? (
          <button className="ms-release-copy-btn" disabled={busy || extractingCover} onClick={onExtractVideoCover} type="button">
            <ImageIcon aria-hidden="true" />
            <span>{extractingCover ? '提取中…' : '视频取帧'}</span>
          </button>
        ) : null}
        <button className="ms-release-copy-btn" onClick={onToggleCoverStudio} type="button">
          <Sparkles aria-hidden="true" />
          <span>{coverStudioOpen ? '收起 AI 封面' : coverPreviewUrl ? 'AI 换封面' : 'AI 生成封面'}</span>
        </button>
        {coverAsset ? (
          <button className="ms-release-copy-btn" disabled={busy} onClick={() => { void onDownload(coverAsset.id, coverAsset.filename); }} type="button">
            {t('common.download')}
          </button>
        ) : null}
      </div>

      <div className="ms-release-bound-files">
        <span className="ms-release-bound-files__label">{contentType === 'image' ? t('publishing.workspace.gallery') : '绑定成片'}</span>
        {media.length ? media.map((item) => {
          const MediaIcon = item.contentType.startsWith('video/') ? Video : ImageIcon;
          return (
            <button className="ms-release-bound-file" disabled={busy} key={item.assetId} onClick={() => { void onDownload(item.assetId, item.filename); }} type="button">
              <MediaIcon aria-hidden="true" />
              <span><strong>{item.filename}</strong><small>{formatBytes(item.byteSize)}</small></span>
              <span className="ms-release-bound-file__dl">{t('common.download')}</span>
            </button>
          );
        }) : <p className="ms-release-bound-files__empty">{contentType === 'video' ? t('publishing.workspace.errorVideo') : t('publishing.workspace.errorImages')}</p>}
      </div>
    </div>
  );
}

function PublishingProgress({
  account,
  body,
  browserLiveStatus,
  candidateMedia,
  channel,
  coverPreviewUrl,
  currentJob,
  isManualJob,
  onEditAndRepublish,
  title
}: {
  account: ChannelRecord | null;
  body: string;
  browserLiveStatus: PublishingBrowserStatus | null;
  candidateMedia: PublishPackageRecord['packageItems'][number]['media'];
  channel: PublishingWorkChannel;
  coverPreviewUrl: string | null;
  currentJob: PublishingJobView;
  isManualJob: boolean;
  onEditAndRepublish?: () => void;
  title: string;
}) {
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const published = currentJob.status === 'published' && Boolean(currentJob.releaseUrl);
  const active = currentJob.status === 'publishing';
  const failed = currentJob.status === 'failed';
  const updatedAt = 'updatedAt' in currentJob ? currentJob.updatedAt : channel.currentJob?.updatedAt ?? '';
  const nativeUrl = 'nativeUrl' in currentJob ? currentJob.nativeUrl : null;
  const externalId = 'externalId' in currentJob ? currentJob.externalId : null;
  const steps = isManualJob
    ? [
        {
          label: t('publishing.workspace.progressLocked'),
          state: 'done',
          rows: [
            { label: '发布包 ID', value: channel.currentPackage?.id ?? '—' },
            { label: '内容版本', value: channel.packageItem?.variantVersionId?.slice(-8) ?? '—' },
            { label: '锁定标题', value: title.trim() || channel.packageItem?.title || '—' },
            { label: '绑定素材', value: candidateMedia.length ? candidateMedia.map((m) => m.filename).join('、') : '纯文案' }
          ]
        },
        {
          label: t('publishing.workspace.progressHandoff'),
          state: currentJob.status === 'scheduled' ? 'active' : 'done',
          rows: [
            { label: '任务 ID', value: currentJob.id },
            { label: '发布账号', value: account ? `${account.accountName}${account.accountHandle ? ` (${account.accountHandle})` : ''}` : '—' },
            { label: '执行方式', value: browserLiveStatus?.isOpen ? '应用内浏览器 RPA' : '手动交接' },
            { label: '更新时间', value: updatedAt ? formatDate(updatedAt) : '—' }
          ]
        },
        {
          label: t('publishing.workspace.progressPlatform'),
          state: published ? 'done' : active ? 'active' : failed ? 'failed' : 'pending',
          rows: [
            { label: '当前状态', value: browserLiveStatus?.issue ?? browserLiveStatus?.statusMessage ?? (published ? '已完成平台发布' : active ? '等待在平台核对并点击发布' : '尚未开始') },
            { label: '内置会话', value: browserLiveStatus?.isOpen ? '运行中（独立隔离分区）' : '未开启' },
            { label: '平台入口', value: nativeUrl ?? '—' }
          ]
        },
        {
          label: t('publishing.workspace.progressReceipt'),
          state: published ? 'done' : 'pending',
          rows: [
            { label: '回执状态', value: published ? '已绑定正式回执' : browserLiveStatus?.capturedUrl ? '已自动捕获链接，待确认绑定' : '等待绑定作品链接' },
            { label: '作品链接', value: currentJob.releaseUrl ?? browserLiveStatus?.capturedUrl ?? '—' },
            { label: '平台帖子 ID', value: externalId ?? '—' }
          ]
        }
      ]
    : [
        {
          label: t('publishing.workspace.progressLocked'),
          state: 'done',
          rows: [
            { label: '发布包 ID', value: channel.currentPackage?.id ?? '—' },
            { label: '内容版本', value: channel.packageItem?.variantVersionId?.slice(-8) ?? '—' },
            { label: '绑定素材', value: candidateMedia.length ? candidateMedia.map((m) => m.filename).join('、') : '纯文案' }
          ]
        },
        {
          label: t('publishing.workspace.progressPreflight'),
          state: currentJob.status === 'scheduled' ? 'active' : 'done',
          rows: [
            { label: '任务 ID', value: currentJob.id },
            { label: '发布账号', value: account ? account.accountName : '—' },
            { label: '更新时间', value: updatedAt ? formatDate(updatedAt) : '—' }
          ]
        },
        {
          label: t('publishing.workspace.progressAdapter'),
          state: published ? 'done' : active ? 'active' : failed ? 'failed' : 'pending',
          rows: [
            { label: '投递状态', value: published ? 'API 投递成功' : failed ? (currentJob.failureReason ?? '投递失败') : '正在调用官方适配器' }
          ]
        },
        {
          label: t('publishing.workspace.progressReceipt'),
          state: published ? 'done' : 'pending',
          rows: [
            { label: '作品链接', value: currentJob.releaseUrl ?? '—' },
            { label: '平台帖子 ID', value: externalId ?? '—' }
          ]
        }
      ];

  const activeDetail = expandedStep !== null ? steps[expandedStep] : null;

  return (
    <div className="ms-release-progress" role="status">
      <ol className="ms-release-progress__stepper">
        {steps.map((step, index) => (
          <li data-expanded={expandedStep === index ? 'true' : undefined} data-state={step.state} key={step.label}>
            <button
              aria-expanded={expandedStep === index}
              className="ms-release-progress__step-btn"
              onClick={() => setExpandedStep((current) => (current === index ? null : index))}
              type="button"
            >
              <span>{step.state === 'done' ? <Check aria-hidden="true" /> : step.state === 'failed' ? <AlertTriangle aria-hidden="true" /> : index + 1}</span>
              <small>{step.label}</small>
            </button>
          </li>
        ))}
      </ol>
      {activeDetail ? (
        <div className="ms-release-progress__detail">
          <div className="ms-release-progress__detail-head">
            <strong>{`${(expandedStep ?? 0) + 1}. ${activeDetail.label}`}</strong>
            <div className="ms-row-actions">
              {expandedStep === 0 && onEditAndRepublish ? (
                <button className="ms-release-copy-btn" onClick={onEditAndRepublish} type="button">
                  编辑修改内容并重发
                </button>
              ) : null}
              <button onClick={() => setExpandedStep(null)} type="button">收起</button>
            </div>
          </div>
          <dl>
            {activeDetail.rows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          {expandedStep === 0 ? (
            <div className="ms-release-progress__snapshot">
              {coverPreviewUrl ? (
                <img alt="锁定封面预览" className="ms-release-progress__snapshot-cover" src={coverPreviewUrl} />
              ) : null}
              <div className="ms-release-progress__snapshot-copy">
                <strong>{title.trim() || channel.packageItem?.title || '未命名标题'}</strong>
                <p>{(body.trim() || channel.packageItem?.body || '').trim() || '暂无正文内容'}</p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {currentJob.failureReason ? <p className="ms-inline-error">{currentJob.failureReason}</p> : null}
    </div>
  );
}

function friendlyPlatformGuidelines(platform: string): string[] {
  switch (platform) {
    case 'tiktok':
      return [
        '建议准备 9:16 竖屏成片与清晰封面图，方便推荐流一眼识别。',
        '正文与话题标签建议控制在 2,200 字以内，附 3～5 个主题相关标签。',
        '发布前请核对背景音乐版权、可见范围及内容合规提示。'
      ];
    case 'douyin':
      return [
        '建议使用 9:16 竖屏成片，并搭配高对比度中文封面图。',
        '标题与简介简洁有钩子，附 3～5 个精准行业/主题话题。',
        '发布前确认封面文字无遮挡、定时发布与声明选项无误。'
      ];
    case 'xiaohongshu':
      return [
        '推荐使用 4:5 或 3:4 竖图封面，首图标题清晰易读。',
        '正文控制在 1,000 字以内，分段清晰并附 3～6 个精准标签。',
        '发布前核对封面比例、商品/合集关联与可见范围。'
      ];
    case 'youtube':
      return [
        '横屏长视频建议 16:9 封面，Shorts 建议 9:16 竖屏成片。',
        '标题尽量控制在 70 字以内，简介包含核心观点与时间戳。',
        '发布前核对受众设定、字幕与音乐版权状态。'
      ];
    case 'wechat_channels':
      return [
        '支持 9:16 竖屏与 16:9 横屏，建议同步配置清晰封面。',
        '简介精炼自然，搭配 2～4 个话题标签与定位/活动信息。',
        '发布前核对原创声明、扩展链接与定时发布设置。'
      ];
    case 'bilibili':
      return [
        '推荐使用 16:9 高清横屏封面，避免角落文字被时长条遮挡。',
        '标题控制在 80 字以内，选择合适分区并补齐 5～8 个标签。',
        '发布前确认自制/转载声明及分 P 顺序。'
      ];
    default:
      return [
        '建议准备适配平台画幅的成片与独立封面图。',
        '核对标题、正文与话题标签，避免敏感词或超字数限制。',
        '发布前确认发布账号、可见范围与定时设置。'
      ];
  }
}

function deliveryModeFriendlyLabel(mode: 'manual' | 'browser' | 'automatic'): string {
  if (mode === 'browser') return '应用内浏览器自动填充';
  if (mode === 'automatic') return '官方接口自动发布';
  return '手动交接发布';
}

function ChannelRequirementsPanel({ account, channel, deliveryMode, hasCover, localIssues, mediaCount, validation }: {
  account: ChannelRecord | null;
  channel: PublishingWorkChannel;
  deliveryMode: 'manual' | 'browser' | 'automatic';
  hasCover: boolean;
  localIssues: string[];
  mediaCount: number;
  validation: ContentValidationRecord | null;
}) {
  const guidelines = friendlyPlatformGuidelines(channel.platform);
  const blocked = localIssues.length > 0 || validation?.status === 'blocked';

  return (
    <section className="ms-release-requirements">
      <div>
        <h3>发布前提示</h3>
        <p>{`${platformLabel(channel.platform)} 推荐格式与发布前核对清单。`}</p>
      </div>
      <ul>
        {guidelines.map((tip) => (
          <li key={tip}><Check aria-hidden="true" /><span>{tip}</span></li>
        ))}
      </ul>
      <div className="ms-release-version-binding">
        <h4>当前准备状态</h4>
        <span>发布方式<strong>{deliveryModeFriendlyLabel(deliveryMode)}</strong></span>
        <span>发布账号<strong>{account ? account.accountName : '尚未选择'}</strong></span>
        <span>绑定素材<strong>{mediaCount > 0 ? `${mediaCount} 个成片素材` : '待绑定'}</strong></span>
        <span>作品封面<strong>{hasCover ? '已配置封面' : '默认取视频首帧（可不传）'}</strong></span>
      </div>
      {validation || localIssues.length ? (
        <div className="ms-release-requirements__result" data-status={blocked ? 'blocked' : 'passed'}>
          {blocked ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          <div><strong>{blocked ? t('publishing.workspace.validationFailed') : t('publishing.workspace.validationPassed')}</strong><p>{localIssues[0] ?? validation?.issues?.[0]?.message ?? t('publishing.workspace.readyToStart')}</p></div>
        </div>
      ) : null}
    </section>
  );
}

function LiveBrowserChecklist({ busy, onRetry, showSnapshot, status }: { busy: boolean; onRetry: () => void; showSnapshot: boolean; status: PublishingBrowserStatus }) {
  const steps = status.steps;
  const items: Array<{ key: string; label: string; state: string }> = [
    { key: 'video', label: '上传成片视频', state: steps?.video ?? (status.phase === 'attaching_video' ? 'running' : 'pending') },
    { key: 'caption', label: '填充标题、正文与话题词', state: steps?.caption ?? (status.phase === 'filling_caption' ? 'running' : 'pending') },
    { key: 'cover', label: '上传并替换作品封面', state: steps?.cover ?? (status.phase === 'uploading_cover' ? 'running' : 'pending') },
    { key: 'submit', label: '检测上传完成并自动提交发布', state: steps?.submit ?? (status.phase === 'submitting' ? 'running' : 'pending') },
    { key: 'receipt', label: '监听并捕获平台发布回执', state: steps?.receipt ?? (status.phase === 'published' ? 'done' : 'pending') }
  ];
  const hasFailed = items.some((item) => item.state === 'failed');

  const labelForState = (state: string) => {
    if (state === 'done') return '已完成';
    if (state === 'running') return '进行中…';
    if (state === 'failed') return '需重试';
    if (state === 'skipped') return '已跳过';
    return '等待中';
  };

  return (
    <div className="ms-release-live-checklist" role="status">
      <div className="ms-release-live-checklist__head">
        <strong>自动发布巡检与实时进度</strong>
        <div className="ms-row-actions">
          {status.lastCheckedAt ? (
            <small className="ms-release-live-checklist__meta">
              {`最近巡检 ${new Date(status.lastCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
              {status.retryCount ? ` · 已自动重试 ${status.retryCount}/${status.maxRetries ?? 3}` : ''}
            </small>
          ) : null}
          {hasFailed || status.issue ? (
            <button className="ms-release-copy-btn" disabled={busy} onClick={onRetry} type="button">
              <RefreshCw aria-hidden="true" />
              <span>重试未完成步骤</span>
            </button>
          ) : null}
        </div>
      </div>
      {status.statusMessage ? <p className="ms-release-live-checklist__msg">{status.statusMessage}</p> : null}
      {status.visionDiagnosis ? (
        <div className="ms-release-live-checklist__vision">
          <strong>{`自动巡检诊断：${status.visionDiagnosis.diagnosis}`}</strong>
          {status.visionDiagnosis.reason ? <small>{status.visionDiagnosis.reason}</small> : null}
        </div>
      ) : null}
      {status.issue ? <p className="ms-release-history__alert">{status.issue}</p> : null}
      <ul>
        {items.map((item) => (
          <li data-state={item.state} key={item.key}>
            <span className="ms-release-live-checklist__dot" aria-hidden="true">
              {item.state === 'done' ? <Check aria-hidden="true" /> : item.state === 'failed' ? <AlertTriangle aria-hidden="true" /> : null}
            </span>
            <span className="ms-release-live-checklist__label">{item.label}</span>
            <small>{labelForState(item.state)}</small>
          </li>
        ))}
      </ul>
      {showSnapshot && status.snapshot?.dataUrl ? (
        <div className="ms-release-live-checklist__snapshot">
          <img alt="最近一次定时巡检截图" src={status.snapshot.dataUrl} />
          <div>
            <strong>最近一次定时巡检截图</strong>
            <small>{status.snapshot.summary || '巡检正常'}</small>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ChannelHistory({ activeJobId, browserChecked, browserLiveStatus, canRelaunchBrowser, channel, metrics, onRelaunchPublish, work }: {
  activeJobId?: string;
  browserChecked: boolean;
  browserLiveStatus: PublishingBrowserStatus | null;
  canRelaunchBrowser: boolean;
  channel: PublishingWorkChannel;
  metrics: PublishMetricSnapshotRecord[];
  onRelaunchPublish: () => void;
  work: PublishingWork;
}) {
  // Keep published receipts and the latest active/failed attempt in the primary list; fold superseded/cancelled duplicates
  const primaryHistory: PublishJobRecord[] = [];
  const foldedHistory: PublishJobRecord[] = [];
  let keptLatestUnpublished = false;
  for (const job of channel.history) {
    if (job.status === 'published' && job.releaseUrl) {
      primaryHistory.push(job);
    } else if (job.status === 'cancelled') {
      foldedHistory.push(job);
    } else if (!keptLatestUnpublished || job.id === activeJobId) {
      keptLatestUnpublished = true;
      primaryHistory.push(job);
    } else {
      foldedHistory.push(job);
    }
  }

  return (
    <section className="ms-release-channel__history" aria-label={t('publishing.workspace.history')}>
      <div><h3>发布历史</h3><p>记录历史发布版本、回执链接与异常恢复入口。</p></div>
      {primaryHistory.length ? primaryHistory.map((job) => {
        const metricCount = metrics.filter((metric) => metric.publishJobId === job.id).length;
        const isCurrentActive = job.id === activeJobId && job.status === 'publishing' && !job.releaseUrl;
        const canRecoverLive = isCurrentActive && Boolean(browserLiveStatus?.isOpen);
        const needsRelaunch = isCurrentActive && canRelaunchBrowser && browserChecked && !browserLiveStatus?.isOpen;
        return (
          <article key={job.id}>
            <div><ChannelStatus status={jobStatus(job.status, job.releaseUrl)} /><time>{formatDate(job.updatedAt)}</time></div>
            <strong>{platformLabel(channel.platform)} · {job.id.slice(-8)}</strong>
            {canRecoverLive ? (
              <span>实时执行进度见左侧巡检面板</span>
            ) : null}
            {needsRelaunch ? (
              <div className="ms-release-history__recover">
                <p className="ms-release-history__alert">未拿到平台回执且内置会话已断开，无法自动恢复。</p>
                <button className="ms-release-copy-btn" onClick={onRelaunchPublish} type="button">
                  重新发起发布
                </button>
              </div>
            ) : null}
            {job.status === 'failed' ? (
              <p className="ms-release-history__alert">
                {job.failureReason ? `失败原因：${job.failureReason}` : '发布未完成'} · 可在左侧重新发起或通过上方内置预览重试。
              </p>
            ) : job.releaseUrl ? (
              <a href={job.releaseUrl} target="_blank" rel="noopener noreferrer">{job.releaseUrl}</a>
            ) : !canRecoverLive && !needsRelaunch ? (
              <span>{t('publishing.workspace.noReceipt')}</span>
            ) : null}
            <small>{metricCount} {t('publishing.workspace.metricSnapshots')}</small>
          </article>
        );
      }) : <p>{t('publishing.workspace.noHistory')}</p>}
      {foldedHistory.length > 0 ? (
        <details className="ms-release-history__archived">
          <summary>{`查看已取消或更早的重复记录（${foldedHistory.length}）`}</summary>
          {foldedHistory.map((job) => (
            <div key={job.id}>
              <span>{`${platformLabel(channel.platform)} · ${job.id.slice(-8)}`}</span>
              <small>{`${job.status === 'cancelled' ? '已取消' : job.status === 'failed' ? '已失败' : '已替代'} · ${formatDate(job.updatedAt)}`}</small>
            </div>
          ))}
        </details>
      ) : null}
      <details>
        <summary>{t('publishing.workspace.snapshotHistory')} ({work.packages.length})</summary>
        {work.packages.map((entry) => <p key={entry.id}>{formatDate(entry.createdAt)} · {entry.id.slice(-8)} · {entry.status}</p>)}
      </details>
    </section>
  );
}

function AddChannelDrawer({ accounts, isOpen, onClose, onCreated, providers, work, workspaceId }: {
  accounts: ChannelRecord[];
  isOpen: boolean;
  onClose: () => void;
  onCreated: (setup: ChannelSetupDraft) => void;
  providers: ChannelProviderRecord[];
  work: PublishingWork;
  workspaceId: string;
}) {
  const availableProviders = providers
    .filter((provider) => supportedPlatforms.includes(provider.id as (typeof supportedPlatforms)[number]) && !work.channels.some((channel) => channel.platform === provider.id))
    .sort((left, right) => platformPriority(work, left.id) - platformPriority(work, right.id));
  const [step, setStep] = useState(0);
  const [platformSearch, setPlatformSearch] = useState('');
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);
  const [platform, setPlatform] = useState<string>(availableProviders[0]?.id ?? '');
  const selectedProvider = availableProviders.find((provider) => provider.id === platform) ?? null;
  const platformAccounts = accounts.filter((account) => account.platform === platform && account.authStatus !== 'disabled');
  const [accountId, setAccountId] = useState('');
  const [contentType, setContentType] = useState<'video' | 'image' | 'text'>('video');
  const [deliveryMode, setDeliveryMode] = useState<'manual' | 'automatic'>('manual');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectableContentTypes = availableContentTypes(selectedProvider);
  const selectedAccount = platformAccounts.find((account) => account.id === accountId) ?? null;
  const automaticAvailable = Boolean(selectedProvider?.capabilities.automaticPublishing && selectedProvider.adapter.externalDelivery && selectedAccount?.publishingMode === 'automatic');
  const matchingProviders = availableProviders.filter((provider) => {
    const query = platformSearch.trim().toLocaleLowerCase();
    return !query || `${provider.name} ${platformLabel(provider.id)}`.toLocaleLowerCase().includes(query);
  });
  const recommendedProviders = matchingProviders.filter((provider) => work.suggestedPlatforms.includes(provider.id));
  const filteredProviders = platformSearch.trim() || showAllPlatforms
    ? matchingProviders
    : recommendedProviders.length ? recommendedProviders : matchingProviders.slice(0, 8);

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
    setPlatformSearch('');
    setShowAllPlatforms(false);
    setPlatform(availableProviders[0]?.id ?? '');
    setError(null);
  }, [isOpen, work.id]);

  useEffect(() => {
    const account = platformAccounts[0];
    setAccountId(account?.id ?? '');
    setDeliveryMode(account?.publishingMode === 'automatic' ? 'automatic' : 'manual');
    setContentType(preferredContentType(work, selectedProvider));
  }, [platform, selectedProvider, work]);

  async function add() {
    if (!platform || !accountId) return;
    setBusy(true); setError(null);
    try {
      if (work.project.finalizedAt || work.packages.length > 0) {
        await addReleaseTargets(workspaceId, work.id, [platform]);
      } else {
        await generateContentVariants({ workspaceId, projectId: work.id, platforms: [platform] });
      }
      onCreated({ workId: work.id, platform, accountId, contentType, deliveryMode });
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('publishing.workspace.addFailed')); }
    finally { setBusy(false); }
  }

  return (
    <Drawer className="ms-release-add-channel-drawer" isOpen={isOpen} onClose={onClose} title={t('publishing.workspace.addChannel')} description={`${work.project.title} · ${t('publishing.workspace.addChannelDescription')}`}>
      {availableProviders.length ? (
        <div className="ms-release-add-channel">
          <ol className="ms-release-add-channel__steps">
            {[t('publishing.workspace.platform'), t('publishing.workspace.account'), t('publishing.workspace.contentType'), t('publishing.workspace.deliveryMode')].map((label, index) => (
              <li aria-current={step === index ? 'step' : undefined} data-complete={index < step} key={label}>
                <span>{index < step ? <Check aria-hidden="true" /> : index + 1}</span><small>{label}</small>
              </li>
            ))}
          </ol>

          <div className="ms-release-add-channel__body">
            {step === 0 ? (
              <div className="ms-release-add-channel__panel">
                <div className="ms-release-platform-heading ms-release-platform-heading--with-search">
                  <div className="ms-release-platform-heading__title">
                    <strong>{showAllPlatforms || platformSearch.trim() ? t('publishing.workspace.availablePlatforms') : t('publishing.workspace.recommendedPlatforms')}</strong>
                    <span className="ms-release-platform-heading__count">{filteredProviders.length}</span>
                  </div>
                  <label className="ms-release-platform-search"><Search aria-hidden="true" /><input aria-label={t('publishing.workspace.searchPlatform')} onChange={(event) => setPlatformSearch(event.target.value)} placeholder={t('publishing.workspace.searchPlatform')} type="search" value={platformSearch} /></label>
                </div>
                <div className="ms-release-platform-grid">
                  {filteredProviders.map((entry) => (
                    <button aria-pressed={platform === entry.id} key={entry.id} onClick={() => setPlatform(entry.id)} type="button">
                      <span><i aria-hidden="true" /> <strong>{platformLabel(entry.id)}</strong></span>
                      <Badge tone={entry.implementation.status === 'manual_package' ? 'warning' : 'info'}>{providerBoundaryShortLabel(entry)}</Badge>
                      <small>{entry.catalog.contentTypes.slice(0, 2).map(humanizeProviderValue).join(' · ')}</small>
                    </button>
                  ))}
                </div>
                {!platformSearch.trim() && !showAllPlatforms && filteredProviders.length < matchingProviders.length ? <button className="ms-release-show-all-platforms" onClick={() => setShowAllPlatforms(true)} type="button">{t('publishing.workspace.showAllPlatforms')} ({matchingProviders.length})</button> : null}
              </div>
            ) : null}

            {step === 1 ? (
              <div className="ms-release-add-channel__panel">
                <div className="ms-release-platform-heading"><strong>{t('publishing.workspace.selectAccount')}</strong><span>{platformLabel(platform)}</span></div>
                <div className="ms-release-account-list">
                  {platformAccounts.map((account) => (
                    <button aria-pressed={accountId === account.id} key={account.id} onClick={() => {
                      setAccountId(account.id);
                      setDeliveryMode(account.publishingMode === 'automatic' ? 'automatic' : 'manual');
                    }} type="button">
                      <span><strong>{account.accountName}</strong><small>{account.accountHandle ?? platformLabel(platform)}</small></span>
                      <Badge tone={account.authStatus === 'reconnect_required' ? 'danger' : account.publishingMode === 'automatic' ? 'info' : 'neutral'}>{account.authStatus === 'reconnect_required' ? t('publishing.workspace.reconnect') : account.publishingMode === 'automatic' ? t('publishing.workspace.automatic') : t('publishing.workspace.manual')}</Badge>
                    </button>
                  ))}
                </div>
                {!platformAccounts.length ? <p className="ms-inline-error">{t('publishing.workspace.noAccount')}</p> : null}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="ms-release-add-channel__panel">
                <div className="ms-release-platform-heading"><strong>{t('publishing.workspace.contentType')}</strong><span>{platformLabel(platform)}</span></div>
                <div className="ms-release-choice-grid">
                  {selectableContentTypes.map((entry) => {
                    const ContentIcon = entry === 'video' ? Video : entry === 'image' ? ImageIcon : FileText;
                    return <button aria-pressed={contentType === entry} key={entry} onClick={() => setContentType(entry)} type="button"><ContentIcon aria-hidden="true" /><span><strong>{contentTypeLabel(entry)}</strong><small>{contentTypeHint(entry)}</small></span></button>;
                  })}
                </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="ms-release-add-channel__panel">
                <div className="ms-release-platform-heading"><strong>{t('publishing.workspace.deliveryMode')}</strong><span>{platformLabel(platform)}</span></div>
                <div className="ms-release-choice-grid ms-release-choice-grid--methods">
                  <button aria-pressed={deliveryMode === 'manual'} onClick={() => setDeliveryMode('manual')} type="button"><FileText aria-hidden="true" /><span><strong>{t('publishing.workspace.manualHandoff')}</strong><small>{t('publishing.workspace.manualHandoffHint')}</small></span></button>
                  <button aria-pressed="false" disabled type="button"><Monitor aria-hidden="true" /><span><strong>{t('publishing.workspace.browserExecution')}</strong><small>{t('publishing.workspace.browserUnavailable')}</small></span></button>
                  <button aria-pressed={deliveryMode === 'automatic'} disabled={!automaticAvailable} onClick={() => setDeliveryMode('automatic')} type="button"><UploadCloud aria-hidden="true" /><span><strong>{t('publishing.workspace.apiDelivery')}</strong><small>{automaticAvailable ? t('publishing.workspace.controlledAdapter') : t('publishing.workspace.apiUnavailable')}</small></span></button>
                </div>
              </div>
            ) : null}

            {selectedProvider ? (
              <div className="ms-release-provider-summary">
                <div><strong>{platformLabel(selectedProvider.id)}</strong><span>{t('publishing.workspace.platformRegistry')}</span></div>
                <dl>
                  <div><dt>{t('publishing.workspace.currentBoundary')}</dt><dd>{providerBoundaryLabel(selectedProvider)}</dd></div>
                  <div><dt>{t('publishing.workspace.contentType')}</dt><dd>{selectableContentTypes.map(contentTypeLabel).join(' · ')}</dd></div>
                  <div><dt>{t('publishing.workspace.deliveryMode')}</dt><dd>{deliveryModesLabel(selectedProvider)}</dd></div>
                  <div><dt>{t('publishing.workspace.apiDelivery')}</dt><dd>{automaticAvailable ? t('publishing.workspace.available') : t('publishing.workspace.unavailable')}</dd></div>
                </dl>
              </div>
            ) : null}

            {error ? <p className="ms-inline-error">{error}</p> : null}
          </div>
          <div className="ms-release-add-channel__actions">
            <Button variant="secondary" onClick={step === 0 ? onClose : () => setStep((value) => Math.max(0, value - 1))}>{step === 0 ? t('common.cancel') : <><ArrowLeft aria-hidden="true" />{t('common.back')}</>}</Button>
            {step < 3 ? (
              <Button variant="primary" disabled={(step === 0 && !platform) || (step === 1 && !accountId)} onClick={() => setStep((value) => Math.min(3, value + 1))}>{t('common.continue')}<ArrowRight aria-hidden="true" /></Button>
            ) : (
              <Button variant="primary" isLoading={busy} disabled={!accountId} onClick={() => { void add(); }}>{t('publishing.workspace.add')}</Button>
            )}
          </div>
        </div>
      ) : <p>{t('publishing.workspace.allChannelsAdded')}</p>}
    </Drawer>
  );
}

function ValidationSummary({ localIssues, validation }: { localIssues: string[]; validation: ContentValidationRecord }) {
  const blocked = validation.status === 'blocked' || localIssues.length > 0;
  return (
    <div className="ms-release-validation" data-status={blocked ? 'blocked' : validation.status}>
      <strong>{blocked ? t('publishing.workspace.validationFailed') : t('publishing.workspace.validationPassed')}</strong>
      {validation.checklist.map((item) => <span key={item.key}>{item.passed ? '✓' : '×'} {item.label}</span>)}
      {validation.issues?.map((issue) => <p key={issue.message}>{issue.message}</p>)}
      {localIssues.map((issue, index) => <p key={`${index}:${issue}`}>{issue}</p>)}
    </div>
  );
}

function ChannelStatus({ status, compact = false }: { status: PublishingChannelStatus; compact?: boolean }) {
  const tone = status === 'published' ? 'success' : status === 'failed' ? 'danger' : status === 'publishing' ? 'info' : status === 'ready' ? 'warning' : 'neutral';
  return <Badge tone={tone} className={compact ? 'ms-release-status--compact' : undefined}>{t(`publishing.workspace.status.${status}` as Parameters<typeof t>[0])}</Badge>;
}

function PublishingWorkspaceLoading() {
  return <div className="ms-release-workspace ms-release-workspace--loading"><Skeleton /><Skeleton /><Skeleton /></div>;
}

function inferContentType(item: PublishPackageRecord['packageItems'][number] | null, assets: ContentProjectRecord['assets']): 'video' | 'image' | 'text' {
  if (item?.media.some((media) => media.contentType.startsWith('video/'))) return 'video';
  if (item?.media.some((media) => media.contentType.startsWith('image/'))) return 'image';
  const approvedAssets = assets.filter((asset) => asset.reviewStatus === 'approved');
  if (approvedAssets.some((asset) => asset.contentType.startsWith('video/'))) return 'video';
  if (approvedAssets.some((asset) => asset.contentType.startsWith('image/'))) return 'image';
  return 'text';
}

function approvedAssetMedia(assets: ContentProjectRecord['assets'], contentType: 'video' | 'image' | 'text'): PublishPackageRecord['packageItems'][number]['media'] {
  if (contentType === 'text') return [];
  const prefix = contentType === 'video' ? 'video/' : 'image/';
  return assets
    .filter((asset) => asset.reviewStatus === 'approved' && asset.contentType.startsWith(prefix))
    .map((asset) => ({
      assetId: asset.id,
      kind: asset.kind,
      filename: asset.filename,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      storageMode: asset.storageMode,
      storageUrl: asset.storageUrl,
      deliveryMode: 'manual_upload' as const,
      metadata: asset.metadata
    }));
}

function preferredContentType(work: PublishingWork, provider: ChannelProviderRecord | null): 'video' | 'image' | 'text' {
  const supported = availableContentTypes(provider);
  const preferred = inferContentType(null, work.project.assets);
  return supported.includes(preferred) ? preferred : supported[0] ?? 'text';
}

function platformPriority(work: PublishingWork, platform: string) {
  const suggestedIndex = work.suggestedPlatforms.indexOf(platform);
  return suggestedIndex === -1 ? Number.MAX_SAFE_INTEGER : suggestedIndex;
}

function availableContentTypes(provider: ChannelProviderRecord | null): Array<'video' | 'image' | 'text'> {
  if (!provider) return ['video', 'image', 'text'];
  const contentTypes = new Set<'video' | 'image' | 'text'>();
  for (const entry of provider.catalog.contentTypes) {
    if (/video|short|reel|story|stream/i.test(entry)) contentTypes.add('video');
    if (/image|carousel|photo|pin|shot|visual/i.test(entry)) contentTypes.add('image');
    if (/post|note|article|message|announcement|thread|text|link|update|campaign|cast|discussion|dynamic/i.test(entry)) contentTypes.add('text');
  }
  return contentTypes.size ? [...contentTypes] : ['text'];
}

function contentTypeLabel(contentType: 'video' | 'image' | 'text') {
  if (contentType === 'video') return t('publishing.workspace.video');
  if (contentType === 'image') return t('publishing.workspace.imagePost');
  return t('publishing.workspace.textPost');
}

function contentTypeHint(contentType: 'video' | 'image' | 'text') {
  if (contentType === 'video') return t('publishing.workspace.videoHint');
  if (contentType === 'image') return t('publishing.workspace.imageHint');
  return t('publishing.workspace.textHint');
}

function providerBoundaryLabel(provider: ChannelProviderRecord | null) {
  if (!provider || provider.implementation.status === 'manual_package') return t('publishing.workspace.manualBoundary');
  if (provider.implementation.status === 'real_rollout_candidate') return t('publishing.workspace.rolloutBoundary');
  return t('publishing.workspace.controlledBoundary');
}

function providerBoundaryShortLabel(provider: ChannelProviderRecord) {
  return provider.implementation.status === 'manual_package'
    ? t('publishing.workspace.manual')
    : provider.implementation.status === 'real_rollout_candidate'
      ? t('publishing.workspace.rolloutCandidate')
      : t('publishing.workspace.automatic');
}

function deliveryModesLabel(provider: ChannelProviderRecord) {
  const modes = [t('publishing.workspace.manualHandoff')];
  if (provider.capabilities.automaticPublishing) modes.push(t('publishing.workspace.apiDelivery'));
  return modes.join(' · ');
}

function humanizeProviderValue(value: string) {
  return value.replaceAll('_', ' ');
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function validateLocalChannel(
  title: string,
  body: string,
  contentType: string,
  account: ChannelRecord,
  item: PublishPackageRecord['packageItems'][number] | null,
  assets: ContentProjectRecord['assets']
) {
  const issues: string[] = [];
  const approvedMedia = assets.filter((asset) => asset.reviewStatus === 'approved');
  const hasVideo = item?.media.some((media) => media.contentType.startsWith('video/')) || approvedMedia.some((asset) => asset.contentType.startsWith('video/'));
  const hasImage = item?.media.some((media) => media.contentType.startsWith('image/')) || approvedMedia.some((asset) => asset.contentType.startsWith('image/'));
  const hasCover = assets.some((asset) => asset.kind === 'cover' || asset.contentType.startsWith('image/'));
  if (!title.trim()) issues.push(t('publishing.workspace.errorTitle'));
  if (!body.trim()) issues.push(t('publishing.workspace.errorBody'));
  if (account.authStatus === 'reconnect_required') issues.push(t('publishing.workspace.errorAccount'));
  if (contentType === 'video' && !hasVideo) issues.push(t('publishing.workspace.errorVideo'));
  if (contentType === 'image' && !hasImage) issues.push(t('publishing.workspace.errorImages'));
  return issues;
}

function jobStatus(status: string, releaseUrl: string | null): PublishingChannelStatus {
  if (status === 'published' && releaseUrl) return 'published';
  if (status === 'publishing') return 'publishing';
  if (status === 'failed') return 'failed';
  if (status === 'scheduled') return 'ready';
  return 'draft';
}

function platformLabel(platform: string) {
  const labels: Record<string, Parameters<typeof t>[0]> = {
    bilibili: 'channels.platform.bilibili', bluesky: 'channels.platform.bluesky', douyin: 'channels.platform.douyin',
    facebook: 'channels.platform.facebook', facebook_page: 'channels.platform.facebookPage', farcaster: 'channels.platform.farcaster',
    instagram: 'channels.platform.instagram', linkedin: 'channels.platform.linkedin', linkedin_page: 'channels.platform.linkedinPage',
    mastodon: 'channels.platform.mastodon', medium: 'channels.platform.medium', google_business: 'channels.platform.googleBusiness',
    dribbble: 'channels.platform.dribbble', slack: 'channels.platform.slack', discord: 'channels.platform.discord',
    lemmy: 'channels.platform.lemmy', warpcast: 'channels.platform.warpcast', nostr: 'channels.platform.nostr',
    vk: 'channels.platform.vk', devto: 'channels.platform.devto', hashnode: 'channels.platform.hashnode',
    whop: 'channels.platform.whop', kick: 'channels.platform.kick', mewe: 'channels.platform.mewe', twitch: 'channels.platform.twitch',
    listmonk: 'channels.platform.listmonk', skool: 'channels.platform.skool', moltbook: 'channels.platform.moltbook',
    pinterest: 'channels.platform.pinterest', reddit: 'channels.platform.reddit', telegram: 'channels.platform.telegram',
    threads: 'channels.platform.threads', tiktok: 'channels.platform.tiktok', wechat_official: 'channels.platform.wechat', wechat_channels: 'channels.platform.wechat_channels',
    wordpress: 'channels.platform.wordpress', x: 'channels.platform.x', xiaohongshu: 'channels.platform.xiaohongshu',
    youtube: 'channels.platform.youtube'
  };
  return labels[platform] ? t(labels[platform]) : platform;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function RevisionRequestDrawer({ isOpen, onClose, onSubmitted, platform, work, workspaceId }: {
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: () => void;
  platform?: string;
  work: PublishingWork;
  workspaceId: string;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNote('');
    setError(null);
  }, [isOpen, work.id]);

  async function submit() {
    const trimmed = note.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      await requestWorkRevision(workspaceId, work.id, { note: trimmed, platform });
      onSubmitted();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '提交修改请求失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      className="ms-release-revision-drawer"
      isOpen={isOpen}
      onClose={onClose}
      title="要求修改成片"
      description={`${work.project.title} · 基于定稿 v${work.project.finalizedVersion ?? 1}`}
    >
      <div className="ms-release-revision-form">
        <p className="ms-release-revision-form__hint">
          提交后作品会回到「修改中」，意见会置顶显示在作品创作页。已发布的平台保留原回执与数据；新成片确认定稿后，未发布的平台可切换到新版本。
        </p>
        <label className="ms-field">
          <span className="ms-field__label">修改意见</span>
          <textarea
            className="ms-input"
            placeholder="例如：开头前 3 秒节奏偏慢，请裁掉停顿并放大标题字号"
            rows={4}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        <div className="ms-row-actions">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>取消</Button>
          <Button size="sm" variant="primary" isLoading={busy} disabled={!note.trim()} onClick={() => { void submit(); }}>提交修改请求</Button>
        </div>
      </div>
    </Drawer>
  );
}
