'use client';
import Link from 'next/link';
import {ProjectVoiceAuditions} from './project-voice-auditions';
import {useVoiceTranscription, VoiceToggleButton, VoiceWaveformBar} from './voice-input-button';
import {videoTemplateSummary} from '../creator-ui/template-preview';

import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  AttachmentPrimitive,
  ComposerPrimitive,
  MessageNotSentError,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
  useExternalStoreRuntime,
  type AppendMessage,
  type AttachmentAdapter,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { ArrowDown, ArrowUp, Check, ChevronRight, CircleAlert, Copy, FileCheck2, LoaderCircle, Paperclip, PencilLine, Play, RefreshCcw, Sparkles, Square, Video, X } from 'lucide-react';
import { briefSummarySnippet, describeRevisionRoute, formatBriefContentType, formatBriefLanguage, formatBriefPlatforms } from './brief-format';
import { imageCreationPresetIds, remotionShotRevisionSchema, remotionTemplates, resolveSoundMood, soundMoodIds, soundMoodLabels, type CreationTemplateRecord, type RemotionEditorialReview, type RemotionShotRevision, type RemotionTemplate, type RemotionTemplateChoice, type SoundDesignOption } from '@maxsocial/shared';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type UIEvent,
} from 'react';

import {
  apiRequest,
  createAgentFileAttachment,
  createAgentTextAttachment,
  createAgentVideoAttachment,
  getApiBaseUrl,
  getLocalRuntimeReadiness,
  getStoredAuthToken,
} from '../../lib/api/client';
import { agentVideoAttachmentContentType, builtinFilmThemes, creationPresets, explainFailure, runtimeSkillCatalog, type CreativeSkillChoice, type RemotionStyleChoice, type DraftReview, type GraphicPost, type CreationPreset } from '@maxsocial/shared';
import { getMaxSocialDesktop } from '../../lib/desktop/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Drawer, Select } from '../../ui/primitives';
import { MarkdownMessage } from '../../ui/patterns/markdown-message';
import { AssistantReply } from '../../ui/patterns/assistant-reply';
import { ComposerDecisionActions, ComposerDecisionProvider } from '../../ui/patterns/composer-decision';
import { currentConversationDecision, type ConversationDecision } from './conversation-decision';
import {
  createPendingFileAttachment,
  createPendingTextAttachment,
  extractClipboardFiles,
  formatAttachmentByteSize,
  inputAttachmentIssue,
  pastedTextAttachmentMaxBytes,
  pastedTextAttachmentMaxCount,
  prepareAttachmentFiles,
  shouldConvertPasteToAttachment,
  type PendingAttachment as MaxSocialPendingAttachment,
} from '../agents/pasted-text-attachment';
import type { TaskProgressEvent } from '../agents/agent-task-progress';
import { TaskProgressTimeline } from '../agents/task-progress-timeline';
import { creatorBase, creatorCommand, creatorContext, type Revision } from './creator-api';
import { fullScriptDraftPrefix, ProductionDraftReview, revisionPrefix, scriptDraftPrefix, shotRedesignPrefix, type ChecklistSnapshot, type MaterialSearchSnapshot } from './production-draft-review';
import { materialSearchPrefix, ProductionMaterialSearch } from './production-material-search';
import { MaterialPlanOverview, MaterialPreparation, parseMaterialPlan, type MaterialChoice } from './material-preparation';
import { desktopRuntimeConnectionAction, runtimeUnavailableReason } from './runtime-connection';
import { ConversationVoicePreview, type VoicePreview } from './conversation-voice-preview';
import { ConversationVideo, type ConversationVideoRef } from './conversation-video';
import { ProjectRetrospectiveCard } from './project-retrospective-card';
import { ConversationRelease, type ConversationReleaseRef } from './conversation-release';
import { conversationExecutionAction, isContinuationRequest, isConversationPlanConfirmed, type ConversationExecutionAction } from './conversation-execution';
import { buildConversationTimeline, type ConversationTimelineCard } from './conversation-timeline';
import { VideoDraftDirection, type DirectedVideoDraft } from './video-draft-direction';
import { RuntimeSkillPreview, type RuntimeSkillSample } from './runtime-skill-preview';

type Clarification = { id: string; statement: string; why?: string };
type Plan = {
  title: string;
  summary: string;
  steps: Array<{ title: string; details: string; checkpoint?: string }>;
  deliverables: string[];
  assumptions: string[];
  library?: { templateId: string; imageVersionIds: string[]; missingMaterials: string[]; graphic?: GraphicPost };
};
type Guidance = {
  taskId: string;
  phase: 'clarifying' | 'plan_ready' | 'discussion';
  clarifications: Clarification[];
  plan?: Plan;
};
type ConversationAttachment = { filename: string; contentType: string; byteSize: number };
type ConversationMessage = {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  taskId: string | null;
  automated: boolean;
  interaction?: boolean;
  timelineCard?: ConversationTimelineCard;
  briefConfirmation?: {
    revisionId: string;
    ordinal: number;
    revision?: Revision;
    isLatest?: boolean;
    latestOrdinal?: number;
  };
  savedOnly?: boolean;
  voicePreview?: VoicePreview;
  videoReview?: { versionId: string; filename: string };
  editable?: boolean;
  eventKind?: 'checklist_confirmed' | 'material_search_result' | 'material_choice' | 'shots_batch_approved';
  attachments?: ConversationAttachment[];
  runtimeSkillSample?: RuntimeSkillSample;
};
type ConversationTask = { id: string; status: string; messageId: string; failureCode: string | null; startedAt?: string | null; completedAt?: string | null; progress?: TaskProgressEvent[]; remotionProduction?: boolean; runtimeSkill?: boolean; failureReason?: string | null };
type MixedSourceTemplate = { id: string; name: string; version: string; fit: string; palette: { background: string; text: string; accent: string; stage: string; stageText: string } };
type MixedSourceApproval = {
  revisionId: string;
  reason: string;
  script: string[];
  template: MixedSourceTemplate;
  templates: MixedSourceTemplate[];
  skillRevision: string;
  canConfirm: boolean;
};
type VideoResearch = {
  reusableVisualAssets?: Array<{versionId:string;name:string;reason:string}>;
  materialInventory?: Array<{versionId:string;name:string;kind:'interface'|'reference'|'result'|'unknown';description:string;limitation:string;suggestedUse:string}>;
  creativeSkill?: CreativeSkillChoice & {previewUrl?:string};
  motionSkill?: { available: boolean; themes: Array<{ id: string; name: string; description: string }> };
  taskId: string;
  template?: { id: string; name: string; nameEn?: string; version?: string; sample?: string; executable?: boolean };
  revisionId?: string;
  productionStatus?: string;
  editorialReview?: RemotionEditorialReview;
  restyle?: { taskId: string; revisionId: string };
  reviewRecovery?: { taskId: string; revisionId: string };
  canApprove?: boolean;
  approvalBlocker?: string;
  videoDraft?: DirectedVideoDraft & { title: string; template?: { id: string; version: string; reason: string } };
  draftReview?: DraftReview;
  feedbackFocus?: string[];
  sources: Array<{ url: string }>;
  missing: string[];
};

function editorialTime(seconds: number) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

type ProjectAudioOption = { versionId: string; filename: string };

function RemotionDraftDecision({ draft, zh, disabled, onEdit, onDesign, onConfirm, workspaceId, projectId, projectAudioFiles = [] }: {
  draft: VideoResearch; zh: boolean; disabled: boolean; onEdit: () => void; onDesign: () => void;
  workspaceId:string;projectId:string;projectAudioFiles?:ProjectAudioOption[];
  onConfirm: (template: RemotionTemplateChoice, style?: RemotionStyleChoice, soundDesign?: SoundDesignOption) => Promise<void>;
}) {
  const silent = draft.videoDraft?.voiceMode === 'none';
  // Standard template library or the built-in production Skill; the draft's own pick is the default.
  const extraThemes = (draft.motionSkill?.themes ?? []).filter(item => !builtinFilmThemes.some(builtin => builtin.id === item.id));
  const skillThemes = [...builtinFilmThemes, ...extraThemes];
  const [route, setRoute] = useState<'template'|'skill'>(draft.creativeSkill ? 'skill' : 'template');
  const [themeId, setThemeId] = useState(draft.creativeSkill?.themeId ?? skillThemes[0]?.id ?? 'paper-studio');
  const [mode, setMode] = useState<'constrained'|'open'>(draft.creativeSkill?.mode ?? 'open');
  const recommendedId = draft.template?.id ?? '';
  const [selected, setSelected] = useState(recommendedId);
  const [browsing, setBrowsing] = useState(!recommendedId);
  const [narrationOpen, setNarrationOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(!recommendedId && !draft.creativeSkill);
  const [soundOpen, setSoundOpen] = useState(false);
  const [voiceReady,setVoiceReady]=useState(true);
  const [confirming,setConfirming]=useState(false),[confirmError,setConfirmError]=useState('');
  const [bgmSelection, setBgmSelection] = useState<string>('auto');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [voiceMasterEnabled, setVoiceMasterEnabled] = useState(true);
  const [previewingBgm, setPreviewingBgm] = useState(false);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const ensureVoice=useRef<(()=>Promise<void>)|null>(null);
  const template = Object.values(remotionTemplates).find(item => item.id === selected);
  const recommendationReason = draft.videoDraft?.template?.id === recommendedId ? draft.videoDraft.template.reason : '';
  const styleChoice = route === 'skill' ? { route: 'skill' as const, themeId, mode } : { route: 'template' as const };
  const showStyleRoute = Boolean(draft.motionSkill?.available || draft.creativeSkill);
  const activeTheme = skillThemes.find(item => item.id === themeId);
  const activeThemeFull = builtinFilmThemes.find(item => item.id === themeId);
  const activeThemeName = activeTheme?.name ?? draft.creativeSkill?.style.name ?? themeId;
  const narrationBeats = (draft.videoDraft?.beats?.length
    ? draft.videoDraft.beats.map(beat => ({ role: beat.role, text: beat.narration.trim() }))
    : (draft.videoDraft?.narration ?? []).map(line => ({ role: '', text: line.trim() }))
  ).filter(item => item.text.length > 0);
  const narrationCharCount = draft.draftReview?.spokenChars ?? narrationBeats.reduce((sum, item) => sum + item.text.replace(/\s+/g, '').length, 0);
  const narrationSeconds = draft.draftReview?.estimatedSeconds ?? draft.videoDraft?.direction?.targetSeconds;
  const autoMood = resolveSoundMood({
    themeId: route === 'skill' ? themeId : template?.id,
    styleName: route === 'skill' ? activeThemeName : template?.name
  });
  const activePreviewMood = bgmSelection === 'auto'
    ? autoMood
    : (soundMoodIds as readonly string[]).includes(bgmSelection)
      ? (bgmSelection as typeof soundMoodIds[number])
      : null;
  const soundSummary = bgmSelection === 'off'
    ? (zh ? '无背景音乐' : 'No BGM')
    : bgmSelection === 'auto'
      ? (zh ? `自动匹配 · ${soundMoodLabels[autoMood].zh}` : `Auto · ${soundMoodLabels[autoMood].en}`)
      : bgmSelection.startsWith('file:')
        ? (projectAudioFiles.find(f => `file:${f.versionId}` === bgmSelection)?.filename ?? (zh ? '项目音频' : 'Project audio'))
        : (zh ? soundMoodLabels[bgmSelection as typeof soundMoodIds[number]]?.zh : soundMoodLabels[bgmSelection as typeof soundMoodIds[number]]?.en) ?? bgmSelection;
  const soundExtras = [
    sfxEnabled ? (zh ? '镜头音效' : 'SFX') : '',
    !silent && voiceMasterEnabled ? (zh ? '人声增强' : 'Voice master') : ''
  ].filter(Boolean).join(' · ');

  useEffect(() => () => {
    bgmAudioRef.current?.pause();
    bgmAudioRef.current = null;
  }, []);

  function stopBgmPreview() {
    const current = bgmAudioRef.current;
    bgmAudioRef.current = null;
    if (current) {
      current.onended = null;
      current.onerror = null;
      current.pause();
      try { current.currentTime = 0; } catch { /* ignore */ }
    }
    setPreviewingBgm(false);
  }

  function toggleBgmPreview() {
    if (!activePreviewMood) return;
    if (previewingBgm || bgmAudioRef.current) { stopBgmPreview(); return; }
    stopBgmPreview();
    const audio = new Audio(`/sound-previews/bed-${activePreviewMood}.m4a`);
    audio.volume = 0.65;
    audio.onended = () => { if (bgmAudioRef.current === audio) { bgmAudioRef.current = null; setPreviewingBgm(false); } };
    audio.onerror = () => { if (bgmAudioRef.current === audio) { bgmAudioRef.current = null; setPreviewingBgm(false); } };
    bgmAudioRef.current = audio;
    setPreviewingBgm(true);
    void audio.play().catch(() => {
      if (bgmAudioRef.current === audio) { bgmAudioRef.current = null; setPreviewingBgm(false); }
    });
  }

  const soundDesignChoice: SoundDesignOption = {
    bgm: bgmSelection !== 'off',
    sfx: sfxEnabled,
    ...(!silent ? { voiceMaster: voiceMasterEnabled } : {}),
    ...(bgmSelection.startsWith('file:')
      ? { customBgmVersionId: bgmSelection.slice('file:'.length) }
      : bgmSelection !== 'off'
        ? { mood: bgmSelection === 'auto' ? 'auto' : (bgmSelection as typeof soundMoodIds[number]) }
        : {})
  };

  async function confirm(){
    if(!template)return;
    stopBgmPreview();
    setConfirming(true);setConfirmError('');
    try{await ensureVoice.current?.();
      await onConfirm({id:template.id,version:template.version}, showStyleRoute ? styleChoice : undefined, soundDesignChoice);}
    catch(cause){setConfirmError((cause as Error).message);}
    finally{setConfirming(false);}
  }
  return <ComposerDecisionActions decisionKey={`draft:${draft.taskId}:${draft.revisionId}`}>
    <div className="cw-decision-panel">
      {narrationBeats.length > 0 && (
        <div className={`cw-decision-row${narrationOpen ? ' cw-decision-row--expanded' : ''}`}>
          <span className="cw-decision-row__label">{silent ? (zh ? '字卡' : 'Text') : (zh ? '口播' : 'Script')}</span>
          <div className="cw-decision-row__value">
            <span className="cw-decision-summary">
              <strong>
                {zh
                  ? `${narrationBeats.length} 拍 · ${narrationCharCount} 字${narrationSeconds ? ` · 约 ${Math.round(narrationSeconds)} 秒` : ''}`
                  : `${narrationBeats.length} beats · ${narrationCharCount} chars${narrationSeconds ? ` · ~${Math.round(narrationSeconds)}s` : ''}`}
              </strong>
              {!narrationOpen && narrationBeats[0] && (
                <small className="cw-decision-summary__preview">「{narrationBeats[0].text}」</small>
              )}
            </span>
          </div>
          <Button variant="ghost" size="sm" aria-expanded={narrationOpen} onClick={() => setNarrationOpen(open => !open)}>
            {narrationOpen ? (zh ? '收起' : 'Collapse') : (zh ? '展开口播' : 'View script')}
          </Button>
          {narrationOpen && (
            <ol className="cw-decision-narration-list">
              {narrationBeats.map((beat, index) => (
                <li key={index}>
                  <span className="cw-decision-narration-list__index">{String(index + 1).padStart(2, '0')}</span>
                  <span>{beat.text}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {silent
        ? <div className="cw-decision-row"><span className="cw-decision-row__label">{zh?'配音':'Voice'}</span>
            <div className="cw-decision-row__value"><span>{zh?'无口播 · 画面文字按阅读速度排时间，背景音乐为主':'No voiceover · on-screen text paced for reading, music-led sound'}</span></div></div>
        : <ProjectVoiceAuditions workspaceId={workspaceId} projectId={projectId} draftTaskId={draft.taskId}
            zh={zh} disabled={disabled||confirming} onReadyChange={setVoiceReady} ensureRef={ensureVoice}/>}
      <div className={`cw-decision-row${styleOpen ? ' cw-decision-row--expanded' : ''}`}>
        <span className="cw-decision-row__label">{zh?'样式':'Style'}</span>
        <div className="cw-decision-row__value">
          <span className="cw-decision-summary">
            {route === 'skill' && activeThemeFull?.color && (
              <span className="cw-decision-swatch" style={{ background: activeThemeFull.color.ground, borderColor: activeThemeFull.color.line }} aria-hidden="true">
                <i style={{ background: activeThemeFull.color.accent }} />
              </span>
            )}
            <strong>
              {route === 'skill'
                ? (zh ? `定制 · ${activeThemeName}` : `Custom · ${activeThemeName}`)
                : (template ? (zh ? template.name : template.nameEn) : (zh ? '未选择样式' : 'No style selected'))}
            </strong>
            <small>
              {route === 'skill'
                ? (mode === 'open' ? (zh ? '开放模式' : 'Open') : (zh ? '受限模式' : 'Constrained'))
                : (zh ? '标准模板' : 'Template')}
            </small>
          </span>
        </div>
        <Button variant="ghost" size="sm" disabled={disabled || confirming} aria-expanded={styleOpen}
          onClick={() => setStyleOpen(open => !open)}>
          {styleOpen ? (zh ? '收起' : 'Done') : (zh ? '更换样式' : 'Change style')}
        </Button>
        {styleOpen && <div className="cw-decision-row__details">
          {showStyleRoute&&<div className="cw-style-route" role="radiogroup" aria-label={zh?'制作方式':'Production route'}>
            <button type="button" role="radio" aria-checked={route==='template'} disabled={disabled||confirming}
              data-selected={route==='template'||undefined} onClick={()=>setRoute('template')}>
              {zh?'标准模板':'Template'}<small>{zh?'固定版式，出片快':'Fixed layouts, quicker'}</small></button>
            <button type="button" role="radio" aria-checked={route==='skill'} disabled={disabled||confirming}
              data-selected={route==='skill'||undefined} onClick={()=>setRoute('skill')}>
              {zh?'定制':'Custom'}<small>{zh?'按内容编排镜头 · 制作约 15–25 分钟':'Shots composed for the content · about 15–25 min to make'}</small></button>
          </div>}
          {route==='skill'
            ? <div className="cw-style-custom">
                <div className="cw-style-options cw-style-options--themes" role="radiogroup" aria-label={zh?'主题':'Theme'}>
                  {(skillThemes.length?skillThemes:builtinFilmThemes).map(theme=>{
                    const fullTheme = builtinFilmThemes.find(item => item.id === theme.id);
                    const colors = fullTheme?.color;
                    return <div key={theme.id} className="cw-style-option" data-selected={theme.id===themeId||undefined}>
                      <button type="button" role="radio" aria-checked={theme.id===themeId} disabled={disabled||confirming}
                        onClick={()=>setThemeId(theme.id)}>
                        {colors && <span className="cw-theme-preview" style={{ background: colors.ground, borderBottomColor: colors.line }} aria-hidden="true">
                          <span className="cw-theme-preview__card" style={{ background: colors.paper, borderColor: colors.line }}>
                            <i className="cw-theme-preview__dot" style={{ background: colors.accent }} />
                            <i className="cw-theme-preview__line" style={{ background: colors.ink }} />
                          </span>
                          <span className="cw-theme-preview__swatches">
                            <i style={{ background: colors.accent }} />
                            <i style={{ background: colors.ink }} />
                          </span>
                        </span>}
                        <span className="cw-style-option__copy">
                          <span className="cw-style-option__head">
                            <strong>{theme.name}</strong>
                            {fullTheme?.category && <em className="cw-style-option__tag">{fullTheme.category}</em>}
                          </span>
                          <small>{theme.description}</small>
                        </span>
                      </button>
                    </div>;
                  })}
                </div>
                <div className="cw-style-mode" role="radiogroup" aria-label={zh?'写作模式':'Authoring mode'}>
                  <button type="button" role="radio" aria-checked={mode==='constrained'} data-selected={mode==='constrained'||undefined}
                    disabled={disabled||confirming} onClick={()=>setMode('constrained')}>
                    {zh?'受限':'Constrained'}<small>{zh?'只组合组件库，更稳':'Component library only, steadier'}</small></button>
                  <button type="button" role="radio" aria-checked={mode==='open'} data-selected={mode==='open'||undefined}
                    disabled={disabled||confirming} onClick={()=>setMode('open')}>
                    {zh?'开放':'Open'}<small>{zh?'可新增镜头组件，更自由':'May add local shot components'}</small></button>
                </div>
                <p className="cw-style-missing">{zh?'成片前会经过独立验收，不通过不会交付。':'Every film passes an independent review before delivery.'}</p>
              </div>
            : <>
              {template&&!browsing&&<div className="cw-style-pick">
                {videoTemplateSummary(template.id)&&<img src={videoTemplateSummary(template.id)!.poster} alt="" loading="lazy"/>}
                <div className="cw-style-pick__copy">
                  <strong>{zh?template.name:template.nameEn}
                    {selected===recommendedId&&<Badge tone="info">{zh?'AI 推荐':'AI pick'}</Badge>}</strong>
                  {selected===recommendedId&&recommendationReason&&<small>{recommendationReason}</small>}
                </div>
                <Button variant="ghost" size="sm" disabled={disabled||confirming} aria-expanded={false} onClick={()=>setBrowsing(true)}>
                  {zh?'换一种样式':'Change style'}</Button>
              </div>}
              {browsing&&<div className="cw-style-options" role="radiogroup" aria-label={zh?'视频样式':'Visual style'}>
                {Object.values(remotionTemplates).map(item=>{
                  const summary=videoTemplateSummary(item.id);
                  const active=item.id===selected;
                  return <div key={item.id} className="cw-style-option" data-selected={active||undefined}>
                    <button type="button" role="radio" aria-checked={active} disabled={disabled||confirming}
                      onClick={()=>{setSelected(item.id);setBrowsing(false);}}>
                      {summary&&<img src={summary.poster} alt="" loading="lazy"/>}
                      <span className="cw-style-option__copy"><strong>{zh?item.name:item.nameEn}</strong>
                        {item.id===recommendedId&&<small>{zh?'AI 推荐':'AI pick'}</small>}</span>
                    </button>
                  </div>;
                })}
                <button type="button" className="cw-style-option cw-style-option--design" disabled={disabled||confirming} onClick={onDesign}>
                  <Sparkles size={12} aria-hidden="true"/>
                  <strong>{zh?'帮我设计':'Design for me'}</strong>
                </button>
              </div>}
              {browsing&&<p className="cw-style-missing">
                {zh?'也可以':'You can also'}
                <a href="/assets?kind=style">{zh?'在资产库预览全部样式':'browse all styles in the Asset Library'}</a>
              </p>}
            </>}
        </div>}
      </div>
      <div className={`cw-decision-row${soundOpen ? ' cw-decision-row--expanded' : ''}`}>
        <span className="cw-decision-row__label">{zh ? '配乐' : 'Sound'}</span>
        <div className="cw-decision-row__value">
          <span className="cw-decision-summary">
            <strong>{soundSummary}</strong>
            {soundExtras && <small>{soundExtras}</small>}
          </span>
        </div>
        <div className="cw-decision-row__actions">
          {!soundOpen && activePreviewMood && (
            <Button size="sm" variant="ghost" className="cw-decision-preview-btn" data-playing={previewingBgm || undefined} disabled={disabled || confirming} onClick={toggleBgmPreview}>
              {previewingBgm ? <Square size={11} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
              {previewingBgm ? (zh ? '停止' : 'Stop') : (zh ? '试听' : 'Preview')}
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={disabled || confirming} aria-expanded={soundOpen}
            onClick={() => setSoundOpen(open => !open)}>
            {soundOpen ? (zh ? '收起' : 'Done') : (zh ? '调整配乐' : 'Adjust')}
          </Button>
        </div>
        {soundOpen && <div className="cw-decision-row__details cw-sound-controls">
          <div className="cw-sound-bgm-bar">
            <select
              className="cw-decision-select"
              aria-label={zh ? '选择背景音乐氛围' : 'Choose background music mood'}
              disabled={disabled || confirming}
              value={bgmSelection}
              onChange={(event) => { stopBgmPreview(); setBgmSelection(event.target.value); }}
            >
              <option value="auto">
                {zh ? `自动匹配（${soundMoodLabels[autoMood].zh}）` : `Auto (${soundMoodLabels[autoMood].en})`}
              </option>
              {soundMoodIds.map((mood) => (
                <option key={mood} value={mood}>{zh ? soundMoodLabels[mood].zh : soundMoodLabels[mood].en}</option>
              ))}
              {projectAudioFiles.map((audioFile) => (
                <option key={audioFile.versionId} value={`file:${audioFile.versionId}`}>
                  {zh ? `项目音频 · ${audioFile.filename}` : `Project audio · ${audioFile.filename}`}
                </option>
              ))}
              <option value="off">{zh ? '关闭背景音乐' : 'No background music'}</option>
            </select>
            {activePreviewMood && (
              <Button size="sm" variant="ghost" className="cw-decision-preview-btn" data-playing={previewingBgm || undefined} disabled={disabled || confirming} onClick={toggleBgmPreview}>
                {previewingBgm ? <Square size={11} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                {previewingBgm ? (zh ? '停止' : 'Stop') : (zh ? '试听' : 'Preview')}
              </Button>
            )}
          </div>
          <div className="cw-sound-toggles">
            <label>
              <input type="checkbox" checked={sfxEnabled} disabled={disabled || confirming} onChange={(event) => setSfxEnabled(event.target.checked)} />
              <span>{zh ? '镜头音效' : 'Scene SFX'}</span>
            </label>
            {!silent && (
              <label>
                <input type="checkbox" checked={voiceMasterEnabled} disabled={disabled || confirming} onChange={(event) => setVoiceMasterEnabled(event.target.checked)} />
                <span>{zh ? '人声母带增强' : 'Voice mastering'}</span>
              </label>
            )}
          </div>
        </div>}
      </div>
      {confirmError&&<p role="alert" className="ms-inline-error">{confirmError}</p>}
      <div className="cw-decision-footer">
        <Button variant="ghost" size="sm" disabled={confirming} onClick={onEdit}>{zh?'提出修改':'Request changes'}</Button>
        <Button variant="primary" size="sm" isLoading={confirming} disabled={disabled||!template||(!silent&&!voiceReady)} onClick={()=>void confirm()}>
          {zh?'确认，开始制作':'Approve and start production'}
        </Button>
      </div>
    </div>
  </ComposerDecisionActions>;
}

function RemotionRestyle({ draft, zh, disabled, onApply, decisionKey }: {
  decisionKey: string;
  draft: VideoResearch; zh: boolean; disabled: boolean; onApply: (template: RemotionTemplateChoice, revision?: RemotionShotRevision) => void;
}) {
  const [selected, setSelected] = useState('');
  const [shotFile, setShotFile] = useState<{ file: File; status: 'reading' | 'invalid' | 'ready'; revision?: RemotionShotRevision }>();
  async function readShotRevision(file: File | undefined) {
    setShotFile(file ? { file, status: 'reading' } : undefined);
    if (!file) return;
    try {
      if (file.size > 32_768) throw Error('file size');
      const revision = remotionShotRevisionSchema.parse(JSON.parse(await file.text()));
      setShotFile(current => current?.file === file ? { file, status: 'ready', revision } : current);
    } catch {
      setShotFile(current => current?.file === file ? { file, status: 'invalid' } : current);
    }
  }
  const choices = Object.values(remotionTemplates);
  const template = choices.find(choice => choice.id === selected);
  if (!choices.length) return null;
  return <ComposerDecisionActions decisionKey={decisionKey}><details className="ms-composer-restyle"><summary>{zh ? '更换样式，沿用配音' : 'Change style, reuse narration'}</summary><div className="cw-plan-review-footer">
    <Select label={zh ? '选择模板，沿用原配音' : 'Choose template and reuse narration'} value={selected}
      disabled={disabled} onChange={event => setSelected(event.target.value)}>
      <option value="">{zh ? '选择模板版本' : 'Choose a template version'}</option>
      {choices.map(choice => <option key={choice.id} value={choice.id}>
        {zh ? choice.name : choice.nameEn} · v{choice.version}
        {choice.id === draft.template?.id && choice.version === draft.template.version ? (zh ? '（当前）' : ' (current)') : ''}
      </option>)}
    </Select>
    {template && <a className="cw-asset-control" href={`/template-samples/${template.sample}.mp4`} target="_blank" rel="noreferrer">
      {zh ? '预览所选模板' : 'Preview selected template'}
    </a>}
    {template?.id === draft.template?.id && <details>
      <summary>{zh ? '替换分镜素材' : 'Replace shot footage'}</summary>
      <label>{zh ? '分镜清单（JSON）' : 'Shot list (JSON)'}
        <input type="file" accept=".json,application/json" disabled={disabled}
          onChange={event => void readShotRevision(event.currentTarget.files?.[0])} />
      </label>
      {shotFile?.status === 'invalid' && <p role="alert">{zh ? '分镜清单格式无效。' : 'Invalid shot list format.'}</p>}
      {shotFile?.revision && <p>{shotFile.revision.shots.length ?
        (zh ? `已读取 ${shotFile.revision.shots.length} 个镜头` : `${shotFile.revision.shots.length} shots loaded`) :
        (zh ? '沿用上一版分镜' : 'Reuse the previous cut')}</p>}
    </details>}
    <Button disabled={disabled || !template || Boolean(template.id === draft.template?.id && shotFile && shotFile.status !== 'ready')}
      onClick={() => template && onApply({ id: template.id, version: template.version }, template.id === draft.template?.id ? shotFile?.revision : undefined)}>
      {zh ? '使用此版本重新制作' : 'Render with this version'}
    </Button>
  </div></details></ComposerDecisionActions>;
}
type Thread = {
  videoResearch?: VideoResearch[];
  mixedSourceApproval?: MixedSourceApproval | null;
  mixedProduction?: { id: string; status: string; failureReason: string | null; canRetry?: boolean; materialRevision?: boolean; events: Array<{ level: string; message: string }>;
    route?: { skillRevision: string; templateVersion: string; templateName?: string; reason: string; steps: string[] } } | null;
  release?: ConversationReleaseRef | null;
  alignment?: { taskId: string; createdAt: string; status: string; voiceVersionId: string; detail: string; videoVersionId?: string } | null;
  conversationId?: string | null;
  branches?: Array<{ id: string }>;
  voicePreviewAvailable?: boolean;
  runtimeSkillAvailable?: boolean;
  conversationVideo?: ConversationVideoRef | null;
  generation: number;
  briefConfirmed: boolean;
  executionAvailable: boolean;
  messages: ConversationMessage[];
  tasks: ConversationTask[];
  proposals: Array<{ taskId: string; stale: boolean; applied?: boolean; changes: Array<{ field: string; before: string; after: string }> }>;
  guidance: Guidance[];
};
type RuntimeConnectionState = {
  mode: 'checking' | 'connecting' | 'waiting' | 'switch' | 'browser' | 'unavailable' | 'error';
  detail: string;
};

const activeStatuses = ['pending', 'running', 'claimed', 'cancel_requested'];
const lemoSkill = runtimeSkillCatalog['lemo-opuscar'];
const mentionCategories = new Map<string, 'skill' | 'template' | 'inspiration'>([
  ['skill', 'skill'], ['模板', 'template'], ['模版', 'template'], ['template', 'template'], ['灵感', 'inspiration'],
]);
const retryableStatuses = ['failed', 'interrupted', 'cancelled'];
const decisions = ['agree', 'partial', 'disagree'] as const;
type ClarificationDecision = typeof decisions[number];
type ClarificationAnswer = { decision: ClarificationDecision; feedback?: string };
type ClarificationAnswers = Record<string, ClarificationAnswer>;
const clarificationReviewPrefix = '[clarification-review] ';
const clarificationCopy = {
  zh: {
    intro: '这是我对核心事实的逐项反馈：',
    note: '补充事实：',
    instruction: '请重新分析。事实仍不清楚就继续提问；足够清楚后再给完整创作计划。',
    labels: { agree: '认同', partial: '部分认同', disagree: '不认同' },
  },
  en: {
    intro: 'Here is my item-by-item feedback on the core facts:',
    note: 'Additional facts: ',
    instruction: 'Analyze again. Continue clarifying if important facts remain uncertain; otherwise provide the complete creation plan.',
    labels: { agree: 'Agree', partial: 'Partly agree', disagree: 'Disagree' },
  },
};

function readClarificationFeedback(content: string) {
  if (content.startsWith(clarificationReviewPrefix)) {
    try {
      const review = JSON.parse(content.slice(clarificationReviewPrefix.length).split('\n')[0]);
      if (Array.isArray(review.items) && review.items.length > 0 && review.items.every(
        (item: { statement?: unknown; decision: ClarificationDecision; feedback?: unknown }) =>
          item && typeof item.statement === 'string' && decisions.includes(item.decision)
          && (item.feedback === undefined || typeof item.feedback === 'string')
      ) && typeof review.note === 'string') {
        return review as { items: Array<ClarificationAnswer & { statement: string }>; note: string };
      }
    } catch { /* Ignore malformed feedback. */ }
    return null;
  }
  const text = content.replace(/\r\n/g, '\n');
  const copy = Object.values(clarificationCopy).find(({ intro, instruction }) =>
    text.startsWith(intro + '\n\n') && text.endsWith('\n\n' + instruction));
  if (!copy) return null;

  const body = text.slice(copy.intro.length + 2, -(copy.instruction.length + 2));
  const noteMarker = '\n\n' + copy.note;
  const noteIndex = body.indexOf(noteMarker);
  const rows = (noteIndex < 0 ? body : body.slice(0, noteIndex)).split(/\n\n(?=\d+\. )/);
  const items = rows.map((row, index) => {
    const prefix = `${index + 1}. `;
    const decisionLine = row.lastIndexOf('\n');
    const decision = decisions.find((value) => copy.labels[value] === row.slice(decisionLine + 1));
    const statement = row.slice(prefix.length, decisionLine).trim();
    return row.startsWith(prefix) && decision && statement ? { decision, statement, feedback: undefined } : null;
  });
  if (items.some((item) => item === null)) return null;
  return { items: items.filter((item) => item !== null), note: noteIndex < 0 ? '' : body.slice(noteIndex + noteMarker.length) };
}

const productionDraftRequest = {
  zh: `请根据当前作品和最新对话制作第一版制作清单，不用等待口播定稿。请在 reply 中直接给出 Markdown，使用以下标题和顺序：
## 制作清单
简要说明这一版的方向。
### 先做的草稿
实际写出一段可审阅的开场口播，使用独立加粗标题 **开场口播草稿**，再用独立加粗标题 **镜头草稿**，其下列出 2–4 个镜头，格式为 1. **镜头 1：标题**，写清画面和用途。可提前准备的搜索、截图、录屏、插图或试配音列为待办，注明对应镜头。只有实际完成的内容才标为已完成。
### 定稿后再做
列出依赖正式口播或时长的配音、字幕和剪辑。说明依赖什么。
### 需要你提供
只列无法由 AI 代做的必需输入，写清数量、用途、对应镜头和可接受的替代。如果没有，写“暂无必需输入”。暂不要求上传。遇到会改变整条片子方向的问题才提问。
这是待审的制作草稿，请使用 discussion 阶段，不要覆盖已确认的简报。不要声称已搜索、录屏、生成图像或音频，除非你确实拿到了产物。`,
  en: `Draft the first production checklist for the current project and latest conversation, before narration is approved. Put Markdown in reply and use these headings in order:
## Production checklist
Summarize the direction.
### Drafts to review
Write a usable opening narration under the standalone bold label **Opening narration**. Then use the standalone bold label **Shot drafts** and list 2–4 shots as 1. **Shot 1: Title**, with the image and its purpose. List research, screenshots, recordings, illustrations or voice samples as pending unless actually made. Tie each item to a shot.
### After narration approval
List the work that depends on final wording or timing and explain the dependency.
### Needed from you
Only list essential inputs AI cannot supply. Specify quantity, intended use, shot and alternatives, or say none. Do not request uploads yet. Ask only about ambiguities that would change the whole direction.
Use the discussion phase and keep the approved Brief intact. Do not claim a search, capture, image or audio asset was completed without an actual result.`,
};

function isProductionDraftRequest(content: string) {
  return content.startsWith('请根据当前作品和最新对话制作第一版制作清单，不用等待口播定稿。请在 reply 中直接给出 Markdown')
    || content.startsWith('Draft the first production checklist for the current project and latest conversation, before narration is approved. Put Markdown in reply');
}

function isProductionDraft(content: string) {
  return /^## (?:制作清单|Production checklist)[ \t]*$/mi.test(content);
}

function isChecklistWorkflowContent(content: string) {
  return content.startsWith(fullScriptDraftPrefix)
    || content.startsWith(scriptDraftPrefix)
    || content.startsWith(revisionPrefix);
}

const checklistApprovedPrefix = '[production-checklist-approved] ';

function readWorkflowSnapshot(message: ConversationMessage): ChecklistSnapshot | MaterialSearchSnapshot | null {
  if (!message.eventKind) return null;
  try {
    const value = JSON.parse(message.content);
    if (message.eventKind === 'checklist_confirmed' && typeof value.version === 'string'
      && Array.isArray(value.items) && value.items.every((item: ChecklistSnapshot['items'][number]) =>
        typeof item?.title === 'string' && typeof item.body === 'string')
      && (value.requestedMaterials === undefined || typeof value.requestedMaterials === 'string')) return value as ChecklistSnapshot;
    if (message.eventKind === 'material_search_result' && typeof value.requestId === 'string'
      && typeof value.query === 'string' && Array.isArray(value.candidates)) {
      return { requestId: value.requestId, query: value.query, candidates: value.candidates.filter(
        (item: MaterialSearchSnapshot['candidates'][number]) => typeof item?.title === 'string'
          && typeof item.url === 'string' && item.url.startsWith('https://')
          && (item.license === undefined || typeof item.license === 'string')),
        ...(Array.isArray(value.items) ? { items: value.items as MaterialSearchSnapshot['items'] } : {}) };
    }
  } catch { /* Ignore malformed historical records. */ }
  return null;
}

function visibleConversationMessages(messages: ConversationMessage[], tasks: ConversationTask[], approvals: Record<string, string>) {
  const hiddenRequests = new Set(messages.filter((message) => message.role === 'user' && isChecklistWorkflowContent(message.content)).map((message) => message.id));
  const searches = messages.filter((message) => message.role === 'user' && message.content.startsWith(materialSearchPrefix));
  const inlineTaskRequests = new Set([...searches, ...messages.filter((message) => message.role === 'user'
    && message.content.startsWith(shotRedesignPrefix))].map(({ id }) => id));
  const hiddenTasks = new Set(tasks.filter((task) => hiddenRequests.has(task.messageId) || inlineTaskRequests.has(task.messageId)).map((task) => task.id));
  const receipts = { ...approvals };
  for (const search of searches) {
    const version = search.content.split('\n')[0];
    if (!receipts[version] || Date.parse(receipts[version]) > Date.parse(search.createdAt)) receipts[version] = search.createdAt;
  }
  for (const message of messages) {
    const snapshot = readWorkflowSnapshot(message);
    if (snapshot && 'version' in snapshot) delete receipts[snapshot.version];
  }
  const approvalMessages: ConversationMessage[] = Object.entries(receipts).map(([version, createdAt]) => ({
    id: checklistApprovedPrefix + version, role: 'assistant', content: checklistApprovedPrefix,
    createdAt, taskId: null, automated: true
  }));
  return [...approvalMessages, ...messages.filter((message) =>
    message.eventKind !== 'material_search_result' && message.eventKind !== 'material_choice'
      && !hiddenRequests.has(message.id) && !(message.taskId && hiddenTasks.has(message.taskId)))]
    .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
}

const scrollToBottomShowDistance = 96;
const scrollToBottomHideDistance = 24;

function fileDataUrl(file: File, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => { reader.abort(); reject(signal?.reason ?? new Error('Attachment read was aborted.')); };
    reader.onload = () => { signal?.removeEventListener('abort', abort); resolve(String(reader.result)); };
    reader.onerror = () => { signal?.removeEventListener('abort', abort); reject(reader.error ?? new Error('Attachment could not be read.')); };
    signal?.addEventListener('abort', abort, { once: true });
    reader.readAsDataURL(file);
  });
}

const maxSocialAttachmentAdapter: AttachmentAdapter = {
  accept: '*',
  async add({ file }) {
    const issue = inputAttachmentIssue(file, false);
    if (issue) throw new Error(issue);
    return {
      id: crypto.randomUUID(),
      type: file.type.startsWith('image/') ? 'image' : 'file',
      name: file.name,
      contentType: file.type || 'application/octet-stream',
      file,
      status: { type: 'requires-action', reason: 'composer-send' },
    };
  },
  async remove() {},
  async send(attachment, options) {
    if (agentVideoAttachmentContentType(attachment.file.type, attachment.file.name)) {
      return { ...attachment, status: { type: 'complete' }, content: [] };
    }
    const data = await fileDataUrl(attachment.file, options?.signal);
    const content = attachment.contentType?.startsWith('image/')
      ? [{ type: 'image' as const, image: data, filename: attachment.name }]
      : [{
          type: 'file' as const,
          data,
          filename: attachment.name,
          mimeType: attachment.contentType || 'application/octet-stream',
          sourceType: 'url' as const,
        }];
    return { ...attachment, status: { type: 'complete' }, content };
  },
};

function appendMessageText(message: AppendMessage) {
  return message.content
    .filter((part): part is Extract<(typeof message.content)[number], { type: 'text' }> => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function convertConversationMessage(message: ConversationMessage): ThreadMessageLike {
  const role = message.automated ? 'system' : message.role === 'assistant' ? 'assistant' : 'user';
  return {
    id: message.id,
    role,
    content: message.content,
    createdAt: new Date(message.createdAt),
    metadata: { custom: { automated: message.automated, taskId: message.taskId, timelineCard: message.timelineCard } },
  };
}

function shortDirection(content: string) {
  const plain = content.replace(/^#{1,6}[^\n]*\n/gm, '').trim();
  const first = plain.split(/\n/).find(line => line.trim()) ?? '';
  const sentence = first.match(/^.*?[。！？]|^.*?[.!?](?=\s|$)/)?.[0] ?? first;
  const characters = Array.from(sentence);
  return characters.length > 120 ? characters.slice(0, 119).join('') + '…' : sentence;
}

function ClarificationForm({
  items,
  decisionKey,
  disabled,
  zh,
  onSubmit,
}: {
  items: Clarification[];
  decisionKey: string;
  disabled: boolean;
  zh: boolean;
  onSubmit: (answers: ClarificationAnswers, note: string) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<ClarificationAnswers>({});
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const formId = useId();
  const complete = items.every((item) => answers[item.id]);
  const needsRevision = items.some(({ id }) => answers[id] && answers[id].decision !== 'agree');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!complete || disabled || submitted) return;
    setSubmitted(true);
    try {
      await onSubmit(answers, note);
    } catch {
      setSubmitted(false);
    }
  }
  const { labels } = clarificationCopy[zh ? 'zh' : 'en'];
  return (
    <ComposerDecisionActions decisionKey={decisionKey}><form className="cw-clarification-form" onSubmit={submit} aria-label={zh ? '逐项确认核心事实' : 'Review core facts'}>
      <header><strong>{zh ? '确认创作方向' : 'Confirm the creative direction'}</strong></header>
      {items.map((item) => (
        <fieldset className="cw-clarification-item" key={item.id} disabled={disabled || submitted}>
          <legend>{item.statement}</legend>
          <div className="cw-clarification-options">
            {decisions.map((value) => (
              <label key={value}>
                <input type="radio" name={`${formId}-${item.id}`} value={value} checked={answers[item.id]?.decision === value}
                  onChange={() => setAnswers((current) => ({ ...current, [item.id]: { ...current[item.id], decision: value } }))} />
                <span>{labels[value]}</span>
              </label>
            ))}
          </div>
          {answers[item.id] && answers[item.id].decision !== 'agree' && (
            <label className="cw-clarification-note cw-clarification-item-note">
              <span>{answers[item.id].decision === 'partial'
                ? (zh ? '哪些地方需要调整？（可选）' : 'What should change? (optional)')
                : (zh ? '你希望换成什么方向？（可选）' : 'What direction would you prefer? (optional)')}</span>
              <textarea className="ms-textarea" rows={2} maxLength={600} value={answers[item.id].feedback ?? ''}
                onChange={(event) => {
                  const feedback = event.target.value;
                  setAnswers((current) => ({ ...current, [item.id]: { ...current[item.id], feedback } }));
                }} />
            </label>
          )}
        </fieldset>
      ))}
      <details>
        <summary>{zh ? '补充说明（可选）' : 'Add a note (optional)'}</summary>
        <textarea className="ms-textarea" rows={2} maxLength={4000} value={note} disabled={disabled || submitted}
          aria-label={zh ? '补充说明' : 'Additional note'} onChange={(event) => setNote(event.target.value)} />
      </details>
      <Button type="submit" variant="primary" disabled={!complete || disabled || submitted}>
        {needsRevision ? (zh ? '让 AI 修改后再确认' : 'Ask AI to revise for review')
          : (zh ? '确认并生成创作计划' : 'Confirm and draft the plan')}
      </Button>
    </form></ComposerDecisionActions>
  );
}

function PlanReview({
  plan,
  analysis,
  disabled,
  confirmed,
  zh,
  onConfirm,
  onExecute,
  executionAction,
  hasNarrationSample = true,
  videoPlan = false,
  readOnly = false,
  decisionKey = '',
}: {
  plan: Plan;
  analysis?: string;
  disabled: boolean;
  confirmed: boolean;
  zh: boolean;
  onConfirm: () => Promise<void>;
  onExecute?: () => Promise<void>;
  executionAction?: ConversationExecutionAction;
  /** The legacy voice step reads a sample already in the conversation; without one the button can only fail. */
  hasNarrationSample?: boolean;
  /** A video plan starts the video draft and production instead of opening the legacy recipe drawer. */
  videoPlan?: boolean;
  readOnly?: boolean;
  decisionKey?: string;
}) {

  const graphic = plan.library?.graphic;
  const needsOriginal = graphic?.pages.flatMap(page => page.visual.kind === 'user' ? [page.visual.description] : []) ?? [];
  const planDetails = <>
      {plan.steps.some((step) => step.checkpoint) && (
        <p className="cw-plan-review-hint">{zh
          ? '每步的完成标准供制作人员自查，也可在验收交付物时参考。'
          : 'Use each step’s completion criteria to check the work during production and review.'}</p>
      )}
      <ol>{plan.steps.map((step, index) => (
        <li key={`${index}-${step.title}`}>
          <span>{index + 1}</span>
          <div><strong>{step.title}</strong><p>{step.details}</p>{step.checkpoint && <small>{zh ? '完成标准 · ' : 'Completion criteria · '}{step.checkpoint}</small>}</div>
        </li>
      ))}</ol>
      {plan.deliverables.length > 0 && <div className="cw-plan-list"><strong>{zh ? '交付物' : 'Deliverables'}</strong><ul>{plan.deliverables.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {plan.assumptions.length > 0 && (
        <details>
          <summary>{zh ? '制作前提与待核实事项' : 'Production assumptions and checks'}</summary>
          <p>{zh ? '这些是制定计划时采用的条件和约定。制作前请核实资源与事实，有变化就调整计划。'
            : 'These are the conditions and working assumptions behind the plan. Check the resources and facts before production and adjust the plan if needed.'}</p>
          <ul>{plan.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      )}
  </>;
  return (
    <section className="cw-plan-review" aria-label={zh ? '完整创作计划' : 'Complete creation plan'}>
      <header>
        <div><small>{zh ? '创作计划' : 'Creation plan'}</small><h3>{plan.title}</h3></div>
        {readOnly ? <Badge tone="neutral">{zh ? '历史方案' : 'Previous plan'}</Badge> : <span>{plan.steps.length} {zh ? '个步骤' : 'steps'}</span>}
      </header>
      <AssistantReply content={plan.summary} fullTextLabel={zh ? '完整方案说明' : 'Full plan description'} />
      <ol className="cw-plan-outline" aria-label={zh ? '制作步骤概览' : 'Production overview'}>
        {plan.steps.map((step, index) => <li key={index}><span>{index + 1}</span>{step.title}</li>)}
      </ol>
      {plan.library && !graphic && <p>{zh ? `资产库 · ${plan.library.templateId} · 复用 ${plan.library.imageVersionIds.length} 项 · 待补 ${plan.library.missingMaterials.length} 项` : `Library · ${plan.library.templateId} · ${plan.library.imageVersionIds.length} reused · ${plan.library.missingMaterials.length} missing`}</p>}
      {graphic && <>
        <p>{zh ? `${graphic.pages.length} 张图 · ${graphic.pages.filter(page => page.visual.kind === 'reuse').length} 张复用 · ${graphic.pages.filter(page => page.visual.kind === 'generate').length} 张补图` : `${graphic.pages.length} pages · ${graphic.pages.filter(page => page.visual.kind === 'reuse').length} reused · ${graphic.pages.filter(page => page.visual.kind === 'generate').length} generated`}</p>
        {needsOriginal.length > 0 && <ul>{needsOriginal.map(item => <li key={item}>{item}</li>)}</ul>}
        <details><summary>{zh ? '查看页面文案与配文' : 'View page copy and caption'}</summary>
          {graphic.pages.map((page, index) => <div key={index} className="cw-plan-list">
            <strong>{page.title}</strong><p>{page.body}</p>
            {page.rows.length > 0 && <ul>{page.rows.map((row, rowIndex) => <li key={rowIndex}>{row.label} · {row.text}</li>)}</ul>}
          </div>)}
          <p className="cw-review-caption-text">{graphic.caption}</p>
        </details>
      </>}
      <details><summary>{zh ? '查看制作步骤与交付物' : 'View production steps and deliverables'}</summary>
        {shortDirection(plan.summary) !== plan.summary && <p>{plan.summary}</p>}
        {planDetails}
        {analysis && <details><summary>{zh ? '查看原始分析' : 'View original analysis'}</summary><MarkdownMessage compact>{analysis}</MarkdownMessage></details>}
      </details>
      {confirmed && executionAction === 'narration' && !hasNarrationSample && <p className="cw-plan-review-hint">{zh
        ? '完整配音需要项目里已有一份样片和同名 SRT。视频方案会在制作阶段自动生成配音和字幕，不需要这一步。'
        : 'Full narration needs a sample video and its SRT in the project. A video plan generates its narration and captions inside production instead.'}</p>}
      {confirmed && onExecute && executionAction === 'narration' && hasNarrationSample && <p className="cw-plan-review-hint">{zh
        ? '此按钮只生成完整配音；校音、音画对齐和成片更新在后续步骤完成。'
        : 'This button generates the full narration only. Voice review, sync, and the final cut follow in later steps.'}</p>}
      {!readOnly && <ComposerDecisionActions decisionKey={decisionKey}><div className="cw-plan-review-footer">
        {confirmed ? <div className="ms-row-actions">
          <Badge tone="success">{zh ? '计划已确认' : 'Plan confirmed'}</Badge>
          {onExecute && !graphic && (executionAction !== 'narration' || hasNarrationSample) && <Button variant="primary" disabled={disabled} onClick={() => void onExecute().catch(() => undefined)}>
            {executionAction === 'prepare_release' ? (zh ? '生成发布包和任务' : 'Prepare package and tasks')
              : executionAction === 'review_release' ? (zh ? '查看发布包和任务' : 'Review package and tasks')
              : executionAction === 'align_video' ? (zh ? '对齐字幕并生成新版视频' : 'Align captions and generate video')
              : executionAction === 'review_video' ? (zh ? '审阅新版视频' : 'Review revised video')
              : executionAction === 'production' ? (videoPlan ? (zh ? '开始制作' : 'Start production') : (zh ? '打开制作流程' : 'Open production'))
              : executionAction === 'review_narration' ? (zh ? '审听完整配音' : 'Review full narration')
              : (zh ? '立即生成完整配音' : 'Generate full narration')}
          </Button>}
        </div> : (
          <Button variant="primary" disabled={disabled} onClick={() => void onConfirm()}>
            {zh ? '确认制作方案' : 'Confirm production plan'}
          </Button>
        )}
      </div></ComposerDecisionActions>}
    </section>
  );
}

type ConversationTurnProps = {
  anchorId?: string;
  enterDelayMs?: number;
  attachmentCard?: ReactNode;
  workspaceId?: string;
  message: ConversationMessage;
  task: ConversationTask | undefined;
  guidance: Guidance | undefined;
  currentGuidance: boolean;
  showPlan?: boolean;
  planNeedsClarification?: boolean;
  proposal: Thread['proposals'][number] | undefined;
  briefConfirmed: boolean;
  active: boolean;
  busy: boolean;
  locale: string;
  zh: boolean;
  labels: Record<string, string>;
  onApply: (taskId: string) => Promise<void>;
  onConfirmPlan: (taskId: string) => Promise<void>;
  onExecutePlan?: (taskId: string) => Promise<void>;
  executionAction?: ConversationExecutionAction;
  hasNarrationSample?: boolean;
  videoPlan?: boolean;
  onRetryTask?: (taskId: string) => Promise<void>;
  editing?: boolean;
  onEdit?: () => void;
  onCancelEdit?: () => void;
  onSendEdit?: (content: string) => Promise<void>;
  onOpenChecklist?: () => void;
  onOpenWorkflowRecord?: () => void;
  searchResultCount?: number;
  searchIsLegacy?: boolean;
  onSubmitClarifications: (items: Clarification[], answers: ClarificationAnswers, note: string) => Promise<void>;
};

function MixedSourceApprovalCard({ approval, pending, zh, onConfirm, onRevise }: {
  approval: MixedSourceApproval; pending: boolean; zh: boolean;
  onConfirm: (revisionId: string) => Promise<void>;
  onRevise: (revisionId: string, templateId: string, script: string[]) => Promise<void>;
}) {
  const [narrationConfirmed, setNarrationConfirmed] = useState(false);
  const [styleConfirmed, setStyleConfirmed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [scriptText, setScriptText] = useState(approval.script.join('\n\n'));
  const [templateId, setTemplateId] = useState(approval.template.id);
  const script = scriptText.split(/\n\s*\n/).map(text => text.trim()).filter(Boolean);
  const canSave = script.length === approval.script.length && script.every(text => text.length <= 300);
  const { palette } = approval.template;
  if (editing) return <ComposerDecisionActions decisionKey={`mixed:${approval.revisionId}`}><section className="cw-mixed-approval" aria-label={zh ? '编辑口播和模板' : 'Edit narration and template'}>
    <label>{zh ? '口播稿' : 'Narration'}
      <textarea className="ms-textarea" rows={12} value={scriptText} disabled={pending} onChange={event => setScriptText(event.target.value)}/>
    </label>
    <small>{zh ? '保留开头、五个项目和结尾，用空行隔开。' : 'Keep the opening, five project sections and closing separated by blank lines.'}</small>
    <label>{zh ? '视频模板' : 'Video template'}
      <select value={templateId} disabled={pending} onChange={event => setTemplateId(event.target.value)}>
        {approval.templates.map(template => <option key={template.id} value={template.id}>{template.name} · {template.version}</option>)}
      </select>
    </label>
    <div className="ms-form-actions">
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => setEditing(false)}>{zh ? '取消编辑' : 'Cancel'}</Button>
      <Button size="sm" variant="primary" disabled={pending || !canSave}
        onClick={() => void onRevise(approval.revisionId, templateId, script)}>{zh ? '保存修改' : 'Save changes'}</Button>
    </div>
  </section></ComposerDecisionActions>;
  return <section className="cw-mixed-approval" aria-label={zh ? '确认口播与样式' : 'Confirm narration and style'}>
    <h3>{zh ? '确认口播稿和样式风格' : 'Confirm narration and visual style'}</h3>
    <p>{zh ? '两项确认后开始制作，成片待审。' : 'Production starts after both approvals and stops at video review.'}</p>
    <details>
      <summary>{zh ? '查看完整口播稿' : 'Read the full narration'}</summary>
      {approval.script.map((part, index) => <p key={index}>{part}</p>)}
    </details>
    <ComposerDecisionActions decisionKey={`mixed:${approval.revisionId}`}><label><input type="checkbox" checked={narrationConfirmed} disabled={pending || !approval.canConfirm}
      onChange={event => setNarrationConfirmed(event.target.checked)}/>{zh ? '确认口播稿' : 'Approve narration'}</label></ComposerDecisionActions>
    <div className="cw-mixed-style-preview" style={{
      '--mixed-background': palette.background, '--mixed-text': palette.text,
      '--mixed-accent': palette.accent, '--mixed-stage': palette.stage, '--mixed-stage-text': palette.stageText
    } as CSSProperties}>
      <strong>{approval.template.name} · {approval.template.version}</strong>
      <span>{zh ? '版式示意 · 演示画面区' : 'Layout sample · evidence stage'}</span>
    </div>
    <p>{approval.template.fit}</p>
    <ComposerDecisionActions decisionKey={`mixed:${approval.revisionId}`}><label><input type="checkbox" checked={styleConfirmed} disabled={pending || !approval.canConfirm}
      onChange={event => setStyleConfirmed(event.target.checked)}/>{zh ? '确认样式风格' : 'Approve visual style'}</label>
    <div className="ms-form-actions">
      <Button size="sm" variant="secondary" disabled={pending || !approval.canConfirm} onClick={() => setEditing(true)}>
        {zh ? '修改口播或模板' : 'Edit narration or template'}</Button>
      <Button size="sm" variant="primary" disabled={pending || !approval.canConfirm || !narrationConfirmed || !styleConfirmed}
      onClick={() => void onConfirm(approval.revisionId)}>{zh ? '确认并开始制作' : 'Confirm and start production'}</Button></div></ComposerDecisionActions>
  </section>;
}

function formatTurnTime(value: string, locale: string) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString(locale, {
    ...(sameYear ? {} : { year: 'numeric' as const }),
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function ConversationTurn({
  anchorId,
  attachmentCard,
  message,
  task,
  guidance,
  currentGuidance,
  showPlan,
  planNeedsClarification,
  proposal,
  briefConfirmed,
  active,
  busy,
  locale,
  zh,
  labels,
  onApply,
  onConfirmPlan,
  onExecutePlan,
  executionAction,
  hasNarrationSample = true,
  videoPlan = false,
  onRetryTask,
  editing, onEdit, onCancelEdit, onSendEdit, workspaceId,
  onSubmitClarifications,
  onOpenWorkflowRecord,
  searchResultCount,
  searchIsLegacy,
  enterDelayMs,
}: ConversationTurnProps) {
  const displayRole = message.automated ? 'system' : message.role;
  const feedback = displayRole === 'user' ? readClarificationFeedback(message.content) : null;
  const checklistRequest = displayRole === 'user' && isProductionDraftRequest(message.content);
  const materialSearchRequest = displayRole === 'user' && message.content.startsWith(materialSearchPrefix);
  const shotRedesignRequest = displayRole === 'user' && message.content.startsWith(shotRedesignPrefix);
  const checklistApproved = message.content === checklistApprovedPrefix || message.eventKind === 'checklist_confirmed';
  const briefConfirmation = message.briefConfirmation;
  const batchApproved = message.eventKind === 'shots_batch_approved';
  const batchCount = batchApproved ? (JSON.parse(message.content) as { count: number }).count : undefined;
  const confirmedSnapshot = checklistApproved ? readWorkflowSnapshot(message) : null;
  const confirmedBatchCount = confirmedSnapshot && 'version' in confirmedSnapshot ? confirmedSnapshot.batchApprovedCount : undefined;
  const fullScriptDraftRequest = displayRole === 'user' && message.content.startsWith(fullScriptDraftPrefix);
  const scriptDraftRequest = displayRole === 'user' && message.content.startsWith(scriptDraftPrefix);
  const revisionRequest = displayRole === 'user' && message.content.startsWith(revisionPrefix);
  const checklistReply = message.role === 'assistant' && isProductionDraft(message.content);
  const feedbackLabels = clarificationCopy[zh ? 'zh' : 'en'].labels;
  const eventLabel = briefConfirmation ? null
    : checklistApproved || batchApproved ? (zh ? '制作清单' : 'Production checklist')
    : message.automated && message.role === 'user' ? (zh ? '自动分析请求' : 'Automatic analysis request')
    : null;
  const taskInFlight = Boolean(task && activeStatuses.includes(task.status));
  const taskEndedLabel = !task || task.status === 'completed' || taskInFlight ? null
    : task.remotionProduction ? (task.status === 'cancelled' ? (zh ? '制作已取消' : 'Production cancelled') : (zh ? '制作未完成' : 'Production incomplete'))
    : task.status === 'cancelled' ? (zh ? '已取消分析' : 'Analysis cancelled')
    : task.status === 'interrupted' ? (zh ? '分析已中断' : 'Analysis interrupted')
    : (zh ? '分析未完成' : 'Analysis did not complete');
  const taskProgressHeading = task?.status === 'cancel_requested' ? (zh ? '正在取消…' : 'Cancelling…')
    : task?.status === 'pending' ? (zh ? '等待执行' : 'Waiting to start')
    : taskInFlight && task?.progress?.filter(event => event.metadata?.kind === 'project_sources').at(-1)?.metadata?.status === 'running'
      ? (zh ? '正在核验项目资料' : 'Checking project sources')
    : taskInFlight && task?.remotionProduction ? (zh ? '正在制作视频' : 'Producing video')
    : taskInFlight ? (task?.runtimeSkill ? (zh ? '正在制作 Skill 样片' : 'Creating Skill sample')
      : materialSearchRequest ? (zh ? '正在拆解素材需求' : 'Planning material needs') : (zh ? 'AI 正在分析' : 'AI is analyzing'))
    : zh ? '查看执行过程' : 'View execution progress';
  const showActions = !briefConfirmation && !checklistApproved && !batchApproved && !materialSearchRequest && !shotRedesignRequest;
  return (
    <MessagePrimitive.Root id={anchorId} tabIndex={anchorId ? -1 : undefined} className="cw-event cw-conversation-turn" data-role={displayRole} data-feedback={feedback ? true : undefined} data-task-ended={taskEndedLabel ? true : undefined} data-editing={editing ? true : undefined} data-entering={enterDelayMs !== undefined ? 'true' : undefined} style={enterDelayMs !== undefined ? { '--cw-turn-delay': `${enterDelayMs}ms` } as CSSProperties : undefined}>
      <div className="cw-conversation-body" title={taskEndedLabel ?? undefined}>
      {eventLabel && <header className="cw-conversation-meta"><strong>{eventLabel}</strong></header>}
      {message.videoReview && <p className="cw-conversation-caption">
        {zh ? '样片修改意见' : 'Preview feedback'} · {message.videoReview.filename}
      </p>}
       {briefConfirmation ? (() => {
          const rev = briefConfirmation.revision;
          const route = describeRevisionRoute(rev, zh);
          const snippet = rev ? briefSummarySnippet(rev.brief, rev) : '';
          const platforms = formatBriefPlatforms(rev?.brief.platforms, zh);
          const specs = rev ? [
            formatBriefContentType(rev.brief.format, zh),
            formatBriefLanguage(rev.brief.language, zh),
            platforms,
            route?.styleName || '',
            rev.sourceIds.length ? (zh ? `${rev.sourceIds.length} 个来源` : `${rev.sourceIds.length} source${rev.sourceIds.length > 1 ? 's' : ''}`) : ''
          ].filter(Boolean) : [];
          if (!briefConfirmation.isLatest) {
            return <div className="cw-brief-milestone cw-brief-milestone--superseded" aria-label={zh ? '历史创作简报版本' : 'Historical brief version'}>
              <span className="cw-brief-milestone__superseded-copy">
                <FileCheck2 size={14} aria-hidden="true" />
                <strong>{zh ? `创作简报 · 版本 ${briefConfirmation.ordinal}` : `Creative brief · Version ${briefConfirmation.ordinal}`}</strong>
                <small>{briefConfirmation.latestOrdinal ? (zh ? `已由版本 ${briefConfirmation.latestOrdinal} 更新` : `Updated by v${briefConfirmation.latestOrdinal}`) : (zh ? '历史版本' : 'Historical')}</small>
              </span>
              {onOpenWorkflowRecord && <Button size="sm" variant="ghost" onClick={onOpenWorkflowRecord}>{zh ? '查看快照' : 'Inspect'}</Button>}
            </div>;
          }
          return <section className="cw-brief-milestone" aria-label={zh ? '已确认创作简报' : 'Confirmed creative brief'}>
            <header className="cw-brief-milestone__header">
              <div className="cw-brief-milestone__title">
                <span className="cw-brief-milestone__icon" aria-hidden="true"><FileCheck2 size={14} strokeWidth={1.7} /></span>
                <strong>{zh ? '创作简报' : 'Creative brief'}</strong>
                <span className="cw-brief-milestone__version">{zh ? `版本 ${briefConfirmation.ordinal}` : `v${briefConfirmation.ordinal}`}</span>
                <Badge tone="success">{zh ? '已确认' : 'Confirmed'}</Badge>
              </div>
              {onOpenWorkflowRecord && <Button size="sm" variant="secondary" onClick={onOpenWorkflowRecord}>
                {zh ? '查看完整简报' : 'Open brief'}<ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
              </Button>}
            </header>
            {rev?.brief.topic && <p className="cw-brief-milestone__topic">{rev.brief.topic}</p>}
            {snippet && <p className="cw-brief-milestone__summary">{snippet}</p>}
            {specs.length > 0 && <ul className="cw-brief-milestone__specs" aria-label={zh ? '简报规格摘要' : 'Brief specifications'}>
              {specs.map((item, idx) => <li key={`${item}-${idx}`}>{item}</li>)}
            </ul>}
          </section>;
        })() : checklistApproved ? <div className="ms-row-actions">
          <Badge tone="success">{zh ? '制作清单已确认' : 'Production checklist confirmed'}</Badge>
          {confirmedBatchCount ? <small>{zh ? `本次通过 ${confirmedBatchCount} 个分镜` : `${confirmedBatchCount} shots approved in this action`}</small> : null}
          {onOpenWorkflowRecord && <Button size="sm" variant="ghost" onClick={onOpenWorkflowRecord}>{zh ? '查看已确认版本' : 'View confirmed version'}</Button>}
        </div>
        : batchApproved ? <Badge tone="success">{zh ? `已批量通过 ${batchCount} 个分镜` : `${batchCount} shots approved together`}</Badge>
        : materialSearchRequest || shotRedesignRequest ? <div className="ms-row-actions">
          <strong>{materialSearchRequest ? (searchIsLegacy ? (zh ? '搜索公开图片素材' : 'Search public images')
            : (zh ? '逐镜头准备素材' : 'Prepare materials by shot')) : (zh ? '重新设计全部分镜' : 'Redesign all shots')}</strong>
          {materialSearchRequest && searchResultCount !== undefined && <Badge tone="neutral">
            {searchIsLegacy ? (zh ? `${searchResultCount} 个图片结果` : `${searchResultCount} image results`)
              : (zh ? `${searchResultCount} 项需求` : `${searchResultCount} needs`)}
          </Badge>}
          {onOpenWorkflowRecord && <Button size="sm" variant="ghost" onClick={onOpenWorkflowRecord}>
            {materialSearchRequest ? (zh ? '查看本次搜索' : 'View this search') : (zh ? '查看本次重做' : 'View this redesign')}
          </Button>}
        </div>
        : fullScriptDraftRequest ? <p className="cw-conversation-message">{zh ? '生成完整口播初稿' : 'Draft the full narration'}</p>
        : scriptDraftRequest ? <p className="cw-conversation-message">{zh ? '继续写下一段口播' : 'Draft the next narration segment'}</p>
        : revisionRequest ? <p className="cw-conversation-message">{zh ? '重新生成一个制作条目' : 'Regenerate a production item'}</p>
        : checklistReply ? (
          <details className="ms-assistant-reply__original">
            <summary>{zh ? '历史制作清单草稿（旧版只读）' : 'Legacy checklist draft (read-only)'}</summary>
            <MarkdownMessage>{message.content}</MarkdownMessage>
          </details>
        ) : checklistRequest ? <p className="cw-conversation-message">{zh ? '起草第一版制作清单' : 'Draft the first production checklist'}</p> : feedback ? (
        <section className="cw-clarification-receipt" aria-label={zh ? '核心事实反馈' : 'Core facts feedback'}>
          <h3>{zh ? '核心事实反馈' : 'Core facts feedback'}</h3>
          <ol>
            {feedback.items.map(({ statement, decision, feedback: itemFeedback }, index) => (
              <li key={index}>
                <span>{statement}</span>
                <Badge tone={decision === 'agree' ? 'success' : decision === 'partial' ? 'warning' : 'neutral'}>
                  {feedbackLabels[decision]}
                </Badge>
                {itemFeedback && <p className="cw-clarification-receipt-item-note">{itemFeedback}</p>}
              </li>
            ))}
          </ol>
          {feedback.note && <div className="cw-clarification-receipt-note">
            <strong>{zh ? '补充事实' : 'Additional facts'}</strong>
            <p>{feedback.note}</p>
          </div>}
        </section>
      ) : editing && onSendEdit && onCancelEdit ? <ProjectMessageEditor content={message.content} zh={zh}
        disabled={busy || active} onCancel={onCancelEdit} onSend={onSendEdit} />
        : message.role === 'assistant' && (guidance?.phase === 'clarifying' || (guidance?.phase === 'plan_ready' && guidance.plan))
          ? null
          : <div className="cw-conversation-message">{message.role === 'assistant' ? <AssistantReply content={message.content} fullTextLabel={zh ? '完整回复' : 'Full reply'} /> : message.content}</div>}
      {message.attachments?.length ? <div className="cw-conversation-message-attachments">{message.attachments.map((item, index) => <span key={`${item.filename}-${index}`}>{item.filename}<small>{formatAttachmentByteSize(item.byteSize)}</small></span>)}</div> : null}
      {message.runtimeSkillSample && workspaceId && <RuntimeSkillPreview workspaceId={workspaceId} sample={message.runtimeSkillSample} zh={zh} />}
      {task?.runtimeSkill && task.status === 'failed' && <p className="cw-conversation-task-status" role="alert">
        <strong>{zh ? 'Skill 样片制作失败。' : 'The Skill sample failed.'}</strong>{task.failureReason && <ProductionFailureNote reason={task.failureReason} zh={zh} locale={locale} />}
      </p>}
      {!currentGuidance && guidance?.phase === 'clarifying' && (
        <section className="cw-guidance-summary" aria-label={zh ? '方向澄清摘要' : 'Direction summary'}>
          <header><strong>{zh ? '方向澄清' : 'Creative direction'}</strong><Badge tone="neutral">{zh ? '历史记录' : 'Previous discussion'}</Badge></header>
          <AssistantReply content={message.content}
            summary={guidance.clarifications.length ? guidance.clarifications.map(item => `- ${item.statement}`).join('\n') : undefined}
            fullTextLabel={zh ? '完整回复' : 'Full reply'} />
        </section>
      )}
      {currentGuidance && guidance?.phase === 'clarifying' && <>
        <AssistantReply content={message.content} fullTextLabel={zh ? '完整回复' : 'Full reply'} />
        <ClarificationForm decisionKey={`guidance:${guidance.taskId}`} items={guidance.clarifications} disabled={busy || active} zh={zh} onSubmit={(answers, note) => onSubmitClarifications(guidance.clarifications, answers, note)} />
      </>}
      {!currentGuidance && !showPlan && guidance?.phase === 'plan_ready' && guidance.plan && (
        <PlanReview readOnly analysis={message.content} plan={guidance.plan} disabled confirmed={briefConfirmed} zh={zh} onConfirm={async () => {}} />
      )}
      {showPlan && guidance?.phase === 'plan_ready' && guidance.plan && <PlanReview decisionKey={`guidance:${guidance.taskId}`} analysis={message.content} plan={guidance.plan} disabled={busy || active || Boolean(proposal?.stale) || Boolean(planNeedsClarification)} confirmed={briefConfirmed} zh={zh} onConfirm={async () => { await onConfirmPlan(guidance.taskId); }}
        hasNarrationSample={hasNarrationSample} videoPlan={videoPlan} executionAction={executionAction} onExecute={onExecutePlan ? () => onExecutePlan(guidance.taskId) : undefined} />}
      {proposal && !guidance && <section className="cw-guidance-summary" aria-label={zh ? '简报调整摘要' : 'Brief changes summary'}>
        <header><strong>{zh ? '简报调整' : 'Brief changes'}</strong>{proposal.stale && <Badge tone="neutral">{zh ? '历史版本' : 'Previous version'}</Badge>}</header>
        <dl className="cw-brief-change-summary">{proposal.changes.map(change => <div key={change.field}>
          <dt>{labels[change.field]}</dt><dd>{change.after || '—'}</dd>
        </div>)}</dl>
        <details className="ms-assistant-reply__original"><summary>{zh ? '修改前后对照' : 'Compare changes'}</summary>
          {proposal.changes.map(change => <div key={change.field}><strong>{labels[change.field]}</strong>
            <p>{zh ? '原值' : 'Before'} · {change.before || '—'}</p><p>{zh ? '新值' : 'After'} · {change.after || '—'}</p>
          </div>)}
        </details>
        <ComposerDecisionActions decisionKey={`proposal:${proposal.taskId}`}><Button size="sm" disabled={busy || proposal.stale} onClick={() => void onApply(proposal.taskId)}>{proposal.stale ? (zh ? '基于旧版本' : 'Based on an older version') : (zh ? '应用为简报草稿' : 'Apply to Brief draft')}</Button></ComposerDecisionActions>
      </section>}
      {attachmentCard}
      </div>
      <footer className="cw-conversation-footer">
        <time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString(locale)}>{formatTurnTime(message.createdAt, locale)}</time>
        {showActions && <ActionBarPrimitive.Root className="cw-conversation-actions" hideWhenRunning>
          <ActionBarPrimitive.Copy className="cw-conversation-action" copiedDuration={1800} aria-label={zh ? '复制消息' : 'Copy message'} title={zh ? '复制' : 'Copy'} data-copied-label={zh ? '已复制' : 'Copied'}>
            <span className="cw-conversation-copy-icon cw-conversation-copy-icon--default" aria-hidden="true"><Copy /></span>
            <span className="cw-conversation-copy-icon cw-conversation-copy-icon--success" aria-hidden="true"><Check /></span>
          </ActionBarPrimitive.Copy>
          {message.editable && onEdit && !editing && <button type="button" className="cw-conversation-action"
            aria-label={zh ? '编辑消息' : 'Edit message'} title={zh ? '编辑消息' : 'Edit message'}
            disabled={busy || active} onClick={onEdit}><PencilLine aria-hidden="true" /></button>}
          {message.role === 'assistant' && <ActionBarPrimitive.Reload className="cw-conversation-action"
            aria-label={zh ? '重新分析' : 'Analyze again'} title={zh ? '重新分析' : 'Analyze again'}>
            <RefreshCcw aria-hidden="true" />
          </ActionBarPrimitive.Reload>}
        </ActionBarPrimitive.Root>}
      </footer>
      {task && <TaskProgressTimeline status={task.status} startedAt={task.startedAt} completedAt={task.completedAt} timeline={task.progress ?? []} heading={taskProgressHeading} />}
      {taskEndedLabel && !task?.runtimeSkill && (
        task && retryableStatuses.includes(task.status) && task.failureReason ? (
          <div className="cw-conversation-task-status cw-conversation-task-status--failed" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
            <ProductionFailureNote reason={task.failureReason} zh={zh} locale={locale} />
            {onRetryTask && (
              <Button size="sm" variant="secondary" disabled={busy || active}
                onClick={() => void onRetryTask(task.id).catch(() => undefined)}>
                {zh ? '再次运行' : 'Run again'}
              </Button>
            )}
          </div>
        ) : (
          <div className="cw-conversation-task-status">
            <span>{taskEndedLabel}</span>
            {task && retryableStatuses.includes(task.status) && onRetryTask && <Button size="sm" variant="secondary" disabled={busy || active}
              onClick={() => void onRetryTask(task.id).catch(() => undefined)}>{zh ? '再次运行' : 'Run again'}</Button>}
          </div>
        )
      )}
    </MessagePrimitive.Root>
  );
}

function ProductionFailureNote({ reason, zh, locale }: { reason: string | null | undefined; zh: boolean; locale?: string }) {
  if (!reason) return null;
  const copy = explainFailure(reason);
  const retry = copy.retryAt ? new Date(copy.retryAt).toLocaleString(locale ?? (zh ? 'zh-CN' : 'en-US'), { dateStyle: 'medium', timeStyle: 'short' }) : undefined;
  return (
    <span className="cw-failure-note">
      <strong>{zh ? copy.titleZh : copy.titleEn}</strong>
      <span>{zh ? copy.detailZh : copy.detailEn}</span>
      {retry && <span>{zh ? `额度恢复：${retry}` : `Resets: ${retry}`}</span>}
      {copy.url && <a href={copy.url} target="_blank" rel="noreferrer">{zh ? '打开用量设置' : 'Open usage settings'}</a>}
      <details><summary>{zh ? '原始信息' : 'Original message'}</summary><pre>{reason.slice(0, 800)}</pre></details>
    </span>
  );
}

function ConversationAlignmentStatus({
  alignment,
  conversationVideo,
  executionAction,
  latestPlanTaskId,
  alignmentBusy,
  busy,
  zh,
  onCancel,
  onRetry,
  onReview,
}: {
  alignment: NonNullable<Thread['alignment']>;
  conversationVideo: ConversationVideoRef | null | undefined;
  executionAction?: ConversationExecutionAction;
  latestPlanTaskId?: string;
  alignmentBusy: boolean;
  busy: boolean;
  zh: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onReview?: () => void;
}) {
  return <section id="conversation-alignment-status" className="cw-conversation-video" aria-label={zh ? '字幕与音画对齐' : 'Caption and video alignment'}>
    <header><strong>{alignmentBusy ? (zh ? '正在生成新版视频' : 'Generating revised video')
      : alignment.status === 'completed' ? (alignment.videoVersionId === conversationVideo?.versionId
        ? (conversationVideo?.review?.decision === 'approved' ? (zh ? '字幕与音画对齐已完成，视频已通过' : 'Alignment complete; video approved')
          : (zh ? '新版视频已生成，等待审阅' : 'Revised video ready for review'))
        : (zh ? '历史对齐产物已保存' : 'Historical alignment outputs saved'))
      : (zh ? '新版视频尚未完成' : 'Revised video not completed')}</strong></header>
    <p role="status">{alignment.status === 'completed' && conversationVideo?.review?.decision === 'approved'
      ? (zh ? '下一步准备发布包和平台任务。' : 'Next: prepare the package and platform tasks.')
      : alignment.detail || (zh ? '等待 Mac Runtime 开始对齐。' : 'Waiting for the Mac Runtime.')}</p>
    <div className="ms-row-actions">
      {alignmentBusy && <Button size="sm" disabled={busy || alignment.status === 'cancel_requested'} onClick={onCancel}>{zh ? '取消生成' : 'Cancel generation'}</Button>}
      {!alignmentBusy && alignment.status !== 'completed' && <Button size="sm" disabled={busy} onClick={onRetry}>{zh ? '重新对齐并生成' : 'Retry alignment'}</Button>}
      {alignment.status === 'completed' && executionAction === 'review_video' && latestPlanTaskId && <Button size="sm" onClick={onReview}>{zh ? '审阅新版视频' : 'Review revised video'}</Button>}
    </div>
  </section>;
}

function ProjectMessageEditor({ content, zh, disabled, onCancel, onSend }: {
  content: string;
  zh: boolean;
  disabled: boolean;
  onCancel: () => void;
  onSend: (content: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(content);
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const text = draft.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || !text) return;
    setError('');
    try {
      await onSend(text);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return <form className="cw-message-edit" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape' && !disabled) { event.stopPropagation(); onCancel(); }
  }}>
    <textarea ref={input} className="ms-textarea" value={draft} maxLength={20000}
      rows={Math.min(8, Math.max(1, draft.split('\n').length))} disabled={disabled}
      aria-label={zh ? '编辑消息' : 'Edit message'} onChange={event => setDraft(event.target.value)} />
    <div className="ms-row-actions">
      <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onCancel}>{zh ? '取消' : 'Cancel'}</Button>
      <Button type="submit" size="sm" variant="primary" disabled={disabled || !text}>
        {zh ? '发送' : 'Send'}
      </Button>
    </div>
    {error && <p className="ms-inline-error" role="alert">{error}</p>}
  </form>;
}

function ProjectComposerAction({ activeTask, retryTask, busy, executionAvailable, zh, onControl }: {
  activeTask?: ConversationTask;
  retryTask?: ConversationTask;
  busy: boolean;
  executionAvailable?: boolean;
  zh: boolean;
  onControl: (taskId: string, action: 'cancel' | 'retry') => Promise<void>;
}) {
  const empty = useAuiState(state => state.composer.isEmpty);
  const canSend = useAuiState(state => state.composer.canSend);
  const retry = !activeTask && empty ? retryTask : undefined;
  const cancelling = activeTask?.status === 'cancel_requested';
  const label = activeTask
    ? cancelling ? (zh ? '正在取消…' : 'Cancelling…') : (zh ? '取消运行' : 'Stop run')
    : retry ? (zh ? '再次运行' : 'Run again')
    : executionAvailable ? (zh ? '发送给 AI' : 'Send to AI') : (zh ? '保存项目消息' : 'Save project message');
  const Icon = activeTask ? Square : retry ? RefreshCcw : ArrowUp;
  return <button type={activeTask || retry ? 'button' : 'submit'} className="cw-conversation-send"
    aria-label={label} title={label}
    disabled={busy || (activeTask ? cancelling : retry ? !executionAvailable : empty || !canSend)}
    onClick={activeTask ? () => void onControl(activeTask.id, 'cancel')
      : retry ? () => void onControl(retry.id, 'retry') : undefined}>
    <Icon aria-hidden="true" />
  </button>;
}

export const projectConversationInputId = 'cw-project-conversation-input';

export function ProjectConversation({
  workspaceId,
  projectId,
  onApplied,
  onOpenProduction,
  checklistOpen,
  onChecklistOpenChange,
  planOpen,
  onClosePlan,
  showChecklistNextStep,
  requiresNarration,
  briefRevisions,
  briefGeneration,
  githubSourceUrls,
  githubSelectionPending,
  onSelectGitHubSources,
  onOpenBriefRevision,
  workflowRecordId,
  onWorkflowRecordChange: setWorkflowRecordId,
  onChecklistOutput,
  onMixedProductionChange,
  onStageSummaryChange,
  nextStep,
  projectAudioFiles = [],
}: {
  workspaceId: string;
  projectId: string;
  onApplied: () => Promise<void>;
  onOpenProduction?: () => void;
  checklistOpen: boolean;
  planOpen: boolean;
  onClosePlan: () => void;
  onChecklistOpenChange: (open: boolean) => void;
  showChecklistNextStep?: boolean;
  requiresNarration: boolean;
  briefRevisions: Revision[];
  briefGeneration: number;
  githubSourceUrls: string[];
  githubSelectionPending: boolean;
  onSelectGitHubSources: () => void;
  onOpenBriefRevision: (revisionId: string) => void;
  workflowRecordId: string | null;
  onWorkflowRecordChange: (id: string | null) => void;
  onChecklistOutput: (projectId: string, recordId: string | null) => void;
  onMixedProductionChange: (projectId: string) => Promise<void>;
  onStageSummaryChange?: (projectId: string, summary: {
    brief: boolean;
    draft: boolean;
    production: boolean;
    release: boolean;
    order: Array<'brief' | 'draft' | 'production' | 'release'>;
  }) => void;
  nextStep?: ReactNode;
  projectAudioFiles?: ProjectAudioOption[];
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [data, setData] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState<ConversationMessage | null>(null);
  const [composerError, setComposerError] = useState('');
  const [decisionHost, setDecisionHost] = useState<HTMLDivElement | null>(null);
  const [decisionPending, setDecisionPending] = useState(false);
  const decisionInFlight = useRef(false);
  const [decisionFeedback, setDecisionFeedback] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [videoReviewTarget, setVideoReviewTarget] = useState<Pick<ConversationVideoRef, 'versionId' | 'filename'> | null>(null);
  const [voiceReviewTarget, setVoiceReviewTarget] = useState<Pick<VoicePreview, 'versionId' | 'filename'> | null>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const runtimeSkillMentionId = useId();
  const [runtimeSkillMention, setRuntimeSkillMention] = useState<{ start: number; end: number } | null>(null);
  const [composerDragging, setComposerDragging] = useState(false);
  const [runtimeConnection, setRuntimeConnection] = useState<RuntimeConnectionState | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const conversationFeedRef = useRef<HTMLDivElement>(null);
  const previousScrollTopRef = useRef<number | null>(null);
  const userScrolledAwayRef = useRef(false);
  const root = creatorBase(workspaceId, projectId);
  const base = root + '/messages';
  const approvalKey = 'maxsocial.checklist-approvals.' + root;
  const [approvalHistory, setApprovalHistory] = useState<{ key: string; entries: Record<string, string> } | null>(null);
  const savingWorkflowEvents = useRef(new Set<string>());
  useEffect(() => {
    try {
      setApprovalHistory({ key: approvalKey, entries: JSON.parse(localStorage.getItem(approvalKey) ?? '{}') ?? {} });
    } catch { setApprovalHistory({ key: approvalKey, entries: {} }); }
  }, [approvalKey]);
  async function saveWorkflowEvent(eventKind: NonNullable<ConversationMessage['eventKind']>, identity: string, snapshot: ChecklistSnapshot | MaterialSearchSnapshot | MaterialChoice | { version: string; count: number }) {
    const eventKey = JSON.stringify([root, eventKind, identity]);
    if (savingWorkflowEvents.current.has(eventKey)) return;
    savingWorkflowEvents.current.add(eventKey);
    try {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(eventKey)));
      const hex = Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
      const clientMessageId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
      await creatorCommand(base, { clientMessageId, eventKind, content: JSON.stringify(snapshot) }, crypto.randomUUID());
      await read();
    } finally {
      savingWorkflowEvents.current.delete(eventKey);
    }
  }
  const workflowSnapshots = useMemo(() => (data?.messages ?? []).flatMap((message) => {
    const snapshot = readWorkflowSnapshot(message);
    return snapshot ? [snapshot] : [];
  }), [data?.messages]);
  const checklistOutputId = data?.messages.filter((message) => message.eventKind === 'checklist_confirmed'
    && readWorkflowSnapshot(message)).at(-1)?.id ?? null;
  useEffect(() => {
    if (data) onChecklistOutput(projectId, checklistOutputId);
  }, [data, projectId, checklistOutputId, onChecklistOutput]);
  const searchResults = workflowSnapshots.filter((snapshot): snapshot is MaterialSearchSnapshot => 'requestId' in snapshot);
  const materialReplies = useMemo(() => {
    const replies = new Map<string, string>();
    for (const message of data?.messages ?? []) {
      if (message.role === 'assistant' && message.taskId) replies.set(message.taskId, message.content);
    }
    return replies;
  }, [data?.messages]);
  const materialChoices = (data?.messages ?? []).flatMap((message) => {
    if (message.eventKind !== 'material_choice') return [];
    try { return [JSON.parse(message.content) as MaterialChoice]; } catch { return []; }
  });
  const confirmedVersions = workflowSnapshots.flatMap((snapshot) => 'version' in snapshot ? [snapshot.version] : []);
  const workflowRecord = data?.messages.find(({ id }) => id === workflowRecordId);
  const checklistRecord = workflowRecord && readWorkflowSnapshot(workflowRecord);
  const selectedRedesign = Boolean(workflowRecord?.content.startsWith(shotRedesignPrefix));
  const selectedSearchTask = workflowRecord?.role === 'user'
    ? data?.tasks.find(({ messageId }) => messageId === workflowRecord.id) : undefined;
  const selectedSearchReply = selectedSearchTask?.status === 'completed'
    ? data?.messages.find(({ taskId, role }) => role === 'assistant' && taskId === selectedSearchTask.id) : undefined;
  const selectedSearchResult = searchResults.filter(({ requestId }) => requestId === workflowRecordId).at(-1);
  const selectedMaterialPlan = selectedSearchResult?.items?.map(({ need }) => need)
    ?? (selectedSearchReply ? parseMaterialPlan(selectedSearchReply.content) : null);
  const latestMaterialRequest = data?.messages.filter(({ role, content }) =>
    role === 'user' && content.startsWith(materialSearchPrefix)).at(-1);
  const selectedSearchQuery = selectedSearchResult?.query ?? selectedSearchReply?.content.match(/^(?:关键词|Keywords)[:：] *([a-z0-9][a-z0-9 -]{1,99})$/mi)?.[1]?.trim();
  const historicalDraft = workflowRecord?.role === 'assistant' && isProductionDraft(workflowRecord.content) ? workflowRecord : undefined;
  const activeTask = data?.tasks.find(task => activeStatuses.includes(task.status));
  const active = Boolean(activeTask);
  const latestRequest = data?.messages.filter(message => message.role === 'user').at(-1);
  const latestAttempt = data?.tasks.find(task => task.messageId === latestRequest?.id);
  const retryTask = latestAttempt && retryableStatuses.includes(latestAttempt.status) ? latestAttempt : undefined;
  const visibleMessages = useMemo(() => {
    if (!data) return [];
    const latestConfirmed = briefRevisions
      .filter((revision) => Boolean(revision.confirmedAt))
      .sort((a, b) => b.ordinal - a.ordinal)[0];
    const briefConfirmations: ConversationMessage[] = briefRevisions.flatMap((revision) => revision.confirmedAt ? [{
      id: 'brief-confirmed:' + revision.id, role: 'system', content: '[brief-confirmed]',
      createdAt: revision.confirmedAt, automated: true, taskId: null,
      briefConfirmation: {
        revisionId: revision.id,
        ordinal: revision.ordinal,
        revision,
        isLatest: revision.id === latestConfirmed?.id,
        latestOrdinal: latestConfirmed?.ordinal,
      },
    }] : []);
    const video = data.conversationVideo;
    const videoMessage: ConversationMessage[] = video ? [{
      id: 'conversation-video:' + video.versionId, role: 'system', content: video.filename,
      createdAt: video.createdAt, automated: true, taskId: null,
    }] : [];
    const messages = visibleConversationMessages([...videoMessage, ...data.messages, ...briefConfirmations], data.tasks,
      approvalHistory?.key === approvalKey ? approvalHistory.entries : {});
    const timeline = buildConversationTimeline(messages, {
      alignment: data.alignment ? { taskId: data.alignment.taskId, createdAt: data.alignment.createdAt } : null,
      release: data.release ? { packageId: data.release.packageId, createdAt: data.release.createdAt } : null,
    });
    return pendingUserMessage ? [...timeline, pendingUserMessage] : timeline;
  }, [data, approvalHistory, approvalKey, briefRevisions, pendingUserMessage]);
  const chatActive = Boolean(data?.tasks.some((task) => !task.runtimeSkill && task.status !== 'cancel_requested' && activeStatuses.includes(task.status)
    && visibleMessages.some((message) => !message.content.startsWith(materialSearchPrefix) && !message.content.startsWith(shotRedesignPrefix)
      && (message.id === task.messageId || message.taskId === task.id))));
  const threadLoaded = data !== null;
  const executionAvailable = data?.executionAvailable;
  const latestClarification = data?.guidance.find((guidance) => guidance.phase === 'clarifying');
  const clarificationIndex = data?.messages.findIndex((message) => message.role === 'assistant'
    && message.taskId === latestClarification?.taskId) ?? -1;
  const clarificationSubmission = latestClarification && clarificationIndex >= 0
    ? data?.messages.slice(clarificationIndex + 1).filter(
      (message) => message.role === 'user' && readClarificationFeedback(message.content)).at(-1)
    : undefined;
  const clarificationFeedback = clarificationSubmission && readClarificationFeedback(clarificationSubmission.content);
  const enforceClarification = data?.guidance[0]?.phase === 'clarifying'
    || Boolean(clarificationSubmission?.content.startsWith(clarificationReviewPrefix));
  const mixedTask = data?.mixedProduction;
  const mixedActive = Boolean(mixedTask && activeStatuses.includes(mixedTask.status));
  const mixedRoute = mixedTask?.route;
  const mixedRouteLabel = mixedRoute
    ? (zh ? 'GitHub 榜单视频' : 'GitHub Trending Video') + ' ' + mixedRoute.skillRevision.slice(0, 8)
      + ' · ' + (mixedRoute.templateName ?? (zh ? '混合来源精选' : 'Mixed-source showcase')) + ' ' + mixedRoute.templateVersion
    : null;
  const mixedTaskId = mixedTask?.id;
  const mixedStatus = mixedTask?.status;
  useEffect(() => {
    if (mixedTaskId) void onMixedProductionChange(projectId).catch(cause => setError((cause as Error).message));
  }, [mixedTaskId, mixedStatus, onMixedProductionChange, projectId]);

  const remotionTask = data?.tasks.find(task => task.remotionProduction);
  const remotionTaskId = remotionTask?.id;
  const remotionStatus = remotionTask?.status;
  const projectGeneration = data?.generation;
  useEffect(() => {
    // Sources and approved native renders also advance the outer project workspace.
    if (projectGeneration !== undefined) void onMixedProductionChange(projectId).catch(cause => setError((cause as Error).message));
  }, [projectGeneration, remotionTaskId, remotionStatus, onMixedProductionChange, projectId]);

  const materialRevisionInProgress = Boolean(mixedTask?.materialRevision && mixedTask.status !== 'completed');
  const latestSubstantiveInput = data?.messages.filter(message => message.role === 'user' && !message.interaction).at(-1);
  const currentVideoIsLatest = !latestSubstantiveInput || Boolean(data?.conversationVideo &&
    Date.parse(data.conversationVideo.createdAt) > Date.parse(latestSubstantiveInput.createdAt));
  const reviewReady = !materialRevisionInProgress && currentVideoIsLatest && Boolean(data?.conversationVideo?.finalCandidate || data?.release?.current);
  const clarificationPending = Boolean(!reviewReady && enforceClarification && latestClarification && (!clarificationFeedback
    || clarificationFeedback.items.length !== latestClarification.clarifications.length
    || !clarificationFeedback.items.every((item, index) => item.decision === 'agree'
      && item.statement === latestClarification.clarifications[index].statement)));
  const clarificationTask = data?.tasks.find((task) => task.messageId === clarificationSubmission?.id);
  const latestGuidance = clarificationPending ? latestClarification : data?.guidance[0];
  const latestPlan = data?.guidance.find((guidance) => guidance.phase === 'plan_ready' && guidance.plan
    && (!enforceClarification || (clarificationSubmission && data.messages.some((message) =>
      message.taskId === guidance.taskId && message.role === 'assistant'
      && data.messages.indexOf(message) > data.messages.indexOf(clarificationSubmission)))));
  const latestProposal = data?.proposals.find(proposal => proposal.taskId === latestPlan?.taskId);
  const latestPlanConfirmed = isConversationPlanConfirmed(Boolean(data?.briefConfirmed), latestProposal);
  const executionAction = latestPlan?.plan ? conversationExecutionAction(latestPlan.plan,
    data?.messages.flatMap(message => message.voicePreview ? [message.voicePreview] : []) ?? [],
    Boolean(data?.alignment?.status === 'completed' && data.alignment.videoVersionId === data.conversationVideo?.versionId),
    data?.conversationVideo?.review?.decision === 'approved', Boolean(data?.release?.current),
    Boolean(data?.videoResearch?.some(item => item.taskId === latestPlan?.taskId))) : undefined;
  const alignmentBusy = Boolean(data?.alignment && activeStatuses.includes(data.alignment.status));
  const decisionCandidates: ConversationDecision[] = [];
  for (const research of data?.videoResearch ?? []) {
    const message = data?.messages.find(item => item.role === 'assistant' && item.taskId === research.taskId);
    if (research.canApprove && message) decisionCandidates.push({ key: `draft:${research.taskId}:${research.revisionId}`,
      messageId: message.id, createdAt: message.createdAt,
      title: research.videoDraft?.voiceMode === 'none' ? (zh ? '确认画面文字和样式' : 'Review on-screen text and style') : (zh ? '确认口播和样式' : 'Review narration and style'),
      detail: research.creativeSkill ? research.creativeSkill.style.name : research.template ? research.template.name : undefined });
  }
  const videoDecision = data?.conversationVideo;
  const videoReleaseReady = Boolean(videoDecision?.review?.decision === 'approved' && data?.release?.current);
  if (videoDecision && !materialRevisionInProgress && !videoReleaseReady) decisionCandidates.push({ key: `video:${videoDecision.versionId}`,
    createdAt: videoDecision.createdAt, title: zh ? '审阅当前成片' : 'Review current video', detail: videoDecision.filename });
  for (const message of data?.messages ?? []) {
    if (message.voicePreview && message.voicePreview.reviewStatus !== 'superseded') decisionCandidates.push({
      key: `voice:${message.voicePreview.versionId}`, messageId: message.id, createdAt: message.createdAt,
      title: zh ? '审听配音并继续' : 'Review narration and continue' });
    const guidance = data?.guidance.find(item => item.taskId === message.taskId);
    if (!reviewReady && guidance && (guidance.taskId === latestGuidance?.taskId || guidance.taskId === latestPlan?.taskId)
      && (guidance.phase === 'clarifying' || guidance.plan)) decisionCandidates.push({ key: `guidance:${guidance.taskId}`,
      messageId: message.id, createdAt: message.createdAt, title: guidance.phase === 'clarifying'
        ? (zh ? '确认创作方向' : 'Confirm direction') : (zh ? '确认方案并继续' : 'Confirm plan and continue') });
    const proposal = data?.proposals.find(item => item.taskId === message.taskId);
    if (proposal && !proposal.stale && !guidance) decisionCandidates.push({ key: `proposal:${proposal.taskId}`,
      messageId: message.id, createdAt: message.createdAt, title: zh ? '确认简报调整' : 'Review brief changes' });
  }
  const mixedAnchor = data?.messages.filter(item => item.role === 'assistant').at(-1);
  if (data?.mixedSourceApproval?.canConfirm && mixedAnchor) decisionCandidates.push({ key: `mixed:${data.mixedSourceApproval.revisionId}`,
    messageId: mixedAnchor.id, createdAt: mixedAnchor.createdAt, title: zh ? '确认口播和样式' : 'Review narration and style' });
  const currentDecision = currentConversationDecision(decisionCandidates, data?.messages ?? []);
  const currentDecisionRef = useRef<string | null>(null);
  currentDecisionRef.current = currentDecision?.key ?? null;
  const dockDecision = !busy && !active && !alignmentBusy && !decisionPending && !decisionFeedback && !videoReviewTarget && !voiceReviewTarget
    && currentDecision ? currentDecision : null;
  async function executeDecision(key: string, action: () => Promise<unknown>) {
    if (decisionInFlight.current || key !== currentDecisionRef.current) return;
    decisionInFlight.current = true;
    setDecisionPending(true);
    setComposerError('');
    try {
      await action();
    } catch (cause) {
      setComposerError((cause as Error).message);
    } finally {
      decisionInFlight.current = false;
      setDecisionPending(false);
    }
  }
  const previousProductionDraft = visibleMessages.filter((message) => message.role === 'assistant' && isProductionDraft(message.content)).at(-1);
  const latestChecklistRequest = data?.messages.filter((message) => message.role === 'user'
    && isProductionDraftRequest(message.content)).at(-1);
  const checklistTask = data?.tasks.find((task) => task.messageId === latestChecklistRequest?.id);
  const checklistPending = checklistTask && activeStatuses.includes(checklistTask.status);
  const latestDraftReply = checklistTask?.status === 'completed'
    ? data?.messages.find((message) => message.role === 'assistant' && message.taskId === checklistTask.id)
    : undefined;
  const productionDraft = latestDraftReply ?? previousProductionDraft;
  const checklistReady = Boolean(productionDraft && isProductionDraft(productionDraft.content));
  const lastMessage = data?.messages.filter((message) => message.role === 'user' || message.role === 'assistant').at(-1);
  const savedMessage = lastMessage?.savedOnly && !data?.tasks.some((task) => task.messageId === lastMessage.id)
    ? lastMessage : undefined;
  const connecting = !executionAvailable && (!runtimeConnection || ['checking', 'connecting', 'waiting'].includes(runtimeConnection.mode));

  const latestBriefAnchorId = useMemo(() => {
    const confirmedMsg = visibleMessages.filter((item) => item.briefConfirmation).at(-1);
    if (confirmedMsg) return confirmedMsg.id;
    const planMsg = latestPlan ? visibleMessages.filter((item) => item.taskId === latestPlan.taskId).at(-1) : undefined;
    if (planMsg) return planMsg.id;
    return visibleMessages.find((item) => item.role === 'assistant')?.id ?? null;
  }, [visibleMessages, latestPlan]);
  const latestDraftAnchorTaskId = useMemo(
    () => data?.videoResearch?.filter((item) => item.videoDraft || item.template).at(-1)?.taskId ?? null,
    [data?.videoResearch]
  );
  const latestProductionAnchorMessageId = useMemo(() => {
    const prodTask = data?.tasks.filter((item) => item.remotionProduction).at(-1);
    return prodTask?.messageId ?? null;
  }, [data?.tasks]);
  const stageOrder = useMemo<Array<'brief' | 'draft' | 'production' | 'release'>>(() => {
    const defaultOrder: Array<'brief' | 'draft' | 'production' | 'release'> = ['brief', 'draft', 'production', 'release'];
    const positions = new Map<'brief' | 'draft' | 'production' | 'release', number>();
    visibleMessages.forEach((item, index) => {
      if (item.id === latestBriefAnchorId) positions.set('brief', index);
      if (latestDraftAnchorTaskId && item.role === 'assistant' && item.taskId === latestDraftAnchorTaskId) {
        positions.set('draft', index);
      }
      if (data?.conversationVideo && item.id === 'conversation-video:' + data.conversationVideo.versionId) {
        positions.set('production', index);
      } else if (!data?.conversationVideo && latestProductionAnchorMessageId && item.id === latestProductionAnchorMessageId) {
        positions.set('production', index);
      }
      if (item.timelineCard === 'release' && data?.release?.current) {
        positions.set('release', index);
      }
    });
    if (!positions.has('draft') && data?.mixedSourceApproval) positions.set('draft', visibleMessages.length);
    if (!positions.has('production') && mixedTask) positions.set('production', visibleMessages.length + 1);
    const anchored = defaultOrder.filter((key) => positions.has(key))
      .sort((left, right) => (positions.get(left)! - positions.get(right)!));
    const unanchored = defaultOrder.filter((key) => !positions.has(key));
    return [...anchored, ...unanchored];
  }, [visibleMessages, latestBriefAnchorId, latestDraftAnchorTaskId, latestProductionAnchorMessageId, data?.conversationVideo, data?.release?.current, data?.mixedSourceApproval, mixedTask]);
  useEffect(() => {
    if (!data || !onStageSummaryChange) return;
    onStageSummaryChange(projectId, {
      brief: Boolean(latestBriefAnchorId),
      draft: Boolean(latestDraftAnchorTaskId || data.mixedSourceApproval),
      production: Boolean(data.conversationVideo || latestProductionAnchorMessageId || mixedTask),
      release: Boolean(data.release?.current),
      order: stageOrder
    });
  }, [data, projectId, latestBriefAnchorId, latestDraftAnchorTaskId, latestProductionAnchorMessageId, mixedTask, stageOrder, onStageSummaryChange]);

  const updateScrollToBottomVisibility = useCallback((viewport: HTMLDivElement, userMovedUp = false) => {
    const distanceFromBottom = Math.max(0, viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop);
    const scrollable = viewport.scrollHeight > viewport.clientHeight + 1;

    if (userMovedUp && distanceFromBottom > scrollToBottomHideDistance) {
      userScrolledAwayRef.current = true;
    }

    setShowScrollToBottom((visible) => {
      if (!scrollable || distanceFromBottom <= scrollToBottomHideDistance) {
        userScrolledAwayRef.current = false;
        return false;
      }

      if (visible) return true;
      return userScrolledAwayRef.current && distanceFromBottom >= scrollToBottomShowDistance;
    });
  }, []);

  const handleConversationScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const viewport = event.currentTarget;
    const previousScrollTop = previousScrollTopRef.current;
    const userMovedUp = previousScrollTop !== null && viewport.scrollTop < previousScrollTop - 1;
    previousScrollTopRef.current = viewport.scrollTop;
    updateScrollToBottomVisibility(viewport, userMovedUp);
  }, [updateScrollToBottomVisibility]);

  useEffect(() => {
    setShowScrollToBottom(false);
    userScrolledAwayRef.current = false;
    previousScrollTopRef.current = null;
  }, [projectId]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const viewport = conversationFeedRef.current;
      if (!viewport) return;
      previousScrollTopRef.current = viewport.scrollTop;
      updateScrollToBottomVisibility(viewport);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, data?.briefConfirmed, data?.generation, data?.messages.length, latestGuidance?.taskId, updateScrollToBottomVisibility]);

  const read = useCallback(async () => {
    try {
      const value = await apiRequest<Thread>(base);
      setData(value);
      setError('');
      return value;
    } catch (caught) {
      setError((caught as Error).message);
      throw caught;
    }
  }, [base]);

  useEffect(() => {
    let live = true;
    async function refresh() {
      if (!live) return;
      await read().catch(() => undefined);
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), active || alignmentBusy || mixedActive ? 1500 : executionAvailable === false ? 3000 : 12000);
    return () => { live = false; window.clearInterval(timer); };
  }, [active, alignmentBusy, mixedActive, executionAvailable, briefGeneration, read]);

  const waitForRuntime = useCallback(async (cancelled: () => boolean = () => false) => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      if (cancelled()) return false;
      const current = await read().catch(() => null);
      if (current?.executionAvailable) {
        setRuntimeConnection(null);
        return true;
      }
    }
    return false;
  }, [read]);

  const connectCurrentRuntime = useCallback(async () => {
    const desktop = getMaxSocialDesktop();
    const sessionToken = getStoredAuthToken();
    if (!desktop || !sessionToken) {
      setRuntimeConnection({
        mode: 'browser',
        detail: zh
          ? '网页版不能直接控制本机进程。请在 MaxSocial Mac 客户端打开当前作品，或前往设置连接。'
          : 'The browser cannot control a local process. Open this work in MaxSocial for Mac, or connect it in Settings.'
      });
      return;
    }
    setRuntimeConnection({ mode: 'connecting', detail: zh ? '正在将本机 Runtime 连接到当前工作区…' : 'Connecting the local Runtime to this workspace…' });
    try {
      const result = await desktop.runtime.setup({ apiUrl: getApiBaseUrl(), sessionToken, workspaceId });
      if (!result.ok) throw new Error(result.message);
      setRuntimeConnection({ mode: 'waiting', detail: zh ? 'Runtime 已启动，正在等待首次心跳…' : 'The Runtime started. Waiting for its first heartbeat…' });
      if (!await waitForRuntime()) {
        setRuntimeConnection({ mode: 'unavailable', detail: zh ? 'Runtime 已启动，但还没有上报可用的 AI 对话能力。' : 'The Runtime started but has not reported an available AI conversation executor.' });
      }
    } catch (caught) {
      setRuntimeConnection({ mode: 'error', detail: caught instanceof Error ? caught.message : (zh ? 'Runtime 连接失败。' : 'Runtime connection failed.') });
    }
  }, [waitForRuntime, workspaceId, zh]);

  useEffect(() => {
    if (!threadLoaded || executionAvailable) {
      setRuntimeConnection(null);
      return;
    }
    let cancelled = false;
    const isCancelled = () => cancelled;

    void (async () => {
      setRuntimeConnection({ mode: 'checking', detail: zh ? '正在检查本机 Runtime…' : 'Checking the local Runtime…' });
      const readiness = await getLocalRuntimeReadiness(workspaceId).catch(() => null);
      if (cancelled) return;
      const reason = runtimeUnavailableReason(readiness?.blockers ?? [], zh);
      const desktop = getMaxSocialDesktop();
      if (!desktop) {
        setRuntimeConnection({
          mode: 'browser',
          detail: `${reason} ${zh ? '网页版无法直接发现或启动本机进程。' : 'A browser tab cannot directly discover or start a local process.'}`
        });
        return;
      }
      try {
        const status = await desktop.runtime.status();
        if (cancelled) return;
        const action = desktopRuntimeConnectionAction(status, { apiUrl: getApiBaseUrl(), workspaceId });
        if (action === 'switch') {
          setRuntimeConnection({
            mode: 'switch',
            detail: zh
              ? `已发现本机 Runtime，但它连接到${status.workspaceId === workspaceId ? '另一个服务地址' : '另一个工作区'}。切换前会安全停止旧连接。`
              : `A local Runtime was found, but it is connected to ${status.workspaceId === workspaceId ? 'another server' : 'another workspace'}. The old connection will be stopped before switching.`
          });
          return;
        }
        if (action === 'setup' || action === 'start') {
          const sessionToken = getStoredAuthToken();
          if (!sessionToken) throw new Error(zh ? '登录状态已失效，请重新登录。' : 'Your session expired. Sign in again.');
          setRuntimeConnection({ mode: 'connecting', detail: zh ? '已发现 MaxSocial Mac，正在自动连接 Runtime…' : 'MaxSocial for Mac was found. Connecting the Runtime…' });
          const result = action === 'setup'
            ? await desktop.runtime.setup({ apiUrl: getApiBaseUrl(), sessionToken, workspaceId })
            : await desktop.runtime.start();
          if (!result.ok) throw new Error(result.message);
        }
        setRuntimeConnection({ mode: 'waiting', detail: zh ? '已发现本机 Runtime，正在等待心跳…' : 'The local Runtime was found. Waiting for its heartbeat…' });
        if (!await waitForRuntime(isCancelled) && !cancelled) {
          const latest = await getLocalRuntimeReadiness(workspaceId).catch(() => null);
          if (!cancelled) setRuntimeConnection({ mode: 'unavailable', detail: runtimeUnavailableReason(latest?.blockers ?? [], zh) });
        }
      } catch (caught) {
        if (!cancelled) setRuntimeConnection({ mode: 'error', detail: caught instanceof Error ? caught.message : reason });
      }
    })();

    return () => { cancelled = true; };
  }, [executionAvailable, threadLoaded, waitForRuntime, workspaceId, zh]);

  async function send(content: string, respond: boolean, attachments: MaxSocialPendingAttachment[] = [], videoReviewVersionId?: string, voiceReviewVersionId?: string) {
    if ((videoReviewVersionId || voiceReviewVersionId) && (!content.trim() || content.trim().length > 2000)) {
      const message = zh ? '请填写 1–2000 字的修改意见。' : 'Enter 1–2000 characters of feedback.';
      setComposerError(message);
      throw new Error(message);
    }
    const trimmed = content.trim() || (attachments.length
      ? (zh ? `请读取附件并继续当前项目：${attachments.map((item) => item.filename).join('、')}` : `Read the attachments and continue the current project: ${attachments.map((item) => item.filename).join(', ')}`)
      : '');
    if (!trimmed) return;
    if (busy || active) throw new Error(zh ? '请等待当前 AI 分析完成后再发送。' : 'Wait for the current AI analysis to finish before sending.');
    setBusy(true);
    setError('');
    setComposerError('');
    const clientMessageId = crypto.randomUUID();
    setPendingUserMessage({
      id: `pending:${clientMessageId}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
      taskId: null,
      automated: false,
      attachments: attachments.map((item) => ({ filename: item.filename, contentType: item.contentType, byteSize: item.byteSize }))
    });
    requestAnimationFrame(() => {
      const feed = conversationFeedRef.current;
      if (feed) feed.scrollTop = feed.scrollHeight;
    });
    try {
      const uploaded = await Promise.all(attachments.map((item) => item.content !== undefined
        ? createAgentTextAttachment({ workspaceId, filename: item.filename, contentType: 'text/plain', content: item.content })
        : item.videoFile ? createAgentVideoAttachment({ workspaceId, filename: item.filename, contentType: item.contentType, file: item.videoFile })
        : createAgentFileAttachment({ workspaceId, filename: item.filename, contentType: item.contentType, contentBase64: item.contentBase64 ?? '' })));
      const attachmentIds = uploaded.map((item) => item.id);
      await apiRequest(base, { method: 'POST', timeoutMs: 135_000, headers: { 'Idempotency-Key': clientMessageId },
        body: { content: trimmed, respond, clientMessageId, ...(attachmentIds.length ? { attachmentIds } : {}),
          ...(videoReviewVersionId ? { videoReviewVersionId } : {}), ...(voiceReviewVersionId ? { voiceReviewVersionId } : {}) } });
      await read();
      setDecisionFeedback(null);
    } catch (caught) {
      setComposerError((caught as Error).message);
      throw caught;
    } finally {
      setPendingUserMessage(null);
      setBusy(false);
    }
  }

  async function resendEdit(messageId: string, content: string) {
    if (!data?.conversationId || active || busy) return;
    const clientMessageId = crypto.randomUUID();
    setBusy(true);
    try {
      await apiRequest(base, { method: 'POST', timeoutMs: 135_000, headers: { 'Idempotency-Key': clientMessageId },
        body: { content, respond: true, clientMessageId, edit: { messageId, conversationId: data.conversationId } } });
      setEditingMessageId(null);
      await read();
    } finally {
      setBusy(false);
    }
  }

  async function requestProductionDraft() {
    if (githubSelectionPending) {
      onSelectGitHubSources();
      return;
    }
    if (!executionAvailable || busy || active || clarificationPending) return;
    const fullScript = !requiresNarration ? '' : zh
      ? '\n这次需要完整口播初稿。请一次写完开场、正文和结尾，按完整讲述的顺序组织，段落之间要衔接。把口播放在分镜前，使用独立四级 Markdown 标题 #### script-opening、#### script-main-1、#### script-main-2（若分镜多于 3 个则再加 #### script-main-3）、#### script-ending。用这些标题替代单独的开场口播加粗标题。各段写可直接录制的文字。分镜放在独立的 ### 分镜草稿 下。'
      : '\nFor this video, draft the full narration in one pass, with smooth transitions. Put it before the shots under separate Markdown headings #### script-opening, #### script-main-1, #### script-main-2 (add #### script-main-3 for four shots), and #### script-ending. Use these instead of a standalone bold opening label. Write recordable text. Put the shots under a separate ### Shot drafts heading.';
    const repos = githubSourceUrls.length === 5 ? (zh
      ? '\n按项目来源中已确认的仓库名次倒序撰写口播和分镜。为每个相关镜头标注对应仓库及所需页面。'
      : '\nUse the ranked project sources in reverse order. Tie each relevant shot to its repository and required page.') : '';
    await send(productionDraftRequest[zh ? 'zh' : 'en'] + fullScript + repos, true).catch(() => undefined);
  }

  async function resumeSavedMessage(messageId: string) {
    if (busy || active) return;
    setBusy(true);
    setError('');
    try {
      await creatorCommand(base + '/' + encodeURIComponent(messageId) + '/respond', {}, crypto.randomUUID());
      await read();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (zh ? '暂时无法继续分析，请重试。' : 'Could not start the analysis. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function apply(taskId: string) {
    if (!data || busy || clarificationPending) return;
    setBusy(true);
    setError('');
    try {
      await creatorCommand(root + '/copilot-proposals/' + taskId + '/apply', { expectedGeneration: data.generation }, crypto.randomUUID());
      await read();
      await onApplied();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitClarifications(items: Clarification[], answers: ClarificationAnswers, note: string) {
    const rows = items.map(({ id, statement }) => {
      const { decision, feedback } = answers[id];
      return { id, statement, decision, ...(decision !== 'agree' && feedback?.trim() ? { feedback: feedback.trim() } : {}) };
    });
    const revise = rows.some(({ decision }) => decision !== 'agree');
    const instruction = revise
      ? (zh ? '必须返回 guidance.phase=clarifying，请用户再次确认。保留已认同的事实；对部分认同的条目按意见修改，对不认同的条目按用户输入重写，未填写意见就给出一个不同方向。只在 clarifications 列出需要重新确认的条目；不生成计划或简报修改。'
        : 'Return guidance.phase=clarifying for another confirmation. Keep agreed facts. Revise partial agreements using the feedback and replace rejected directions using the feedback or propose a different direction when blank. Include only items needing reconfirmation. Do not produce a plan or Brief changes.')
      : (zh ? '本轮每项均已认同。沿用此前已确认的事实，生成完整创作计划（plan_ready）。如果补充说明引入需要确认的新事实，先返回 clarifying。'
        : 'Every item in this round is approved. Use previously approved facts and draft the complete plan (plan_ready). If the note introduces new facts needing confirmation, return clarifying first.');
    const content = clarificationReviewPrefix + JSON.stringify({ items: rows, note: note.trim() }) + '\n\n' + instruction;
    await send(content, true);
  }

  async function confirmPlan(taskId: string, throwOnError = false) {
    if (!data || busy || active || clarificationPending) return false;
    setBusy(true);
    setError('');
    try {
      let current = await creatorContext(workspaceId, projectId);
      const proposal = data.proposals.find((item) => item.taskId === taskId);
      if (proposal?.stale) throw Error(zh ? '这份计划基于旧版本，请让 AI 重新分析。' : 'This plan is based on an older version. Ask AI to analyze again.');
      if (proposal && !proposal.applied) {
        await creatorCommand(root + '/copilot-proposals/' + taskId + '/apply', { expectedGeneration: current.project.generation }, crypto.randomUUID());
        current = await creatorContext(workspaceId, projectId);
      }
      const brief = current.project.headRevision.brief;
      if (!brief.objective || !brief.audience || !brief.coreArgument) throw Error(zh ? '计划还缺少目标、受众或核心观点，请继续对话补全。' : 'The plan still needs an objective, audience, or core argument. Continue the conversation first.');
      if (current.project.confirmedRevisionId !== current.project.headRevisionId) {
        await creatorCommand(root + `/revisions/${current.project.headRevisionId}/confirm`, {
          expectedGeneration: current.project.generation,
          expectedDigest: current.project.headRevision.contentDigest,
          reason: '用户确认 AI 澄清后的完整创作计划',
        }, crypto.randomUUID());
      }
      await onApplied();
      await read();
      return true;
    } catch (caught) {
      const message = caught instanceof Error && caught.message ? caught.message : (zh ? '方案未能确认，请重试。' : 'Could not confirm the plan.');
      setError(message);
      if (throwOnError) throw Error(message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function executeConfirmedPlan(taskId: string) {
    if (!data || busy || active || clarificationPending || taskId !== latestPlan?.taskId || !latestPlanConfirmed) return;
    if (data.proposals.find(item => item.taskId === taskId)?.stale) {
      setComposerError(zh ? '这份计划基于旧版本，请让 AI 重新分析。' : 'This plan is based on an older version. Ask AI to analyze again.');
      return;
    }
    if (executionAction === 'production') {
      // A video plan has no recipe drawer to open: if a producible draft is already ready for approval,
      // launch production directly instead of scrolling back to the same plan dock; otherwise draft it first.
      if (!requiresNarration) { onOpenProduction?.(); return; }
      const approvableDraft = data.videoResearch?.filter(research => research.canApprove).at(-1);
      if (approvableDraft) {
        onClosePlan();
        await approveRemotionDraft(approvableDraft);
        return;
      }
      const recoverableDraft = data.videoResearch?.filter(research => Boolean(research.reviewRecovery)).at(-1);
      if (recoverableDraft?.reviewRecovery) {
        onClosePlan();
        await approveRemotionDraft(recoverableDraft, undefined, undefined, undefined, true);
        return;
      }
      const existingDraft = data.videoResearch?.filter(research => Boolean(research.videoDraft)).at(-1);
      if (existingDraft) {
        const blocker = existingDraft.approvalBlocker
          || (!existingDraft.productionStatus ? existingDraft.videoDraft?.productionRoute?.missing : undefined)
          || (existingDraft.productionStatus === 'completed'
            ? (zh ? '该草稿已完成一轮渲染，请在草稿卡片中选择重新制作或修改口播。' : 'This draft already has a completed render. Re-render or revise it from the draft card.')
            : (zh ? '当前无法直接进入成片制作与发布，请先在「设置 → 设备与执行服务」确认本地视频制作 Runtime 已在线并启用模板/Skill。' : 'Cannot start video production yet. Please check your local Runtime and video template/Skill in Settings.'));
        setComposerError(blocker);
        onClosePlan();
        requestAnimationFrame(() => {
          const card = document.getElementById('conversation-stage-draft');
          card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
        return;
      }
      await send(zh ? '按已确认方案生成可制作的口播与视觉脚本草稿，准备进入成片制作。' : 'Draft the producible narration and visual script from the approved plan so we can start production.', true);
      return;
    }
    if (executionAction === 'prepare_release') {
      if (data.conversationVideo) await prepareVideoRelease(data.conversationVideo.versionId);
      return;
    }
    if (executionAction === 'review_release') {
      onClosePlan();
      requestAnimationFrame(() => {
        const card = document.getElementById('conversation-release');
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' }); card?.focus({ preventScroll: true });
      });
      return;
    }
    if (executionAction === 'align_video') {
      const voice = data.messages.filter(item => item.voicePreview?.importKind === 'narration_full'
        && item.voicePreview.reviewStatus === 'approved').at(-1)?.voicePreview;
      if (voice) await generateAlignedVideo(voice.versionId);
      return;
    }
    if (executionAction === 'review_video') {
      onClosePlan();
      requestAnimationFrame(() => {
        const card = document.getElementById('conversation-current-video');
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' }); card?.focus({ preventScroll: true });
      });
      return;
    }
    if (executionAction === 'review_narration') {
      const voice = data.messages.filter(item => item.voicePreview?.importKind === 'narration_full'
        && item.voicePreview.reviewStatus !== 'superseded').at(-1)?.voicePreview;
      onClosePlan();
      const card = voice && document.getElementById('conversation-voice-' + voice.versionId);
      requestAnimationFrame(() => {
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        card?.focus({ preventScroll: true });
      });
      return;
    }
    if (!await confirmPlan(taskId)) return;
    await send('/配音', false);
  }

  async function revoiceCurrentVideo(voiceId?: string, voiceName?: string) {
    if (busy || alignmentBusy) return;
    setBusy(true); setComposerError('');
    try {
      await creatorCommand(root + '/revoice', {
        confirmation: 'REVOICE_CURRENT_VIDEO',
        ...(voiceId?.trim() ? { voiceId: voiceId.trim() } : {}),
        ...(voiceName?.trim() ? { voiceName: voiceName.trim() } : {})
      }, crypto.randomUUID());
      await read();
    } catch (cause) { setComposerError((cause as Error).message); throw cause; }
    finally { setBusy(false); }
  }

  async function prepareVideoRelease(versionId: string, testOnly = false, platforms?: string[]) {
    if (busy || alignmentBusy) return;
    setBusy(true); setComposerError('');
    try {
      await creatorCommand(root + `/video-versions/${versionId}/prepare-release`, {
        confirmation: 'PREPARE_RELEASE_WITHOUT_PUBLISHING',
        ...(testOnly ? { testOnly } : {}),
        ...(platforms?.length ? { platforms } : {})
      }, crypto.randomUUID());
      await read();
    } catch (cause) { setComposerError((cause as Error).message); throw cause; }
    finally { setBusy(false); }
  }

  async function generateAlignedVideo(versionId: string) {
    if (busy || alignmentBusy) return;
    setBusy(true); setComposerError('');
    try {
      await creatorCommand(root + `/voice-previews/${versionId}/align`, { confirmation: 'ALIGN_APPROVED_NARRATION' }, crypto.randomUUID());
      await read();
    } catch (cause) { setComposerError((cause as Error).message); throw cause; }
    finally { setBusy(false); }
  }

  async function reviseMixedSource(revisionId: string, templateId: string, script: string[]) {
    if (busy) return;
    setBusy(true);
    setComposerError('');
    try {
      await creatorCommand(root + '/mixed-source-draft', { revisionId, templateId, script }, crypto.randomUUID());
      await read();
    } catch (cause) {
      setComposerError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function approveMixedSource(revisionId: string) {
    if (busy) return;
    setBusy(true);
    setComposerError('');
    try {
      await creatorCommand(root + '/mixed-source-approval',
        { revisionId, narrationConfirmed: true, styleConfirmed: true }, crypto.randomUUID());
      await read();
    } catch (cause) {
      setComposerError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function approveRemotionDraft(draft: VideoResearch, targetTemplate?: RemotionTemplateChoice, shotRevision?: RemotionShotRevision, style?: RemotionStyleChoice, recoverReview = false, soundDesign?: SoundDesignOption) {
    const restyling = Boolean(targetTemplate && draft.restyle);
    const recovering = Boolean(recoverReview && draft.reviewRecovery);
    const revisionId = recovering ? draft.reviewRecovery?.revisionId : restyling ? draft.restyle?.revisionId : draft.revisionId;
    if (!revisionId || (recovering ? !draft.reviewRecovery : restyling ? !draft.restyle : !draft.canApprove)) return;
    const reuseVoiceFromTaskId = recovering ? draft.reviewRecovery?.taskId : restyling ? draft.restyle?.taskId : undefined;
    setBusy(true);
    setComposerError('');
    try {
      await creatorCommand(creatorBase(workspaceId, projectId) + '/remotion-approval', {
        draftTaskId: draft.taskId, revisionId, narrationConfirmed: true, styleConfirmed: true,
        ...(reuseVoiceFromTaskId ? { reuseVoiceFromTaskId } : {}),
        ...(targetTemplate ? { targetTemplate, ...(shotRevision ? { shotRevision } : {}) } : {}),
        ...(style ? { style } : {}),
        ...(soundDesign ? { soundDesign } : {})
      }, crypto.randomUUID());
      await read();
    } catch (cause) {
      setComposerError((cause as Error).message);
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function control(taskId: string, action: 'cancel' | 'retry') {
    if (busy) return;
    setBusy(true);
    setComposerError('');
    try {
      const task = data?.tasks.find((item) => item.id === taskId);
      const body = action === 'cancel'
        ? { confirmation: 'CANCEL_AGENT_TASK', reason: task?.runtimeSkill ? 'User cancelled Skill sample' : 'User cancelled Copilot reply' }
        : { mode: 'restart', reason: taskId === mixedTask?.id ? 'Retry mixed-source production with the pinned plan' : data?.tasks.some(task => task.id === taskId && task.remotionProduction) ? 'Retry Remotion production with the approved draft' : 'User retried Copilot reply' };
      await apiRequest('/workspaces/' + workspaceId + '/agent-tasks/' + taskId + '/' + action, { method: 'POST', body });
      await read();
    } catch (caught) {
      setComposerError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const runtime = useExternalStoreRuntime<ConversationMessage>({
    messages: visibleMessages,
    convertMessage: convertConversationMessage,
    isLoading: data === null,
    isRunning: chatActive,
    isSendDisabled: busy || active || data === null,
    adapters: { attachments: maxSocialAttachmentAdapter },
    onNew: async (message) => {
      if (!data) throw new Error(zh ? '对话还在加载。' : 'The conversation is still loading.');
      const messageAttachments = message.attachments ?? [];
      if (messageAttachments.length > pastedTextAttachmentMaxCount) throw new Error(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
      const attachments = await Promise.all(messageAttachments.map((attachment, index) => {
        if (!attachment.file) throw new Error(zh ? '附件文件已失效，请重新添加。' : 'The attachment is no longer available. Add it again.');
        return createPendingFileAttachment(attachment.file, index + 1, true);
      }));
      const content = appendMessageText(message);
      const target = videoReviewTarget;
      const voiceTarget = voiceReviewTarget;
      try {
        const hasPendingDraftApproval = Boolean(data.videoResearch?.some((research) => research.canApprove));
        if (!messageAttachments.length && !target && !voiceTarget && isContinuationRequest(content)
          && latestPlan?.plan && latestPlanConfirmed && !hasPendingDraftApproval && (executionAction !== 'production' || onOpenProduction)) {
          await executeConfirmedPlan(latestPlan.taskId);
          return;
        }
        await send(content, data.executionAvailable, attachments, target?.versionId, voiceTarget?.versionId);
        if (target) setVideoReviewTarget(current => current === target ? null : current);
        if (voiceTarget) setVoiceReviewTarget(current => current === voiceTarget ? null : current);
      } catch (cause) {
        runtime.thread.composer.setText(content);
        throw cause;
      }
    },
    onReload: data?.executionAvailable ? async () => {
      await send(zh ? '请基于上下文重新分析上一条回答，修正遗漏或不准确的地方。' : 'Analyze the previous answer again using the conversation context, correcting omissions or inaccuracies.', true);
    } : undefined,
    onCancel: activeTask && activeTask.status !== 'cancel_requested'
      ? () => control(activeTask.id, 'cancel') : undefined,
  });
  const voice = useVoiceTranscription({
    workspaceId,
    zh,
    onError: setComposerError,
    onTranscript: (transcript) => {
      const existing = runtime.thread.composer.getState().text;
      const next = existing.trim() ? `${existing.trimEnd()} ${transcript}` : transcript;
      runtime.thread.composer.setText(next);
      setComposerError('');
      composerInput.current?.focus();
    }
  });

  function updateRuntimeSkillMention(input: HTMLTextAreaElement) {
    const end = input.selectionStart;
    const match = /(?:^|\s)@([^\s@]*)$/u.exec(input.value.slice(0, end));
    const query = match?.[1].toLowerCase() ?? '';
    setRuntimeSkillMention(data?.runtimeSkillAvailable && !videoReviewTarget && !voiceReviewTarget &&
      match && (mentionCategories.get(query) === 'skill' || lemoSkill.id.startsWith(query))
      ? { start: end - match[1].length - 1, end } : null);
  }

  function chooseRuntimeSkill() {
    const input = composerInput.current;
    if (!input || !runtimeSkillMention) return;
    const token = '@' + lemoSkill.name + ' ';
    const position = runtimeSkillMention.start + token.length;
    runtime.thread.composer.setText(input.value.slice(0, runtimeSkillMention.start) + token + input.value.slice(runtimeSkillMention.end));
    setRuntimeSkillMention(null);
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(position, position); });
  }

  async function addComposerFiles(files: File[]) {
    setComposerDragging(false);
    if (!files.length) return;
    const composer = runtime.thread.composer;
    const count = composer.getState().attachments.length;
    if (count + files.length > pastedTextAttachmentMaxCount) {
      setComposerError(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
      return;
    }
    const prepared = await prepareAttachmentFiles(files);
    const issue = prepared.map(file => inputAttachmentIssue(file, zh)).find(Boolean);
    if (issue) { setComposerError(issue); return; }
    try {
      await Promise.all(prepared.map((file) => composer.addAttachment(file)));
      setComposerError('');
    } catch (caught) {
      setComposerError((caught as Error).message);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractClipboardFiles(event.clipboardData);
    if (files.length) {
      event.preventDefault();
      void addComposerFiles(files);
      return;
    }
    const text = event.clipboardData.getData('text/plain');
    if (!text || !shouldConvertPasteToAttachment(text)) return;
    event.preventDefault();
    const count = runtime.thread.composer.getState().attachments.length;
    if (count >= pastedTextAttachmentMaxCount) {
      setComposerError(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
      return;
    }
    const attachment = createPendingTextAttachment(text, count + 1);
    if (attachment.byteSize > pastedTextAttachmentMaxBytes) {
      setComposerError(zh ? '粘贴内容过大，请控制在 20 MB 以内。' : 'The pasted content is too large. Keep it under 20 MB.');
      return;
    }
    void runtime.thread.composer.addAttachment(new File([attachment.content ?? text], attachment.filename, { type: 'text/plain' }))
      .then(() => setComposerError(''))
      .catch((caught: unknown) => setComposerError((caught as Error).message));
  }

  function handleDrop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    void addComposerFiles(Array.from(event.dataTransfer.files));
  }

  const labels: Record<string, string> = {
    topic: zh ? '主题' : 'Topic',
    objective: zh ? '目标' : 'Objective',
    audience: zh ? '受众' : 'Audience',
    coreArgument: zh ? '核心观点' : 'Core argument',
    angle: zh ? '角度' : 'Angle',
  };

  const seenTurnProjectRef = useRef<string>(projectId);
  const seenTurnIdsRef = useRef<Set<string>>(new Set());
  const turnEnterDelayRef = useRef<Map<string, number>>(new Map());
  if (seenTurnProjectRef.current !== projectId) {
    seenTurnProjectRef.current = projectId;
    seenTurnIdsRef.current = new Set();
    turnEnterDelayRef.current = new Map();
  }
  if (visibleMessages.length > 0) {
    if (seenTurnIdsRef.current.size === 0) {
      for (const item of visibleMessages) seenTurnIdsRef.current.add(item.id);
    } else {
      let batchIndex = 0;
      for (const item of visibleMessages) {
        if (!seenTurnIdsRef.current.has(item.id)) {
          seenTurnIdsRef.current.add(item.id);
          turnEnterDelayRef.current.set(item.id, Math.min(batchIndex, 3) * 140);
          batchIndex += 1;
        }
      }
    }
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerDecisionProvider value={{ currentKey: dockDecision?.key ?? null, host: decisionHost, execute: executeDecision }}>
      <ThreadPrimitive.Root className="cw-conversation" aria-label={zh ? '项目对话' : 'Project conversation'}>
        <div className="cw-conversation-stage">
        <ThreadPrimitive.Viewport className="cw-conversation-feed" autoScroll ref={conversationFeedRef} onScroll={handleConversationScroll}>
          {data?.messages.length === 0 && <p className="cw-empty">{data.executionAvailable ? (zh ? '先说清楚事实，再一起确定创作计划。' : 'Clarify the facts first, then shape the creation plan together.') : (zh ? '连接配置了本地模型的 Runtime 后即可获得 AI 回复。' : 'Connect a Runtime with a configured local model for AI replies.')}</p>}
          {error && <p className="ms-inline-error" role="alert">{error}</p>}
          <ThreadPrimitive.Messages>{({ message }) => {
            const original = visibleMessages.find((item) => item.id === message.id);
            if (!original) return null;
            const enterDelayMs = turnEnterDelayRef.current.get(original.id);
            const enterProps = enterDelayMs !== undefined
              ? { 'data-entering': 'true', style: { '--cw-turn-delay': `${enterDelayMs}ms` } as CSSProperties }
              : {};
            if (original?.timelineCard === 'alignment' && data?.alignment) {
              return <MessagePrimitive.Root key={message.id} className="cw-conversation-turn" data-role="system" {...enterProps}>
                <ConversationAlignmentStatus alignment={data.alignment} conversationVideo={data.conversationVideo}
                  executionAction={executionAction} latestPlanTaskId={latestPlan?.taskId} alignmentBusy={alignmentBusy} busy={busy} zh={zh}
                  onCancel={() => void control(data.alignment!.taskId, 'cancel')}
                  onRetry={() => void generateAlignedVideo(data.alignment!.voiceVersionId).catch(() => undefined)}
                  onReview={latestPlan ? () => void executeConfirmedPlan(latestPlan.taskId) : undefined} />
              </MessagePrimitive.Root>;
            }
            if (original?.timelineCard === 'release' && data?.release) {
              const releaseSummary = data.release.current
                ? (zh
                  ? `已为 ${data.release.items.length} 个平台准备好发布文案与物料，可微调后导出或前往发布中心确认发布。`
                  : `Prepared release copy and assets for ${data.release.items.length} platforms. Edit, export, or open Publishing to confirm.`)
                : (zh
                  ? '这是一份此前的发布套件快照，视频或文案更新后不会自动同步。'
                  : 'This is a previous release kit snapshot; it does not update automatically.');
              return <MessagePrimitive.Root key={message.id} className="cw-conversation-turn" data-role="assistant">
                <div className="cw-conversation-body">
                  <p className="cw-release-turn-summary">{releaseSummary}</p>
                  <ConversationRelease
                    release={data.release}
                    workspaceId={workspaceId}
                    projectId={projectId}
                    video={data.conversationVideo}
                    zh={zh}
                    onPrepareRelease={prepareVideoRelease}
                    onUpdated={read}
                  />
                </div>
                <footer className="cw-conversation-footer">
                  <time dateTime={original.createdAt} title={new Date(original.createdAt).toLocaleString(locale)}>{formatTurnTime(original.createdAt, locale)}</time>
                </footer>
              </MessagePrimitive.Root>;
            }
            const video = data?.conversationVideo;
            const videoCardId = video ? 'conversation-video:' + video.versionId : null;
            const videoCardIndex = videoCardId ? visibleMessages.findIndex((item) => item.id === videoCardId) : -1;
            const videoOwnerMessageId = videoCardIndex > 0 && visibleMessages[videoCardIndex - 1]?.role === 'assistant'
              ? visibleMessages[videoCardIndex - 1]!.id
              : null;
            const renderVideoCard = () => video && !materialRevisionInProgress ? (
              <ConversationVideo key={video.versionId} video={video} workspaceId={workspaceId} projectId={projectId} zh={zh}
                onReviewed={async () => { await read(); setVideoReviewTarget(null); }}
                onPrepareRelease={video.finalCandidate || data?.alignment?.videoVersionId === video.versionId ? prepareVideoRelease : undefined}
                onRevoice={video.finalCandidate && !busy && !active ? revoiceCurrentVideo : undefined}
                onNarrate={data?.voicePreviewAvailable && !video.finalCandidate && !busy && !active
                  ? () => send(zh ? '/配音' : '/narrate', false) : undefined}
                releasePrepared={Boolean(data?.release?.current)}
                onRequestChanges={() => {
                  setVoiceReviewTarget(null);
                  setVideoReviewTarget(video);
                  setComposerError('');
                  composerInput.current?.focus();
                }} />
            ) : null;
            if (video && message.id === videoCardId) {
              if (materialRevisionInProgress || videoOwnerMessageId) return null;
              return <MessagePrimitive.Root key={message.id} className="cw-conversation-turn" data-role="assistant">
                <div className="cw-conversation-body">{renderVideoCard()}</div>
                <footer className="cw-conversation-footer">
                  <time dateTime={original.createdAt} title={new Date(original.createdAt).toLocaleString(locale)}>{formatTurnTime(original.createdAt, locale)}</time>
                </footer>
              </MessagePrimitive.Root>;
            }
            const research = original.taskId && data?.videoResearch?.find(item => item.taskId === original.taskId);
            if (original.role === 'assistant' && research && (research.videoDraft || research.template)) {
              const isDraftAnchor = research.taskId === latestDraftAnchorTaskId;
              return <MessagePrimitive.Root className="cw-conversation-turn" data-role="assistant">
                <section id={isDraftAnchor ? 'conversation-stage-draft' : undefined} tabIndex={isDraftAnchor ? -1 : undefined} className="cw-plan-review" aria-label={zh ? '视频创作草稿' : 'Video draft'}>
                  <header><div><h3>{research.videoDraft?.title ?? (zh ? '视频制作预检' : 'Video production preflight')}</h3></div></header>
                  {Boolean(research.materialInventory?.length) && <section aria-label={zh?'项目素材盘点':'Project material inventory'}>
                    <strong>{zh?'已识别项目素材':'Project images inspected'} · {research.materialInventory!.length}</strong>
                    <div className="ms-table-shell"><table className="ms-data-table"><thead><tr><th>{zh?'素材':'Image'}</th><th>{zh?'画面与证据':'Content and evidence'}</th><th>{zh?'建议用途':'Proposed use'}</th></tr></thead>
                      <tbody>{research.materialInventory!.map(item=><tr key={item.versionId}><td><strong>{item.name}</strong><br/>{({interface:zh?'真实界面':'Interface',reference:zh?'参考输入':'Reference',result:zh?'用户效果图':'Supplied result',unknown:zh?'待确认':'Unconfirmed'})[item.kind]}</td>
                        <td>{item.description}{item.limitation&&<p>{item.limitation}</p>}</td><td>{item.suggestedUse}</td></tr>)}</tbody>
                    </table></div>
                  </section>}
                  {!research.creativeSkill && research.template && <p>{research.template.executable
                    ? `${zh ? research.template.name : research.template.nameEn ?? research.template.name} v${research.template.version} · Remotion`
                    : (zh ? `「${research.template.name}」暂未接入渲染。` : `${research.template.name} does not have a renderer in this workflow yet.`)}</p>}
                  {research.videoDraft ? <>
                    {!research.creativeSkill && !research.canApprove && research.template && research.videoDraft.template?.id === research.template.id && research.videoDraft.template?.version === research.template.version &&
                      <p>{research.videoDraft.template.reason}</p>}
                    <VideoDraftDirection
                      draft={research.videoDraft}
                      review={research.draftReview}
                      feedbackFocus={research.feedbackFocus}
                      styleSummary={research.creativeSkill ? {
                        name: research.creativeSkill.style.name,
                        description: research.creativeSkill.style.description,
                        reason: research.creativeSkill.reason,
                        version: `${research.creativeSkill.id} @${research.creativeSkill.commit.slice(0, 8)}`,
                        previewUrl: research.creativeSkill.previewUrl
                      } : undefined}
                      reusableAssets={research.reusableVisualAssets}
                      zh={zh}
                    />
                    {((!research.creativeSkill && research.template?.executable) || (!research.videoDraft.beats?.length && research.videoDraft.visual.length > 0)) && (
                      <details className="cw-draft-disclosure"><summary>{zh ? '查看样式与分镜参考' : 'View style and shot references'}</summary>
                        <div className="cw-draft-disclosure__body">
                          {!research.creativeSkill && research.template?.executable && <p><a href={`/template-samples/${research.template.sample ?? research.template.id}.mp4`} target="_blank" rel="noreferrer">
                            {zh ? '播放模板参考样片' : 'Play template sample'}</a></p>}
                          {!research.videoDraft.beats?.length && <ul>{research.videoDraft.visual.map((shot, index) => <li key={index}>{shot}</li>)}</ul>}
                        </div>
                      </details>
                    )}
                  </> : <MarkdownMessage compact>{original.content}</MarkdownMessage>}
                  {research.sources.length > 0 && <details className="cw-draft-disclosure"><summary>{zh ? `已读取的官方来源 · ${research.sources.length}` : `Official sources read · ${research.sources.length}`}</summary>
                    <ul className="cw-draft-disclosure__list">{research.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.url}</a></li>)}</ul>
                  </details>}
                  {research.missing.length > 0 && <p>{zh ? `还有 ${research.missing.length} 个链接在尝试备用入口后仍无法读取。` : `${research.missing.length} links could not be read after trying alternate endpoints.`}</p>}
                  {research.canApprove && <RemotionDraftDecision key={`${research.taskId}:${research.revisionId}`} draft={research} zh={zh} disabled={busy || active} workspaceId={workspaceId} projectId={projectId} projectAudioFiles={projectAudioFiles}
                    onEdit={() => { setDecisionFeedback(zh ? '修改口播或样式' : 'Revise narration or style'); composerInput.current?.focus(); }}
                    onDesign={() => {
                      setDecisionFeedback(zh ? '帮我设计视频样式' : 'Design a video style');
                      runtime.thread.composer.setText(zh
                        ? '现有样式都不太合适，请根据这期内容帮我设计一个视频样式：先给出 2–3 个方向（配色、字体、版式、镜头节奏），说明各自适合的理由，我选定后再用最接近的模板调整制作。我的偏好是：'
                        : 'None of the styles fit. Based on this video, propose 2–3 style directions (palette, type, layout, pacing) with reasons. After I pick one, adapt the closest template. My preference: ');
                      composerInput.current?.focus();
                    }}
                    onConfirm={(template, style, soundDesign) => executeDecision(`draft:${research.taskId}:${research.revisionId}`, () => approveRemotionDraft(research, template, undefined, style, false, soundDesign))} />}
                  {!research.canApprove && !research.productionStatus && research.videoDraft && isDraftAnchor && (
                    <div className="cw-draft-review-fallback" aria-label={zh ? '口播审阅操作' : 'Script review actions'}>
                      {(research.approvalBlocker || research.videoDraft.productionRoute?.missing) && (
                        <p className="cw-draft-review-fallback__note">
                          {research.approvalBlocker ?? research.videoDraft.productionRoute?.missing}
                        </p>
                      )}
                      <div className="ms-row-actions">
                        <Button size="sm" variant="primary" disabled={busy || active} onClick={() => {
                          setDecisionFeedback(zh ? '修改口播稿' : 'Revise narration');
                          composerInput.current?.focus();
                        }}>
                          {zh ? '修改口播' : 'Revise script'}
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busy || active} onClick={() => {
                          setDecisionFeedback(zh ? '换个角度重写口播' : 'Rewrite from a fresh angle');
                          runtime.thread.composer.setText(zh
                            ? '这版口播我不太满意，请围绕我的主题重新写一版更接地气、开头更有痛点反差的口播：'
                            : 'Rewrite this script to be more natural, directly on topic, and open with a stronger hook: ');
                          composerInput.current?.focus();
                        }}>
                          {zh ? '换角度重写' : 'Rewrite angle'}
                        </Button>
                        {!research.draftReview?.blocked ? (
                          <Link href="/settings">
                            <Button size="sm" variant="ghost">
                              {zh ? '去检查成片环境 →' : 'Check production setup →'}
                            </Button>
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  )}
                  {research.productionStatus && <p>{zh ? '口播和模板版本已确认' : 'Narration and template version approved'}</p>}
                  {research.editorialReview && (() => {
                    const review = research.editorialReview;
                    const passed = review.verdict === 'passed';
                    const reviseCount = review.findings.filter((item) => item.severity === 'revise').length;
                    const gates = review.deliveryGates;
                    const failedGateCount = gates ? gates.filter((gate) => gate.status === 'fail').length : 0;
                    const qaItems: Array<{ label: string; tone: 'success' | 'danger' | 'neutral'; prefix: string; title?: string }> = gates && gates.length > 0
                      ? [
                        ...gates.map((gate) => ({
                          label: `${gate.label} · ${gate.measured}`,
                          tone: gate.status === 'pass' ? 'success' as const : gate.status === 'fail' ? 'danger' as const : 'neutral' as const,
                          prefix: gate.status === 'pass' ? '✓ ' : gate.status === 'fail' ? '✕ ' : '· ',
                          title: `${gate.label}: ${gate.measured} (${gate.threshold})`
                        })),
                        {
                          label: passed
                            ? (zh ? '画面内容验收' : 'Editorial review')
                            : (zh ? `画面内容验收（${reviseCount || review.findings.length} 处未通过）` : `Editorial review (${reviseCount || review.findings.length} failed)`),
                          tone: passed ? 'success' : 'danger',
                          prefix: passed ? '✓ ' : '✕ '
                        }
                      ]
                      : [
                        { label: zh ? '画面封装与解码' : 'Video decodable', tone: 'success', prefix: '✓ ' },
                        { label: zh ? '音画时长与字幕对齐' : 'Audio & caption sync', tone: 'success', prefix: '✓ ' },
                        { label: zh ? '防闪烁与无黑帧' : 'Flicker & black-frame check', tone: 'success', prefix: '✓ ' },
                        { label: zh ? '声音母带与响度' : 'Sound & loudness', tone: 'success', prefix: '✓ ' },
                        {
                          label: passed
                            ? (zh ? '画面内容验收' : 'Editorial review')
                            : (zh ? `画面内容验收（${reviseCount || review.findings.length} 处未通过）` : `Editorial review (${reviseCount || review.findings.length} failed)`),
                          tone: passed ? 'success' : 'danger',
                          prefix: passed ? '✓ ' : '✕ '
                        }
                      ];
                    const totalFailures = reviseCount + failedGateCount;
                    return (
                      <details open={!passed || failedGateCount > 0}>
                        <summary style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>{zh ? '成片质检报告' : 'Quality Report'}</span>
                          <Badge tone={passed && failedGateCount === 0 ? 'success' : 'danger'}>
                            {passed && failedGateCount === 0
                              ? (zh ? '✓ 全部通过' : '✓ Passed')
                              : (zh ? `✕ ${totalFailures || review.findings.length} 项未通过（已交付预览）` : `✕ ${totalFailures || review.findings.length} failed (preview ready)`)}
                          </Badge>
                        </summary>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
                          {qaItems.map((item) => (
                            <Badge key={item.label} tone={item.tone} title={item.title}>
                              {item.prefix}
                              {item.label}
                            </Badge>
                          ))}
                        </div>
                        <p>{review.summary}</p>
                        {review.findings.length > 0 && <ul>{review.findings.map((issue, index) => <li key={index}>
                          <strong>
                            {issue.severity === 'revise' ? (zh ? '✕ 未通过 · 需修改' : '✕ Failed · Revise') : (zh ? '· 建议优化' : '· Note')}
                            {' · '}
                            <Button
                              size="sm"
                              variant="ghost"
                              type="button"
                              title={zh ? '跳转到预览视频该时间点' : 'Seek preview video to this timestamp'}
                              onClick={() => window.dispatchEvent(new CustomEvent('maxsocial:seek-preview', { detail: { seconds: issue.start } }))}
                            >
                              {editorialTime(issue.start)}–{editorialTime(issue.end)}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              type="button"
                              disabled={busy || active}
                              title={zh ? '在输入框预填此段定向修改意见' : 'Draft a targeted revision for this segment'}
                              onClick={() => {
                                setDecisionFeedback(zh ? `修改 ${editorialTime(issue.start)}–${editorialTime(issue.end)} 片段` : `Revise ${editorialTime(issue.start)}–${editorialTime(issue.end)}`);
                                runtime.thread.composer.setText(zh
                                  ? `请定向修改 ${editorialTime(issue.start)}–${editorialTime(issue.end)} 这一段：问题「${issue.observation}」，建议「${issue.remedy}」。请保持其余片段不变。`
                                  : `Please revise only ${editorialTime(issue.start)}–${editorialTime(issue.end)}: issue "${issue.observation}", suggested fix "${issue.remedy}". Keep other shots unchanged.`);
                                composerInput.current?.focus();
                              }}
                            >
                              {zh ? '修改此段' : 'Revise'}
                            </Button>
                            {issue.source === 'rules' && (zh ? ' · 规则检查' : ' · Rule check')}
                          </strong>
                          {issue.subtitle && <p>{issue.subtitle}</p>}
                          <p>{issue.observation} {issue.remedy}</p>
                        </li>)}</ul>}
                        {!passed && research.reviewRecovery && <div className="ms-row-actions">
                          <Button size="sm" variant="primary" disabled={busy || active} onClick={() => void approveRemotionDraft(research, undefined, undefined, undefined, true).catch(() => undefined)}>
                            {zh ? '按质检建议修订并重渲' : 'Revise by QA report'}
                          </Button>
                        </div>}
                      </details>
                    );
                  })()}
                  {research.restyle && <RemotionRestyle decisionKey={`video:${data?.conversationVideo?.versionId}`} key={research.restyle.revisionId} draft={research} zh={zh}
                    disabled={busy || active} onApply={(template, revision) => void executeDecision(`video:${data?.conversationVideo?.versionId}`, () => approveRemotionDraft(research, template, revision))} />}
                </section>
              </MessagePrimitive.Root>;
            }
            if (original?.voicePreview) {
              return <MessagePrimitive.Root key={message.id} className="cw-conversation-turn" data-role="assistant">
                <ConversationVoicePreview preview={original.voicePreview} workspaceId={workspaceId} projectId={projectId} zh={zh} disabled={busy || active} onApproved={async () => { await read(); }}
                  onGenerateVideo={generateAlignedVideo} alignmentBusy={alignmentBusy}
                  onRequestChanges={() => { setVideoReviewTarget(null); setVoiceReviewTarget(original.voicePreview!); setComposerError(''); composerInput.current?.focus(); }} />
              </MessagePrimitive.Root>;
            }
            const proposal = original ? data?.proposals.find((item) => item.taskId === original.taskId) : undefined;
            const guidance = original ? data?.guidance.find((item) => item.taskId === original.taskId) : undefined;
            const task = original ? data?.tasks.find((item) => item.messageId === original.id) : undefined;
            const materialResult = searchResults.filter(({ requestId }) => requestId === original?.id).at(-1);
            const materialPlanCount = task?.status === 'completed' && original?.content.startsWith(materialSearchPrefix)
              ? parseMaterialPlan(materialReplies.get(task.id) ?? '')?.length : undefined;
            const currentGuidance = Boolean(!reviewReady && guidance && guidance.taskId === latestGuidance?.taskId
              && currentDecision?.key === `guidance:${guidance.taskId}`);
            const turnAnchorId = original?.id === latestProductionAnchorMessageId && !data?.conversationVideo
              ? 'conversation-stage-production'
              : original?.id === latestBriefAnchorId ? 'conversation-stage-brief' : undefined;
            return <ConversationTurn key={message.id} anchorId={turnAnchorId} enterDelayMs={enterDelayMs} attachmentCard={original.id === videoOwnerMessageId ? renderVideoCard() : undefined} workspaceId={workspaceId} hasNarrationSample={Boolean(data?.conversationVideo)} videoPlan={requiresNarration} onRetryTask={taskId => control(taskId, 'retry')} message={original} task={task} guidance={guidance} currentGuidance={currentGuidance}
              showPlan={!reviewReady && !clarificationPending && Boolean(guidance && guidance.taskId === latestPlan?.taskId && currentDecision?.key === `guidance:${guidance.taskId}`)} planNeedsClarification={clarificationPending}
              proposal={proposal} briefConfirmed={isConversationPlanConfirmed(Boolean(data?.briefConfirmed), proposal)} active={active || alignmentBusy} busy={busy}
              locale={locale} zh={zh} labels={labels}
              onOpenChecklist={() => {
                if (original?.role === 'assistant' && isProductionDraft(original.content) && original.id !== productionDraft?.id) {
                  setWorkflowRecordId(original.id);
                } else onChecklistOpenChange(true);
              }} onApply={taskId => executeDecision(`proposal:${taskId}`, () => apply(taskId))} onConfirmPlan={taskId => executeDecision(`guidance:${taskId}`, async () => { if (!await confirmPlan(taskId, true)) throw Error(zh ? '方案未能确认，请重试。' : 'Could not confirm the plan.'); })}
              executionAction={executionAction} onExecutePlan={executionAction !== 'production' || requiresNarration || onOpenProduction ? taskId => executeDecision(`guidance:${taskId}`, () => executeConfirmedPlan(taskId)) : undefined} onSubmitClarifications={submitClarifications}
              onOpenWorkflowRecord={original?.briefConfirmation
                ? () => onOpenBriefRevision(original.briefConfirmation!.revisionId)
                : original && (original.eventKind === 'checklist_confirmed' || original.content.startsWith(materialSearchPrefix)
                || original.content.startsWith(shotRedesignPrefix))
                ? () => setWorkflowRecordId(original.id) : undefined}
              searchResultCount={materialResult?.items?.length ?? materialResult?.candidates.length ?? materialPlanCount}
              searchIsLegacy={Boolean(materialResult && !materialResult.items)}
              editing={editingMessageId === original?.id}
              onEdit={original && data?.executionAvailable ? () => setEditingMessageId(original.id) : undefined}
              onCancelEdit={() => setEditingMessageId(null)}
              onSendEdit={original ? (content) => resendEdit(original.id, content) : undefined} />;
          }}</ThreadPrimitive.Messages>
          {data?.mixedSourceApproval && <div id={!latestDraftAnchorTaskId ? 'conversation-stage-draft' : undefined} tabIndex={!latestDraftAnchorTaskId ? -1 : undefined}>
            <MixedSourceApprovalCard key={data.mixedSourceApproval.revisionId}
              approval={data.mixedSourceApproval} pending={busy} zh={zh} onConfirm={approveMixedSource} onRevise={reviseMixedSource} />
          </div>}
          {mixedTask && !reviewReady && <section id={!data?.conversationVideo ? 'conversation-stage-production' : undefined} tabIndex={!data?.conversationVideo ? -1 : undefined} className="cw-conversation-task-status" aria-label={zh ? '当前创作' : 'Current creation'}>
            <strong>{mixedActive ? (mixedTask.materialRevision ? (zh ? '正在补素材' : 'Adding source material') : (zh ? '正在制作' : 'Producing'))
              : (zh ? '制作需要处理' : 'Production needs attention')}</strong>
            {mixedRoute && <p>{mixedRouteLabel} · {mixedRoute.reason}</p>}
            <p role="status">{mixedTask.failureReason ? <ProductionFailureNote reason={mixedTask.failureReason} zh={zh} /> : mixedTask.events[0]?.message ?? (zh ? '方案已确定，等待桌面 Runtime 接手。' : 'Plan selected. Waiting for the desktop Runtime.')}</p>
            {mixedTask.events.some(event => event.level === 'warning') && <p>{mixedTask.events.find(event => event.level === 'warning')?.message}</p>}
            {mixedTask.status === 'failed' && mixedTask.canRetry && <Button variant="secondary" size="sm" disabled={busy}
              onClick={() => void control(mixedTask.id, 'retry')}>{zh ? '重试制作' : 'Retry production'}</Button>}
          </section>}
          {mixedTask && reviewReady && <details><summary>{zh ? '查看制作记录' : 'View production history'}</summary>
            {mixedRoute && <p>{mixedRouteLabel} · {mixedRoute.reason}</p>}
            <ul>{[...mixedTask.events].reverse().map((event, index) => <li key={index}>{event.message}</li>)}</ul>
          </details>}

          {data && (!data.executionAvailable || savedMessage) && (
            <section className="cw-conversation-runtime-notice" data-state={connecting ? 'connecting' : 'idle'}>
              <div className="cw-conversation-runtime-copy" role="status">
                {connecting ? <LoaderCircle aria-hidden="true" /> : savedMessage && data.executionAvailable
                  ? <Check aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
                <div>
                  <strong>{savedMessage
                    ? (zh ? '消息已保存，等待 AI 回复' : 'Message saved, awaiting an AI reply')
                    : connecting
                      ? (zh ? '正在连接本机助手' : 'Connecting to the local assistant')
                      : (zh ? '本机助手暂不可用' : 'Local assistant unavailable')}</strong>
                  <p>{data.executionAvailable
                    ? (zh ? '本机助手已就绪，可以直接继续分析。' : 'The local assistant is ready to continue.')
                    : connecting
                      ? (zh ? '正在启动本机助手并检查对话能力。' : 'Starting the local assistant and checking chat availability.')
                      : runtimeConnection?.detail}</p>
                </div>
              </div>
              <div className="cw-conversation-runtime-actions">
                {savedMessage && data.executionAvailable ? (
                  <Button isLoading={busy} disabled={active} onClick={() => void resumeSavedMessage(savedMessage.id)} size="sm">
                    {zh ? '让 AI 继续' : 'Continue with AI'}
                  </Button>
                ) : !connecting && (
                  <>
                    {runtimeConnection && ['switch', 'unavailable', 'error'].includes(runtimeConnection.mode) && getMaxSocialDesktop() ? (
                      <Button onClick={() => void connectCurrentRuntime()} size="sm" variant="secondary">
                        {runtimeConnection.mode === 'switch'
                          ? (zh ? '切换连接' : 'Switch connection')
                          : (zh ? '重试连接' : 'Reconnect')}
                      </Button>
                    ) : null}
                    <a href="/settings#device">{zh ? '执行设备设置' : 'Execution device settings'}</a>
                  </>
                )}
              </div>
            </section>
          )}
          {clarificationPending && clarificationSubmission && clarificationTask && !active && (
            <div className="ms-row-actions">
              <span role="status">{zh ? '还需要确认修订后的事实。' : 'Revised facts still need confirmation.'}</span>
              <Button size="sm" disabled={busy || !executionAvailable} onClick={() => void send(clarificationSubmission.content, true).catch(() => undefined)}>
                {zh ? '重试生成修订项' : 'Retry generating revised items'}
              </Button>
            </div>
          )}
          {!mixedTask && !data?.tasks.some(task => task.remotionProduction) && showChecklistNextStep && data?.briefConfirmed && !clarificationPending && githubSelectionPending && (
            <section className="cw-project-next-step" aria-label={zh ? '选定 GitHub 仓库' : 'Select GitHub repositories'}>
              <header>
                <div>
                  <h2>{zh ? '选定 5 个 GitHub 仓库' : 'Select five GitHub repositories'}</h2>
                  <p>{zh ? '先核验仓库和入选顺序，再写口播和分镜。' : 'Verify the repositories and their ranking before drafting narration and shots.'}</p>
                </div>
                <Button size="sm" variant="primary" onClick={onSelectGitHubSources}>{zh ? '选定仓库' : 'Select repositories'}</Button>
              </header>
            </section>
          )}
          {data && !data.mixedSourceApproval && !clarificationPending && !data.conversationVideo && (!data.executionAvailable || data.briefConfirmed || latestGuidance?.phase === 'plan_ready') && nextStep}
          {data && (data.conversationVideo || data.tasks.some(task => task.status === 'completed' || task.status === 'failed')) && (
            <ProjectRetrospectiveCard
              workspaceId={workspaceId}
              projectId={projectId}
              zh={zh}
              refreshKey={`${data.tasks.length}:${data.tasks[0]?.status ?? ''}:${data.conversationVideo?.versionId ?? ''}`}
            />
          )}
        </ThreadPrimitive.Viewport>
        {showScrollToBottom && <ThreadPrimitive.ScrollToBottom behavior="smooth" className="cw-conversation-scroll-bottom"
          aria-label={zh ? '回到最新消息' : 'Jump to latest message'} title={zh ? '回到底部' : 'Jump to bottom'}
          onClick={() => {
            userScrolledAwayRef.current = false;
            setShowScrollToBottom(false);
          }}>
          <ArrowDown aria-hidden="true" />
        </ThreadPrimitive.ScrollToBottom>}
        </div>
        <div className="cw-conversation-dock">
          <section className="ms-composer-decision" hidden={!dockDecision} aria-label={zh ? '当前操作' : 'Current actions'}>
            <header><strong>{dockDecision?.title}</strong>{dockDecision?.detail && <span>{dockDecision.detail}</span>}</header>
            <div ref={setDecisionHost} className="ms-composer-decision__body" />
          </section>
          <ComposerPrimitive.Root className="cw-conversation-composer" data-dragging={composerDragging || undefined}
            onDragEnter={(event) => { event.preventDefault(); setComposerDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setComposerDragging(false); }}
            onDrop={handleDrop}>
            <ComposerPrimitive.Attachments>{({ attachment }) => <AttachmentPrimitive.Root className="ms-agent-attachment">
              <span className="ms-agent-attachment__icon" aria-hidden="true">{attachment.contentType?.startsWith('image/') ? 'IMG' : attachment.contentType?.startsWith('video/') ? <Video size={16} /> : 'FILE'}</span>
              <span className="ms-agent-attachment__copy"><strong><AttachmentPrimitive.Name /></strong>{attachment.file && <span>{formatAttachmentByteSize(attachment.file.size)}</span>}</span>
              <AttachmentPrimitive.Remove className="ms-agent-attachment__remove" aria-label={(zh ? '移除 ' : 'Remove ') + attachment.name}><X aria-hidden="true" /></AttachmentPrimitive.Remove>
            </AttachmentPrimitive.Root>}</ComposerPrimitive.Attachments>
            {decisionFeedback && <div className="cw-conversation-feedback-target">
              <span>{decisionFeedback}</span><Button size="sm" variant="ghost" onClick={() => setDecisionFeedback(null)}>{zh ? '取消' : 'Cancel'}</Button>
            </div>}
            {(videoReviewTarget || voiceReviewTarget) && <div className="cw-conversation-feedback-target">
              <span>{voiceReviewTarget ? (zh ? '配音修改意见' : 'Narration feedback') : (zh ? '样片修改意见' : 'Preview feedback')} · {(voiceReviewTarget ?? videoReviewTarget)!.filename}</span>
              <Button size="sm" variant="ghost" onClick={() => { setVideoReviewTarget(null); setVoiceReviewTarget(null); setComposerError(''); composerInput.current?.focus(); }}>
                {zh ? '取消' : 'Cancel'}
              </Button>
            </div>}
            {runtimeSkillMention && <div className="cw-template-mention" role="listbox" id={runtimeSkillMentionId}
              aria-label={zh ? '选择 Skill' : 'Choose a Skill'}>
              <button type="button" role="option" aria-selected="true" onMouseDown={event => event.preventDefault()}
                onClick={chooseRuntimeSkill}>{lemoSkill.name}</button>
            </div>}
            <ComposerPrimitive.Input id={projectConversationInputId} ref={composerInput} className="ms-textarea"
              aria-controls={runtimeSkillMention ? runtimeSkillMentionId : undefined}
              aria-label={(videoReviewTarget || voiceReviewTarget || decisionFeedback) ? (zh ? '输入修改意见' : 'Enter feedback') : (zh ? '补充事实、提问或修改要求' : 'Facts, questions, or change requests')}
              placeholder={(videoReviewTarget || voiceReviewTarget || decisionFeedback) ? (zh ? '想改哪里？可以带上时间点，例如 00:37 这段再停留一秒。' : 'What should change? You can include a timestamp, such as 00:37.')
                : data?.runtimeSkillAvailable ? (zh ? '告诉 AI 你想做什么，输入 @ 选 Skill' : 'Tell AI what you want to do, or type @ for a Skill')
                : (zh ? '告诉 AI 你想做什么' : 'Tell AI what you want to do')}
              maxLength={(videoReviewTarget || voiceReviewTarget) ? 2000 : 20000} minRows={1} maxRows={8} addAttachmentOnPaste={false} submitMode="enter"
              onPaste={handlePaste} onChange={event => updateRuntimeSkillMention(event.currentTarget)}
              onBlur={() => setRuntimeSkillMention(null)} onKeyDownCapture={event => {
                if (!runtimeSkillMention || event.nativeEvent.isComposing) return;
                if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); chooseRuntimeSkill(); }
                if (event.key === 'Escape') { event.preventDefault(); setRuntimeSkillMention(null); }
              }} />
            <footer className={`cw-conversation-composer-footer${voice.isBusy ? ' is-voice-active' : ''}`}>
              {voice.isBusy ? (
                <VoiceWaveformBar phase={voice.phase} elapsed={voice.elapsed} levels={voice.levels} zh={zh} />
              ) : <>
                <label className="cw-conversation-attach" aria-label={zh ? '添加附件' : 'Add attachments'} title={zh ? '添加附件' : 'Add attachments'}>
                  <Paperclip aria-hidden="true" />
                  <input className="ms-sr-only" type="file" multiple onChange={(event) => { void addComposerFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} />
                </label>
                {data?.voicePreviewAvailable && requiresNarration && !data.conversationVideo?.finalCandidate && !videoReviewTarget && !voiceReviewTarget && <Button size="sm" variant="ghost" disabled={busy || active}
                  title={zh ? '根据当前视频口播生成独立配音试听音轨' : 'Generate a standalone voice preview track for this video'}
                  aria-label={zh ? '生成配音试听' : 'Generate voice preview'}
                  onClick={() => void send(zh ? '/试听' : '/voice-preview', true).catch(() => undefined)}>
                  {zh ? '生成配音试听' : 'Generate voice preview'}
                </Button>}
                {data && !data.executionAvailable && <span className="cw-conversation-caption">
                  {zh ? '回车保存消息' : 'Enter to save'}
                </span>}
              </>}
              <div className="cw-conversation-composer-actions">
                <VoiceToggleButton phase={voice.phase} disabled={busy || !workspaceId} zh={zh} onClick={voice.toggle} />
                <ProjectComposerAction activeTask={activeTask} retryTask={retryTask} busy={busy || voice.isBusy}
                  executionAvailable={executionAvailable} zh={zh} onControl={control} />
              </div>
            </footer>
          </ComposerPrimitive.Root>
          {composerError && <p className="cw-conversation-composer-error" role="alert">{composerError}</p>}
        </div>
      </ThreadPrimitive.Root>
      </ComposerDecisionProvider>
      <Drawer isOpen={planOpen} onClose={onClosePlan} title={zh ? '制作计划' : 'Production plan'}>
        {latestPlan?.plan && !clarificationPending ? (
          <PlanReview readOnly plan={latestPlan.plan} zh={zh} confirmed={latestPlanConfirmed}
            disabled={busy || active || alignmentBusy || clarificationPending || Boolean(data?.proposals.find((proposal) => proposal.taskId === latestPlan.taskId)?.stale)}
            onConfirm={async () => { await confirmPlan(latestPlan.taskId); }}
            hasNarrationSample={Boolean(data?.conversationVideo)} videoPlan={requiresNarration} executionAction={executionAction} onExecute={executionAction !== 'production' || onOpenProduction ? () => executeConfirmedPlan(latestPlan.taskId) : undefined} />
        ) : <p role="status">{data
          ? (zh ? '还没有制作计划。继续项目对话，确认关键事实后由 AI 起草。' : 'No production plan yet. Continue the conversation to clarify key facts and draft a plan.')
          : (zh ? '正在读取制作计划…' : 'Loading the production plan…')}</p>}
        {error && <p className="ms-inline-error" role="alert">{error}</p>}
      </Drawer>
      <Drawer isOpen={checklistOpen} onClose={() => onChecklistOpenChange(false)}
        title={zh ? '制作清单' : 'Production checklist'}
        description={clarificationPending
          ? (zh ? '先在对话里确认核心事实，再继续制作。' : 'Confirm the core facts in the conversation before continuing.')
          : (zh ? '先审脚本和镜头草稿，再补齐必需素材。' : 'Review the script and shot drafts before supplying essential materials.')}>
        <div className="cw-production-checklist">
          {!clarificationPending && <>
          {productionDraft && checklistReady ? (
            <ProductionDraftReview key={productionDraft.id} workspaceId={workspaceId} projectId={projectId} draft={productionDraft} messages={data?.messages ?? []}
              tasks={data?.tasks ?? []} zh={zh} requiresNarration={requiresNarration} disabled={!executionAvailable || active || busy}
              onRegenerate={async (prompt) => {
                if (githubSelectionPending && (isChecklistWorkflowContent(prompt) || prompt.startsWith(shotRedesignPrefix))) {
                  onSelectGitHubSources();
                  return;
                }
                return send(prompt, true);
              }}
              confirmedVersions={confirmedVersions} searchResults={searchResults} materialChoices={materialChoices}
              githubSourceUrls={githubSourceUrls}
              onChecklistApproved={(snapshot) => saveWorkflowEvent('checklist_confirmed', snapshot.version, snapshot)}
              onBatchApproved={(version, count) => void saveWorkflowEvent('shots_batch_approved', crypto.randomUUID(), { version, count })
                .catch(() => setComposerError(zh ? '批量审核记录未能保存。' : 'Could not save the batch approval record.'))}
              onSearchResult={(snapshot) => saveWorkflowEvent('material_search_result', crypto.randomUUID(), snapshot)}
              onMaterialChoice={(choice) => saveWorkflowEvent('material_choice', choice.action === 'draft'
                ? JSON.stringify([choice.requestId, choice.needId, choice.action]) : crypto.randomUUID(), choice)}
              onUploadMaterial={async (file, githubSourceUrl) => {
                const form = new FormData();
                form.append('file', file);
                if (githubSourceUrl) form.append('githubSourceUrl', githubSourceUrl);
                const response = await fetch(`${getApiBaseUrl()}${root}/library/uploads`, {
                  method: 'POST', headers: { authorization: `Bearer ${getStoredAuthToken()}`, 'Idempotency-Key': crypto.randomUUID() }, body: form
                });
                if (!response.ok) throw new Error(zh ? '文件上传失败' : 'File upload failed');
                return response.json() as Promise<{ versionId: string }>;
              }}
              onReviewed={data?.briefConfirmed && onOpenProduction
                ? () => { onChecklistOpenChange(false); onOpenProduction(); } : undefined} />
          ) : productionDraft ? <MarkdownMessage compact>{productionDraft.content}</MarkdownMessage> : (
            <p>{zh ? '可以先用当前对话起草开场口播、镜头与素材分工。口播稿还可以继续改。'
              : 'Draft an opening, shots, and a materials list from the current conversation. Narration can still change.'}</p>
          )}
          {latestDraftReply && !checklistReady ? <p role="status">{zh
            ? 'AI 已回复，但没有按清单格式整理。可以参考原回复或重新起草。'
            : 'AI replied without the checklist format. Review the reply or draft again.'}</p> : null}
          {checklistPending ? <p role="status">{zh ? 'AI 正在起草制作清单…' : 'AI is drafting the checklist…'}</p> : null}
          {checklistTask && ['failed', 'interrupted', 'cancelled'].includes(checklistTask.status) ? (
            <p role="status">{zh ? '本次起草未完成，可以重新起草。' : 'This draft did not complete. You can draft again.'}</p>
          ) : null}
          {!executionAvailable && <p>{zh ? '连接本机助手后可以起草。' : 'Connect the local assistant to draft a checklist.'}</p>}
          {composerError ? <p className="ms-inline-error" role="alert">{composerError}</p> : null}
          {!checklistReady && (
            <div className="ms-row-actions">
              <Button size="sm" variant="primary" disabled={!githubSelectionPending && (!executionAvailable || active || busy)}
                onClick={() => void requestProductionDraft()}>
                {githubSelectionPending ? (zh ? '选定仓库' : 'Select repositories') : productionDraft ? (zh ? '重新起草' : 'Draft again') : (zh ? '让 AI 起草' : 'Draft with AI')}
              </Button>
            </div>
          )}
          </>}
        </div>
      </Drawer>
      <Drawer isOpen={Boolean(workflowRecord)} onClose={() => setWorkflowRecordId(null)}
        title={historicalDraft ? (zh ? '历史制作清单草稿' : 'Historical checklist draft') : checklistRecord && 'version' in checklistRecord
          ? (zh ? '已确认的制作清单' : 'Confirmed production checklist')
          : selectedRedesign ? (zh ? '本次分镜重做' : 'Shot redesign run') : (zh ? '本次素材搜索' : 'Material search run')}>
        {historicalDraft ? <MarkdownMessage compact>{historicalDraft.content}</MarkdownMessage>
          : checklistRecord && 'version' in checklistRecord ? <div className="cw-production-checklist">
          {checklistRecord.items.map(({ title, body }, index) => <section key={index}>
            <h3>{title}</h3><MarkdownMessage compact>{body}</MarkdownMessage>
          </section>)}
          {checklistRecord.requestedMaterials && <MarkdownMessage compact>{checklistRecord.requestedMaterials}</MarkdownMessage>}
        </div> : selectedRedesign && selectedSearchReply ? <MarkdownMessage compact>{selectedSearchReply.content}</MarkdownMessage>
          : selectedMaterialPlan && workflowRecord ? <>
            {selectedSearchResult?.items ? <MaterialPreparation key={workflowRecord.id}
              requestId={workflowRecord.id} workspaceId={workspaceId} projectId={projectId} plan={selectedMaterialPlan}
              saved={{ ...selectedSearchResult, items: selectedSearchResult.items }}
              choices={materialChoices} zh={zh} disabled={true}
              onResults={async () => undefined} onChoice={async () => undefined} />
              : <MaterialPlanOverview plan={selectedMaterialPlan} zh={zh} />}
            {checklistReady && workflowRecordId === latestMaterialRequest?.id && <Button size="sm" onClick={() => {
              setWorkflowRecordId(null);
              onChecklistOpenChange(true);
            }}>{zh ? '打开制作清单继续准备' : 'Continue in the production checklist'}</Button>}
          </>
          : selectedSearchQuery && workflowRecord ? <ProductionMaterialSearch key={workflowRecord.id}
          query={selectedSearchQuery} zh={zh} disabled={false} savedResults={selectedSearchResult?.candidates}
          onResults={(candidates) => void saveWorkflowEvent('material_search_result', workflowRecord.id, { requestId: workflowRecord.id, query: selectedSearchQuery, candidates })
            .catch(() => setComposerError(zh ? '素材搜索结果未能保存。' : 'Could not save material search results.'))} />
          : <p role="status">{selectedSearchTask && activeStatuses.includes(selectedSearchTask.status)
            ? (zh ? '任务进行中…' : 'Task in progress…')
            : selectedSearchTask?.status === 'failed' ? (zh ? '任务执行失败。可从制作清单重试。' : 'The task failed. Retry in the production checklist.')
            : selectedSearchTask?.status === 'completed' && workflowRecord?.content.startsWith(materialSearchPrefix)
              ? (zh ? '任务已结束，但未生成可用的素材清单。可从制作清单重试。' : 'The task finished without a usable material plan. Retry in the production checklist.')
              : (zh ? '本次任务没有可查看的结果。' : 'No results are available for this run.')}</p>}
      </Drawer>
    </AssistantRuntimeProvider>
  );
}

export function NewProjectConversation({
  workspaceId,
  disabled,
  context,
  preset,
  remotionTemplate,
  creationTemplateSlug,
  onCreationTemplateChange,
  initialPrompt,
  autoSend,
  autoSendKey,
  inspirations,
  onInspirationSelect,
  onTemplateChange,
  onCreate,
}: {
  workspaceId: string;
  disabled: boolean;
  context?: ReactNode;
  preset?: CreationPreset;
  remotionTemplate?: RemotionTemplate;
  creationTemplateSlug?: string;
  onCreationTemplateChange?: (slug?: string) => void;
  initialPrompt?: string;
  autoSend?: boolean;
  autoSendKey?: string;
  inspirations: Array<{ id: string; title: string; tags: string[] }>;
  onInspirationSelect: (id: string) => void;
  onTemplateChange: (template?: CreationPreset | RemotionTemplate) => void;
  onCreate: (content: string, attachments: MaxSocialPendingAttachment[]) => Promise<void>;
}) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [busy, setBusy] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [composerDragging, setComposerDragging] = useState(false);
  const mentionId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; end: number; query: string } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [skillWorkspace, setSkillWorkspace] = useState<string | null>(null);
  const [creationTemplates, setCreationTemplates] = useState<CreationTemplateRecord[]>([]);
  useEffect(() => {
    if (!workspaceId) return;
    let current = true;
    void apiRequest<{ installed: boolean }>(`/workspaces/${workspaceId}/runtime-skills`)
      .then(result => { if (current) setSkillWorkspace(result.installed ? workspaceId : null); })
      .catch(() => { if (current) setSkillWorkspace(null); });
    void apiRequest<CreationTemplateRecord[]>(`/workspaces/${workspaceId}/creation-templates`)
      .then(items => { if (current) setCreationTemplates(items); })
      .catch(() => { if (current) setCreationTemplates([]); });
    return () => { current = false; };
  }, [workspaceId]);
  const presetName = (id: CreationPreset) => zh ? creationPresets[id].nameZh : creationPresets[id].nameEn;
  const activeCreationTemplate = creationTemplateSlug ? creationTemplates.find(item => item.slug === creationTemplateSlug) : undefined;
  const format = activeCreationTemplate ? activeCreationTemplate.format : remotionTemplate ? 'video' : preset ? creationPresets[preset].format : undefined;
  const selectedTemplate = activeCreationTemplate
    ? activeCreationTemplate.name
    : creationTemplateSlug
      ? creationTemplateSlug
      : remotionTemplate ? (zh ? remotionTemplate.name : remotionTemplate.nameEn) : preset ? presetName(preset) : '';
  const placeholder = format === 'image'
    ? (zh ? '这张图想表达什么？可以贴链接或添加参考图。' : 'What should this image communicate? Add a link or reference image.')
    : format === 'carousel'
      ? (zh ? '想用这组轮播讲清什么？' : 'What should this carousel explain?')
      : format === 'video'
        ? (zh ? '想做什么视频？可以写个想法、贴链接或添加素材。' : 'What video would you like to make? Add a rough idea, link, or file.')
        : (zh ? '描述你想做的作品，或贴一条参考链接。' : 'Describe what you want to create, or paste a reference link.');
  const query = mention?.query.toLocaleLowerCase() ?? '';
  const category = mentionCategories.get(query);
  const matches = (kind: 'skill' | 'template' | 'inspiration', text: string) =>
    category ? category === kind : text.toLocaleLowerCase().includes(query);
  const choices = [
    ...(skillWorkspace === workspaceId && matches('skill', lemoSkill.id) ? [{ kind: 'skill' as const, id: lemoSkill.id, name: lemoSkill.name }] : []),
    ...creationTemplates
      .filter(item => matches('template', `${item.name} ${item.slug} ${item.summary} ${item.direction.genre} 模板 template 视频 video`))
      .map(item => ({ kind: 'creation_template' as const, id: item.slug, name: item.name, slug: item.slug })),
    ...imageCreationPresetIds.map(id => ({ id, name: presetName(id), template: id }))
      .filter(choice => matches('template', choice.name + ' ' + choice.id + ' 图文 image 模板 template'))
      .map(choice => ({ ...choice, kind: 'template' as const })),
    ...inspirations.filter(item => matches('inspiration', [item.title, ...item.tags].join(' ')))
      .map(item => ({ kind: 'inspiration' as const, id: item.id, name: item.title })),
  ];
  const activeChoiceIndex = Math.min(highlight, choices.length - 1);
  const activeChoiceId = mention && activeChoiceIndex >= 0 ? mentionId + '-' + activeChoiceIndex : undefined;
  useEffect(() => {
    if (activeChoiceId) document.getElementById(activeChoiceId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeChoiceId]);
  const [welcome] = useState<ConversationMessage>(() => ({
    id: 'new-project-welcome',
    role: 'assistant',
    content: zh
      ? '告诉我你想做什么作品。可以从一个模糊想法、一条链接或现有素材开始，我会先分析方向、受众和表达脉络，再与你逐项确认。'
      : 'Tell me what you want to create. Start with a rough idea, a link, or existing material. I will analyze the direction, audience, and narrative before confirming the facts with you.',
    createdAt: new Date().toISOString(),
    taskId: null,
    automated: false,
  }));
  const [pendingNewMessage, setPendingNewMessage] = useState<ConversationMessage | null>(null);
  const newThreadMessages = useMemo(
    () => (pendingNewMessage ? [welcome, pendingNewMessage] : [welcome]),
    [welcome, pendingNewMessage]
  );
  const runtime = useExternalStoreRuntime<ConversationMessage>({
    messages: newThreadMessages,
    convertMessage: convertConversationMessage,
    isRunning: busy,
    isSendDisabled: disabled || busy,
    adapters: { attachments: maxSocialAttachmentAdapter },
    onNew: async (message) => {
      setBusy(true);
      setComposerError('');
      const content = appendMessageText(message);
      try {
        if (!content) throw new Error(zh ? '先说说你想创作什么。' : 'Describe what you want to create first.');
        const items = message.attachments ?? [];
        if (items.length > pastedTextAttachmentMaxCount) throw new Error(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
        setPendingNewMessage({
          id: 'pending-new-project-message',
          role: 'user',
          content,
          createdAt: new Date().toISOString(),
          taskId: null,
          automated: false,
          attachments: items.map((item) => ({
            filename: item.name,
            contentType: item.contentType ?? item.file?.type ?? 'application/octet-stream',
            byteSize: item.file?.size ?? 0,
          }))
        });
        const attachments = await Promise.all(items.map((attachment, index) => {
          if (!attachment.file) throw new Error(zh ? '附件文件已失效，请重新添加。' : 'The attachment is no longer available. Add it again.');
          return createPendingFileAttachment(attachment.file, index + 1, true);
        }));
        await onCreate(content, attachments);
      } catch (caught) {
        setPendingNewMessage(null);
        const detail = caught instanceof Error ? caught.message : String(caught);
        setComposerError(detail);
        throw new MessageNotSentError(detail);
      } finally {
        setBusy(false);
      }
    },
  });
  const autoSentRef = useRef<string | null>(null);
  useEffect(() => {
    const trimmed = initialPrompt?.trim();
    if (!trimmed || disabled) return;
    const key = autoSendKey || trimmed;
    if (autoSend) {
      if (autoSentRef.current === key) return;
      try {
        const storageKey = `maxsocial:home-autosend:${key}`;
        if (sessionStorage.getItem(storageKey)) return;
        sessionStorage.setItem(storageKey, '1');
      } catch {
        // Ignore sessionStorage restrictions
      }
      autoSentRef.current = key;
      void (async () => {
        setBusy(true);
        setComposerError('');
        setPendingNewMessage({
          id: 'pending-new-project-message',
          role: 'user',
          content: trimmed,
          createdAt: new Date().toISOString(),
          taskId: null,
          automated: false
        });
        try {
          await onCreate(trimmed, []);
        } catch (caught) {
          setPendingNewMessage(null);
          setComposerError(caught instanceof Error ? caught.message : String(caught));
        } finally {
          setBusy(false);
        }
      })();
      return;
    }
    if (!runtime.thread.composer.getState().text.trim()) {
      runtime.thread.composer.setText(trimmed);
    }
  }, [initialPrompt, autoSend, autoSendKey, disabled]);

  const voice = useVoiceTranscription({
    workspaceId,
    zh,
    onError: setComposerError,
    onTranscript: (transcript) => {
      const existing = runtime.thread.composer.getState().text;
      const next = existing.trim() ? `${existing.trimEnd()} ${transcript}` : transcript;
      runtime.thread.composer.setText(next);
      setComposerError('');
      inputRef.current?.focus();
    }
  });

  function updateMention(input: HTMLTextAreaElement) {
    const end = input.selectionStart;
    const match = /(?:^|\s)@([^\s@]*)$/u.exec(input.value.slice(0, end));
    setMention(match ? { start: end - match[1].length - 1, end, query: match[1] } : null);
    setHighlight(0);
  }

  function chooseMention(choice: (typeof choices)[number]) {
    const input = inputRef.current;
    if (input && mention) {
      const token = choice.kind === 'skill' ? '@' + choice.name + ' ' : '';
      const text = input.value.slice(0, mention.start) + token + input.value.slice(mention.end);
      runtime.thread.composer.setText(text);
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(mention.start + token.length, mention.start + token.length);
      });
    }
    setMention(null);
    if (choice.kind === 'creation_template') onCreationTemplateChange?.(choice.slug);
    if (choice.kind === 'template') onTemplateChange(choice.template);
    if (choice.kind === 'skill') { onTemplateChange(); onCreationTemplateChange?.(); }
    if (choice.kind === 'inspiration') onInspirationSelect(choice.id);
  }

  function handleMentionKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!mention || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setMention(null);
    } else if (choices.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setHighlight((activeChoiceIndex + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length);
    } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && activeChoiceIndex >= 0) {
      event.preventDefault();
      event.stopPropagation();
      chooseMention(choices[activeChoiceIndex]);
    }
  }

  async function addComposerFiles(files: File[]) {
    setComposerDragging(false);
    if (!files.length) return;
    const composer = runtime.thread.composer;
    const count = composer.getState().attachments.length;
    if (count + files.length > pastedTextAttachmentMaxCount) {
      setComposerError(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
      return;
    }
    const prepared = await prepareAttachmentFiles(files);
    const issue = prepared.map(file => inputAttachmentIssue(file, zh)).find(Boolean);
    if (issue) { setComposerError(issue); return; }
    try {
      await Promise.all(prepared.map((file) => composer.addAttachment(file)));
      setComposerError('');
    } catch (caught) {
      setComposerError((caught as Error).message);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractClipboardFiles(event.clipboardData);
    if (files.length) {
      event.preventDefault();
      void addComposerFiles(files);
      return;
    }
    const text = event.clipboardData.getData('text/plain');
    if (!text || !shouldConvertPasteToAttachment(text)) return;
    event.preventDefault();
    const count = runtime.thread.composer.getState().attachments.length;
    if (count >= pastedTextAttachmentMaxCount) {
      setComposerError(zh ? '每条消息最多添加 3 个附件。' : 'Attach up to 3 files per message.');
      return;
    }
    const attachment = createPendingTextAttachment(text, count + 1);
    void runtime.thread.composer.addAttachment(new File([attachment.content ?? text], attachment.filename, { type: 'text/plain' }))
      .then(() => setComposerError(''))
      .catch((caught: unknown) => setComposerError((caught as Error).message));
  }

  return <AssistantRuntimeProvider runtime={runtime}>
    <ThreadPrimitive.Root className="cw-conversation cw-new-conversation" aria-label={zh ? '开始新作品对话' : 'Start a new creation'}>
      <ThreadPrimitive.Viewport className="cw-conversation-feed" autoScroll>
        <div className="cw-new-conversation-heading">
          <small>{zh ? '新作品' : 'New creation'}</small>
          <h2>{zh ? '你想创作什么？' : 'What do you want to create?'}</h2>
          <p>{zh ? '先自由描述，AI 会分析并通过对话逐步收敛，不需要先填完整表单。' : 'Describe it freely. AI will analyze and narrow the direction through conversation.'}</p>
        </div>
        <ThreadPrimitive.Messages>{({ message }) => {
          const original = newThreadMessages.find((item) => item.id === message.id);
          return original ? <ConversationTurn message={original} task={undefined} guidance={undefined} currentGuidance={false}
            proposal={undefined} briefConfirmed={false} active={busy} busy={busy} locale={locale} zh={zh} labels={{}}
            onApply={async()=>{}} onConfirmPlan={async()=>{}} onSubmitClarifications={async()=>{}} /> : null;
        }}</ThreadPrimitive.Messages>
        {busy && pendingNewMessage && (
          <p className="cw-conversation-status" role="status">
            {zh ? '正在创建作品并整理初始素材…' : 'Creating project and preparing initial context…'}
          </p>
        )}
      </ThreadPrimitive.Viewport>
      <div className="cw-conversation-dock">
        <ComposerPrimitive.Root className="cw-conversation-composer" data-dragging={composerDragging || undefined}
          onDragEnter={(event) => { event.preventDefault(); setComposerDragging(true); }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setComposerDragging(false); }}
          onDrop={(event) => { event.preventDefault(); void addComposerFiles(Array.from(event.dataTransfer.files)); }}>
          <ComposerPrimitive.Attachments>{({ attachment }) => <AttachmentPrimitive.Root className="ms-agent-attachment">
            <span className="ms-agent-attachment__icon" aria-hidden="true">{attachment.contentType?.startsWith('image/') ? 'IMG' : attachment.contentType?.startsWith('video/') ? <Video size={16} /> : 'FILE'}</span>
            <span className="ms-agent-attachment__copy"><strong><AttachmentPrimitive.Name /></strong>{attachment.file && <span>{formatAttachmentByteSize(attachment.file.size)}</span>}</span>
            <AttachmentPrimitive.Remove className="ms-agent-attachment__remove" aria-label={(zh ? '移除 ' : 'Remove ') + attachment.name}><X aria-hidden="true" /></AttachmentPrimitive.Remove>
          </AttachmentPrimitive.Root>}</ComposerPrimitive.Attachments>
          {mention && <div className="cw-template-mention" id={mentionId} role="listbox" aria-label={zh ? '选择引用内容' : 'Choose a reference'}>
            {choices.length ? choices.map((choice, index) => <button type="button" role="option" id={mentionId + '-' + index}
              key={choice.kind + ':' + (choice.id ?? 'auto')} aria-selected={activeChoiceIndex === index}
              onMouseDown={event => event.preventDefault()} onClick={() => chooseMention(choice)}>
              {choice.name}{choice.kind === 'skill' ? ' · Skill' : choice.kind === 'creation_template' || choice.kind === 'template' ? (zh ? ' · 模板' : ' · Template') : choice.kind === 'inspiration' ? (zh ? ' · 灵感' : ' · Inspiration') : ''}
            </button>)
              : <p role="status">{zh ? '没有找到匹配的选项' : 'No matching options'}</p>}
          </div>}
          <ComposerPrimitive.Input ref={inputRef} className="ms-textarea" aria-autocomplete="list"
            aria-controls={mention ? mentionId : undefined} aria-activedescendant={activeChoiceId} aria-label={zh ? '描述你想创作的作品' : 'Describe the work you want to create'}
            placeholder={placeholder}
            maxLength={20000} minRows={3} maxRows={8} addAttachmentOnPaste={false} submitMode="enter"
            onPaste={handlePaste} onChange={event => updateMention(event.currentTarget)}
            onKeyDownCapture={handleMentionKey} onBlur={() => setMention(null)} />
          <footer className={`cw-conversation-composer-footer${voice.isBusy ? ' is-voice-active' : ''}`}>
            {voice.isBusy ? (
              <VoiceWaveformBar phase={voice.phase} elapsed={voice.elapsed} levels={voice.levels} zh={zh} />
            ) : <>
              <label className="cw-conversation-attach" aria-label={zh ? '添加附件' : 'Add attachments'} title={zh ? '添加附件' : 'Add attachments'}>
                <Paperclip aria-hidden="true" />
                <input className="ms-sr-only" type="file" multiple onChange={(event) => { void addComposerFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} />
              </label>
              {selectedTemplate && <button type="button" className="cw-asset-control cw-template-mention-selection" onClick={() => { onTemplateChange(); onCreationTemplateChange?.(); }}
                aria-label={zh ? '清除所选模板：' + selectedTemplate : 'Clear template: ' + selectedTemplate}>
                {selectedTemplate}{remotionTemplate ? ' · v'+remotionTemplate.version : ''}<X size={14} aria-hidden="true" />
              </button>}
              {context}
              <NewProjectAttachmentHint zh={zh} />
            </>}
            <div className="cw-conversation-composer-actions">
              <VoiceToggleButton phase={voice.phase} disabled={disabled || busy || !workspaceId} zh={zh} onClick={voice.toggle} />
              <ComposerPrimitive.Send className="cw-conversation-send" disabled={disabled || busy || voice.isBusy} aria-label={zh ? '开始分析' : 'Start analysis'} title={zh ? '开始分析' : 'Start analysis'}>
                <ArrowUp aria-hidden="true" />
              </ComposerPrimitive.Send>
            </div>
          </footer>
          {composerError && <span className="cw-conversation-composer-error" role="alert">{composerError}</span>}
        </ComposerPrimitive.Root>
      </div>
    </ThreadPrimitive.Root>
  </AssistantRuntimeProvider>;
}

function NewProjectAttachmentHint({ zh }: { zh: boolean }) {
  const count = useAuiState(state => state.composer.attachments.length);
  const hint = zh ? '输入 @ 引用' : 'Type @ to reference';
  return count ? null : <span className="cw-conversation-caption cw-intake-reference-hint"
    title={zh ? '输入 @ 搜索模板、Skill 或灵感' : 'Type @ to search templates, skills, or inspiration'}>{hint}</span>;
}
