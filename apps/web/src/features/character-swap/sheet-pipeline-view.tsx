'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookmarkPlus, Check, Sparkles } from 'lucide-react';
import { fetchCharacterSwapOutputUrl } from '../../lib/api/client';
import { Button, EmptyState, Input } from '../../ui/primitives';
import { StepCard } from './step-card';
import { WorkspaceAssetPicker } from './workspace-asset-picker';
import type { StepVisualStatus } from './motion-pipeline';
import type { ToolboxAsset, ToolboxJob } from './toolbox-api';

type SheetPipelineViewProps = {
  workspaceId: string;
  zh: boolean;
  portraitVersionId: string;
  outfitVersionId: string;
  styleNote: string;
  onChangePortrait: (versionId: string) => void;
  onChangeOutfit: (versionId: string) => void;
  onChangeStyleNote: (value: string) => void;
  imageAssets: ToolboxAsset[];
  sheetJobs: ToolboxJob[];
  selectedJobId: string;
  uploadingSlot: string | null;
  submitting: boolean;
  savingLibraryJobId: string | null;
  sendingToMotionJobId: string | null;
  onUploadLibrary: (
    slot: string,
    file: File,
    category: 'character' | 'outfit',
    subTag: string,
    onDone: (versionId: string) => void
  ) => void;
  onSubmitSheet: () => void;
  onSaveJobToLibrary: (job: ToolboxJob) => void;
  onUseSheetInMotion: (job: ToolboxJob) => void;
};

export function SheetPipelineView({
  workspaceId,
  zh,
  portraitVersionId,
  outfitVersionId,
  styleNote,
  onChangePortrait,
  onChangeOutfit,
  onChangeStyleNote,
  imageAssets,
  sheetJobs,
  selectedJobId,
  uploadingSlot,
  submitting,
  savingLibraryJobId,
  sendingToMotionJobId,
  onUploadLibrary,
  onSubmitSheet,
  onSaveJobToLibrary,
  onUseSheetInMotion
}: SheetPipelineViewProps) {
  const copy = (c: string, e: string) => (zh ? c : e);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const activeJob = useMemo(() => {
    if (selectedJobId) {
      const found = sheetJobs.find((j) => j.id === selectedJobId);
      if (found) return found;
    }
    return sheetJobs.find((j) => j.status === 'succeeded') ?? sheetJobs[0] ?? null;
  }, [sheetJobs, selectedJobId]);

  useEffect(() => {
    if (!workspaceId || !activeJob || activeJob.status !== 'succeeded') {
      setPreviewUrl('');
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    let blobUrl = '';
    setPreviewLoading(true);
    void fetchCharacterSwapOutputUrl(workspaceId, activeJob.id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        blobUrl = url;
        setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl('');
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [workspaceId, activeJob]);

  const step1Status: StepVisualStatus = portraitVersionId ? 'done' : 'pending';
  const step2Status: StepVisualStatus = submitting ? 'running' : portraitVersionId ? 'ready' : 'pending';
  const step3Status: StepVisualStatus = !activeJob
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
        title={copy('正脸人像', 'Portrait Input')}
        subtitle={copy('选择或上传清晰正面人像图，用于锁定面部特征', 'Pick or upload a clear front-facing portrait to lock facial identity')}
        status={step1Status}
        statusLabel={portraitVersionId ? copy('已选定', 'Selected') : copy('待选择', 'Required')}
      >
        <WorkspaceAssetPicker
          workspaceId={workspaceId}
          kind="image"
          label={copy('正脸人像图', 'Front Portrait')}
          emptyLabel={copy('清除', 'Clear')}
          assets={imageAssets}
          value={portraitVersionId}
          onChange={onChangePortrait}
          uploadSlot={{
            accept: 'image/png,image/jpeg,image/webp',
            label: copy('上传人像', 'Upload Portrait'),
            uploading: uploadingSlot === 'sheetPortrait',
            onSelect: (file) =>
              onUploadLibrary('sheetPortrait', file, 'character', 'portrait', onChangePortrait)
          }}
        />
      </StepCard>

      <StepCard
        stepNumber="②"
        title={copy('风格与服装参考', 'Style & Outfit Reference')}
        subtitle={copy('可选参考服装图或填写风格说明，然后生成三视图', 'Optional outfit reference or style note, then generate the 3-view sheet')}
        status={step2Status}
        statusLabel={submitting ? copy('提交中…', 'Submitting…') : copy('可选', 'Optional')}
      >
        <WorkspaceAssetPicker
          workspaceId={workspaceId}
          kind="image"
          label={copy('服装 / 穿搭参考图（可选）', 'Outfit Reference (Optional)')}
          emptyLabel={copy('不使用', 'None')}
          assets={imageAssets}
          value={outfitVersionId}
          onChange={onChangeOutfit}
          uploadSlot={{
            accept: 'image/png,image/jpeg,image/webp',
            label: copy('上传服装图', 'Upload Outfit'),
            uploading: uploadingSlot === 'sheetOutfit',
            onSelect: (file) =>
              onUploadLibrary('sheetOutfit', file, 'outfit', 'outfit_item', onChangeOutfit)
          }}
        />
        <Input
          label={copy('风格与穿搭说明（可选）', 'Style & Outfit Note (Optional)')}
          placeholder={copy('例如：极简通勤风、米白针织毛衣配高腰牛仔裤…', 'e.g. Minimalist knitwear with high-waist denim…')}
          value={styleNote}
          onChange={(e) => onChangeStyleNote(e.target.value)}
        />
        <div className="tb-gen-actions">
          <Button
            variant="primary"
            disabled={!portraitVersionId || submitting}
            isLoading={submitting}
            onClick={onSubmitSheet}
          >
            <Sparkles size={14} aria-hidden="true" />
            {copy('生成人物三视图', 'Generate 3-View Sheet')}
          </Button>
        </div>
      </StepCard>

      <StepCard
        id="tb-output-card"
        stepNumber="③"
        title={copy('三视图结果', '3-View Sheet Output')}
        subtitle={copy('生成后可存入素材库，或直接送入「人物复刻」② 角色位', 'Save to library or send directly into Motion Replication step ②')}
        status={step3Status}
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
            title={copy('还没有三视图产物', 'No 3-view sheet yet')}
            description={copy('上传正脸人像并点击生成，结果会显示在这里。', 'Select a portrait and generate to see your 3-view sheet here.')}
          />
        ) : activeJob.status === 'succeeded' ? (
          <div className="tb-output">
            <div className="tb-output__media">
              {previewLoading ? (
                <div className="tb-output__placeholder">{copy('正在加载三视图…', 'Loading sheet…')}</div>
              ) : previewUrl ? (
                <img src={previewUrl} alt={activeJob.outputFilename || '3-view sheet'} className="tb-output__image" />
              ) : (
                <div className="tb-output__placeholder">{copy('预览暂不可用', 'Preview unavailable')}</div>
              )}
            </div>
            <div className="tb-output__exits">
              <Button
                variant="primary"
                isLoading={sendingToMotionJobId === activeJob.id}
                onClick={() => onUseSheetInMotion(activeJob)}
              >
                <ArrowRight size={14} aria-hidden="true" />
                {copy('用于人物复刻（填入②角色）', 'Use in Motion (Fill ② Character)')}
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
            </div>
          </div>
        ) : activeJob.status === 'failed' ? (
          <div className="tb-output-status tb-output-status--error">
            <strong>{copy('生成失败', 'Generation Failed')}</strong>
            <p>{activeJob.error || copy('请检查算力节点后重试。', 'Check GPU worker and retry.')}</p>
          </div>
        ) : (
          <div className="tb-output-status">
            <strong>{copy(`正在生成三视图：${activeJob.stage}`, `Generating: ${activeJob.stage}`)}</strong>
            <p>{copy(`进度 ${activeJob.progress || 0}%`, `Progress ${activeOutputProgress(activeJob)}%`)}</p>
          </div>
        )}
      </StepCard>
    </div>
  );
}

function activeOutputProgress(job: ToolboxJob): number {
  return typeof job.progress === 'number' ? job.progress : 0;
}
