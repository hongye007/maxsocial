'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, Check, FolderPlus, Send, Sparkles } from 'lucide-react';
import { fetchCharacterSwapOutputUrl } from '../../lib/api/client';
import { Button, EmptyState, Select } from '../../ui/primitives';
import { StepCard } from './step-card';
import { WorkspaceAssetPicker } from './workspace-asset-picker';
import type { StepVisualStatus } from './motion-pipeline';
import type { ToolboxAsset, ToolboxJob, WorkspaceProjectItem } from './toolbox-api';

type UpscalePipelineViewProps = {
  workspaceId: string;
  zh: boolean;
  videoVersionId: string;
  onChangeVideo: (versionId: string) => void;
  videoAssets: ToolboxAsset[];
  projects: WorkspaceProjectItem[];
  upscaleJobs: ToolboxJob[];
  selectedJobId: string;
  uploadingSlot: string | null;
  submitting: boolean;
  promotingJobId: string | null;
  savingLibraryJobId: string | null;
  attachingJobId: string | null;
  attachedNotice: { jobId: string; projectId: string; projectTitle: string } | null;
  onUploadLibrary: (
    slot: string,
    file: File,
    category: 'footage',
    subTag: string,
    onDone: (versionId: string) => void
  ) => void;
  onSubmitUpscale: () => void;
  onSaveJobToLibrary: (job: ToolboxJob) => void;
  onPromoteJob: (job: ToolboxJob) => void;
  onAttachJobToWork: (job: ToolboxJob, projectId: string) => void;
};

export function UpscalePipelineView({
  workspaceId,
  zh,
  videoVersionId,
  onChangeVideo,
  videoAssets,
  projects,
  upscaleJobs,
  selectedJobId,
  uploadingSlot,
  submitting,
  promotingJobId,
  savingLibraryJobId,
  attachingJobId,
  attachedNotice,
  onUploadLibrary,
  onSubmitUpscale,
  onSaveJobToLibrary,
  onPromoteJob,
  onAttachJobToWork
}: UpscalePipelineViewProps) {
  const copy = (c: string, e: string) => (zh ? c : e);
  const [outputUrl, setOutputUrl] = useState('');
  const [outputLoading, setOutputLoading] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachProjectId, setAttachProjectId] = useState('');

  const activeJob = useMemo(() => {
    if (selectedJobId) {
      const found = upscaleJobs.find((j) => j.id === selectedJobId);
      if (found) return found;
    }
    return upscaleJobs.find((j) => j.status === 'succeeded') ?? upscaleJobs[0] ?? null;
  }, [upscaleJobs, selectedJobId]);

  useEffect(() => {
    if (!workspaceId || !activeJob || activeJob.status !== 'succeeded') {
      setOutputUrl('');
      setOutputLoading(false);
      return;
    }
    let cancelled = false;
    let blobUrl = '';
    setOutputLoading(true);
    void fetchCharacterSwapOutputUrl(workspaceId, activeJob.id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        blobUrl = url;
        setOutputUrl(url);
      })
      .catch(() => {
        if (!cancelled) setOutputUrl('');
      })
      .finally(() => {
        if (!cancelled) setOutputLoading(false);
      });
    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [workspaceId, activeJob]);

  const step1Status: StepVisualStatus = submitting ? 'running' : videoVersionId ? 'done' : 'pending';
  const step2Status: StepVisualStatus = !activeJob
    ? 'pending'
    : activeJob.status === 'succeeded'
      ? 'done'
      : activeJob.status === 'failed'
        ? 'error'
        : 'running';

  return (
    <div className="tb-pipeline">
      <StepCard
        stepNumber="①"
        title={copy('待超分视频', 'Source Video')}
        subtitle={copy('选择素材库中的视频或直接上传，增强至 2K 清晰度', 'Pick a library video or upload one to upscale to 2K')}
        status={step1Status}
        statusLabel={videoVersionId ? copy('已选定', 'Selected') : copy('待选择', 'Required')}
      >
        <WorkspaceAssetPicker
          workspaceId={workspaceId}
          kind="video"
          label={copy('输入视频', 'Input Video')}
          emptyLabel={copy('清除', 'Clear')}
          assets={videoAssets}
          value={videoVersionId}
          onChange={onChangeVideo}
          uploadSlot={{
            accept: 'video/mp4,video/quicktime,video/webm',
            label: copy('上传视频', 'Upload Video'),
            uploading: uploadingSlot === 'upscaleVideo',
            onSelect: (file) =>
              onUploadLibrary('upscaleVideo', file, 'footage', 'ai_output', onChangeVideo)
          }}
        />
        <div className="tb-gen-actions">
          <Button
            variant="primary"
            disabled={!videoVersionId || submitting}
            isLoading={submitting}
            onClick={onSubmitUpscale}
          >
            <Sparkles size={14} aria-hidden="true" />
            {copy('开始 2K 超分', 'Start 2K Upscale')}
          </Button>
        </div>
      </StepCard>

      <StepCard
        id="tb-output-card"
        stepNumber="②"
        title={copy('2K 成片', '2K Output')}
        subtitle={copy('超分完成后可直接入库、发布或附加到现有作品', 'Save to library, publish directly, or attach to an existing work')}
        status={step2Status}
        statusLabel={
          !activeJob
            ? copy('等待生成', 'Waiting')
            : activeJob.status === 'succeeded'
              ? copy('已完成', 'Done')
              : activeJob.status === 'failed'
                ? copy('失败', 'Failed')
                : `${activeJob.progress || 0}%`
        }
      >
        {!activeJob ? (
          <EmptyState
            title={copy('还没有 2K 超分成片', 'No 2K output yet')}
            description={copy('选择视频并启动超分后，结果会直接显示在这里。', 'Select a video and start upscaling to view results here.')}
          />
        ) : activeJob.status === 'succeeded' ? (
          <div className="tb-output">
            <div className="tb-output__media">
              {outputLoading ? (
                <div className="tb-output__placeholder">{copy('正在加载 2K 成片…', 'Loading 2K preview…')}</div>
              ) : outputUrl ? (
                <video src={outputUrl} controls playsInline className="tb-output__video" />
              ) : (
                <div className="tb-output__placeholder">{copy('成片预览暂不可用', 'Preview unavailable')}</div>
              )}
            </div>
            <div className="tb-output__exits">
              <Button
                variant="primary"
                isLoading={promotingJobId === activeJob.id}
                onClick={() => onPromoteJob(activeJob)}
              >
                <Send size={14} aria-hidden="true" />
                {copy('直接发布', 'Publish Directly')}
              </Button>
              <Button
                variant="secondary"
                isLoading={savingLibraryJobId === activeJob.id}
                disabled={Boolean(activeJob.libraryVersionId)}
                onClick={() => onSaveJobToLibrary(activeJob)}
              >
                {activeJob.libraryVersionId ? <Check size={14} aria-hidden="true" /> : <BookmarkPlus size={14} aria-hidden="true" />}
                {activeJob.libraryVersionId ? copy('已入库', 'Saved') : copy('存入素材库', 'Save to Library')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setAttachOpen((v) => !v);
                  if (!attachProjectId && projects[0]) setAttachProjectId(projects[0].id);
                }}
              >
                <FolderPlus size={14} aria-hidden="true" />
                {copy('用于作品', 'Attach to Work')}
              </Button>
            </div>

            {attachOpen ? (
              <div className="tb-attach-bar">
                <Select
                  label={copy('选择目标作品', 'Target Work')}
                  value={attachProjectId}
                  onChange={(e) => setAttachProjectId(e.target.value)}
                >
                  {projects.length === 0 ? (
                    <option value="">{copy('暂无可用作品', 'No works available')}</option>
                  ) : (
                    projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))
                  )}
                </Select>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!attachProjectId}
                  isLoading={attachingJobId === activeJob.id}
                  onClick={() => {
                    if (attachProjectId) {
                      onAttachJobToWork(activeJob, attachProjectId);
                      setAttachOpen(false);
                    }
                  }}
                >
                  {copy('确认附加', 'Attach')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAttachOpen(false)}>
                  {copy('取消', 'Cancel')}
                </Button>
              </div>
            ) : null}

            {attachedNotice && attachedNotice.jobId === activeJob.id ? (
              <div className="tb-notice">
                <span>
                  {copy(`已附加到作品「${attachedNotice.projectTitle}」的素材区`, `Attached to "${attachedNotice.projectTitle}"`)}
                </span>
                <Link href={`/projects?projectId=${encodeURIComponent(attachedNotice.projectId)}`} className="tb-notice__link">
                  {copy('打开作品', 'Open Work')}
                </Link>
              </div>
            ) : null}
          </div>
        ) : activeJob.status === 'failed' ? (
          <div className="tb-output-status tb-output-status--error">
            <strong>{copy('超分失败', 'Upscale Failed')}</strong>
            <p>{activeJob.error || copy('请检查算力节点状态后重试。', 'Check GPU worker and retry.')}</p>
          </div>
        ) : (
          <div className="tb-output-status">
            <strong>{copy(`正在超分：${activeJob.stage}`, `Upscaling: ${activeJob.stage}`)}</strong>
            <p>{copy(`进度 ${activeJob.progress || 0}%`, `Progress ${activeJob.progress || 0}%`)}</p>
          </div>
        )}
      </StepCard>
    </div>
  );
}
