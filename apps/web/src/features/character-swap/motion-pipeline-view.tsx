'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  FolderPlus,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn
} from 'lucide-react';
import { fetchCharacterSwapOutputUrl } from '../../lib/api/client';
import { Badge, Button, EmptyState, Input, Select } from '../../ui/primitives';
import { cn } from '../../lib/utils';
import { inferMediaSubTag, type AssetTaxonomyOverrideMap } from '../creator-ui/media-taxonomy';
import { StepCard } from './step-card';
import { WorkspaceAssetPicker } from './workspace-asset-picker';
import {
  canSubmitMotionPipeline,
  effectiveRefVersionId,
  getRecomputeSteps,
  inferCharacterRoleFromSubTag,
  isOutputStale,
  isRefStale,
  isRefStepSkipped,
  shouldAutoGenerateRef,
  type CharacterInputRole,
  type MotionPipelineAction,
  type MotionPipelineState,
  type StepVisualStatus
} from './motion-pipeline';
import type {
  ToolboxAsset,
  ToolboxJob,
  WorkerStatus,
  WorkspaceProjectItem
} from './toolbox-api';

const OUTFIT_PRESETS: ReadonlyArray<readonly [string, string, string]> = [
  ['自动轮换', 'Auto Rotate', ''],
  [
    '夜色路灯·燕麦纯欲',
    'Night Street · Oat Knit',
    '夜晚空旷现代宽阔大道与延伸路灯纵深线（手机夜拍生图质感），燕麦裸色大U领紧身显身材长袖 + 同色高腰修身微喇裤与手提包，法式高颅顶低盘发'
  ],
  [
    '夜色大道·黑衣皮裤',
    'Night Ave · Black Leather',
    '夜晚都市林荫大道柔和路灯光斑（手机夜拍自然低对比），纯黑一字肩修身短上衣 + 高腰黑色修身皮裤配银链小包，蓬松黑茶大波浪'
  ],
  [
    '甜酷千金·短裙长靴',
    'Chic · Mini Skirt & Boots',
    '高端洞石落地玻璃商业街区自然日光，纯黑大方领修身针织 + 黑色高腰A字百褶短裙 + 及膝黑色长靴与迷你金链包，蓬松黑茶大波浪'
  ],
  [
    '暗夜车库·机车野性',
    'Garage · Biker Jacket',
    '极简混凝土地下车库冷暖顶灯电影感零杂车，黑色短款哑光机车皮夹克内搭极简黑打底 + 高腰修身深灰微喇牛仔裤银扣皮带与银链黑包'
  ],
  [
    '法式白纱·窗边纯欲',
    'Window · Sheer White',
    '极简浅白墙与透光白纱窗帘午后暗调柔光，奶白色细肩带修身纯欲吊带 + 浅灰高腰修身裤，自然微卷长发'
  ],
  [
    '落日滨江·白裙清冷',
    'Sunset · White Dress',
    '傍晚开阔滨江步道暖金侧逆光，纯白修身收腰方领极简连衣短裙配细锁骨链，晚风微拂长发'
  ],
  [
    '港风暗调·复古大波浪',
    'HK Film · Retro Waves',
    '港风暗调暖光街角35mm胶片颗粒质感，纯黑或酒红一字肩修身针织短裙配复古金耳圈，蓬松复古黑大波浪'
  ]
];

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function roleLabel(role: CharacterInputRole, zh: boolean): string {
  if (role === 'makeup_ref') return zh ? '定妆照' : 'Styling Ref';
  if (role === 'three_view') return zh ? '三视图' : '3-View Sheet';
  if (role === 'portrait') return zh ? '人像' : 'Portrait';
  return zh ? '角色图' : 'Character';
}

type MotionPipelineViewProps = {
  workspaceId: string;
  zh: boolean;
  workerStatus: WorkerStatus | null;
  state: MotionPipelineState;
  dispatch: Dispatch<MotionPipelineAction>;
  videoAssets: ToolboxAsset[];
  characterAssets: ToolboxAsset[];
  poseTemplateAssets: ToolboxAsset[];
  taxonomyOverrides: AssetTaxonomyOverrideMap;
  projects: WorkspaceProjectItem[];
  motionJobs: ToolboxJob[];
  uploadingSlot: string | null;
  extractingTemplate: boolean;
  generatingRef: boolean;
  submittingAction: 'one_click' | 'schedule' | 'immediate' | null;
  promotingJobId: string | null;
  savingLibraryJobId: string | null;
  upscalingFromJobId: string | null;
  attachingJobId: string | null;
  attachedNotice: { jobId: string; projectId: string; projectTitle: string } | null;
  onUploadLibrary: (
    slot: string,
    file: File,
    category: 'character' | 'footage',
    subTag: string,
    onDone: (versionId: string) => void
  ) => void;
  onExtractTemplate: () => void;
  onGenerateRef: () => void;
  onSaveRefToLibrary: () => void;
  onSubmitMotion: (mode: 'one_click' | 'schedule' | 'immediate') => void;
  onUpscaleJob: (job: ToolboxJob) => void;
  onSaveJobToLibrary: (job: ToolboxJob) => void;
  onPromoteJob: (job: ToolboxJob) => void;
  onAttachJobToWork: (job: ToolboxJob, projectId: string) => void;
};

export function MotionPipelineView({
  workspaceId,
  zh,
  workerStatus,
  state,
  dispatch,
  videoAssets,
  characterAssets,
  poseTemplateAssets,
  taxonomyOverrides,
  projects,
  motionJobs,
  uploadingSlot,
  extractingTemplate,
  generatingRef,
  submittingAction,
  promotingJobId,
  savingLibraryJobId,
  upscalingFromJobId,
  attachingJobId,
  attachedNotice,
  onUploadLibrary,
  onExtractTemplate,
  onGenerateRef,
  onSaveRefToLibrary,
  onSubmitMotion,
  onUpscaleJob,
  onSaveJobToLibrary,
  onPromoteJob,
  onAttachJobToWork
}: MotionPipelineViewProps) {
  const copy = (c: string, e: string) => (zh ? c : e);
  const outfitInputRef = useRef<HTMLInputElement | null>(null);
  const [refZoomOpen, setRefZoomOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachProjectId, setAttachProjectId] = useState('');
  const [refSavedToast, setRefSavedToast] = useState(false);
  const [outputVideoUrl, setOutputVideoUrl] = useState('');
  const [outputLoading, setOutputLoading] = useState(false);

  const refSkipped = isRefStepSkipped(state);
  const refStale = isRefStale(state);
  const autoRefNeeded = shouldAutoGenerateRef(state);
  const recomputeSteps = getRecomputeSteps(state);
  const canOneClick = canSubmitMotionPipeline(state, true);
  const canImmediate = canSubmitMotionPipeline(state, false) && !refStale;

  const activeOutputJob = useMemo(() => {
    if (state.selectedJobId) {
      const found = motionJobs.find((j) => j.id === state.selectedJobId);
      if (found) return found;
    }
    return motionJobs.find((j) => j.status === 'succeeded') ?? motionJobs[0] ?? null;
  }, [motionJobs, state.selectedJobId]);

  const outputSucceeded = activeOutputJob?.status === 'succeeded';
  const outputStale = isOutputStale(state, Boolean(outputSucceeded));

  // Load output video blob URL when active succeeded job changes
  useEffect(() => {
    if (!workspaceId || !activeOutputJob || activeOutputJob.status !== 'succeeded') {
      setOutputVideoUrl('');
      setOutputLoading(false);
      return;
    }
    let cancelled = false;
    let blobUrl = '';
    setOutputLoading(true);
    void fetchCharacterSwapOutputUrl(workspaceId, activeOutputJob.id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        blobUrl = url;
        setOutputVideoUrl(url);
      })
      .catch(() => {
        if (!cancelled) setOutputVideoUrl('');
      })
      .finally(() => {
        if (!cancelled) setOutputLoading(false);
      });
    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [workspaceId, activeOutputJob]);

  const step1Status: StepVisualStatus = state.videoVersionId ? 'done' : 'pending';
  const step2Status: StepVisualStatus = state.characterVersionId ? 'done' : 'pending';
  const step3Status: StepVisualStatus = refSkipped
    ? 'skipped'
    : generatingRef
      ? 'running'
      : refStale
        ? 'stale'
        : state.generatedRefVersionId
          ? 'done'
          : 'pending';
  const step4Status: StepVisualStatus = submittingAction
    ? 'running'
    : canOneClick
      ? 'ready'
      : 'pending';
  const step5Status: StepVisualStatus = !activeOutputJob
    ? 'pending'
    : activeOutputJob.status === 'failed'
      ? 'error'
      : activeOutputJob.status === 'succeeded'
        ? outputStale
          ? 'stale'
          : 'done'
        : 'running';

  const recomputeSummary = recomputeSteps
    .map((s) => (s === 'ref' ? copy('③ 定妆图', '③ Styling Ref') : copy('④ 视频生成', '④ Video Gen')))
    .join(' → ');

  const defaultSummaryParts = [
    state.preset,
    state.delivery1080p ? copy('1080p 交付', '1080p Delivery') : copy('原分辨率', 'Native Res'),
    state.enableFaceLock ? copy('全帧锁脸', 'Face Lock') : copy('无锁脸', 'No Face Lock'),
    state.preserveVideoBackground ? copy('保留原视频背景', 'Keep Video BG') : copy('使用定妆图背景', 'Ref Scene BG')
  ];

  const getCharacterAssetBadge = (asset: { versionId: string } & ToolboxAsset): string | null => {
    const tag = inferMediaSubTag(asset as never, taxonomyOverrides);
    const role = inferCharacterRoleFromSubTag(tag);
    if (role === 'unknown') return null;
    return roleLabel(role, zh);
  };

  const handleSelectCharacter = (versionId: string) => {
    if (!versionId) {
      dispatch({ type: 'SET_CHARACTER', versionId: '', role: 'unknown' });
      return;
    }
    const found = characterAssets.find((a) => a.versionId === versionId);
    const subTag = found ? inferMediaSubTag(found as never, taxonomyOverrides) : undefined;
    dispatch({
      type: 'SET_CHARACTER',
      versionId,
      role: inferCharacterRoleFromSubTag(subTag)
    });
  };

  return (
    <div className="tb-pipeline">
      {/* ① 动作视频 */}
      <StepCard
        stepNumber="①"
        title={copy('动作视频', 'Motion Video')}
        subtitle={copy('选择或上传动作参考视频，可选抽帧作为构图母版', 'Pick or upload a motion reference video; optionally extract a pose frame')}
        status={step1Status}
        statusLabel={state.videoVersionId ? copy('已选定', 'Selected') : copy('待选择', 'Required')}
        headerActions={
          state.videoVersionId && !state.preserveVideoBackground ? (
            <Button
              size="sm"
              variant="secondary"
              isLoading={extractingTemplate}
              onClick={onExtractTemplate}
            >
              <Sparkles size={13} aria-hidden="true" />
              {copy('抽帧作构图母版', 'Extract Pose Frame')}
            </Button>
          ) : null
        }
      >
        <WorkspaceAssetPicker
          workspaceId={workspaceId}
          kind="video"
          label={copy('动作参考视频', 'Motion Reference Video')}
          emptyLabel={copy('清除', 'Clear')}
          assets={videoAssets}
          value={state.videoVersionId}
          onChange={(versionId) => dispatch({ type: 'SET_VIDEO', versionId })}
          uploadSlot={{
            accept: 'video/mp4,video/quicktime,video/webm',
            label: copy('上传视频', 'Upload Video'),
            uploading: uploadingSlot === 'motionVideo',
            onSelect: (file) =>
              onUploadLibrary('motionVideo', file, 'footage', 'ref_video', (versionId) =>
                dispatch({ type: 'SET_VIDEO', versionId })
              )
          }}
        />
        <div className="tb-inline-fields">
          <Input
            label={copy('生成时长上限（秒，留空按原片最长 10s）', 'Duration limit (s, blank = up to 10s)')}
            type="number"
            min={0}
            max={10}
            step={0.5}
            placeholder="10"
            value={state.durationLimitInput}
            onChange={(e) => dispatch({ type: 'SET_DURATION_LIMIT', value: e.target.value })}
          />
          {!state.preserveVideoBackground && poseTemplateAssets.length > 0 ? (
            <div className="tb-inline-note">
              <span className="tb-inline-note__label">{copy('构图母版（可选）', 'Pose Template (Optional)')}</span>
              <div className="tb-chip-row">
                <button
                  type="button"
                  className={cn('tb-chip', !state.templateVersionId && 'is-active')}
                  onClick={() => dispatch({ type: 'SET_TEMPLATE', versionId: '' })}
                >
                  {copy('自动取帧', 'Auto Frame')}
                </button>
                {poseTemplateAssets.slice(0, 6).map((tpl) => (
                  <button
                    key={tpl.versionId}
                    type="button"
                    className={cn('tb-chip', state.templateVersionId === tpl.versionId && 'is-active')}
                    onClick={() => dispatch({ type: 'SET_TEMPLATE', versionId: tpl.versionId })}
                  >
                    {tpl.version.filename}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </StepCard>

      {/* ② 角色 */}
      <StepCard
        stepNumber="②"
        title={copy('角色', 'Character')}
        subtitle={copy('支持人像、三视图或已有定妆照，系统自动推断是否需要定妆步骤', 'Accepts portrait, 3-view sheet, or styling ref — route is inferred automatically')}
        status={step2Status}
        statusLabel={
          state.characterVersionId
            ? `${roleLabel(state.characterRole, zh)} · ${refSkipped ? copy('跳过③', 'Skip ③') : copy('经③定妆', 'Via ③')}`
            : copy('待选择', 'Required')
        }
      >
        <WorkspaceAssetPicker
          workspaceId={workspaceId}
          kind="image"
          label={copy('选择角色素材（人像 / 三视图 / 定妆照）', 'Character Asset (Portrait / 3-View / Styling Ref)')}
          emptyLabel={copy('清除', 'Clear')}
          assets={characterAssets}
          value={state.characterVersionId}
          onChange={handleSelectCharacter}
          getBadge={(asset) => getCharacterAssetBadge(asset as ToolboxAsset)}
          uploadSlot={{
            accept: 'image/png,image/jpeg,image/webp',
            label: copy('上传角色图', 'Upload Character'),
            uploading: uploadingSlot === 'motionChar',
            onSelect: (file) =>
              onUploadLibrary('motionChar', file, 'character', 'portrait', (versionId) =>
                dispatch({ type: 'SET_CHARACTER', versionId, role: 'portrait' })
              )
          }}
        />
      </StepCard>

      {/* ③ 定妆图 */}
      <StepCard
        stepNumber="③"
        title={copy('定妆图', 'Styling Reference')}
        subtitle={
          refSkipped
            ? copy('已直接选用定妆照，此步骤自动跳过', 'Skipped automatically because ② is already a styling reference')
            : copy('9:16 定妆参考预览，可重生成、微调或开启「保留原视频背景」', '9:16 styling preview — regenerate, fine-tune, or keep original video background')
        }
        status={step3Status}
        statusLabel={
          refSkipped
            ? copy('使用已有定妆照', 'Using Existing Ref')
            : refStale
              ? copy('需更新', 'Needs Update')
              : state.generatedRefVersionId
                ? copy('已就绪', 'Ready')
                : copy('待生成', 'Not Generated')
        }
      >
        {refSkipped ? (
          <p className="tb-skipped-note">
            {copy(
              '当前角色素材已识别为定妆照，将直接送入 ④ 生成；如需换装或更换背景，请在 ② 选择人像或三视图。',
              'The selected character asset is recognized as a styling ref and goes straight to ④. Pick a portrait or 3-view sheet in ② to restyle.'
            )}
          </p>
        ) : (
          <div className="tb-ref-body">
            <div className="tb-toggle-row">
              <label className="tb-checkbox">
                <input
                  type="checkbox"
                  checked={state.preserveVideoBackground}
                  onChange={(e) => dispatch({ type: 'SET_PRESERVE_BG', value: e.target.checked })}
                />
                <span>{copy('保留原视频背景（仅替换视频中人物，保持原镜头场景）', 'Preserve original video background')}</span>
              </label>
              {!state.preserveVideoBackground ? (
                <label className="tb-checkbox">
                  <input
                    type="checkbox"
                    checked={state.enhanceBackground}
                    onChange={(e) => dispatch({ type: 'SET_ENHANCE_BG', value: e.target.checked })}
                  />
                  <span>{copy('背景极简增强', 'Clean minimal background')}</span>
                </label>
              ) : null}
            </div>

            {!state.preserveVideoBackground ? (
              <div className="tb-presets">
                <span className="tb-presets__label">{copy('穿搭与场景预设', 'Outfit & Scene Presets')}</span>
                <div className="tb-chip-row">
                  {OUTFIT_PRESETS.map(([cnLabel, enLabel, spec]) => {
                    const active = state.outfitSpec.trim() === spec;
                    return (
                      <button
                        key={cnLabel}
                        type="button"
                        className={cn('tb-chip', active && 'is-active')}
                        onClick={() => dispatch({ type: 'SET_OUTFIT_SPEC', value: spec })}
                      >
                        {zh ? cnLabel : enLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="tb-ref-input-row">
              <label className="ms-field tb-flex-1">
                <span className="ms-field__label">
                  {state.preserveVideoBackground
                    ? copy('穿搭微调要求（可选，背景将锁定原视频）', 'Outfit note (optional, video background preserved)')
                    : copy('定妆与场景描述（留空自动轮换）', 'Styling & scene description (blank = auto)')}
                </span>
                <input
                  ref={outfitInputRef}
                  className="ms-input"
                  placeholder={copy('点上方预设一键填入，或一句话描述穿搭与光线…', 'Pick a preset above or describe styling & lighting…')}
                  value={state.outfitSpec}
                  onChange={(e) => dispatch({ type: 'SET_OUTFIT_SPEC', value: e.target.value })}
                />
              </label>
            </div>

            <div className="tb-ref-actions">
              <Button
                variant="secondary"
                isLoading={generatingRef}
                disabled={
                  !state.characterVersionId ||
                  (state.preserveVideoBackground && !state.videoVersionId) ||
                  Boolean(submittingAction)
                }
                onClick={onGenerateRef}
              >
                <RefreshCw size={14} aria-hidden="true" />
                {state.generatedRefVersionId
                  ? copy('重新生成定妆图', 'Regenerate Ref')
                  : copy('生成 9:16 定妆预览', 'Generate 9:16 Ref')}
              </Button>
              {state.generatedRefVersionId ? (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => outfitInputRef.current?.focus()}
                  >
                    <SlidersHorizontal size={13} aria-hidden="true" />
                    {copy('微调', 'Tweak')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      onSaveRefToLibrary();
                      setRefSavedToast(true);
                      setTimeout(() => setRefSavedToast(false), 2500);
                    }}
                  >
                    {refSavedToast ? <Check size={13} aria-hidden="true" /> : <BookmarkPlus size={13} aria-hidden="true" />}
                    {refSavedToast ? copy('已存入素材库', 'Saved to Library') : copy('存入素材库', 'Save to Library')}
                  </Button>
                </>
              ) : null}
            </div>

            {state.generatedRefPreviewUrl ? (
              <div className="tb-ref-preview">
                <button
                  type="button"
                  className="tb-ref-preview__thumb"
                  onClick={() => setRefZoomOpen(true)}
                  title={copy('放大查看定妆图', 'Zoom styling ref')}
                >
                  <img src={state.generatedRefPreviewUrl} alt={copy('9:16 定妆预览', '9:16 styling preview')} />
                  <span className="tb-ref-preview__zoom" aria-hidden="true">
                    <ZoomIn size={13} />
                  </span>
                </button>
                <div className="tb-ref-preview__meta">
                  <strong>{copy('9:16 定妆图已生成', '9:16 Styling Ref Ready')}</strong>
                  <p>
                    {refStale
                      ? copy('上游素材或设置已变更，建议重新生成，或直接点下方「一键生成」自动重算。', 'Upstream changed. Regenerate here or use One-Click Generate below.')
                      : copy('满意后可直接进入 ④ 生成视频，或点击微调修改穿搭描述。', 'Ready for step ④, or tweak the styling description and regenerate.')}
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </StepCard>

      {/* ④ 生成 */}
      <StepCard
        stepNumber="④"
        title={copy('生成', 'Generate')}
        subtitle={copy('默认参数已调优，需要时展开高级项微调', 'Optimized defaults active; expand advanced options if needed')}
        status={step4Status}
        statusLabel={
          submittingAction
            ? copy('提交中…', 'Submitting…')
            : canOneClick
              ? copy('可运行', 'Ready')
              : copy('等待上游', 'Waiting')
        }
      >
        <div className="tb-gen-summary">
          <div className="tb-gen-summary__tags">
            {defaultSummaryParts.map((part) => (
              <Badge key={part} tone="neutral">
                {part}
              </Badge>
            ))}
          </div>
          {canOneClick ? (
            <p className="tb-gen-recompute">
              {copy('点击「一键生成」将执行：', 'One-click will run: ')}
              <strong>{recomputeSummary}</strong>
            </p>
          ) : null}
        </div>

        <details className="tb-advanced">
          <summary className="tb-advanced__summary">
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{copy('高级参数（清晰度、锁脸、TARA 强度、提示词）', 'Advanced (Preset, Face Lock, TARA, Prompt)')}</span>
          </summary>
          <div className="tb-advanced__body">
            <div className="tb-advanced__grid">
              <Select
                label={copy('推理清晰度', 'Inference Preset')}
                value={state.preset}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_ADVANCED',
                    patch: { preset: e.target.value as '736p' | '576p' | '480p' }
                  })
                }
              >
                <option value="736p">736p ({copy('推荐', 'Recommended')})</option>
                <option value="576p">576p ({copy('均衡', 'Balanced')})</option>
                <option value="480p">480p ({copy('快速预览', 'Fast Draft')})</option>
              </Select>

              <label className="ms-field">
                <span className="ms-field__label">
                  {copy(`TARA 动作强度 (${state.taraStrength.toFixed(1)})`, `TARA Strength (${state.taraStrength.toFixed(1)})`)}
                </span>
                <input
                  type="range"
                  className="tb-range"
                  min={0.5}
                  max={4.0}
                  step={0.1}
                  value={state.taraStrength}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_ADVANCED',
                      patch: { taraStrength: Number(e.target.value) }
                    })
                  }
                />
              </label>
            </div>

            <div className="tb-toggle-row">
              <label className="tb-checkbox">
                <input
                  type="checkbox"
                  checked={state.delivery1080p}
                  onChange={(e) =>
                    dispatch({ type: 'SET_ADVANCED', patch: { delivery1080p: e.target.checked } })
                  }
                />
                <span>{copy('输出 1080p 交付规格', 'Deliver 1080p')}</span>
              </label>
              <label className="tb-checkbox">
                <input
                  type="checkbox"
                  checked={state.enableFaceLock}
                  onChange={(e) =>
                    dispatch({ type: 'SET_ADVANCED', patch: { enableFaceLock: e.target.checked } })
                  }
                />
                <span>{copy('开启全帧锁脸', 'Enable Face Lock')}</span>
              </label>
            </div>

            {state.enableFaceLock && characterAssets.length > 0 ? (
              <Select
                label={copy('锁脸特写图（可选，默认复用②角色图）', 'Face Close-up Ref (Optional)')}
                value={state.faceCloseupVersionId}
                onChange={(e) =>
                  dispatch({ type: 'SET_ADVANCED', patch: { faceCloseupVersionId: e.target.value } })
                }
              >
                <option value="">{copy('自动复用 ② 角色图', 'Auto reuse ② character')}</option>
                {characterAssets.map((a) => (
                  <option key={a.versionId} value={a.versionId}>
                    {a.version.filename}
                  </option>
                ))}
              </Select>
            ) : null}

            <label className="ms-field">
              <span className="ms-field__label">{copy('自定义提示词（可选，留空自动生成）', 'Custom Prompt (Optional)')}</span>
              <textarea
                className="ms-input tb-textarea"
                rows={2}
                placeholder={copy('留空由系统根据定妆图与动作视频自动构建提示词…', 'Leave blank for auto-generated H3-TARA prompt…')}
                value={state.customPrompt}
                onChange={(e) =>
                  dispatch({ type: 'SET_ADVANCED', patch: { customPrompt: e.target.value } })
                }
              />
            </label>
          </div>
        </details>

        <div className="tb-gen-actions">
          <Button
            variant="primary"
            disabled={!canOneClick || Boolean(submittingAction)}
            isLoading={submittingAction === 'one_click'}
            onClick={() => onSubmitMotion('one_click')}
          >
            <Sparkles size={14} aria-hidden="true" />
            {autoRefNeeded
              ? copy('一键生成（含定妆）', 'One-Click Generate (w/ Ref)')
              : copy('一键生成', 'One-Click Generate')}
          </Button>
          <Button
            variant="secondary"
            disabled={!canOneClick || Boolean(submittingAction)}
            isLoading={submittingAction === 'schedule'}
            onClick={() => onSubmitMotion('schedule')}
          >
            {copy('加入排产', 'Add to Schedule')}
          </Button>
          {canImmediate && effectiveRefVersionId(state) ? (
            <Button
              variant="secondary"
              disabled={Boolean(submittingAction) || !workerStatus?.configured}
              isLoading={submittingAction === 'immediate'}
              onClick={() => onSubmitMotion('immediate')}
            >
              <Play size={14} aria-hidden="true" />
              {copy('立即开始', 'Start Now')}
            </Button>
          ) : null}
        </div>
      </StepCard>

      {/* ⑤ 成片 */}
      <StepCard
        id="tb-output-card"
        stepNumber="⑤"
        title={copy('成片', 'Output')}
        subtitle={copy('预览复刻成片，直接超分、入库、发布或附加到现有作品', 'Preview result — upscale to 2K, save to library, publish directly, or attach to a work')}
        status={step5Status}
        statusLabel={
          !activeOutputJob
            ? copy('等待生成', 'Waiting')
            : activeOutputJob.status === 'succeeded'
              ? outputStale
                ? copy('需更新', 'Stale')
                : copy('已完成', 'Done')
              : activeOutputJob.status === 'failed'
                ? copy('失败', 'Failed')
                : `${activeOutputJob.progress || 0}%`
        }
      >
        {!activeOutputJob ? (
          <EmptyState
            title={copy('还没有复刻成片', 'No output yet')}
            description={copy('完成上方步骤点击「一键生成」，成片会直接出现在这里。', 'Run One-Click Generate above and your output video will appear here.')}
          />
        ) : activeOutputJob.status === 'succeeded' ? (
          <div className="tb-output">
            <div className="tb-output__media">
              {outputLoading ? (
                <div className="tb-output__placeholder">{copy('正在加载成片预览…', 'Loading preview…')}</div>
              ) : outputVideoUrl ? (
                <video src={outputVideoUrl} controls playsInline className="tb-output__video" />
              ) : (
                <div className="tb-output__placeholder">{copy('成片预览暂不可用', 'Preview unavailable')}</div>
              )}
            </div>

            <div className="tb-output__meta">
              {activeOutputJob.outputMeta?.width && activeOutputJob.outputMeta?.height ? (
                <span>
                  {activeOutputJob.outputMeta.width}×{activeOutputJob.outputMeta.height}
                </span>
              ) : null}
              {activeOutputJob.outputMeta?.durationSeconds ? (
                <span>{activeOutputJob.outputMeta.durationSeconds.toFixed(1)}s</span>
              ) : null}
              {activeOutputJob.outputMeta?.sizeBytes ? (
                <span>{formatBytes(activeOutputJob.outputMeta.sizeBytes)}</span>
              ) : null}
              {activeOutputJob.elapsedSeconds ? (
                <span>
                  {copy('耗时', 'Elapsed')} {Math.round(activeOutputJob.elapsedSeconds)}s
                </span>
              ) : null}
            </div>

            <div className="tb-output__exits">
              <Button
                variant="primary"
                isLoading={promotingJobId === activeOutputJob.id}
                onClick={() => onPromoteJob(activeOutputJob)}
              >
                <Send size={14} aria-hidden="true" />
                {copy('直接发布', 'Publish Directly')}
              </Button>
              <Button
                variant="secondary"
                isLoading={upscalingFromJobId === activeOutputJob.id}
                onClick={() => onUpscaleJob(activeOutputJob)}
              >
                <ArrowUpRight size={14} aria-hidden="true" />
                {copy('超分 2K', 'Upscale 2K')}
              </Button>
              <Button
                variant="secondary"
                isLoading={savingLibraryJobId === activeOutputJob.id}
                disabled={Boolean(activeOutputJob.libraryVersionId)}
                onClick={() => onSaveJobToLibrary(activeOutputJob)}
              >
                {activeOutputJob.libraryVersionId ? <Check size={14} aria-hidden="true" /> : <BookmarkPlus size={14} aria-hidden="true" />}
                {activeOutputJob.libraryVersionId ? copy('已入库', 'Saved') : copy('存入素材库', 'Save to Library')}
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
                  isLoading={attachingJobId === activeOutputJob.id}
                  onClick={() => {
                    if (attachProjectId) {
                      onAttachJobToWork(activeOutputJob, attachProjectId);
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

            {attachedNotice && attachedNotice.jobId === activeOutputJob.id ? (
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
        ) : activeOutputJob.status === 'failed' ? (
          <div className="tb-output-status tb-output-status--error">
            <strong>{copy('生成失败', 'Generation Failed')}</strong>
            <p>{activeOutputJob.error || copy('请检查算力节点状态后重试。', 'Check GPU worker status and retry.')}</p>
          </div>
        ) : (
          <div className="tb-output-status">
            <strong>
              {activeOutputJob.status === 'scheduled'
                ? copy('已加入排产队列，等待算力节点就绪', 'Scheduled — waiting for GPU worker')
                : copy(`正在处理：${activeOutputJob.stage}`, `Processing: ${activeOutputJob.stage}`)}
            </strong>
            <p>{copy(`当前进度 ${activeOutputJob.progress || 0}%，完成后自动显示成片。`, `Progress ${activeOutputJob.progress || 0}%. Output will appear here automatically.`)}</p>
          </div>
        )}
      </StepCard>

      {refZoomOpen && state.generatedRefPreviewUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy('定妆图高清预览', 'Styling ref preview')}
          className="tb-lightbox"
          onClick={() => setRefZoomOpen(false)}
        >
          <div className="tb-lightbox__inner" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              aria-label={copy('关闭预览', 'Close preview')}
              className="tb-lightbox__close"
              onClick={() => setRefZoomOpen(false)}
            >
              <X size={16} />
            </button>
            <img src={state.generatedRefPreviewUrl} alt={copy('9:16 定妆预览', '9:16 styling preview')} className="tb-lightbox__media" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
