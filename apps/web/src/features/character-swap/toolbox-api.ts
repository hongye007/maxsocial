import {
  apiRequest,
  getApiBaseUrl,
  getStoredAuthToken,
  uploadCharacterSwapAsset
} from '../../lib/api/client';
import type { WorkspacePickerAsset } from './workspace-asset-picker';
import type { CloneableMotionJob } from './motion-pipeline';

export type ToolboxTab = 'motion' | 'sheet' | 'upscale' | 'capture';

export type WorkerStatus = {
  configured: boolean;
  healthy: boolean;
  comfyReady?: boolean;
  ortProviders?: string[];
  hyperswapReady?: boolean;
  queueDepth?: number;
  gpu?: string;
  error?: string;
};

export type WorkspaceProjectItem = {
  id: string;
  title: string;
  status?: string;
};

export type ToolboxAsset = WorkspacePickerAsset & {
  createdAt?: string;
  version: WorkspacePickerAsset['version'] & {
    provenance?: {
      mediaCategory?: string;
      mediaSubTag?: string;
      characterGroup?: string;
      sourceKind?: string;
      tool?: string;
    } | null;
  };
};

export type ToolboxJobKind =
  | 'character_swap'
  | 'character_sheet'
  | 'outfit_extract'
  | 'motion_transfer'
  | 'upscale_2k';

export type ToolboxJobStatus =
  | 'scheduled'
  | 'queued'
  | 'preparing'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export interface ToolboxJob extends CloneableMotionJob {
  id: string;
  kind?: ToolboxJobKind;
  workspaceId?: string;
  projectId?: string;
  parentJobId?: string;
  status: ToolboxJobStatus;
  stage: string;
  progress: number;
  mode: 'face_only' | 'full_character';
  enableFaceLock: boolean;
  upscale2k: boolean;
  autoGenerateRef?: boolean;
  durationSeconds?: number;
  loraStrength?: number;
  taraStrength?: number;
  backgroundMode?: 'replace_with_reference' | 'preserve_source';
  faceLockBlend?: number;
  sourceVideoVersionId?: string;
  sourceVideoWorkerFile?: string;
  characterSheetVersionId?: string;
  referenceImageVersionId?: string;
  referenceImageWorkerFile?: string;
  faceCloseupVersionId?: string;
  sourceCached?: boolean;
  outputVersionId?: string;
  outputFilename?: string;
  outputMediaType?: string;
  outputWorkerFile?: string;
  outputCached?: boolean;
  outputCacheStale?: boolean;
  promotedProjectId?: string;
  promotedAssetId?: string;
  promotedProjectTitle?: string;
  libraryVersionId?: string;
  libraryCategory?: 'character' | 'outfit' | 'footage' | 'brand_media' | 'audio';
  outputMeta?: {
    width?: number;
    height?: number;
    durationSeconds?: number;
    sizeBytes?: number;
  };
  elapsedSeconds?: number;
  error?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PromoteJobResponse {
  job: ToolboxJob;
  projectId: string;
  assetId: string | null;
  title: string;
  publishingUrl: string;
  alreadyExisted: boolean;
}

export interface AttachJobToWorkResponse {
  job: ToolboxJob;
  projectId: string;
  projectTitle: string;
  versionId: string | null;
  referenceId: string | null;
  filename: string;
}

export interface SaveToLibraryResponse {
  job?: ToolboxJob;
  versionId: string;
  category: string;
  alreadyExisted?: boolean;
  deduplicated?: boolean;
}

export async function fetchToolboxStatus(workspaceId: string): Promise<WorkerStatus> {
  return apiRequest<WorkerStatus>(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/status`).catch(
    (err: unknown) => ({
      configured: false,
      healthy: false,
      error: err instanceof Error ? err.message : undefined
    })
  );
}

export async function listToolboxJobs(workspaceId: string): Promise<ToolboxJob[]> {
  const res = await apiRequest<{ jobs: ToolboxJob[] }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs`
  ).catch(() => ({ jobs: [] as ToolboxJob[] }));
  return Array.isArray(res?.jobs) ? res.jobs : [];
}

export async function syncToolboxJob(workspaceId: string, jobId: string): Promise<ToolboxJob> {
  const res = await apiRequest<{ job: ToolboxJob }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs/${encodeURIComponent(jobId)}`
  );
  return res.job;
}

export async function fetchWorkspaceMedia(workspaceId: string): Promise<ToolboxAsset[]> {
  const res = await apiRequest<ToolboxAsset[]>(
    `/workspaces/${encodeURIComponent(workspaceId)}/reusable-media`
  ).catch(() => []);
  return Array.isArray(res) ? res : [];
}

export async function fetchWorkspaceProjects(workspaceId: string): Promise<WorkspaceProjectItem[]> {
  const res = await apiRequest<WorkspaceProjectItem[] | { items?: WorkspaceProjectItem[] }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/content-projects`
  ).catch(() => []);
  const items = Array.isArray(res) ? res : res.items ?? [];
  return items.filter((p) => p.status !== 'archived');
}

export async function uploadFileToToolboxLibrary(
  workspaceId: string,
  file: File,
  category: 'character' | 'outfit' | 'footage' | 'brand_media' | 'audio',
  subTag?: string
): Promise<{ versionId: string; filename: string }> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('category', category);
  if (subTag) form.append('subTag', subTag);
  const token = getStoredAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(
    `${getApiBaseUrl()}/workspaces/${encodeURIComponent(workspaceId)}/character-swap/library/upload`,
    { method: 'POST', headers, body: form }
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || `Upload failed (HTTP ${res.status})`);
  }
  return (await res.json()) as { versionId: string; filename: string };
}

export async function extractMotionTemplateFrame(
  workspaceId: string,
  motionVideoVersionId: string,
  timestampSeconds?: number
): Promise<{ versionId: string; filename: string; dataUrl: string }> {
  return apiRequest(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/extract-template-frame`, {
    method: 'POST',
    timeoutMs: 60_000,
    body: {
      motionVideoVersionId,
      timestampSeconds
    }
  });
}

export async function generateMotionRefImage(
  workspaceId: string,
  body: {
    characterSheetVersionId: string;
    templateImageVersionId?: string;
    motionVideoVersionId?: string;
    preserveVideoBackground?: boolean;
    outfit?: string;
    enhanceBackground?: boolean;
  }
): Promise<{ versionId: string; file: string; engine: 'cloud' | 'comfyui'; dataUrl: string }> {
  return apiRequest(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/motion-ref-image`, {
    method: 'POST',
    timeoutMs: 120_000,
    body
  });
}

export async function startMotionTransferJob(
  workspaceId: string,
  body: {
    parentJobId?: string;
    referenceImageVersionId?: string;
    characterSheetVersionId?: string;
    faceCloseupVersionId?: string;
    motionVideoVersionId: string;
    outfit?: string;
    enhanceBackground?: boolean;
    prompt?: string;
    backgroundMode: 'replace_with_reference' | 'preserve_source';
    preset: '736p' | '576p' | '480p';
    durationSeconds: number;
    taraStrength: number;
    enableFaceLock: boolean;
    delivery1080p: boolean;
    scheduleOnly: boolean;
    autoGenerateRef: boolean;
    consentConfirmed: boolean;
  }
): Promise<ToolboxJob> {
  const res = await apiRequest<{ job: ToolboxJob }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/motion-transfer-jobs`,
    { method: 'POST', timeoutMs: 95_000, body }
  );
  return res.job;
}

export async function startCharacterSheetJob(
  workspaceId: string,
  body: {
    parentJobId?: string;
    portraitVersionId?: string;
    portraitWorkerFile?: string;
    outfitVersionId?: string;
    styleNote?: string;
  }
): Promise<ToolboxJob> {
  const res = await apiRequest<{ job: ToolboxJob }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/sheet-jobs`,
    { method: 'POST', timeoutMs: 95_000, body }
  );
  return res.job;
}

export async function startUpscale2kJob(
  workspaceId: string,
  body: {
    parentJobId?: string;
    sourceVideoVersionId?: string;
    sourceVideoWorkerFile?: string;
  }
): Promise<ToolboxJob> {
  const res = await apiRequest<{ job: ToolboxJob }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/upscale-jobs`,
    { method: 'POST', timeoutMs: 95_000, body }
  );
  return res.job;
}

export async function dispatchScheduledJobs(workspaceId: string): Promise<{ dispatched: boolean; jobId?: string; reason?: string }> {
  return apiRequest(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/dispatch-scheduled`, {
    method: 'POST'
  });
}

export async function promoteJobToWork(
  workspaceId: string,
  jobId: string,
  body?: { title?: string; description?: string }
): Promise<PromoteJobResponse> {
  return apiRequest<PromoteJobResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs/${encodeURIComponent(jobId)}/promote-to-work`,
    { method: 'POST', timeoutMs: 60_000, body: body ?? {} }
  );
}

export async function attachJobToWork(
  workspaceId: string,
  jobId: string,
  projectId: string
): Promise<AttachJobToWorkResponse> {
  return apiRequest<AttachJobToWorkResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs/${encodeURIComponent(jobId)}/attach-to-work`,
    { method: 'POST', timeoutMs: 60_000, body: { projectId } }
  );
}

export async function saveJobToLibrary(
  workspaceId: string,
  jobId: string,
  body?: { category?: 'character' | 'outfit' | 'footage' | 'brand_media' | 'audio'; filename?: string }
): Promise<SaveToLibraryResponse> {
  return apiRequest<SaveToLibraryResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs/${encodeURIComponent(jobId)}/save-to-library`,
    { method: 'POST', timeoutMs: 60_000, body: body ?? {} }
  );
}

export async function deleteToolboxJob(workspaceId: string, jobId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE'
  });
}

export { uploadCharacterSwapAsset };
