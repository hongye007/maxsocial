'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Eye, GitBranch, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState } from '../../ui/primitives';
import { cn } from '../../lib/utils';
import { buildJobChildrenMap } from './motion-pipeline';
import type { ToolboxAsset, ToolboxJob, ToolboxJobKind, ToolboxTab } from './toolbox-api';

type RunHistoryProps = {
  jobs: ToolboxJob[];
  assets: ToolboxAsset[];
  activeTab: ToolboxTab;
  selectedJobId: string;
  deletingJobId: string | null;
  zh: boolean;
  locale: string;
  onSelectJob: (job: ToolboxJob) => void;
  onCloneChain: (job: ToolboxJob) => void;
  onDeleteJob: (job: ToolboxJob) => void;
};

const KIND_LABELS: Record<ToolboxJobKind, [string, string]> = {
  motion_transfer: ['人物复刻', 'Motion'],
  character_sheet: ['三视图', '3-View Sheet'],
  upscale_2k: ['2K 超分', '2K Upscale'],
  character_swap: ['角色替换', 'Swap'],
  outfit_extract: ['服装提取', 'Outfit']
};

const STATUS_META: Record<
  ToolboxJob['status'],
  { tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger'; zh: string; en: string }
> = {
  scheduled: { tone: 'warning', zh: '已排产', en: 'Scheduled' },
  queued: { tone: 'info', zh: '排队中', en: 'Queued' },
  preparing: { tone: 'info', zh: '准备中', en: 'Preparing' },
  running: { tone: 'info', zh: '生成中', en: 'Running' },
  succeeded: { tone: 'success', zh: '已完成', en: 'Done' },
  failed: { tone: 'danger', zh: '失败', en: 'Failed' },
  cancelled: { tone: 'neutral', zh: '已取消', en: 'Cancelled' }
};

function tabToKind(tab: ToolboxTab): ToolboxJobKind {
  if (tab === 'sheet') return 'character_sheet';
  if (tab === 'upscale') return 'upscale_2k';
  return 'motion_transfer';
}

function formatTime(iso: string, locale: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function RunHistory({
  jobs,
  assets,
  activeTab,
  selectedJobId,
  deletingJobId,
  zh,
  locale,
  onSelectJob,
  onCloneChain,
  onDeleteJob
}: RunHistoryProps) {
  const [filterScope, setFilterScope] = useState<'current' | 'all'>('current');
  const [expandedId, setExpandedId] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>('');

  const assetNameByVersion = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assets) {
      map.set(a.versionId, a.version.filename);
    }
    return map;
  }, [assets]);

  const childrenMap = useMemo(() => buildJobChildrenMap(jobs), [jobs]);

  const visibleJobs = useMemo(() => {
    if (filterScope === 'all') return jobs;
    const targetKind = tabToKind(activeTab);
    return jobs.filter((j) => (j.kind ?? 'motion_transfer') === targetKind);
  }, [jobs, filterScope, activeTab]);

  const copy = (c: string, e: string) => (zh ? c : e);

  return (
    <aside className="tb-history" aria-label={copy('复刻记录', 'Run history')}>
      <div className="tb-history__header">
        <div className="tb-history__title-row">
          <h2 className="tb-history__title">{copy('运行记录', 'Run History')}</h2>
          <Badge tone="neutral">{visibleJobs.length}</Badge>
        </div>
        <div className="tb-segmented" role="tablist" aria-label={copy('记录筛选', 'Filter runs')}>
          <button
            type="button"
            role="tab"
            aria-selected={filterScope === 'current'}
            className={cn('tb-segmented__btn', filterScope === 'current' && 'is-active')}
            onClick={() => setFilterScope('current')}
          >
            {copy('当前工具', 'Current')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterScope === 'all'}
            className={cn('tb-segmented__btn', filterScope === 'all' && 'is-active')}
            onClick={() => setFilterScope('all')}
          >
            {copy('全部', 'All')}
          </button>
        </div>
      </div>

      {visibleJobs.length === 0 ? (
        <EmptyState
          title={copy('暂无运行记录', 'No runs yet')}
          description={copy('完成左侧步骤后提交，每条产物链会记录在这里。', 'Submit a run on the left to track its artifact lineage here.')}
        />
      ) : (
        <ul className="tb-history__list">
          {visibleJobs.map((job) => {
            const kind = job.kind ?? 'motion_transfer';
            const kindLabel = KIND_LABELS[kind]?.[zh ? 0 : 1] ?? kind;
            const statusMeta = STATUS_META[job.status] ?? STATUS_META.queued;
            const expanded = expandedId === job.id;
            const selected = selectedJobId === job.id;
            const children = childrenMap.get(job.id) ?? [];
            const isActive = job.status === 'queued' || job.status === 'preparing' || job.status === 'running';
            const videoName = job.sourceVideoVersionId
              ? assetNameByVersion.get(job.sourceVideoVersionId) ?? job.sourceVideoVersionId.slice(0, 8)
              : job.sourceVideoWorkerFile ?? '';
            const charName = job.characterSheetVersionId
              ? assetNameByVersion.get(job.characterSheetVersionId) ?? job.characterSheetVersionId.slice(0, 8)
              : '';
            const refName = job.referenceImageVersionId
              ? assetNameByVersion.get(job.referenceImageVersionId) ?? job.referenceImageVersionId.slice(0, 8)
              : job.scheduledMotionInput?.referenceImageVersionId
                ? assetNameByVersion.get(job.scheduledMotionInput.referenceImageVersionId) ?? job.scheduledMotionInput.referenceImageVersionId.slice(0, 8)
                : '';

            return (
              <li
                key={job.id}
                className={cn('tb-run-item', selected && 'is-selected', expanded && 'is-expanded')}
              >
                <button
                  type="button"
                  className="tb-run-item__summary"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? '' : job.id)}
                >
                  <span className="tb-run-item__chevron" aria-hidden="true">
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </span>
                  <div className="tb-run-item__meta">
                    <div className="tb-run-item__top">
                      <span className="tb-run-item__kind">{kindLabel}</span>
                      <Badge tone={statusMeta.tone}>{zh ? statusMeta.zh : statusMeta.en}</Badge>
                    </div>
                    <div className="tb-run-item__sub">
                      <span>{formatTime(job.createdAt, locale)}</span>
                      {job.elapsedSeconds ? <span>{Math.round(job.elapsedSeconds)}s</span> : null}
                      {children.length > 0 ? (
                        <span className="tb-run-item__branch">
                          <GitBranch size={11} aria-hidden="true" />
                          {children.length}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>

                {isActive && job.progress > 0 ? (
                  <div className="tb-run-item__progress" role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100}>
                    <span className="tb-run-item__progress-label">{job.progress}%</span>
                  </div>
                ) : null}

                {expanded ? (
                  <div className="tb-run-item__detail">
                    <dl className="tb-lineage">
                      {videoName ? (
                        <div className="tb-lineage__row">
                          <dt>{copy('视频', 'Video')}</dt>
                          <dd title={videoName}>{videoName}</dd>
                        </div>
                      ) : null}
                      {charName ? (
                        <div className="tb-lineage__row">
                          <dt>{copy('角色', 'Character')}</dt>
                          <dd title={charName}>{charName}</dd>
                        </div>
                      ) : null}
                      {refName ? (
                        <div className="tb-lineage__row">
                          <dt>{copy('定妆图', 'Ref')}</dt>
                          <dd title={refName}>{refName}</dd>
                        </div>
                      ) : null}
                      <div className="tb-lineage__row">
                        <dt>{copy('成片', 'Output')}</dt>
                        <dd title={job.outputFilename || job.id}>
                          {job.status === 'succeeded'
                            ? job.outputFilename || job.id
                            : job.error || job.stage}
                        </dd>
                      </div>
                      {job.promotedProjectTitle ? (
                        <div className="tb-lineage__row">
                          <dt>{copy('已发布作品', 'Work')}</dt>
                          <dd>{job.promotedProjectTitle}</dd>
                        </div>
                      ) : null}
                    </dl>

                    {children.length > 0 ? (
                      <div className="tb-lineage-children">
                        <span className="tb-lineage-children__title">
                          {copy('下游衍生任务', 'Derived runs')}
                        </span>
                        {children.map((child) => {
                          const cKind = child.kind ?? 'upscale_2k';
                          const cLabel = KIND_LABELS[cKind]?.[zh ? 0 : 1] ?? cKind;
                          const cStatus = STATUS_META[child.status] ?? STATUS_META.queued;
                          return (
                            <button
                              key={child.id}
                              type="button"
                              className="tb-lineage-child"
                              onClick={() => onSelectJob(child)}
                            >
                              <span>{cLabel}</span>
                              <Badge tone={cStatus.tone}>{zh ? cStatus.zh : cStatus.en}</Badge>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="tb-run-item__actions">
                      {job.status === 'succeeded' ? (
                        <Button size="sm" variant="secondary" onClick={() => onSelectJob(job)}>
                          <Eye size={13} aria-hidden="true" />
                          {copy('查看成片', 'Inspect')}
                        </Button>
                      ) : null}
                      {kind === 'motion_transfer' ? (
                        <Button size="sm" variant="secondary" onClick={() => onCloneChain(job)}>
                          <Copy size={13} aria-hidden="true" />
                          {copy('复制这条链', 'Clone chain')}
                        </Button>
                      ) : null}
                      {!isActive ? (
                        confirmDeleteId === job.id ? (
                          <div className="tb-confirm-inline">
                            <Button
                              size="sm"
                              variant="danger"
                              isLoading={deletingJobId === job.id}
                              onClick={() => {
                                setConfirmDeleteId('');
                                onDeleteJob(job);
                              }}
                            >
                              {copy('确认删除', 'Confirm')}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmDeleteId('')}>
                              {copy('取消', 'Cancel')}
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={copy('删除记录', 'Delete run')}
                            onClick={() => setConfirmDeleteId(job.id)}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </Button>
                        )
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
