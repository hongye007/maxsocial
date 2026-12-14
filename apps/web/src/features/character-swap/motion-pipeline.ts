export type CharacterInputRole = 'portrait' | 'three_view' | 'makeup_ref' | 'unknown';
export type MotionStepId = 'video' | 'character' | 'ref' | 'generate' | 'output';
export type StepVisualStatus = 'pending' | 'ready' | 'skipped' | 'stale' | 'running' | 'done' | 'error';

export interface MotionPipelineState {
  videoVersionId: string;
  videoDurationSeconds: number | null;
  durationLimitInput: string;
  templateVersionId: string;
  characterVersionId: string;
  characterRole: CharacterInputRole;
  preserveVideoBackground: boolean;
  outfitSpec: string;
  enhanceBackground: boolean;
  generatedRefVersionId: string;
  generatedRefPreviewUrl: string;
  generatedRefSourceSignature: string;
  preset: '736p' | '576p' | '480p';
  delivery1080p: boolean;
  enableFaceLock: boolean;
  faceCloseupVersionId: string;
  taraStrength: number;
  customPrompt: string;
  selectedJobId: string;
  lastRunSignature: string;
}

export interface CloneableMotionJob {
  id: string;
  sourceVideoVersionId?: string;
  characterSheetVersionId?: string;
  referenceImageVersionId?: string;
  faceCloseupVersionId?: string;
  backgroundMode?: 'replace_with_reference' | 'preserve_source';
  durationSeconds?: number;
  taraStrength?: number;
  enableFaceLock?: boolean;
  scheduledMotionInput?: {
    motionVideoVersionId?: string;
    characterSheetVersionId?: string;
    referenceImageVersionId?: string;
    faceCloseupVersionId?: string;
    outfit?: string;
    enhanceBackground?: boolean;
    prompt?: string;
    preset?: '736p' | '576p' | '480p';
    delivery1080p?: boolean;
    durationSeconds?: number;
    taraStrength?: number;
    enableFaceLock?: boolean;
    backgroundMode?: 'replace_with_reference' | 'preserve_source';
  };
}

export type MotionPipelineAction =
  | { type: 'SET_VIDEO'; versionId: string }
  | { type: 'SET_VIDEO_DURATION'; seconds: number | null }
  | { type: 'SET_DURATION_LIMIT'; value: string }
  | { type: 'SET_TEMPLATE'; versionId: string }
  | { type: 'SET_CHARACTER'; versionId: string; role: CharacterInputRole }
  | { type: 'SET_PRESERVE_BG'; value: boolean }
  | { type: 'SET_OUTFIT_SPEC'; value: string }
  | { type: 'SET_ENHANCE_BG'; value: boolean }
  | { type: 'SET_GENERATED_REF'; versionId: string; previewUrl: string }
  | { type: 'CLEAR_GENERATED_REF' }
  | {
      type: 'SET_ADVANCED';
      patch: Partial<
        Pick<
          MotionPipelineState,
          'preset' | 'delivery1080p' | 'enableFaceLock' | 'faceCloseupVersionId' | 'taraStrength' | 'customPrompt'
        >
      >;
    }
  | { type: 'SELECT_JOB'; jobId: string }
  | { type: 'MARK_RUN_SUBMITTED'; jobId: string }
  | { type: 'CLONE_FROM_JOB'; job: CloneableMotionJob; resolvedCharacterRole?: CharacterInputRole }
  | {
      type: 'PREFILL_FROM_URL';
      videoVersionId?: string;
      characterVersionId?: string;
      characterRole?: CharacterInputRole;
      refVersionId?: string;
    };

export function createInitialMotionPipelineState(): MotionPipelineState {
  return {
    videoVersionId: '',
    videoDurationSeconds: null,
    durationLimitInput: '',
    templateVersionId: '',
    characterVersionId: '',
    characterRole: 'unknown',
    preserveVideoBackground: false,
    outfitSpec: '',
    enhanceBackground: true,
    generatedRefVersionId: '',
    generatedRefPreviewUrl: '',
    generatedRefSourceSignature: '',
    preset: '736p',
    delivery1080p: true,
    enableFaceLock: true,
    faceCloseupVersionId: '',
    taraStrength: 1.1,
    customPrompt: '',
    selectedJobId: '',
    lastRunSignature: ''
  };
}

export function inferCharacterRoleFromSubTag(subTag?: string): CharacterInputRole {
  if (subTag === 'makeup_ref') return 'makeup_ref';
  if (subTag === 'three_view') return 'three_view';
  if (subTag === 'portrait') return 'portrait';
  return 'unknown';
}

export function isRefStepSkipped(state: MotionPipelineState): boolean {
  return Boolean(state.characterVersionId) && state.characterRole === 'makeup_ref';
}

export function effectiveRefVersionId(state: MotionPipelineState): string {
  if (isRefStepSkipped(state)) return state.characterVersionId;
  return state.generatedRefVersionId;
}

export function computeRefUpstreamSignature(state: MotionPipelineState): string {
  return JSON.stringify([
    state.characterVersionId,
    state.preserveVideoBackground,
    state.preserveVideoBackground ? state.videoVersionId : state.templateVersionId,
    state.outfitSpec.trim(),
    state.enhanceBackground
  ]);
}

export function computeGenerateSignature(state: MotionPipelineState): string {
  return JSON.stringify([
    state.videoVersionId,
    state.characterVersionId,
    effectiveRefVersionId(state),
    state.preserveVideoBackground,
    state.preset,
    state.delivery1080p,
    state.enableFaceLock,
    state.faceCloseupVersionId,
    state.taraStrength,
    state.customPrompt.trim(),
    state.durationLimitInput.trim()
  ]);
}

export function isRefStale(state: MotionPipelineState): boolean {
  if (isRefStepSkipped(state)) return false;
  if (!state.generatedRefVersionId) return false;
  return state.generatedRefSourceSignature !== computeRefUpstreamSignature(state);
}

export function isOutputStale(state: MotionPipelineState, hasOutput: boolean): boolean {
  if (!hasOutput || !state.lastRunSignature) return false;
  return state.lastRunSignature !== computeGenerateSignature(state);
}

export function shouldAutoGenerateRef(state: MotionPipelineState): boolean {
  if (isRefStepSkipped(state)) return false;
  return !state.generatedRefVersionId || isRefStale(state);
}

export function getRecomputeSteps(state: MotionPipelineState): MotionStepId[] {
  if (shouldAutoGenerateRef(state)) {
    return ['ref', 'generate'];
  }
  return ['generate'];
}

export function canSubmitMotionPipeline(state: MotionPipelineState, allowAutoRef: boolean): boolean {
  if (!state.videoVersionId || !state.characterVersionId) return false;
  if (isRefStepSkipped(state)) return true;
  if (state.generatedRefVersionId) return true;
  return allowAutoRef;
}

export function motionPipelineReducer(
  state: MotionPipelineState,
  action: MotionPipelineAction
): MotionPipelineState {
  switch (action.type) {
    case 'SET_VIDEO':
      return {
        ...state,
        videoVersionId: action.versionId,
        videoDurationSeconds: action.versionId === state.videoVersionId ? state.videoDurationSeconds : null
      };
    case 'SET_VIDEO_DURATION':
      return { ...state, videoDurationSeconds: action.seconds };
    case 'SET_DURATION_LIMIT':
      return { ...state, durationLimitInput: action.value };
    case 'SET_TEMPLATE':
      return { ...state, templateVersionId: action.versionId };
    case 'SET_CHARACTER':
      return {
        ...state,
        characterVersionId: action.versionId,
        characterRole: action.versionId ? action.role : 'unknown'
      };
    case 'SET_PRESERVE_BG':
      return { ...state, preserveVideoBackground: action.value };
    case 'SET_OUTFIT_SPEC':
      return { ...state, outfitSpec: action.value };
    case 'SET_ENHANCE_BG':
      return { ...state, enhanceBackground: action.value };
    case 'SET_GENERATED_REF':
      return {
        ...state,
        generatedRefVersionId: action.versionId,
        generatedRefPreviewUrl: action.previewUrl,
        generatedRefSourceSignature: computeRefUpstreamSignature(state)
      };
    case 'CLEAR_GENERATED_REF':
      return {
        ...state,
        generatedRefVersionId: '',
        generatedRefPreviewUrl: '',
        generatedRefSourceSignature: ''
      };
    case 'SET_ADVANCED':
      return { ...state, ...action.patch };
    case 'SELECT_JOB':
      return { ...state, selectedJobId: action.jobId };
    case 'MARK_RUN_SUBMITTED':
      return {
        ...state,
        selectedJobId: action.jobId,
        lastRunSignature: computeGenerateSignature(state)
      };
    case 'CLONE_FROM_JOB': {
      const src = action.job.scheduledMotionInput;
      const videoVersionId = src?.motionVideoVersionId ?? action.job.sourceVideoVersionId ?? '';
      const charId = src?.characterSheetVersionId ?? action.job.characterSheetVersionId ?? '';
      const refId = src?.referenceImageVersionId ?? action.job.referenceImageVersionId ?? '';
      const preserveBg = (src?.backgroundMode ?? action.job.backgroundMode) === 'preserve_source';
      const role: CharacterInputRole = action.resolvedCharacterRole
        ?? (!charId && refId ? 'makeup_ref' : 'three_view');
      const effectiveCharId = charId || refId;
      const next: MotionPipelineState = {
        ...state,
        videoVersionId,
        videoDurationSeconds: null,
        durationLimitInput:
          src?.durationSeconds && src.durationSeconds > 0
            ? String(src.durationSeconds)
            : action.job.durationSeconds && action.job.durationSeconds > 0
              ? String(action.job.durationSeconds)
              : '',
        characterVersionId: effectiveCharId,
        characterRole: effectiveCharId ? role : 'unknown',
        preserveVideoBackground: preserveBg,
        outfitSpec: src?.outfit ?? '',
        enhanceBackground: src?.enhanceBackground ?? true,
        generatedRefVersionId: role === 'makeup_ref' ? '' : refId,
        generatedRefPreviewUrl: '',
        generatedRefSourceSignature: '',
        preset: src?.preset ?? '736p',
        delivery1080p: src?.delivery1080p ?? true,
        enableFaceLock: src?.enableFaceLock ?? action.job.enableFaceLock ?? true,
        faceCloseupVersionId: src?.faceCloseupVersionId ?? action.job.faceCloseupVersionId ?? '',
        taraStrength: src?.taraStrength ?? action.job.taraStrength ?? 1.1,
        customPrompt: src?.prompt ?? '',
        lastRunSignature: ''
      };
      if (next.generatedRefVersionId) {
        next.generatedRefSourceSignature = computeRefUpstreamSignature(next);
      }
      return next;
    }
    case 'PREFILL_FROM_URL': {
      const next: MotionPipelineState = { ...state };
      if (action.videoVersionId) next.videoVersionId = action.videoVersionId;
      if (action.characterVersionId) {
        next.characterVersionId = action.characterVersionId;
        next.characterRole = action.characterRole ?? 'three_view';
      } else if (action.refVersionId) {
        next.characterVersionId = action.refVersionId;
        next.characterRole = 'makeup_ref';
      }
      if (action.refVersionId && action.characterVersionId) {
        next.generatedRefVersionId = action.refVersionId;
        next.generatedRefSourceSignature = computeRefUpstreamSignature(next);
      }
      return next;
    }
    default:
      return state;
  }
}

export function buildJobChildrenMap<T extends { id: string; parentJobId?: string }>(
  jobs: readonly T[]
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const job of jobs) {
    if (!job.parentJobId) continue;
    const list = map.get(job.parentJobId);
    if (list) list.push(job);
    else map.set(job.parentJobId, [job]);
  }
  return map;
}
