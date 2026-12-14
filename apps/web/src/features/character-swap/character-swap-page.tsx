'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { AlertCircle, Clapperboard, Link2, Play, RefreshCw, Sparkles, UserSquare2 } from 'lucide-react';
import { getCurrentUser } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { cn } from '../../lib/utils';
import { PageHeader } from '../../ui/patterns';
import { Badge, Button, Skeleton } from '../../ui/primitives';
import { inferMediaSubTag, loadTaxonomyOverrides } from '../creator-ui/media-taxonomy';
import {
  createInitialMotionPipelineState,
  effectiveRefVersionId,
  inferCharacterRoleFromSubTag,
  isRefStepSkipped,
  motionPipelineReducer,
  shouldAutoGenerateRef
} from './motion-pipeline';
import { MotionPipelineView } from './motion-pipeline-view';
import { RunHistory } from './run-history';
import { SheetPipelineView } from './sheet-pipeline-view';
import {
  attachJobToWork,
  deleteToolboxJob,
  dispatchScheduledJobs,
  extractMotionTemplateFrame,
  fetchToolboxStatus,
  fetchWorkspaceMedia,
  fetchWorkspaceProjects,
  generateMotionRefImage,
  listToolboxJobs,
  promoteJobToWork,
  saveJobToLibrary,
  startCharacterSheetJob,
  startMotionTransferJob,
  startUpscale2kJob,
  syncToolboxJob,
  uploadFileToToolboxLibrary,
  type ToolboxAsset,
  type ToolboxJob,
  type ToolboxTab,
  type WorkerStatus,
  type WorkspaceProjectItem
} from './toolbox-api';
import { UpscalePipelineView } from './upscale-pipeline-view';
import { MediaCapturePanel } from '../trend-radar/media-capture-panel';

function parseTabFromSearch(): ToolboxTab {
  if (typeof window === 'undefined') return 'motion';
  const raw = new URLSearchParams(window.location.search).get('tool');
  if (raw === 'sheet' || raw === 'upscale' || raw === 'motion' || raw === 'capture') return raw;
  return 'motion';
}

export function CharacterSwapPage() {
  const router = useRouter();
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const copy = useCallback((c: string, e: string) => (zh ? c : e), [zh]);

  const [activeTab, setActiveTab] = useState<ToolboxTab>(() => parseTabFromSearch());
  const [workspaceId, setWorkspaceId] = useState('');
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus | null>(null);
  const [assets, setAssets] = useState<ToolboxAsset[]>([]);
  const [projects, setProjects] = useState<WorkspaceProjectItem[]>([]);
  const [jobs, setJobs] = useState<ToolboxJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Pipeline states
  const [motionState, dispatchMotion] = useReducer(
    motionPipelineReducer,
    undefined,
    createInitialMotionPipelineState
  );
  const [sheetPortraitVersionId, setSheetPortraitVersionId] = useState('');
  const [sheetOutfitVersionId, setSheetOutfitVersionId] = useState('');
  const [sheetStyleNote, setSheetStyleNote] = useState('');
  const [selectedSheetJobId, setSelectedSheetJobId] = useState('');

  const [upscaleVideoVersionId, setUpscaleVideoVersionId] = useState('');
  const [selectedUpscaleJobId, setSelectedUpscaleJobId] = useState('');

  // Busy flags
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [extractingTemplate, setExtractingTemplate] = useState(false);
  const [generatingRef, setGeneratingRef] = useState(false);
  const [motionSubmitting, setMotionSubmitting] = useState<'one_click' | 'schedule' | 'immediate' | null>(null);
  const [sheetSubmitting, setSheetSubmitting] = useState(false);
  const [upscaleSubmitting, setUpscaleSubmitting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [promotingJobId, setPromotingJobId] = useState<string | null>(null);
  const [savingLibraryJobId, setSavingLibraryJobId] = useState<string | null>(null);
  const [upscalingFromJobId, setUpscalingFromJobId] = useState<string | null>(null);
  const [sendingToMotionJobId, setSendingToMotionJobId] = useState<string | null>(null);
  const [attachingJobId, setAttachingJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [attachedNotice, setAttachedNotice] = useState<{
    jobId: string;
    projectId: string;
    projectTitle: string;
  } | null>(null);

  const selectTab = useCallback((tab: ToolboxTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tool', tab);
      window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.get('tool') || url.searchParams.get('tool') === 'swap') {
      url.searchParams.set('tool', activeTab);
      window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
    }
    const onPop = () => setActiveTab(parseTabFromSearch());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [activeTab]);

  // URL prefill params
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const assetVersionId = params.get('assetVersionId') || '';
    const sheetVersionId = params.get('sheetVersionId') || '';
    const outfitVersionId = params.get('outfitVersionId') || '';
    const styleNote = params.get('styleNote') || '';
    const refVersionId = params.get('refVersionId') || '';
    const charVersionId = params.get('charVersionId') || '';
    const videoVersionId = params.get('videoVersionId') || '';
    const tool = params.get('tool');

    if (assetVersionId) setSheetPortraitVersionId(assetVersionId);
    if (outfitVersionId) setSheetOutfitVersionId(outfitVersionId);
    if (styleNote) setSheetStyleNote(styleNote);
    if (videoVersionId && tool === 'upscale') {
      setUpscaleVideoVersionId(videoVersionId);
    }

    const motionChar = charVersionId || sheetVersionId;
    if (motionChar || refVersionId || (videoVersionId && tool !== 'upscale')) {
      dispatchMotion({
        type: 'PREFILL_FROM_URL',
        videoVersionId: tool === 'upscale' ? undefined : videoVersionId || undefined,
        characterVersionId: motionChar || undefined,
        characterRole: motionChar ? 'three_view' : undefined,
        refVersionId: refVersionId || undefined
      });
    }
  }, []);

  const loadAll = useCallback(async (wsId: string) => {
    const [st, jobList, mediaList, projList] = await Promise.all([
      fetchToolboxStatus(wsId),
      listToolboxJobs(wsId),
      fetchWorkspaceMedia(wsId),
      fetchWorkspaceProjects(wsId)
    ]);
    setWorkerStatus(st);
    setJobs(jobList);
    setAssets(mediaList);
    setProjects(projList);
  }, []);

  useEffect(() => {
    let active = true;
    void getCurrentUser()
      .then(async (u) => {
        const wsId = u.workspaces[0]?.id;
        if (!active || !wsId) return;
        setWorkspaceId(wsId);
        await loadAll(wsId);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : copy('加载失败', 'Failed to load'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll, copy]);

  // Poll active jobs
  const activeJobIdsKey = useMemo(
    () =>
      jobs
        .filter((j) => j.status === 'scheduled' || j.status === 'queued' || j.status === 'preparing' || j.status === 'running')
        .map((j) => j.id)
        .join(','),
    [jobs]
  );

  useEffect(() => {
    if (!workspaceId || !activeJobIdsKey) return;
    const ids = activeJobIdsKey.split(',').filter(Boolean);
    const timer = setInterval(() => {
      void Promise.all(ids.map((id) => syncToolboxJob(workspaceId, id)))
        .then((synced) => {
          const byId = new Map(synced.map((j) => [j.id, j]));
          setJobs((prev) => prev.map((item) => byId.get(item.id) ?? item));
        })
        .catch(() => undefined);
    }, 4000);
    return () => clearInterval(timer);
  }, [workspaceId, activeJobIdsKey]);

  const taxonomyOverrides = useMemo(
    () => (workspaceId ? loadTaxonomyOverrides(workspaceId) : {}),
    [workspaceId]
  );

  const videoAssets = useMemo(
    () => assets.filter((a) => a.version.contentType.startsWith('video/')),
    [assets]
  );
  const imageAssets = useMemo(
    () => assets.filter((a) => a.version.contentType.startsWith('image/')),
    [assets]
  );
  const poseTemplateAssets = useMemo(
    () => imageAssets.filter((a) => inferMediaSubTag(a as never, taxonomyOverrides) === 'pose_template'),
    [imageAssets, taxonomyOverrides]
  );
  const characterAssets = useMemo(
    () => imageAssets.filter((a) => inferMediaSubTag(a as never, taxonomyOverrides) !== 'pose_template'),
    [imageAssets, taxonomyOverrides]
  );

  const motionJobs = useMemo(
    () => jobs.filter((j) => (j.kind ?? 'motion_transfer') === 'motion_transfer' || j.kind === 'character_swap'),
    [jobs]
  );
  const sheetJobs = useMemo(
    () => jobs.filter((j) => j.kind === 'character_sheet'),
    [jobs]
  );
  const upscaleJobs = useMemo(
    () => jobs.filter((j) => j.kind === 'upscale_2k'),
    [jobs]
  );
  const scheduledCount = useMemo(
    () => jobs.filter((j) => j.status === 'scheduled').length,
    [jobs]
  );

  async function handleRefresh() {
    if (!workspaceId || refreshing) return;
    setRefreshing(true);
    setError('');
    try {
      await loadAll(workspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('刷新失败', 'Refresh failed'));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleDispatchScheduled() {
    if (!workspaceId || dispatching) return;
    setDispatching(true);
    setError('');
    try {
      await dispatchScheduledJobs(workspaceId);
      await loadAll(workspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('派发失败', 'Dispatch failed'));
    } finally {
      setDispatching(false);
    }
  }

  async function handleUploadLibrary(
    slot: string,
    file: File,
    category: 'character' | 'outfit' | 'footage',
    subTag: string,
    onDone: (versionId: string) => void
  ) {
    if (!workspaceId) return;
    setError('');
    setUploadingSlot(slot);
    try {
      const uploaded = await uploadFileToToolboxLibrary(workspaceId, file, category, subTag);
      const refreshed = await fetchWorkspaceMedia(workspaceId);
      setAssets(refreshed);
      onDone(uploaded.versionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('上传失败', 'Upload failed'));
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleExtractTemplate() {
    if (!workspaceId || !motionState.videoVersionId || extractingTemplate) return;
    setError('');
    setExtractingTemplate(true);
    try {
      const res = await extractMotionTemplateFrame(workspaceId, motionState.videoVersionId);
      const refreshed = await fetchWorkspaceMedia(workspaceId);
      setAssets(refreshed);
      dispatchMotion({ type: 'SET_TEMPLATE', versionId: res.versionId });
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('抽帧失败', 'Frame extraction failed'));
    } finally {
      setExtractingTemplate(false);
    }
  }

  async function handleGenerateRef() {
    if (!workspaceId || !motionState.characterVersionId || generatingRef) return;
    setError('');
    setGeneratingRef(true);
    try {
      const res = await generateMotionRefImage(workspaceId, {
        characterSheetVersionId: motionState.characterVersionId,
        templateImageVersionId: motionState.preserveVideoBackground ? undefined : motionState.templateVersionId || undefined,
        motionVideoVersionId: motionState.videoVersionId || undefined,
        preserveVideoBackground: motionState.preserveVideoBackground,
        outfit: motionState.outfitSpec.trim() || undefined,
        enhanceBackground: motionState.enhanceBackground
      });
      dispatchMotion({ type: 'SET_GENERATED_REF', versionId: res.versionId, previewUrl: res.dataUrl });
      const refreshed = await fetchWorkspaceMedia(workspaceId);
      setAssets(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('生成定妆图失败', 'Failed to generate styling ref'));
    } finally {
      setGeneratingRef(false);
    }
  }

  async function handleSaveRefToLibrary() {
    if (!workspaceId) return;
    const refreshed = await fetchWorkspaceMedia(workspaceId);
    setAssets(refreshed);
  }

  async function handleSubmitMotion(mode: 'one_click' | 'schedule' | 'immediate') {
    if (!workspaceId || !motionState.videoVersionId || !motionState.characterVersionId) return;
    setError('');
    setMotionSubmitting(mode);
    try {
      const skipped = isRefStepSkipped(motionState);
      const autoRef = mode === 'immediate' ? false : shouldAutoGenerateRef(motionState);
      const refVersionId = autoRef ? undefined : effectiveRefVersionId(motionState) || undefined;
      const parsedDuration = Number(motionState.durationLimitInput.trim());
      const durationSeconds = Number.isFinite(parsedDuration) && parsedDuration > 0 ? Math.min(10, parsedDuration) : 0;

      const job = await startMotionTransferJob(workspaceId, {
        referenceImageVersionId: refVersionId,
        characterSheetVersionId: skipped ? undefined : motionState.characterVersionId,
        faceCloseupVersionId: motionState.faceCloseupVersionId || undefined,
        motionVideoVersionId: motionState.videoVersionId,
        outfit: motionState.outfitSpec.trim() || undefined,
        enhanceBackground: motionState.enhanceBackground,
        prompt: motionState.customPrompt.trim() || undefined,
        backgroundMode: motionState.preserveVideoBackground ? 'preserve_source' : 'replace_with_reference',
        preset: motionState.preset,
        durationSeconds,
        taraStrength: motionState.taraStrength,
        enableFaceLock: motionState.enableFaceLock,
        delivery1080p: motionState.delivery1080p,
        scheduleOnly: mode === 'schedule',
        autoGenerateRef: autoRef,
        consentConfirmed: true
      });
      setJobs((prev) => [job, ...prev]);
      dispatchMotion({ type: 'MARK_RUN_SUBMITTED', jobId: job.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('提交任务失败', 'Failed to start job'));
    } finally {
      setMotionSubmitting(null);
    }
  }

  async function handleSubmitSheet() {
    if (!workspaceId || !sheetPortraitVersionId || sheetSubmitting) return;
    setError('');
    setSheetSubmitting(true);
    try {
      const job = await startCharacterSheetJob(workspaceId, {
        portraitVersionId: sheetPortraitVersionId,
        outfitVersionId: sheetOutfitVersionId || undefined,
        styleNote: sheetStyleNote.trim() || undefined
      });
      setJobs((prev) => [job, ...prev]);
      setSelectedSheetJobId(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('提交三视图任务失败', 'Failed to start sheet job'));
    } finally {
      setSheetSubmitting(false);
    }
  }

  async function handleSubmitUpscale() {
    if (!workspaceId || !upscaleVideoVersionId || upscaleSubmitting) return;
    setError('');
    setUpscaleSubmitting(true);
    try {
      const job = await startUpscale2kJob(workspaceId, {
        sourceVideoVersionId: upscaleVideoVersionId
      });
      setJobs((prev) => [job, ...prev]);
      setSelectedUpscaleJobId(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('提交超分任务失败', 'Failed to start upscale job'));
    } finally {
      setUpscaleSubmitting(false);
    }
  }

  async function handleSaveJobToLibrary(job: ToolboxJob) {
    if (!workspaceId) return;
    setError('');
    setSavingLibraryJobId(job.id);
    try {
      const res = await saveJobToLibrary(workspaceId, job.id);
      if (res.job) {
        setJobs((prev) => prev.map((j) => (j.id === job.id ? res.job! : j)));
      }
      const refreshed = await fetchWorkspaceMedia(workspaceId);
      setAssets(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('存入素材库失败', 'Failed to save to library'));
    } finally {
      setSavingLibraryJobId(null);
    }
  }

  async function handleUpscaleFromMotionJob(job: ToolboxJob) {
    if (!workspaceId) return;
    setError('');
    setUpscalingFromJobId(job.id);
    try {
      let versionId = job.libraryVersionId || job.outputVersionId;
      if (!versionId) {
        const saved = await saveJobToLibrary(workspaceId, job.id, { category: 'footage' });
        versionId = saved.versionId;
        if (saved.job) {
          setJobs((prev) => prev.map((j) => (j.id === job.id ? saved.job! : j)));
        }
      }
      const upJob = await startUpscale2kJob(workspaceId, {
        parentJobId: job.id,
        sourceVideoVersionId: versionId
      });
      setJobs((prev) => [upJob, ...prev]);
      setUpscaleVideoVersionId(versionId);
      setSelectedUpscaleJobId(upJob.id);
      selectTab('upscale');
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('启动 2K 超分失败', 'Failed to start 2K upscale'));
    } finally {
      setUpscalingFromJobId(null);
    }
  }

  async function handleUseSheetInMotion(job: ToolboxJob) {
    if (!workspaceId) return;
    setError('');
    setSendingToMotionJobId(job.id);
    try {
      let versionId = job.libraryVersionId;
      if (!versionId) {
        const saved = await saveJobToLibrary(workspaceId, job.id, { category: 'character' });
        versionId = saved.versionId;
        if (saved.job) {
          setJobs((prev) => prev.map((j) => (j.id === job.id ? saved.job! : j)));
        }
      }
      const refreshed = await fetchWorkspaceMedia(workspaceId);
      setAssets(refreshed);
      dispatchMotion({ type: 'SET_CHARACTER', versionId, role: 'three_view' });
      selectTab('motion');
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('送入人物复刻失败', 'Failed to send sheet to motion'));
    } finally {
      setSendingToMotionJobId(null);
    }
  }

  async function handlePromoteJob(job: ToolboxJob) {
    if (!workspaceId) return;
    setError('');
    setPromotingJobId(job.id);
    try {
      const res = await promoteJobToWork(workspaceId, job.id);
      setJobs((prev) => prev.map((j) => (j.id === job.id ? res.job : j)));
      router.push(res.publishingUrl || `/publishing?workId=${encodeURIComponent(res.projectId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('直接发布失败', 'Direct publish failed'));
    } finally {
      setPromotingJobId(null);
    }
  }

  async function handleAttachJobToWork(job: ToolboxJob, projectId: string) {
    if (!workspaceId) return;
    setError('');
    setAttachingJobId(job.id);
    try {
      const res = await attachJobToWork(workspaceId, job.id, projectId);
      setAttachedNotice({ jobId: job.id, projectId: res.projectId, projectTitle: res.projectTitle });
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('附加到作品失败', 'Failed to attach to work'));
    } finally {
      setAttachingJobId(null);
    }
  }

  async function handleDeleteJob(job: ToolboxJob) {
    if (!workspaceId) return;
    setError('');
    setDeletingJobId(job.id);
    try {
      await deleteToolboxJob(workspaceId, job.id);
      setJobs((prev) => prev.filter((j) => j.id !== job.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : copy('删除失败', 'Delete failed'));
    } finally {
      setDeletingJobId(null);
    }
  }

  function scrollToOutputCard() {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target = document.getElementById('tb-output-card');
        if (!target) return;
        target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' });
      });
    });
  }

  function handleSelectHistoryJob(job: ToolboxJob) {
    const kind = job.kind ?? 'motion_transfer';
    if (kind === 'character_sheet') {
      setSelectedSheetJobId(job.id);
      selectTab('sheet');
    } else if (kind === 'upscale_2k') {
      setSelectedUpscaleJobId(job.id);
      selectTab('upscale');
    } else {
      dispatchMotion({ type: 'SELECT_JOB', jobId: job.id });
      selectTab('motion');
    }
    scrollToOutputCard();
  }

  function handleCloneChain(job: ToolboxJob) {
    const charId = job.scheduledMotionInput?.characterSheetVersionId ?? job.characterSheetVersionId;
    const foundChar = charId ? assets.find((a) => a.versionId === charId) : undefined;
    const resolvedRole = foundChar
      ? inferCharacterRoleFromSubTag(inferMediaSubTag(foundChar as never, taxonomyOverrides))
      : undefined;
    dispatchMotion({ type: 'CLONE_FROM_JOB', job, resolvedCharacterRole: resolvedRole });
    selectTab('motion');
  }

  const workerBadge = !workerStatus?.configured ? (
    <Badge tone="warning">{copy('未配置 GPU 节点', 'GPU Not Configured')}</Badge>
  ) : workerStatus.healthy ? (
    <Badge tone="success">
      {workerStatus.gpu ? `GPU · ${workerStatus.gpu}` : copy('GPU 在线', 'GPU Ready')}
    </Badge>
  ) : (
    <Badge tone="danger">{copy('GPU 离线', 'GPU Offline')}</Badge>
  );

  const selectedJobIdForTab =
    activeTab === 'sheet'
      ? selectedSheetJobId
      : activeTab === 'upscale'
        ? selectedUpscaleJobId
        : motionState.selectedJobId;

  return (
    <div className="tb-page">
      <PageHeader
        title={copy('工具库', 'Toolbox')}
        description={copy('人物复刻、三视图、2K 超分与视频解析工具，成片可直接发布或进入灵感库', 'Motion replication, 3-view sheets, 2K upscaling, and video link parsing')}
        status={workerBadge}
        actions={
          <div className="tb-header-actions">
            {!workerStatus?.configured ? (
              <Link href="/settings" className="tb-settings-link">
                {copy('前往配置', 'Configure')}
              </Link>
            ) : null}
            {scheduledCount > 0 ? (
              <Button size="sm" variant="secondary" isLoading={dispatching} onClick={() => void handleDispatchScheduled()}>
                <Play size={13} aria-hidden="true" />
                {copy(`立即派发排产 (${scheduledCount})`, `Dispatch (${scheduledCount})`)}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" isLoading={refreshing} onClick={() => void handleRefresh()}>
              <RefreshCw size={13} aria-hidden="true" />
              {copy('刷新', 'Refresh')}
            </Button>
          </div>
        }
      />

      <div className="tb-tabs" role="tablist" aria-label={copy('工具切换', 'Tools')}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'motion'}
          className={cn('tb-tab', activeTab === 'motion' && 'is-active')}
          onClick={() => selectTab('motion')}
        >
          <Clapperboard size={15} aria-hidden="true" />
          <span>{copy('人物复刻', 'Motion Replication')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sheet'}
          className={cn('tb-tab', activeTab === 'sheet' && 'is-active')}
          onClick={() => selectTab('sheet')}
        >
          <UserSquare2 size={15} aria-hidden="true" />
          <span>{copy('三视图', '3-View Sheet')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'upscale'}
          className={cn('tb-tab', activeTab === 'upscale' && 'is-active')}
          onClick={() => selectTab('upscale')}
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>{copy('2K 超分', '2K Upscale')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'capture'}
          className={cn('tb-tab', activeTab === 'capture' && 'is-active')}
          onClick={() => selectTab('capture')}
        >
          <Link2 size={15} aria-hidden="true" />
          <span>{copy('视频解析', 'Video Parser')}</span>
        </button>
      </div>

      {error ? (
        <div className="tb-error-banner" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
          <Button size="sm" variant="ghost" onClick={() => setError('')}>
            {copy('关闭', 'Dismiss')}
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="tb-skeleton-grid">
          <Skeleton />
          <Skeleton />
        </div>
      ) : activeTab === 'capture' ? (
        <div className="tb-capture-pane">
          <MediaCapturePanel
            workspaceId={workspaceId}
            onSaved={(item) => {
              router.push(`/discovery?inspirationId=${encodeURIComponent(item.id)}`);
            }}
          />
        </div>
      ) : (
        <div className="tb-workbench">
          <div className="tb-main">
            {activeTab === 'motion' ? (
              <MotionPipelineView
                workspaceId={workspaceId}
                zh={zh}
                workerStatus={workerStatus}
                state={motionState}
                dispatch={dispatchMotion}
                videoAssets={videoAssets}
                characterAssets={characterAssets}
                poseTemplateAssets={poseTemplateAssets}
                taxonomyOverrides={taxonomyOverrides}
                projects={projects}
                motionJobs={motionJobs}
                uploadingSlot={uploadingSlot}
                extractingTemplate={extractingTemplate}
                generatingRef={generatingRef}
                submittingAction={motionSubmitting}
                promotingJobId={promotingJobId}
                savingLibraryJobId={savingLibraryJobId}
                upscalingFromJobId={upscalingFromJobId}
                attachingJobId={attachingJobId}
                attachedNotice={attachedNotice}
                onUploadLibrary={(slot, file, cat, subTag, onDone) =>
                  void handleUploadLibrary(slot, file, cat, subTag, onDone)
                }
                onExtractTemplate={() => void handleExtractTemplate()}
                onGenerateRef={() => void handleGenerateRef()}
                onSaveRefToLibrary={() => void handleSaveRefToLibrary()}
                onSubmitMotion={(mode) => void handleSubmitMotion(mode)}
                onUpscaleJob={(job) => void handleUpscaleFromMotionJob(job)}
                onSaveJobToLibrary={(job) => void handleSaveJobToLibrary(job)}
                onPromoteJob={(job) => void handlePromoteJob(job)}
                onAttachJobToWork={(job, pid) => void handleAttachJobToWork(job, pid)}
              />
            ) : activeTab === 'sheet' ? (
              <SheetPipelineView
                workspaceId={workspaceId}
                zh={zh}
                portraitVersionId={sheetPortraitVersionId}
                outfitVersionId={sheetOutfitVersionId}
                styleNote={sheetStyleNote}
                onChangePortrait={setSheetPortraitVersionId}
                onChangeOutfit={setSheetOutfitVersionId}
                onChangeStyleNote={setSheetStyleNote}
                imageAssets={imageAssets}
                sheetJobs={sheetJobs}
                selectedJobId={selectedSheetJobId}
                uploadingSlot={uploadingSlot}
                submitting={sheetSubmitting}
                savingLibraryJobId={savingLibraryJobId}
                sendingToMotionJobId={sendingToMotionJobId}
                onUploadLibrary={(slot, file, cat, subTag, onDone) =>
                  void handleUploadLibrary(slot, file, cat, subTag, onDone)
                }
                onSubmitSheet={() => void handleSubmitSheet()}
                onSaveJobToLibrary={(job) => void handleSaveJobToLibrary(job)}
                onUseSheetInMotion={(job) => void handleUseSheetInMotion(job)}
              />
            ) : (
              <UpscalePipelineView
                workspaceId={workspaceId}
                zh={zh}
                videoVersionId={upscaleVideoVersionId}
                onChangeVideo={setUpscaleVideoVersionId}
                videoAssets={videoAssets}
                projects={projects}
                upscaleJobs={upscaleJobs}
                selectedJobId={selectedUpscaleJobId}
                uploadingSlot={uploadingSlot}
                submitting={upscaleSubmitting}
                promotingJobId={promotingJobId}
                savingLibraryJobId={savingLibraryJobId}
                attachingJobId={attachingJobId}
                attachedNotice={attachedNotice}
                onUploadLibrary={(slot, file, cat, subTag, onDone) =>
                  void handleUploadLibrary(slot, file, cat, subTag, onDone)
                }
                onSubmitUpscale={() => void handleSubmitUpscale()}
                onSaveJobToLibrary={(job) => void handleSaveJobToLibrary(job)}
                onPromoteJob={(job) => void handlePromoteJob(job)}
                onAttachJobToWork={(job, pid) => void handleAttachJobToWork(job, pid)}
              />
            )}
          </div>

          <RunHistory
            jobs={jobs}
            assets={assets}
            activeTab={activeTab}
            selectedJobId={selectedJobIdForTab}
            deletingJobId={deletingJobId}
            zh={zh}
            locale={locale}
            onSelectJob={handleSelectHistoryJob}
            onCloneChain={handleCloneChain}
            onDeleteJob={(job) => void handleDeleteJob(job)}
          />
        </div>
      )}
    </div>
  );
}
