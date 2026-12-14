import { BadRequestException, Inject, Injectable, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { resolveWorkspaceGpuConfig } from '../system-settings/gpu-settings.js';
import {
  createPresignedS3Url,
  getS3Object,
  headS3Object,
  putS3Object,
  resolveWorkspaceS3Config
} from '../system-settings/s3-storage.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { writeProjectRevision } from './creator-contract.js';
import { decodeUploadFilename, ProjectLibraryService } from './project-library.service.js';
import { reusableRole } from './workspace-media.js';
import { ToolJobStore } from './tool-jobs/tool-job-store.js';
import { createFinalizedToolWork, toolPublishingUrl } from './tool-jobs/finalized-work.js';
import {
  buildAutoMotionTransferPrompt,
  detectVideoAnchorPlan,
  extractMotionTwoFrameGridJpeg,
  extractTemplateFrameJpeg,
  generateSkillMotionRefImage,
  generateUniversalAnchorFrame,
  type VideoAnchorPlan
} from './anchor-frame-planner.js';

export const presignCharacterSwapUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  contentType: z.string().trim().min(1).max(120).optional(),
  sizeBytes: z.number().int().positive().max(512 * 1024 * 1024).optional()
}).strict();

export const startCharacterSwapSchema = z.object({
  projectId: z.string().trim().min(1).optional(),
  parentJobId: z.string().trim().min(1).optional(),
  sourceVideoVersionId: z.string().trim().min(1).optional(),
  sourceVideoWorkerFile: z.string().trim().min(1).optional(),
  characterSheetVersionId: z.string().trim().min(1).optional(),
  characterSheetWorkerFile: z.string().trim().min(1).optional(),
  faceCloseupVersionId: z.string().trim().min(1).optional(),
  faceCloseupWorkerFile: z.string().trim().min(1).optional(),
  anchorFrameVersionId: z.string().trim().min(1).optional(),
  anchorFrameWorkerFile: z.string().trim().min(1).optional(),
  autoAnchorFrame: z.boolean().optional(),
  durationSeconds: z.number().min(0).max(120).optional(),
  mode: z.enum(['face_only', 'full_character']).default('full_character'),
  prompt: z.string().trim().max(1500).optional(),
  loraStrength: z.number().min(0.5).max(1.6).default(1.0),
  expansionPx: z.number().int().min(32).max(160).default(96),
  enableFaceLock: z.boolean().default(true),
  faceLockBlend: z.number().min(0.2).max(1.0).default(0.6),
  upscale2k: z.boolean().default(true),
  consentConfirmed: z.boolean()
}).strict().refine(
  (v) => Boolean(v.sourceVideoVersionId || v.sourceVideoWorkerFile),
  { message: '请提供参考视频（从资产库选择或直接上传）。' }
).refine(
  (v) => Boolean(v.characterSheetVersionId || v.characterSheetWorkerFile),
  { message: '请提供人物三视图/设定图（从资产库选择或直接上传）。' }
);

export const startCharacterSheetSchema = z.object({
  parentJobId: z.string().trim().min(1).optional(),
  portraitVersionId: z.string().trim().min(1).optional(),
  portraitWorkerFile: z.string().trim().min(1).optional(),
  outfitVersionId: z.string().trim().min(1).optional(),
  outfitWorkerFile: z.string().trim().min(1).optional(),
  styleNote: z.string().trim().max(400).optional()
}).strict().refine(
  (v) => Boolean(v.portraitVersionId || v.portraitWorkerFile),
  { message: '请上传或选择一张清晰正脸人像图。' }
);

export const startOutfitExtractSchema = z.object({
  parentJobId: z.string().trim().min(1).optional(),
  sourceImageVersionId: z.string().trim().min(1).optional(),
  sourceImageWorkerFile: z.string().trim().min(1).optional(),
  note: z.string().trim().max(400).optional()
}).strict().refine(
  (v) => Boolean(v.sourceImageVersionId || v.sourceImageWorkerFile),
  { message: '请上传或选择一张包含目标服饰的人物或穿搭图。' }
);

export const startUpscale2kSchema = z.object({
  projectId: z.string().trim().min(1).optional(),
  parentJobId: z.string().trim().min(1).optional(),
  sourceVideoVersionId: z.string().trim().min(1).optional(),
  sourceVideoWorkerFile: z.string().trim().min(1).optional()
}).strict().refine(
  (v) => Boolean(v.sourceVideoVersionId || v.sourceVideoWorkerFile),
  { message: '请上传或选择需要 2K 超分的视频。' }
);

export const generateMotionRefImageSchema = z.object({
  characterSheetVersionId: z.string().trim().min(1),
  templateImageVersionId: z.string().trim().min(1).optional(),
  motionVideoVersionId: z.string().trim().min(1).optional(),
  preserveVideoBackground: z.boolean().optional(),
  outfit: z.string().trim().max(300).optional(),
  background: z.string().trim().max(300).optional(),
  hairstyle: z.string().trim().max(200).optional(),
  enhanceBackground: z.boolean().default(true)
}).strict();

export const extractTemplateFrameSchema = z.object({
  motionVideoVersionId: z.string().trim().min(1),
  timestampSeconds: z.number().min(0).max(60).optional()
}).strict();

export const startMotionTransferSchema = z.object({
  projectId: z.string().trim().min(1).optional(),
  parentJobId: z.string().trim().min(1).optional(),
  referenceImageVersionId: z.string().trim().min(1).optional(),
  referenceImageWorkerFile: z.string().trim().min(1).optional(),
  characterSheetVersionId: z.string().trim().min(1).optional(),
  faceCloseupVersionId: z.string().trim().min(1).optional(),
  faceCloseupWorkerFile: z.string().trim().min(1).optional(),
  motionVideoVersionId: z.string().trim().min(1).optional(),
  motionVideoWorkerFile: z.string().trim().min(1).optional(),
  outfit: z.string().trim().max(300).optional(),
  background: z.string().trim().max(300).optional(),
  hairstyle: z.string().trim().max(200).optional(),
  enhanceBackground: z.boolean().default(true),
  prompt: z.string().trim().max(1500).optional(),
  backgroundMode: z.enum(['replace_with_reference', 'preserve_source']).default('replace_with_reference'),
  preset: z.enum(['736p', '576p', '480p']).default('736p'),
  durationSeconds: z.number().min(0).max(10).default(0),
  loraStrength: z.number().min(0.5).max(2.0).default(1.0),
  taraStrength: z.number().min(0.5).max(4.0).default(1.2),
  structureGuidance: z.number().min(1.0).max(5.0).optional(),
  structureSigmaMin: z.number().min(0).max(1.0).optional(),
  seed: z.number().int().min(0).max(2147483647).default(42),
  enableFaceLock: z.boolean().default(true),
  faceLockBlend: z.number().min(0.2).max(1.0).default(0.55),
  upscale2k: z.boolean().default(false),
  delivery1080p: z.boolean().default(true),
  scheduleOnly: z.boolean().default(false),
  autoGenerateRef: z.boolean().default(false),
  consentConfirmed: z.boolean()
}).strict().refine(
  (v) => Boolean(v.referenceImageVersionId || v.referenceImageWorkerFile || (v.autoGenerateRef && v.characterSheetVersionId)),
  { message: '请上传或选择一张 9:16 目标参考图，或开启全自动模式并选择人物卡。' }
).refine(
  (v) => Boolean(v.motionVideoVersionId || v.motionVideoWorkerFile),
  { message: '请上传或选择一段动作参考视频。' }
);

export const promoteToWorkSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).optional()
}).strict();

export const attachToWorkSchema = z.object({
  projectId: z.string().trim().min(1)
}).strict();

export const mediaLibraryCategorySchema = z.enum(['character', 'outfit', 'footage', 'brand_media', 'audio']);
export type MediaLibraryCategory = z.infer<typeof mediaLibraryCategorySchema>;

export const saveToLibrarySchema = z.object({
  category: mediaLibraryCategorySchema.optional(),
  filename: z.string().trim().min(1).max(160).optional()
}).strict();

export type StartCharacterSwapInput = z.infer<typeof startCharacterSwapSchema>;
export type StartCharacterSheetInput = z.infer<typeof startCharacterSheetSchema>;
export type StartOutfitExtractInput = z.infer<typeof startOutfitExtractSchema>;
export type StartUpscale2kInput = z.infer<typeof startUpscale2kSchema>;
export type StartMotionTransferInput = z.infer<typeof startMotionTransferSchema>;
export type PromoteToWorkInput = z.infer<typeof promoteToWorkSchema>;
export type AttachToWorkInput = z.infer<typeof attachToWorkSchema>;
export type SaveToLibraryInput = z.infer<typeof saveToLibrarySchema>;

export interface CharacterSwapJobRecord {
  id: string;
  kind?: 'character_swap' | 'character_sheet' | 'outfit_extract' | 'upscale_2k' | 'motion_transfer';
  workspaceId: string;
  projectId?: string;
  parentJobId?: string;
  workerJobId: string;
  status: 'scheduled' | 'queued' | 'preparing' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  stage: string;
  progress: number;
  autoGenerateRef?: boolean;
  scheduledMotionInput?: Omit<StartMotionTransferInput, 'scheduleOnly'>;
  mode: 'face_only' | 'full_character';
  enableFaceLock: boolean;
  upscale2k: boolean;
  autoAnchorFrame?: boolean;
  durationSeconds?: number;
  loraStrength?: number;
  taraStrength?: number;
  backgroundMode?: 'replace_with_reference' | 'preserve_source';
  structureGuidance?: number;
  structureSigmaMin?: number;
  faceLockBlend?: number;
  expansionPx?: number;
  sourceVideoVersionId?: string;
  sourceVideoWorkerFile?: string;
  referenceImageVersionId?: string;
  referenceImageWorkerFile?: string;
  sourceCached?: boolean;
  characterSheetVersionId?: string;
  faceCloseupVersionId?: string;
  anchorFrameVersionId?: string;
  anchorFrameWorkerFile?: string;
  anchorPlan?: VideoAnchorPlan;
  outputVersionId?: string;
  outputReferenceId?: string;
  outputFilename?: string;
  outputMediaType?: string;
  outputWorkerFile?: string;
  outputCached?: boolean;
  outputCacheStale?: boolean;
  outputCacheUpdatedAt?: string;
  promotedProjectId?: string;
  promotedAssetId?: string;
  promotedProjectTitle?: string;
  libraryVersionId?: string;
  libraryCategory?: MediaLibraryCategory;
  outputMeta?: {
    width?: number;
    height?: number;
    durationSeconds?: number;
    sizeBytes?: number;
  };
  elapsedSeconds?: number;
  error?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface GpuWorkerConnection {
  url: string;
  comfyUrl?: string;
  apiKey?: string;
}

@Injectable()
export class CharacterSwapService implements OnModuleInit, OnModuleDestroy {
  private readonly stagedUploads = new Map<string, { promise: Promise<string>; resolved?: string }>();
  private readonly dispatchingWorkspaces = new Set<string>();
  private readonly jobStore: ToolJobStore<CharacterSwapJobRecord>;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService,
    @Inject(ProjectLibraryService) private readonly library: ProjectLibraryService
  ) {
    this.jobStore = new ToolJobStore<CharacterSwapJobRecord>(this.prisma);
  }

  onModuleInit() {
    this.schedulerTimer = setInterval(() => {
      void this.tickScheduledWorkspaces();
    }, 15_000);
    if (typeof this.schedulerTimer.unref === 'function') {
      this.schedulerTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private async tickScheduledWorkspaces(): Promise<void> {
    try {
      const workspaceIds = await this.jobStore.workspacesWithScheduledJobs();
      for (const workspaceId of workspaceIds) {
        await this.dispatchScheduledJobsForWorkspace(workspaceId);
      }
    } catch {
      // ignore transient DB errors on background tick
    }
  }

  private async isWorkerReadyForDispatch(worker: GpuWorkerConnection): Promise<boolean> {
    try {
      const headers: Record<string, string> = { 'User-Agent': 'MaxSocial-API/1.0' };
      if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
      const res = await fetch(`${worker.url}/health`, {
        headers,
        signal: AbortSignal.timeout(5_000)
      });
      if (!res.ok) return false;
      const data = (await res.json().catch(() => null)) as { ok?: boolean; comfyReady?: boolean; queueDepth?: number } | null;
      return Boolean(data?.ok && data.comfyReady !== false && (data.queueDepth ?? 0) === 0);
    } catch {
      return false;
    }
  }

  async dispatchScheduledJobsForWorkspace(workspaceId: string): Promise<{ dispatched: boolean; jobId?: string; reason?: string }> {
    if (this.dispatchingWorkspaces.has(workspaceId)) {
      return { dispatched: false, reason: 'already_dispatching' };
    }
    this.dispatchingWorkspaces.add(workspaceId);
    try {
      const activeJobs = await this.jobStore.listByStatus(workspaceId, ['queued', 'preparing', 'running']);
      if (activeJobs.length > 0) {
        return { dispatched: false, reason: 'active_job_in_progress' };
      }
      // Pick oldest scheduled job (FIFO) so tasks execute in order
      const scheduledJobs = await this.jobStore.listByStatus(workspaceId, ['scheduled'], 'asc');
      const nextJob = scheduledJobs.find((j) => Boolean(j.scheduledMotionInput));
      if (!nextJob || !nextJob.scheduledMotionInput) {
        return { dispatched: false, reason: 'no_scheduled_jobs' };
      }
      const worker = await this.resolveWorker(workspaceId);
      if (!worker) {
        return { dispatched: false, reason: 'worker_not_configured' };
      }
      const ready = await this.isWorkerReadyForDispatch(worker);
      if (!ready) {
        return { dispatched: false, reason: 'worker_not_ready' };
      }

      const input = nextJob.scheduledMotionInput;
      try {
        let refVersionId = input.referenceImageVersionId;
        let refWorkerFile = input.referenceImageWorkerFile;
        let faceCloseupVersionId = input.faceCloseupVersionId || (input.enableFaceLock ? input.characterSheetVersionId : undefined);

        if (!refVersionId && !refWorkerFile && input.autoGenerateRef && input.characterSheetVersionId) {
          const gen = await this.generateMotionReferenceImage(nextJob.createdByUserId, workspaceId, {
            characterSheetVersionId: input.characterSheetVersionId,
            motionVideoVersionId: input.motionVideoVersionId,
            outfit: input.outfit,
            background: input.background,
            hairstyle: input.hairstyle,
            enhanceBackground: input.enhanceBackground ?? true
          });
          refVersionId = gen.versionId;
          refWorkerFile = gen.file || undefined;
          if (!faceCloseupVersionId && input.enableFaceLock) {
            faceCloseupVersionId = input.characterSheetVersionId;
          }
        }

        const backgroundMode = input.backgroundMode ?? 'replace_with_reference';
        const structureGuidance = Math.max(1.0, input.structureGuidance ?? (backgroundMode === 'preserve_source' ? 1.3 : 1.0));
        const structureSigmaMin = input.structureSigmaMin ?? (backgroundMode === 'replace_with_reference' ? 0.45 : 0.0);

        const [referenceImageFile, motionVideoFile, faceCloseupFile, resolvedPrompt] = await Promise.all([
          this.resolveInputWorkerFile(workspaceId, worker, refVersionId, refWorkerFile),
          this.resolveInputWorkerFile(workspaceId, worker, input.motionVideoVersionId, input.motionVideoWorkerFile),
          faceCloseupVersionId || input.faceCloseupWorkerFile
            ? this.resolveInputWorkerFile(workspaceId, worker, faceCloseupVersionId, input.faceCloseupWorkerFile)
            : Promise.resolve(undefined),
          this.resolveMotionTransferPrompt(workspaceId, {
            backgroundMode,
            userPrompt: input.prompt,
            refVersionId,
            refWorkerFile,
            motionVideoVersionId: input.motionVideoVersionId,
            motionVideoWorkerFile: input.motionVideoWorkerFile
          })
        ]);

        const headers: Record<string, string> = { 'Content-Type': 'application/json', 'User-Agent': 'MaxSocial-API/1.0' };
        if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
        const res = await fetch(`${worker.url}/jobs/motion-transfer`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            referenceImageFile,
            faceCloseupFile,
            motionVideoFile,
            prompt: resolvedPrompt || undefined,
            backgroundMode,
            preset: input.preset ?? '736p',
            durationSeconds: input.durationSeconds && input.durationSeconds > 0 ? Math.min(10, input.durationSeconds) : 10,
            loraStrength: input.loraStrength,
            taraStrength: input.taraStrength,
            structureGuidance,
            structureSigmaMin,
            seed: input.seed,
            enableFaceLock: input.enableFaceLock,
            faceLockBlend: input.faceLockBlend,
            upscale2k: input.upscale2k,
            delivery1080p: input.delivery1080p ?? true,
            metadata: { workspaceId, projectId: input.projectId ?? null, scheduledJobId: nextJob.id }
          }),
          signal: AbortSignal.timeout(30_000)
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => '');
          throw new Error(`GPU Worker failed (HTTP ${res.status}): ${detail.slice(0, 200)}`);
        }
        const workerJob = (await res.json()) as { jobId: string };
        await this.jobStore.patch(workspaceId, nextJob.id, {
          workerJobId: workerJob.jobId,
          status: 'queued',
          stage: 'queued',
          sourceVideoWorkerFile: motionVideoFile,
          referenceImageVersionId: refVersionId,
          referenceImageWorkerFile: referenceImageFile,
          updatedAt: new Date().toISOString()
        });
        return { dispatched: true, jobId: nextJob.id };
      } catch (err) {
        await this.jobStore.patch(workspaceId, nextJob.id, {
          status: 'failed',
          stage: 'failed',
          error: err instanceof Error ? err.message.slice(0, 300) : 'Scheduled dispatch failed',
          updatedAt: new Date().toISOString()
        });
        return { dispatched: false, jobId: nextJob.id, reason: err instanceof Error ? err.message : 'dispatch_failed' };
      }
    } finally {
      this.dispatchingWorkspaces.delete(workspaceId);
    }
  }

  async triggerScheduledDispatch(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    return this.dispatchScheduledJobsForWorkspace(workspaceId);
  }

  private async resolveWorker(workspaceId: string): Promise<GpuWorkerConnection | null> {
    const cfg = await resolveWorkspaceGpuConfig(this.prisma, workspaceId);
    if (!cfg.workerUrl) return null;
    return {
      url: cfg.workerUrl,
      comfyUrl: cfg.comfyUrl || undefined,
      apiKey: cfg.apiKey
    };
  }

  private async resolveParentJobId(
    workspaceId: string,
    explicitParentJobId?: string,
    inputVersionId?: string
  ): Promise<string | undefined> {
    if (explicitParentJobId) {
      const parent = await this.jobStore.get(workspaceId, explicitParentJobId);
      return parent?.id;
    }
    if (inputVersionId) {
      const inferred = await this.jobStore.findByOutputVersion(workspaceId, inputVersionId);
      return inferred?.id;
    }
    return undefined;
  }

  private async recordAudit(
    workspaceId: string,
    actorUserId: string,
    action: string,
    entityId: string,
    metadata: Record<string, unknown>,
    entityType = 'ToolJob'
  ): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId,
        action,
        entityType,
        entityId,
        metadata: metadata as never
      }
    });
  }

  private async readWorkspaceVersionBytes(workspaceId: string, versionId: string): Promise<{ bytes: Buffer; filename: string; contentType: string }> {
    const version = await this.prisma.fileVersion.findFirst({
      where: {
        id: versionId,
        file: { workspaceId, state: 'active' },
        storageObject: { state: 'committed' }
      },
      select: {
        filename: true,
        contentType: true,
        storageObject: { select: { key: true } }
      }
    });
    if (!version) {
      throw new NotFoundException(`Workspace asset version ${versionId} not found.`);
    }
    const diskPath = managedArtifactPath(workspaceId, version.storageObject.key);
    const bytes = await readFile(diskPath).catch(() => {
      throw new BadRequestException(`Asset content for ${version.filename} is unavailable on disk.`);
    });
    return { bytes, filename: version.filename, contentType: version.contentType };
  }

  private describeFetchError(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause && typeof cause === 'object') {
      const code = 'code' in cause && typeof (cause as { code?: unknown }).code === 'string'
        ? (cause as { code: string }).code
        : '';
      const causeMsg = 'message' in cause && typeof (cause as { message?: unknown }).message === 'string'
        ? (cause as { message: string }).message
        : '';
      const detail = [code, causeMsg].filter(Boolean).join(': ');
      if (detail) return `${error.message} (${detail})`;
    }
    return error.message;
  }

  private async uploadAssetToWorker(
    worker: GpuWorkerConnection,
    asset: { bytes: Buffer; filename: string; contentType: string }
  ): Promise<string> {
    const headers: Record<string, string> = {};
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const maxAttempts = 3;
    let lastErrorMessage = 'fetch failed';

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(asset.bytes)], { type: asset.contentType }), asset.filename);
      let res: Response;
      try {
        res = await fetch(`${worker.url}/assets/upload`, {
          method: 'POST',
          headers,
          body: form,
          signal: AbortSignal.timeout(300_000)
        });
      } catch (error) {
        lastErrorMessage = this.describeFetchError(error);
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 800));
          continue;
        }
        throw new BadRequestException(`上传素材到 GPU Worker 失败或超时（${lastErrorMessage}），请检查 GPU Worker 是否在线或稍后重试。`);
      }

      if (res.status >= 502 && res.status <= 504 && attempt < maxAttempts) {
        lastErrorMessage = `HTTP ${res.status}`;
        await new Promise((resolve) => setTimeout(resolve, attempt * 800));
        continue;
      }

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        let detail = '';
        try {
          const parsed = JSON.parse(bodyText) as { detail?: unknown; message?: unknown };
          if (typeof parsed.detail === 'string') detail = parsed.detail;
          else if (typeof parsed.message === 'string') detail = parsed.message;
        } catch {
          detail = bodyText.trim().slice(0, 140);
        }
        throw new BadRequestException(
          detail
            ? `GPU Worker asset upload failed (HTTP ${res.status}: ${detail}).`
            : `GPU Worker asset upload failed (HTTP ${res.status}).`
        );
      }
      const data = (await res.json()) as { file?: string };
      if (!data.file) throw new BadRequestException('GPU Worker did not return an uploaded file identifier.');
      return data.file;
    }

    throw new BadRequestException(`上传素材到 GPU Worker 失败或超时（${lastErrorMessage}），请检查 GPU Worker 是否在线或稍后重试。`);
  }

  private async uploadAssetByUrlToWorker(
    worker: GpuWorkerConnection,
    input: { url: string; filename: string; contentType: string }
  ): Promise<string | null> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    try {
      const res = await fetch(`${worker.url}/assets/fetch-url`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(300_000)
      });
      if (res.status === 404 || res.status === 405) {
        return null;
      }
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as { file?: string };
      return data.file || null;
    } catch {
      return null;
    }
  }

  private async resolveInputWorkerFile(
    workspaceId: string,
    worker: GpuWorkerConnection,
    versionId?: string,
    preUploaded?: string
  ): Promise<string | undefined> {
    if (preUploaded) {
      if (preUploaded.startsWith('s3:')) {
        const key = preUploaded.slice(3);
        const requiredPrefix = `character-swap/staging/${workspaceId}/`;
        if (!key.startsWith(requiredPrefix) || key.includes('..')) {
          throw new BadRequestException('非法的素材对象路径。');
        }
        const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId);
        if (!s3) {
          throw new BadRequestException('当前工作区未配置对象存储，无法读取直传素材。');
        }
        const filename = key.split('/').pop() || 'upload.bin';
        const contentType = filename.endsWith('.mp4')
          ? 'video/mp4'
          : filename.endsWith('.png')
            ? 'image/png'
            : filename.endsWith('.jpg') || filename.endsWith('.jpeg')
              ? 'image/jpeg'
              : 'application/octet-stream';
        const downloadUrl = createPresignedS3Url(s3, { method: 'GET', key, expiresInSeconds: 1800 });
        const pulled = await this.uploadAssetByUrlToWorker(worker, { url: downloadUrl, filename, contentType });
        if (pulled) return pulled;

        // Graceful fallback when GPU Worker has not enabled /assets/fetch-url yet:
        // pull bytes from RainS3 on the server and upload to GPU Worker with 3x retry.
        const obj = await getS3Object(s3, key).catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg === 's3_not_found') {
            throw new BadRequestException('直传素材未在对象存储中找到，请重新上传。');
          }
          if (msg.includes('403')) {
            throw new BadRequestException('对象存储拒绝读取直传素材（HTTP 403，当前存储密钥缺少 s3:GetObject 读取权限），请在对象存储控制台开启读取权限。');
          }
          throw new BadRequestException(`从对象存储读取直传素材失败（${msg}），请检查对象存储配置或稍后重试。`);
        });
        return this.uploadAssetToWorker(worker, {
          bytes: obj.body,
          filename,
          contentType: obj.contentType || contentType
        });
      }
      if (!preUploaded.startsWith('staged_')) return preUploaded;
      const inFlight = this.stagedUploads.get(preUploaded);
      if (inFlight?.resolved) return inFlight.resolved;
      if (inFlight) return inFlight.promise;
      const cached = await this.readCacheEntry(workspaceId, 'sources', preUploaded);
      if (!cached) {
        throw new BadRequestException('暂存素材已过期，请重新选择文件上传。');
      }
      const workerFile = await this.uploadAssetToWorker(worker, {
        bytes: cached.buffer,
        filename: cached.filename,
        contentType: cached.contentType
      });
      await this.writeCacheEntry(workspaceId, 'sources', workerFile, {
        buffer: cached.buffer,
        contentType: cached.contentType,
        filename: cached.filename
      }).catch(() => undefined);
      return workerFile;
    }
    if (!versionId) return undefined;
    const asset = await this.readWorkspaceVersionBytes(workspaceId, versionId);
    const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId).catch(() => null);
    if (s3) {
      const ext = asset.filename.includes('.')
        ? asset.filename.slice(asset.filename.lastIndexOf('.')).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12)
        : '';
      const key = `character-swap/staging/${workspaceId}/ver-${versionId}${ext}`;
      try {
        const exists = await headS3Object(s3, key).catch(() => ({ exists: false }));
        if (!exists.exists) {
          await putS3Object(s3, key, asset.bytes, asset.contentType);
        }
        const downloadUrl = createPresignedS3Url(s3, { method: 'GET', key, expiresInSeconds: 1800 });
        const pulled = await this.uploadAssetByUrlToWorker(worker, {
          url: downloadUrl,
          filename: asset.filename,
          contentType: asset.contentType
        });
        if (pulled) return pulled;
      } catch {
        // Fall through to direct server -> worker upload
      }
    }
    return this.uploadAssetToWorker(worker, asset);
  }

  async status(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) {
      return { configured: false, healthy: false };
    }
    const headers: Record<string, string> = { 'User-Agent': 'MaxSocial-API/1.0' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    let lastError = 'worker_unreachable';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const res = await fetch(`${worker.url}/health`, {
          headers,
          signal: AbortSignal.timeout(attempt === 1 ? 8_000 : 12_000)
        });
        if (!res.ok) {
          lastError = `http_${res.status}`;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 600));
            continue;
          }
          return { configured: true, healthy: false, error: lastError };
        }
        const data = (await res.json()) as {
          ok?: boolean;
          comfyReady?: boolean;
          ortProviders?: string[];
          hyperswapReady?: boolean;
          queueDepth?: number;
          gpu?: string;
        };
        return {
          configured: true,
          healthy: Boolean(data.ok),
          comfyReady: Boolean(data.comfyReady),
          ortProviders: data.ortProviders ?? [],
          hyperswapReady: Boolean(data.hyperswapReady),
          queueDepth: data.queueDepth ?? 0,
          gpu: data.gpu ?? ''
        };
      } catch {
        lastError = 'worker_unreachable';
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 600));
        }
      }
    }
    return { configured: true, healthy: false, error: lastError };
  }

  private cachePaths(workspaceId: string, bucket: 'sources' | 'outputs', key: string) {
    const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_');
    const root = dirname(managedArtifactPath(workspaceId, 'character_swap_cache'));
    const base = join(root, 'character-swap-cache', bucket, safeKey);
    return { binPath: `${base}.bin`, metaPath: `${base}.meta.json` };
  }

  private hasCacheEntry(workspaceId: string, bucket: 'sources' | 'outputs', key: string | undefined) {
    if (!key) return false;
    const { binPath, metaPath } = this.cachePaths(workspaceId, bucket, key);
    return existsSync(binPath) && existsSync(metaPath);
  }

  private async readCacheEntry(
    workspaceId: string,
    bucket: 'sources' | 'outputs',
    key: string
  ): Promise<{ buffer: Buffer; contentType: string; filename: string; sizeBytes: number; cachedAt: string } | null> {
    const { binPath, metaPath } = this.cachePaths(workspaceId, bucket, key);
    if (!existsSync(binPath) || !existsSync(metaPath)) return null;
    try {
      const [buffer, rawMeta] = await Promise.all([readFile(binPath), readFile(metaPath, 'utf8')]);
      const meta = JSON.parse(rawMeta) as { contentType?: string; filename?: string; sizeBytes?: number; cachedAt?: string };
      return {
        buffer,
        contentType: meta.contentType || 'application/octet-stream',
        filename: meta.filename || key,
        sizeBytes: meta.sizeBytes ?? buffer.length,
        cachedAt: meta.cachedAt || new Date().toISOString()
      };
    } catch {
      return null;
    }
  }

  private async writeCacheEntry(
    workspaceId: string,
    bucket: 'sources' | 'outputs',
    key: string,
    entry: { buffer: Buffer; contentType: string; filename: string }
  ) {
    const { binPath, metaPath } = this.cachePaths(workspaceId, bucket, key);
    await mkdir(dirname(binPath), { recursive: true });
    await Promise.all([
      writeFile(binPath, entry.buffer),
      writeFile(
        metaPath,
        JSON.stringify({
          contentType: entry.contentType,
          filename: entry.filename,
          sizeBytes: entry.buffer.length,
          cachedAt: new Date().toISOString()
        }),
        'utf8'
      )
    ]);
  }

  private async removeCacheEntry(workspaceId: string, bucket: 'sources' | 'outputs', key: string | undefined) {
    if (!key) return;
    const { binPath, metaPath } = this.cachePaths(workspaceId, bucket, key);
    await Promise.all([
      rm(binPath, { force: true }).catch(() => undefined),
      rm(metaPath, { force: true }).catch(() => undefined)
    ]);
  }

  async listJobs(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const jobs = await this.jobStore.list(workspaceId);
    return {
      jobs: jobs.map((job) => ({
        ...job,
        sourceCached: Boolean(job.sourceVideoVersionId) || this.hasCacheEntry(workspaceId, 'sources', job.sourceVideoWorkerFile),
        outputCached: this.hasCacheEntry(workspaceId, 'outputs', job.id)
      }))
    };
  }

  async presignDirectUpload(
    userId: string,
    workspaceId: string,
    input: z.infer<typeof presignCharacterSwapUploadSchema>
  ) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId);
    if (!s3) {
      return { enabled: false as const };
    }
    const filename = input.filename || 'upload.bin';
    const contentType = input.contentType || 'application/octet-stream';
    const ext = filename.includes('.')
      ? filename.slice(filename.lastIndexOf('.')).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12)
      : '.bin';
    const key = `character-swap/staging/${workspaceId}/${randomUUID()}${ext}`;
    const uploadUrl = createPresignedS3Url(s3, {
      method: 'PUT',
      key,
      expiresInSeconds: 900
    });
    return {
      enabled: true as const,
      key,
      uploadUrl,
      workerFile: `s3:${key}`,
      filename,
      contentType
    };
  }

  async uploadDirect(
    userId: string,
    workspaceId: string,
    file: { originalname: string; buffer: Buffer; mimetype?: string } | undefined
  ) {
    await this.access.requireMembership(userId, workspaceId);
    if (!file?.buffer?.length) {
      throw new BadRequestException('请选择非空文件上传。');
    }
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) {
      throw new BadRequestException('尚未配置自有 GPU 角色替换服务，请先在「系统设置 → 创作渠道」配置 GPU Worker 地址。');
    }
    const filename = decodeUploadFilename(file.originalname || 'upload.bin') || 'upload.bin';
    const contentType = file.mimetype || 'application/octet-stream';
    const ext = filename.includes('.') ? filename.slice(filename.lastIndexOf('.')).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) : '.bin';
    const stagedId = `staged_${randomUUID().replace(/-/g, '').slice(0, 16)}${ext}`;
    const bufferCopy = Buffer.from(file.buffer);
    await this.writeCacheEntry(workspaceId, 'sources', stagedId, {
      buffer: bufferCopy,
      contentType,
      filename
    });
    // Start transferring to the remote GPU Worker in the background so large videos
    // over cross-border links never block the HTTP upload past Cloudflare's 100s timeout.
    const entry: { promise: Promise<string>; resolved?: string } = {
      promise: this.uploadAssetToWorker(worker, {
        bytes: bufferCopy,
        filename,
        contentType
      }).then(async (workerFile) => {
        entry.resolved = workerFile;
        await this.writeCacheEntry(workspaceId, 'sources', workerFile, {
          buffer: bufferCopy,
          contentType,
          filename
        }).catch(() => undefined);
        return workerFile;
      })
    };
    entry.promise.catch(() => {
      this.stagedUploads.delete(stagedId);
    });
    this.stagedUploads.set(stagedId, entry);
    return {
      workerFile: stagedId,
      filename,
      contentType,
      sizeBytes: bufferCopy.length
    };
  }

  private async readLocalInputBytes(
    workspaceId: string,
    versionId?: string,
    preUploaded?: string,
    worker?: GpuWorkerConnection | null
  ): Promise<{ bytes: Buffer; contentType: string; filename: string } | null> {
    if (versionId) {
      return this.readWorkspaceVersionBytes(workspaceId, versionId).catch(() => null);
    }
    if (!preUploaded) return null;
    if (preUploaded.startsWith('s3:')) {
      const key = preUploaded.slice(3);
      const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId).catch(() => null);
      if (!s3) return null;
      const obj = await getS3Object(s3, key).catch(() => null);
      if (!obj) return null;
      return {
        bytes: obj.body,
        contentType: obj.contentType || 'application/octet-stream',
        filename: key.split('/').pop() || 'input.bin'
      };
    }
    const cached =
      (await this.readCacheEntry(workspaceId, 'sources', preUploaded).catch(() => null)) ??
      (await this.readCacheEntry(workspaceId, 'outputs', preUploaded).catch(() => null));
    if (cached) {
      return { bytes: cached.buffer, contentType: cached.contentType, filename: cached.filename };
    }
    if (worker?.url) {
      try {
        const headers: Record<string, string> = {};
        if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
        for (const path of [`/files/${encodeURIComponent(preUploaded)}`, `/outputs/${encodeURIComponent(preUploaded)}`]) {
          const res = await fetch(`${worker.url}${path}`, { headers, signal: AbortSignal.timeout(30_000) });
          if (res.ok) {
            const bytes = Buffer.from(await res.arrayBuffer());
            if (bytes.length > 0) {
              return {
                bytes,
                contentType: res.headers.get('content-type') || 'image/png',
                filename: preUploaded
              };
            }
          }
        }
      } catch {
        // ignore fetch errors
      }
    }
    return null;
  }

  async startJob(userId: string, workspaceId: string, input: StartCharacterSwapInput) {
    await this.access.requireMembership(userId, workspaceId);
    if (!input.consentConfirmed) {
      throw new BadRequestException('必须先确认目标人物形象为 AI 虚拟人或已获得本人肖像授权。');
    }
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) {
      throw new BadRequestException('尚未配置自有 GPU 角色替换服务，请先在「系统设置 → 创作渠道」配置 GPU Worker 地址。');
    }

    const [sourceVideoFile, characterSheetFile, initialFaceCloseupFile, initialAnchorFrameFile] = await Promise.all([
      this.resolveInputWorkerFile(workspaceId, worker, input.sourceVideoVersionId, input.sourceVideoWorkerFile),
      this.resolveInputWorkerFile(workspaceId, worker, input.characterSheetVersionId, input.characterSheetWorkerFile),
      this.resolveInputWorkerFile(workspaceId, worker, input.faceCloseupVersionId, input.faceCloseupWorkerFile),
      this.resolveInputWorkerFile(workspaceId, worker, input.anchorFrameVersionId, input.anchorFrameWorkerFile)
    ]);

    let anchorFrameFile = initialAnchorFrameFile;
    let faceCloseupFile = initialFaceCloseupFile;
    let anchorPlan: VideoAnchorPlan | undefined;
    const autoAnchorEnabled = input.autoAnchorFrame ?? true;

    if (autoAnchorEnabled && !anchorFrameFile) {
      try {
        const [sourceBytes, sheetBytes] = await Promise.all([
          this.readLocalInputBytes(workspaceId, input.sourceVideoVersionId, input.sourceVideoWorkerFile, worker),
          this.readLocalInputBytes(workspaceId, input.characterSheetVersionId, input.characterSheetWorkerFile, worker)
        ]);
        if (sourceBytes && sheetBytes) {
          const detected = await detectVideoAnchorPlan(sourceBytes.bytes);
          anchorPlan = {
            mode: detected.mode,
            durationSeconds: detected.durationSeconds,
            width: detected.width,
            height: detected.height,
            fps: detected.fps,
            sceneCuts: detected.sceneCuts,
            anchorTimestamps: detected.anchorTimestamps
          };
          const anchorJpeg = await generateUniversalAnchorFrame(this.prisma, workspaceId, {
            sourceFrameJpeg: detected.primaryFrameJpeg,
            characterSheetBytes: sheetBytes.bytes,
            characterSheetContentType: sheetBytes.contentType,
            mode: input.mode,
            width: detected.width,
            height: detected.height,
            workerUrl: worker.url,
            comfyUrl: worker.comfyUrl
          });
          anchorFrameFile = await this.uploadAssetToWorker(worker, {
            bytes: anchorJpeg,
            filename: 'auto-anchor.jpg',
            contentType: 'image/jpeg'
          });
        }
      } catch (err) {
        // Best-effort: if scene detection or image editing fails, continue with standard swap.
        console.warn('[character-swap] autoAnchorFrame generation skipped:', err instanceof Error ? err.message : String(err));
      }
    }

    // Also feed the anchor frame into ref_image_1 (faceCloseupFile) when none was supplied,
    // so Window 2+ (after 5s) keeps the anchor's scene-matched lighting, skin tone, and smooth neck.
    if (anchorFrameFile && !faceCloseupFile) {
      faceCloseupFile = anchorFrameFile;
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const workerRes = await fetch(`${worker.url}/jobs/character-swap`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sourceVideoFile,
        characterSheetFile,
        faceCloseupFile,
        anchorFrameFile,
        autoAnchorFrame: Boolean(autoAnchorEnabled && !anchorFrameFile),
        durationSeconds: typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds)
          ? Math.max(0, Math.min(120, input.durationSeconds))
          : 0,
        mode: input.mode,
        prompt: input.prompt,
        loraStrength: input.loraStrength,
        expansionPx: input.expansionPx,
        enableFaceLock: input.enableFaceLock,
        faceLockBlend: input.faceLockBlend,
        upscale2k: input.upscale2k,
        metadata: { workspaceId, projectId: input.projectId ?? null, anchorPlan: anchorPlan ?? null }
      }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!workerRes.ok) {
      throw new BadRequestException(`GPU Worker failed to queue job (HTTP ${workerRes.status}).`);
    }
    const workerJob = (await workerRes.json()) as { jobId: string; status?: string; stage?: string };

    const now = new Date().toISOString();
    const parentJobId = await this.resolveParentJobId(workspaceId, input.parentJobId, input.characterSheetVersionId);
    const record: CharacterSwapJobRecord = {
      id: `csw_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      kind: 'character_swap',
      workspaceId,
      projectId: input.projectId,
      parentJobId,
      workerJobId: workerJob.jobId,
      status: 'queued',
      stage: workerJob.stage ?? 'queued',
      progress: 0,
      mode: input.mode,
      enableFaceLock: input.enableFaceLock,
      upscale2k: input.upscale2k,
      autoAnchorFrame: Boolean(autoAnchorEnabled),
      durationSeconds: input.durationSeconds && input.durationSeconds > 0 ? input.durationSeconds : undefined,
      loraStrength: input.loraStrength,
      faceLockBlend: input.faceLockBlend,
      expansionPx: input.expansionPx,
      sourceVideoVersionId: input.sourceVideoVersionId,
      sourceVideoWorkerFile: sourceVideoFile,
      sourceCached: Boolean(input.sourceVideoVersionId) || this.hasCacheEntry(workspaceId, 'sources', sourceVideoFile),
      characterSheetVersionId: input.characterSheetVersionId,
      faceCloseupVersionId: input.faceCloseupVersionId,
      anchorFrameVersionId: input.anchorFrameVersionId,
      anchorFrameWorkerFile: anchorFrameFile,
      anchorPlan,
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now
    };

    const saved = await this.jobStore.create(record);
    await this.recordAudit(
      workspaceId,
      userId,
      'character_swap.job_started',
      saved.id,
      {
        workerJobId: saved.workerJobId,
        projectId: input.projectId ?? null,
        parentJobId: saved.parentJobId ?? null,
        mode: input.mode,
        enableFaceLock: input.enableFaceLock,
        upscale2k: input.upscale2k,
        consentConfirmed: true
      },
      'CharacterSwapJob'
    );
    return { job: saved };
  }

  async syncJob(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Character swap job not found.');
    if (job.status === 'succeeded' && (job.outputVersionId || !job.projectId)) {
      return { job };
    }
    if (job.status === 'failed' || job.status === 'cancelled') {
      return { job };
    }
    if (job.status === 'scheduled') {
      void this.dispatchScheduledJobsForWorkspace(workspaceId);
      return { job };
    }

    const worker = await this.resolveWorker(workspaceId);
    if (!worker) {
      return { job };
    }
    const headers: Record<string, string> = {};
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const res = await fetch(`${worker.url}/jobs/${encodeURIComponent(job.workerJobId)}`, {
      headers,
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      if (res.status === 404 && (job.status === 'queued' || job.status === 'preparing' || job.status === 'running')) {
        const healthOk = await fetch(`${worker.url}/health`, { signal: AbortSignal.timeout(5_000) })
          .then((r) => r.ok)
          .catch(() => false);
        if (healthOk) {
          const failed: CharacterSwapJobRecord = {
            ...job,
            status: 'failed',
            stage: 'failed',
            error: 'GPU 服务已重启，该任务已中断，请删除后重新提交。',
            updatedAt: new Date().toISOString()
          };
          const savedFailed = await this.jobStore.save(failed);
          return { job: savedFailed };
        }
      }
      return { job };
    }
    const remote = (await res.json()) as {
      status?: CharacterSwapJobRecord['status'];
      stage?: string;
      progress?: number;
      elapsedSeconds?: number;
      outputMeta?: CharacterSwapJobRecord['outputMeta'];
      outputDownloadPath?: string;
      outputMediaType?: string;
      outputWorkerFile?: string;
      error?: string;
    };

    const updated: CharacterSwapJobRecord = {
      ...job,
      status: remote.status ?? job.status,
      stage: remote.stage ?? job.stage,
      progress: typeof remote.progress === 'number' ? remote.progress : job.progress,
      elapsedSeconds: remote.elapsedSeconds ?? job.elapsedSeconds,
      outputMeta: remote.outputMeta ?? job.outputMeta,
      outputMediaType: remote.outputMediaType ?? job.outputMediaType,
      outputWorkerFile: remote.outputWorkerFile ?? job.outputWorkerFile,
      error: remote.error ?? job.error,
      updatedAt: new Date().toISOString()
    };

    const existingCachedOutput = await this.readCacheEntry(workspaceId, 'outputs', updated.id);
    if (updated.status === 'succeeded') {
      if (!existingCachedOutput) {
        const dlPath = remote.outputDownloadPath || `/jobs/${encodeURIComponent(updated.workerJobId)}/output`;
        const dlRes = await fetch(`${worker.url}${dlPath}`, {
          headers,
          signal: AbortSignal.timeout(120_000)
        }).catch(() => null);
        if (dlRes?.ok) {
          const bytes = Buffer.from(await dlRes.arrayBuffer());
          const contentType = dlRes.headers.get('content-type') || updated.outputMediaType || 'video/mp4';
          const ext = contentType.includes('image/png') ? 'png' : 'mp4';
          const filename = updated.outputFilename || `${updated.id}.${ext}`;
          await this.writeCacheEntry(workspaceId, 'outputs', updated.id, { buffer: bytes, contentType, filename }).catch(() => undefined);
          updated.outputCached = true;
          updated.outputCacheStale = false;
          updated.outputCacheUpdatedAt = new Date().toISOString();
          if (!updated.outputVersionId && updated.projectId && updated.kind !== 'character_sheet') {
            const libFilename = `${updated.kind === 'upscale_2k' ? 'upscale-2k' : 'character-swap'}-${updated.id}.mp4`;
            const saved = (await this.library.upload(
              userId,
              workspaceId,
              updated.projectId,
              `character-swap-out-${updated.id}`,
              { filename: libFilename },
              { originalname: libFilename, buffer: bytes }
            )) as { versionId?: string; referenceId?: string };
            updated.outputVersionId = saved?.versionId;
            updated.outputReferenceId = saved?.referenceId;
            updated.outputFilename = libFilename;
          }
        }
      } else {
        updated.outputCached = true;
        const remoteSize = remote.outputMeta?.sizeBytes;
        const workerFileChanged = Boolean(remote.outputWorkerFile && job.outputWorkerFile && remote.outputWorkerFile !== job.outputWorkerFile);
        const sizeChanged = Boolean(remoteSize && remoteSize !== existingCachedOutput.sizeBytes);
        if (workerFileChanged || sizeChanged) {
          updated.outputCacheStale = true;
        }
      }
    }

    const saved = await this.jobStore.save(updated);
    return { job: saved };
  }

  async startCharacterSheetJob(userId: string, workspaceId: string, input: StartCharacterSheetInput) {
    await this.access.requireMembership(userId, workspaceId);
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) throw new BadRequestException('尚未配置自有 GPU 服务，请先在「系统设置 → 创作渠道」配置。');
    const [portraitFile, outfitFile] = await Promise.all([
      this.resolveInputWorkerFile(workspaceId, worker, input.portraitVersionId, input.portraitWorkerFile),
      this.resolveInputWorkerFile(workspaceId, worker, input.outfitVersionId, input.outfitWorkerFile)
    ]);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const res = await fetch(`${worker.url}/jobs/character-sheet`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        portraitFile,
        outfitFile: outfitFile || undefined,
        styleNote: input.styleNote || undefined,
        metadata: { workspaceId }
      }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) throw new BadRequestException(`GPU Worker failed to queue character sheet (HTTP ${res.status}).`);
    const workerJob = (await res.json()) as { jobId: string };
    const now = new Date().toISOString();
    const parentJobId = await this.resolveParentJobId(workspaceId, input.parentJobId);
    const record: CharacterSwapJobRecord = {
      id: `sht_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      kind: 'character_sheet',
      workspaceId,
      parentJobId,
      workerJobId: workerJob.jobId,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      mode: 'full_character',
      enableFaceLock: false,
      upscale2k: false,
      outputMediaType: 'image/png',
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now
    };
    const saved = await this.jobStore.create(record);
    await this.recordAudit(workspaceId, userId, 'tool_job.sheet_started', saved.id, {
      workerJobId: saved.workerJobId,
      parentJobId: saved.parentJobId ?? null,
      hasOutfit: Boolean(input.outfitVersionId || input.outfitWorkerFile)
    });
    return { job: saved };
  }

  async startOutfitExtractJob(userId: string, workspaceId: string, input: StartOutfitExtractInput) {
    await this.access.requireMembership(userId, workspaceId);
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) throw new BadRequestException('尚未配置自有 GPU 服务，请先在「系统设置 → 创作渠道」配置。');
    const sourceImageFile = await this.resolveInputWorkerFile(workspaceId, worker, input.sourceImageVersionId, input.sourceImageWorkerFile);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const res = await fetch(`${worker.url}/jobs/outfit-extract`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sourceImageFile,
        note: input.note || undefined,
        metadata: { workspaceId }
      }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) throw new BadRequestException(`GPU Worker failed to queue outfit extract (HTTP ${res.status}).`);
    const workerJob = (await res.json()) as { jobId: string };
    const now = new Date().toISOString();
    const parentJobId = await this.resolveParentJobId(workspaceId, input.parentJobId);
    const record: CharacterSwapJobRecord = {
      id: `out_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      kind: 'outfit_extract',
      workspaceId,
      parentJobId,
      workerJobId: workerJob.jobId,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      mode: 'full_character',
      enableFaceLock: false,
      upscale2k: false,
      outputMediaType: 'image/png',
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now
    };
    const saved = await this.jobStore.create(record);
    await this.recordAudit(workspaceId, userId, 'tool_job.outfit_extract_started', saved.id, {
      workerJobId: saved.workerJobId,
      parentJobId: saved.parentJobId ?? null
    });
    return { job: saved };
  }

  async startUpscale2kJob(userId: string, workspaceId: string, input: StartUpscale2kInput) {
    await this.access.requireMembership(userId, workspaceId);
    const worker = await this.resolveWorker(workspaceId);
    if (!worker) throw new BadRequestException('尚未配置自有 GPU 服务，请先在「系统设置 → 创作渠道」配置。');
    const sourceVideoFile = await this.resolveInputWorkerFile(workspaceId, worker, input.sourceVideoVersionId, input.sourceVideoWorkerFile);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const res = await fetch(`${worker.url}/jobs/upscale-2k`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sourceVideoFile, metadata: { workspaceId, projectId: input.projectId ?? null } }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!res.ok) throw new BadRequestException(`GPU Worker failed to queue 2K upscale (HTTP ${res.status}).`);
    const workerJob = (await res.json()) as { jobId: string };
    const now = new Date().toISOString();
    const parentJobId = await this.resolveParentJobId(workspaceId, input.parentJobId, input.sourceVideoVersionId);
    const record: CharacterSwapJobRecord = {
      id: `up2_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      kind: 'upscale_2k',
      workspaceId,
      projectId: input.projectId,
      parentJobId,
      workerJobId: workerJob.jobId,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      mode: 'full_character',
      enableFaceLock: false,
      upscale2k: true,
      sourceVideoVersionId: input.sourceVideoVersionId,
      sourceVideoWorkerFile: sourceVideoFile,
      outputMediaType: 'video/mp4',
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now
    };
    const saved = await this.jobStore.create(record);
    await this.recordAudit(workspaceId, userId, 'tool_job.upscale_started', saved.id, {
      workerJobId: saved.workerJobId,
      projectId: input.projectId ?? null,
      parentJobId: saved.parentJobId ?? null
    });
    return { job: saved };
  }

  async generateMotionReferenceImage(
    userId: string,
    workspaceId: string,
    input: z.infer<typeof generateMotionRefImageSchema>
  ) {
    await this.access.requireMembership(userId, workspaceId);
    const worker = await this.resolveWorker(workspaceId);

    if (input.preserveVideoBackground && !input.motionVideoVersionId) {
      throw new BadRequestException('请先在第 01 步选择参考视频，才能保留原视频背景。');
    }

    const sheet = await this.readWorkspaceVersionBytes(workspaceId, input.characterSheetVersionId);
    const templateAsset = !input.preserveVideoBackground && input.templateImageVersionId
      ? await this.readWorkspaceVersionBytes(workspaceId, input.templateImageVersionId)
      : null;
    let motionKeyframeJpeg: Buffer | undefined;
    if (input.motionVideoVersionId && (!templateAsset || input.preserveVideoBackground)) {
      try {
        const video = await this.readWorkspaceVersionBytes(workspaceId, input.motionVideoVersionId);
        if (input.preserveVideoBackground) {
          motionKeyframeJpeg = await extractTemplateFrameJpeg(video.bytes, 0.05);
        } else {
          const plan = await detectVideoAnchorPlan(video.bytes);
          motionKeyframeJpeg = plan.primaryFrameJpeg;
        }
      } catch {
        motionKeyframeJpeg = undefined;
      }
    }

    if (input.preserveVideoBackground && !motionKeyframeJpeg) {
      throw new BadRequestException('无法从参考视频提取首帧，请检查视频文件后重试。');
    }

    let imgBytes: Buffer;
    let engine: 'cloud' | 'comfyui';
    try {
      const gen = await generateSkillMotionRefImage({
        db: this.prisma,
        workspaceId,
        characterSheetBytes: sheet.bytes,
        characterSheetContentType: sheet.contentType,
        templateImageBytes: templateAsset?.bytes,
        templateImageContentType: templateAsset?.contentType,
        motionKeyframeJpeg,
        preserveVideoBackground: input.preserveVideoBackground,
        outfit: input.outfit,
        background: input.background,
        hairstyle: input.hairstyle,
        enhanceBackground: input.enhanceBackground,
        workerUrl: worker?.url,
        comfyUrl: worker?.comfyUrl
      });
      imgBytes = gen.bytes;
      engine = gen.engine;
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : '生成 9:16 定妆图失败，请稍后重试。');
    }

    const filename = `motion-ref-${Date.now()}_ref.png`;
    // Always persist to workspace library under makeup_ref so it can be scheduled even when GPU is powered off
    const saved = await this.uploadToLibrary(
      userId,
      workspaceId,
      { originalname: filename, buffer: imgBytes, mimetype: 'image/png' },
      'character',
      'makeup_ref'
    );

    // Do NOT block HTTP response uploading to a potentially offline GPU worker;
    // versionId is already persisted in the library and used directly by both immediate & scheduled dispatch.
    return {
      versionId: saved.versionId,
      file: '',
      engine,
      dataUrl: `data:image/png;base64,${imgBytes.toString('base64')}`
    };
  }

  async extractTemplateFrameFromVideo(
    userId: string,
    workspaceId: string,
    input: z.infer<typeof extractTemplateFrameSchema>
  ) {
    await this.access.requireMembership(userId, workspaceId);
    const video = await this.readWorkspaceVersionBytes(workspaceId, input.motionVideoVersionId);
    let frameJpeg: Buffer;
    try {
      frameJpeg = await extractTemplateFrameJpeg(video.bytes, input.timestampSeconds);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? `提取母版帧失败：${err.message}` : '提取母版帧失败。');
    }
    const filename = `pose-template-${Date.now()}.jpg`;
    const saved = await this.uploadToLibrary(
      userId,
      workspaceId,
      { originalname: filename, buffer: frameJpeg, mimetype: 'image/jpeg' },
      'character',
      'pose_template'
    );
    return {
      versionId: saved.versionId,
      filename,
      dataUrl: `data:image/jpeg;base64,${frameJpeg.toString('base64')}`
    };
  }

  private async readInputBytesForVlm(
    workspaceId: string,
    versionId?: string,
    preUploaded?: string
  ): Promise<{ bytes: Buffer; contentType?: string } | null> {
    try {
      if (versionId) {
        const asset = await this.readWorkspaceVersionBytes(workspaceId, versionId);
        return { bytes: asset.bytes, contentType: asset.contentType };
      }
      if (preUploaded?.startsWith('s3:')) {
        const key = preUploaded.slice(3);
        const requiredPrefix = `character-swap/staging/${workspaceId}/`;
        if (!key.startsWith(requiredPrefix) || key.includes('..')) return null;
        const s3 = await resolveWorkspaceS3Config(this.prisma, workspaceId);
        if (!s3) return null;
        const obj = await getS3Object(s3, key);
        return { bytes: obj.body, contentType: obj.contentType };
      }
    } catch {
      return null;
    }
    return null;
  }

  private async resolveMotionTransferPrompt(
    workspaceId: string,
    opts: {
      backgroundMode: 'replace_with_reference' | 'preserve_source';
      userPrompt?: string;
      refVersionId?: string;
      refWorkerFile?: string;
      motionVideoVersionId?: string;
      motionVideoWorkerFile?: string;
    }
  ): Promise<string | undefined> {
    const trimmedUser = opts.userPrompt?.trim() || '';
    // Respect explicit H3-TARA prompts that already reference both <Picture 1> and <Video 1>
    if (trimmedUser && trimmedUser.includes('<Picture 1>') && trimmedUser.includes('<Video 1>')) {
      return trimmedUser;
    }

    const [refAsset, videoAsset] = await Promise.all([
      this.readInputBytesForVlm(workspaceId, opts.refVersionId, opts.refWorkerFile),
      this.readInputBytesForVlm(workspaceId, opts.motionVideoVersionId, opts.motionVideoWorkerFile)
    ]);
    if (!refAsset?.bytes?.length) {
      return trimmedUser || undefined;
    }

    let motionKeyframeBytes: Buffer | null = null;
    if (videoAsset?.bytes?.length) {
      motionKeyframeBytes = await extractMotionTwoFrameGridJpeg(videoAsset.bytes)
        .catch(() => extractTemplateFrameJpeg(videoAsset.bytes, 0.25))
        .catch(() => extractTemplateFrameJpeg(videoAsset.bytes, 0.05))
        .catch(() => null);
    }

    const autoPrompt = await buildAutoMotionTransferPrompt({
      db: this.prisma,
      workspaceId,
      referenceImageBytes: refAsset.bytes,
      referenceImageContentType: refAsset.contentType,
      motionVideoKeyframeBytes: motionKeyframeBytes,
      backgroundMode: opts.backgroundMode,
      userPrompt: trimmedUser || undefined
    });
    return autoPrompt || trimmedUser || undefined;
  }

  async startMotionTransferJob(userId: string, workspaceId: string, input: StartMotionTransferInput) {
    await this.access.requireMembership(userId, workspaceId);
    if (!input.consentConfirmed) {
      throw new BadRequestException('请先确认肖像与素材授权合规声明。');
    }

    const backgroundMode = input.backgroundMode ?? 'replace_with_reference';
    const structureGuidance = Math.max(1.0, input.structureGuidance ?? (backgroundMode === 'preserve_source' ? 1.3 : 1.0));
    const structureSigmaMin = input.structureSigmaMin ?? (backgroundMode === 'replace_with_reference' ? 0.45 : 0.0);
    const parentJobId = await this.resolveParentJobId(workspaceId, input.parentJobId, input.characterSheetVersionId);

    // Schedule-only mode: queue into workspace scheduled pool without requiring GPU to be online
    if (input.scheduleOnly) {
      const { scheduleOnly: _ignored, ...scheduledPayload } = input;
      const now = new Date().toISOString();
      const record: CharacterSwapJobRecord = {
        id: `mt_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        kind: 'motion_transfer',
        workspaceId,
        projectId: input.projectId,
        parentJobId,
        workerJobId: '',
        status: 'scheduled',
        stage: input.autoGenerateRef ? 'waiting_gpu_auto_ref' : 'waiting_gpu',
        progress: 0,
        mode: 'full_character',
        enableFaceLock: input.enableFaceLock,
        upscale2k: input.upscale2k,
        autoGenerateRef: input.autoGenerateRef,
        scheduledMotionInput: scheduledPayload,
        durationSeconds: input.durationSeconds,
        loraStrength: input.loraStrength,
        taraStrength: input.taraStrength,
        backgroundMode,
        structureGuidance,
        structureSigmaMin,
        faceLockBlend: input.faceLockBlend,
        characterSheetVersionId: input.characterSheetVersionId,
        faceCloseupVersionId: input.faceCloseupVersionId,
        sourceVideoVersionId: input.motionVideoVersionId,
        sourceVideoWorkerFile: input.motionVideoWorkerFile,
        referenceImageVersionId: input.referenceImageVersionId,
        referenceImageWorkerFile: input.referenceImageWorkerFile,
        outputMediaType: 'video/mp4',
        createdByUserId: userId,
        createdAt: now,
        updatedAt: now
      };
      const saved = await this.jobStore.create(record);
      await this.recordAudit(workspaceId, userId, 'tool_job.motion_transfer_started', saved.id, {
        projectId: input.projectId ?? null,
        parentJobId: saved.parentJobId ?? null,
        scheduleOnly: true,
        autoGenerateRef: Boolean(input.autoGenerateRef),
        backgroundMode,
        preset: input.preset
      });
      // Trigger immediate dispatch attempt in background in case GPU is already online and idle
      void this.dispatchScheduledJobsForWorkspace(workspaceId);
      return { job: saved };
    }

    const worker = await this.resolveWorker(workspaceId);
    if (!worker) throw new BadRequestException('尚未配置 GPU 算力节点，请点击「加入排产」等待开机后自动运行，或在设置中配置节点。');

    // Enqueue and dispatch asynchronously so cross-border video uploads to GPU Worker
    // never block the HTTP request or trigger Cloudflare/client 95s timeouts.
    const { scheduleOnly: _ignored, ...dispatchPayload } = input;
    const now = new Date().toISOString();
    const record: CharacterSwapJobRecord = {
      id: `mt_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
      kind: 'motion_transfer',
      workspaceId,
      projectId: input.projectId,
      parentJobId,
      workerJobId: '',
      status: 'scheduled',
      stage: input.autoGenerateRef ? 'waiting_gpu_auto_ref' : 'uploading_inputs',
      progress: 0,
      mode: 'full_character',
      enableFaceLock: input.enableFaceLock,
      upscale2k: input.upscale2k,
      autoGenerateRef: input.autoGenerateRef,
      scheduledMotionInput: dispatchPayload,
      durationSeconds: input.durationSeconds,
      loraStrength: input.loraStrength,
      taraStrength: input.taraStrength,
      backgroundMode,
      structureGuidance,
      structureSigmaMin,
      faceLockBlend: input.faceLockBlend,
      characterSheetVersionId: input.characterSheetVersionId,
      faceCloseupVersionId: input.faceCloseupVersionId,
      sourceVideoVersionId: input.motionVideoVersionId,
      sourceVideoWorkerFile: input.motionVideoWorkerFile,
      referenceImageVersionId: input.referenceImageVersionId,
      referenceImageWorkerFile: input.referenceImageWorkerFile,
      outputMediaType: 'video/mp4',
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now
    };
    const saved = await this.jobStore.create(record);
    await this.recordAudit(workspaceId, userId, 'tool_job.motion_transfer_started', saved.id, {
      projectId: input.projectId ?? null,
      parentJobId: saved.parentJobId ?? null,
      scheduleOnly: false,
      autoGenerateRef: Boolean(input.autoGenerateRef),
      backgroundMode,
      preset: input.preset
    });
    void this.dispatchScheduledJobsForWorkspace(workspaceId);
    return { job: saved };
  }

  async promoteJobToWork(userId: string, workspaceId: string, jobId: string, input: PromoteToWorkInput) {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Job not found.');
    if (job.status !== 'succeeded') {
      throw new BadRequestException('仅已完成的视频任务可转为作品。');
    }
    if (job.kind === 'character_sheet') {
      throw new BadRequestException('人物三视图是设定图素材，请先用于「人物复刻」生成视频后再直接发布。');
    }

    if (job.promotedProjectId) {
      const existingProject = await this.prisma.contentProject.findFirst({
        where: { id: job.promotedProjectId, workspaceId },
        select: { id: true, title: true, headRevisionId: true }
      });
      if (existingProject && existingProject.headRevisionId) {
        return {
          job,
          projectId: existingProject.id,
          assetId: job.promotedAssetId ?? null,
          title: existingProject.title,
          publishingUrl: toolPublishingUrl(existingProject.id),
          alreadyExisted: true
        };
      }
    }

    const file = await this.downloadJobOutput(userId, workspaceId, jobId, false);
    const kindLabel = job.kind === 'motion_transfer'
      ? '人物复刻'
      : job.kind === 'upscale_2k'
        ? '2K 超分'
        : '角色替换';
    const stamp = new Date().toISOString().slice(5, 16).replace('T', ' ');
    const title = input.title?.trim() || `${kindLabel}作品 · ${stamp}`;
    const filename = `${job.kind ?? 'character_swap'}-${job.id}.mp4`;

    const created = await createFinalizedToolWork(this.prisma, {
      userId,
      workspaceId,
      title,
      description: input.description,
      kindLabel,
      toolKind: job.kind ?? 'character_swap',
      toolJobId: job.id,
      filename,
      contentType: file.contentType || 'video/mp4',
      bytes: file.buffer,
      outputMeta: (job.outputMeta as Record<string, unknown> | undefined) ?? null,
      params: {
        mode: job.mode,
        durationSeconds: job.durationSeconds ?? null,
        loraStrength: job.loraStrength ?? null,
        taraStrength: job.taraStrength ?? null,
        enableFaceLock: job.enableFaceLock,
        faceLockBlend: job.faceLockBlend ?? null,
        upscale2k: job.upscale2k
      }
    });

    const publishingUrl = toolPublishingUrl(created.projectId);
    const updated = (await this.jobStore.patch(workspaceId, job.id, {
      projectId: created.projectId,
      outputVersionId: created.fileVersionId,
      outputReferenceId: created.finalRefId,
      libraryVersionId: job.libraryVersionId ?? created.fileVersionId,
      libraryCategory: job.libraryCategory ?? 'footage',
      promotedProjectId: created.projectId,
      promotedAssetId: created.assetId,
      promotedProjectTitle: created.title,
      updatedAt: new Date().toISOString()
    })) ?? job;

    await Promise.all([
      this.recordAudit(
        workspaceId,
        userId,
        'work.finalized',
        created.projectId,
        {
          source: 'tool_library',
          toolKind: job.kind ?? 'character_swap',
          toolJobId: job.id,
          finalizedVersion: 1,
          finalizedRevisionId: created.revisionId,
          finalizedVideoVersionId: created.fileVersionId
        },
        'ContentProject'
      ),
      this.recordAudit(workspaceId, userId, 'tool_job.promoted', job.id, {
        projectId: created.projectId,
        assetId: created.assetId,
        title: created.title,
        publishingUrl
      })
    ]);

    return {
      job: updated,
      projectId: created.projectId,
      assetId: created.assetId,
      title: created.title,
      publishingUrl,
      alreadyExisted: false
    };
  }

  async attachJobToWork(userId: string, workspaceId: string, jobId: string, input: AttachToWorkInput) {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Job not found.');
    if (job.status !== 'succeeded') {
      throw new BadRequestException('仅已完成的任务产出可附加到作品。');
    }
    const project = await this.prisma.contentProject.findFirst({
      where: { id: input.projectId, workspaceId, status: { not: 'archived' } },
      select: { id: true, title: true }
    });
    if (!project) {
      throw new NotFoundException('目标作品不存在或已归档。');
    }

    const file = await this.downloadJobOutput(userId, workspaceId, jobId, false);
    const isImage = file.contentType.startsWith('image/') || job.kind === 'character_sheet' || job.kind === 'outfit_extract';
    const filename = job.outputFilename || `${job.kind ?? 'tool'}-${job.id}.${isImage ? 'png' : 'mp4'}`;
    const saved = (await this.library.upload(
      userId,
      workspaceId,
      project.id,
      `tool-job-attach-${job.id}-${project.id}`,
      { filename },
      { originalname: filename, buffer: file.buffer }
    )) as { versionId?: string; referenceId?: string };

    await this.recordAudit(workspaceId, userId, 'tool_job.attached_to_work', job.id, {
      projectId: project.id,
      projectTitle: project.title,
      kind: job.kind ?? 'character_swap',
      versionId: saved?.versionId ?? null,
      referenceId: saved?.referenceId ?? null,
      filename
    });

    return {
      job,
      projectId: project.id,
      projectTitle: project.title,
      versionId: saved?.versionId ?? null,
      referenceId: saved?.referenceId ?? null,
      filename
    };
  }

  private async ensureLibraryContainerProject(workspaceId: string, userId: string): Promise<{ projectId: string; revisionId: string }> {
    const existing = await this.prisma.contentProject.findFirst({
      where: {
        workspaceId,
        stageMetadata: { path: ['systemContainer'], equals: 'workspace_media_library' }
      },
      select: { id: true, headRevisionId: true }
    });
    if (existing?.headRevisionId) return { projectId: existing.id, revisionId: existing.headRevisionId };

    return this.prisma.$transaction(async (tx) => {
      let projectId = existing?.id;
      if (!projectId) {
        const topic = await tx.topic.create({
          data: {
            workspaceId,
            title: '工作区素材库',
            angle: 'Workspace reusable media container',
            sourceType: 'manual',
            targetPlatforms: ['youtube'],
            status: 'archived'
          }
        });
        const container = await tx.contentProject.create({
          data: {
            workspaceId,
            topicId: topic.id,
            title: '工作区素材库',
            status: 'archived',
            stageMetadata: { systemContainer: 'workspace_media_library' }
          }
        });
        projectId = container.id;
      }
      const revision = await writeProjectRevision(
        tx,
        userId,
        projectId,
        workspaceId,
        1,
        null,
        {
          topic: '工作区素材库',
          objective: '存储工作区可复用素材',
          audience: '工作区成员',
          angle: '素材库',
          coreArgument: '工作区级可复用图片、视频与音频素材容器',
          format: 'short_video',
          platforms: ['youtube'],
          language: 'zh-CN',
          constraints: [],
          successSignal: '素材可复用',
          resourceNeeds: [],
          outline: ['素材管理'],
          openQuestions: []
        },
        [],
        [],
        'Workspace media library container'
      );
      await tx.contentProject.update({
        where: { id: projectId },
        data: { headRevisionId: revision.id }
      });
      return { projectId, revisionId: revision.id };
    });
  }

  async saveJobToLibrary(userId: string, workspaceId: string, jobId: string, input: SaveToLibraryInput) {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Job not found.');
    if (job.status !== 'succeeded') {
      throw new BadRequestException('仅已完成的任务可存入素材库。');
    }
    if (job.libraryVersionId) {
      return { job, versionId: job.libraryVersionId, category: job.libraryCategory ?? 'footage', alreadyExisted: true };
    }

    const file = await this.downloadJobOutput(userId, workspaceId, jobId, false);
    const isImage = file.contentType.startsWith('image/') || job.kind === 'character_sheet' || job.kind === 'outfit_extract';
    const category: MediaLibraryCategory = input.category ?? (job.kind === 'outfit_extract' ? 'outfit' : isImage ? 'character' : 'footage');
    const filename = input.filename || job.outputFilename || `${job.kind ?? 'tool'}-${job.id}.${isImage ? 'png' : 'mp4'}`;
    const container = await this.ensureLibraryContainerProject(workspaceId, userId);
    const containerProjectId = container.projectId;

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    // Deduplicate identical files in the same workspace by sha256
    const existingRef = await this.prisma.fileReference.findFirst({
      where: {
        workspaceId,
        role: reusableRole,
        version: { storageObject: { sha256 } }
      },
      include: { version: true },
      orderBy: { createdAt: 'desc' }
    });
    if (existingRef?.version) {
      const updated = (await this.jobStore.patch(workspaceId, job.id, {
        libraryVersionId: existingRef.versionId,
        libraryCategory: category,
        updatedAt: new Date().toISOString()
      })) ?? job;
      await this.recordAudit(workspaceId, userId, 'tool_job.saved_to_library', job.id, {
        versionId: existingRef.versionId,
        category,
        deduplicated: true
      });
      return {
        job: updated,
        fileId: existingRef.fileId,
        versionId: existingRef.versionId,
        filename: existingRef.version.filename,
        contentType: existingRef.version.contentType,
        byteSize: existingRef.version.byteSize,
        category,
        alreadyExisted: false,
        deduplicated: true
      };
    }

    const storageKey = randomUUID();
    const diskPath = managedArtifactPath(workspaceId, storageKey);
    await mkdir(dirname(diskPath), { recursive: true });
    await writeFile(diskPath, file.buffer);

    const saved = await this.prisma.$transaction(async (tx) => {
      const storageObj = await tx.storageObject.create({
        data: {
          workspaceId,
          backend: 'creator_upload',
          key: storageKey,
          sha256,
          byteSize: file.buffer.length
        }
      });
      const recFile = await tx.file.create({
        data: {
          workspaceId,
          originProjectId: containerProjectId,
          outputRole: `library_${storageKey}`,
          kind: isImage ? 'image' : 'video',
          defaultName: filename
        }
      });
      const version = await tx.fileVersion.create({
        data: {
          workspaceId,
          fileId: recFile.id,
          ordinal: 1,
          storageObjectId: storageObj.id,
          projectRevisionId: container.revisionId,
          filename,
          contentType: file.contentType,
          byteSize: file.buffer.length,
          sha256,
          media: job.outputMeta ?? {},
          provenance: {
            kind: 'user_upload',
            origin: 'tool_library',
            toolKind: job.kind ?? 'character_swap',
            toolJobId: job.id,
            mediaCategory: category,
            actorUserId: userId
          },
          productionDigest: sha256
        }
      });
      await tx.file.update({ where: { id: recFile.id }, data: { headVersionId: version.id } });
      await tx.fileReference.create({
        data: {
          workspaceId,
          projectId: containerProjectId,
          fileId: recFile.id,
          versionId: version.id,
          role: reusableRole,
          ownerKey: `project:${containerProjectId}`,
          mode: 'pinned'
        }
      });
      return { fileId: recFile.id, versionId: version.id };
    });

    const updated = (await this.jobStore.patch(workspaceId, job.id, {
      libraryVersionId: saved.versionId,
      libraryCategory: category,
      updatedAt: new Date().toISOString()
    })) ?? job;
    await this.recordAudit(workspaceId, userId, 'tool_job.saved_to_library', job.id, {
      versionId: saved.versionId,
      category,
      deduplicated: false
    });
    return { job: updated, versionId: saved.versionId, category, alreadyExisted: false };
  }

  async uploadToLibrary(
    userId: string,
    workspaceId: string,
    file: { originalname: string; buffer: Buffer; mimetype?: string } | undefined,
    rawCategory?: string,
    rawSubTag?: string
  ) {
    await this.access.requireMembership(userId, workspaceId);
    if (!file || !file.buffer?.length) throw new BadRequestException('请先选择要上传的素材文件。');
    const contentType = file.mimetype || 'application/octet-stream';
    const isImage = contentType.startsWith('image/');
    const isVideo = contentType.startsWith('video/');
    const isAudio = contentType.startsWith('audio/');
    if (!isImage && !isVideo && !isAudio) {
      throw new BadRequestException('仅支持图片、视频或音频文件。');
    }
    const parsedCat = mediaLibraryCategorySchema.safeParse(rawCategory);
    const category: MediaLibraryCategory = parsedCat.success
      ? parsedCat.data
      : isAudio ? 'audio' : isVideo ? 'footage' : 'brand_media';
    const filename = (decodeUploadFilename(file.originalname || '') || `asset-${Date.now()}`).slice(0, 160);
    const container = await this.ensureLibraryContainerProject(workspaceId, userId);
    const containerProjectId = container.projectId;

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');

    // Deduplicate identical files in the same workspace by sha256
    const existingRef = await this.prisma.fileReference.findFirst({
      where: {
        workspaceId,
        role: reusableRole,
        version: { storageObject: { sha256 } }
      },
      include: { version: true },
      orderBy: { createdAt: 'desc' }
    });
    if (existingRef?.version) {
      return {
        fileId: existingRef.fileId,
        versionId: existingRef.versionId,
        filename: existingRef.version.filename,
        contentType: existingRef.version.contentType,
        byteSize: existingRef.version.byteSize,
        category,
        deduplicated: true
      };
    }

    const storageKey = randomUUID();
    const diskPath = managedArtifactPath(workspaceId, storageKey);
    await mkdir(dirname(diskPath), { recursive: true });
    await writeFile(diskPath, file.buffer);

    const saved = await this.prisma.$transaction(async (tx) => {
      const storageObj = await tx.storageObject.create({
        data: {
          workspaceId,
          backend: 'creator_upload',
          key: storageKey,
          sha256,
          byteSize: file.buffer.length
        }
      });
      const recFile = await tx.file.create({
        data: {
          workspaceId,
          originProjectId: containerProjectId,
          outputRole: `library_${storageKey}`,
          kind: isImage ? 'image' : isVideo ? 'video' : 'audio',
          defaultName: filename
        }
      });
      const version = await tx.fileVersion.create({
        data: {
          workspaceId,
          fileId: recFile.id,
          ordinal: 1,
          storageObjectId: storageObj.id,
          projectRevisionId: container.revisionId,
          filename,
          contentType,
          byteSize: file.buffer.length,
          sha256,
          media: {},
          provenance: {
            kind: 'user_upload',
            mediaCategory: category,
            ...(rawSubTag ? { mediaSubTag: rawSubTag } : {}),
            actorUserId: userId
          },
          productionDigest: sha256
        }
      });
      await tx.file.update({ where: { id: recFile.id }, data: { headVersionId: version.id } });
      const ref = await tx.fileReference.create({
        data: {
          workspaceId,
          projectId: containerProjectId,
          fileId: recFile.id,
          versionId: version.id,
          role: reusableRole,
          ownerKey: `project:${containerProjectId}`,
          mode: 'pinned'
        }
      });
      return { referenceId: ref.id, fileId: recFile.id, versionId: version.id, filename, contentType, category };
    });

    return saved;
  }

  async downloadJobOutput(userId: string, workspaceId: string, jobId: string, refresh = false): Promise<{ buffer: Buffer; contentType: string; filename: string; fromCache: boolean }> {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Job not found.');

    if (!refresh) {
      const cached = await this.readCacheEntry(workspaceId, 'outputs', job.id);
      if (cached) {
        return { buffer: cached.buffer, contentType: cached.contentType, filename: job.outputFilename || cached.filename, fromCache: true };
      }
    }

    const worker = await this.resolveWorker(workspaceId);
    if (!worker) {
      throw new NotFoundException(refresh ? 'GPU 算力节点当前未配置或已停止，无法拉取最新版本。' : '本地暂无缓存，且 GPU 算力节点未配置或已停止。');
    }
    const headers: Record<string, string> = {};
    if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
    const res = await fetch(`${worker.url}/jobs/${encodeURIComponent(job.workerJobId)}/output`, {
      headers,
      signal: AbortSignal.timeout(120_000)
    }).catch(() => null);
    if (!res?.ok) {
      const fallback = await this.readCacheEntry(workspaceId, 'outputs', job.id);
      if (fallback) {
        return { buffer: fallback.buffer, contentType: fallback.contentType, filename: job.outputFilename || fallback.filename, fromCache: true };
      }
      throw new NotFoundException('Output file is not ready or GPU worker is offline.');
    }
    const contentType = res.headers.get('content-type') || job.outputMediaType || 'application/octet-stream';
    const ext = contentType.includes('image/png') ? 'png' : 'mp4';
    const filename = job.outputFilename || `${job.id}.${ext}`;
    const buffer = Buffer.from(await res.arrayBuffer());
    await this.writeCacheEntry(workspaceId, 'outputs', job.id, { buffer, contentType, filename }).catch(() => undefined);
    await this.jobStore
      .patch(workspaceId, job.id, {
        outputCached: true,
        outputCacheStale: false,
        outputCacheUpdatedAt: new Date().toISOString()
      })
      .catch(() => undefined);
    return { buffer, contentType, filename, fromCache: false };
  }

  async downloadJobSource(userId: string, workspaceId: string, jobId: string, refresh = false): Promise<{ buffer: Buffer; contentType: string; filename: string; fromCache: boolean }> {
    await this.access.requireMembership(userId, workspaceId);
    const job = await this.jobStore.get(workspaceId, jobId);
    if (!job) throw new NotFoundException('Job not found.');
    if (!refresh && job.sourceVideoWorkerFile) {
      const cached = await this.readCacheEntry(workspaceId, 'sources', job.sourceVideoWorkerFile);
      if (cached) {
        return { buffer: cached.buffer, contentType: cached.contentType, filename: cached.filename, fromCache: true };
      }
    }
    if (job.sourceVideoVersionId) {
      const asset = await this.readWorkspaceVersionBytes(workspaceId, job.sourceVideoVersionId);
      return { buffer: asset.bytes, contentType: asset.contentType || 'video/mp4', filename: asset.filename, fromCache: true };
    }
    if (job.sourceVideoWorkerFile) {
      const worker = await this.resolveWorker(workspaceId);
      if (worker) {
        const headers: Record<string, string> = {};
        if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
        const res = await fetch(`${worker.url}/files/${encodeURIComponent(job.sourceVideoWorkerFile)}`, {
          headers,
          signal: AbortSignal.timeout(60_000)
        }).catch(() => null);
        if (res?.ok) {
          const buffer = Buffer.from(await res.arrayBuffer());
          const contentType = res.headers.get('content-type') || 'video/mp4';
          const filename = job.sourceVideoWorkerFile;
          await this.writeCacheEntry(workspaceId, 'sources', job.sourceVideoWorkerFile, { buffer, contentType, filename }).catch(() => undefined);
          return { buffer, contentType, filename, fromCache: false };
        }
      }
    }
    throw new NotFoundException('Source video is not available locally and GPU worker is offline.');
  }

  async deleteJob(userId: string, workspaceId: string, jobId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const jobs = await this.jobStore.list(workspaceId);
    const target = jobs.find((j) => j.id === jobId);
    if (!target) {
      throw new NotFoundException('Job not found.');
    }
    if (target.status === 'queued' || target.status === 'preparing' || target.status === 'running') {
      throw new BadRequestException('任务正在运行中，请等待执行完成后再删除。');
    }

    const remaining = jobs.filter((j) => j.id !== jobId);
    const referencedWorkerFiles = new Set<string>();
    for (const item of remaining) {
      if (item.sourceVideoWorkerFile) referencedWorkerFiles.add(item.sourceVideoWorkerFile);
      if (item.outputWorkerFile) referencedWorkerFiles.add(item.outputWorkerFile);
    }

    const deleteOutput = !target.outputWorkerFile || !referencedWorkerFiles.has(target.outputWorkerFile);
    const cleanupFiles = [target.sourceVideoWorkerFile]
      .filter((name): name is string => Boolean(name && !referencedWorkerFiles.has(name)));

    const worker = await this.resolveWorker(workspaceId);
    if (worker && target.workerJobId) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (worker.apiKey) headers.Authorization = `Bearer ${worker.apiKey}`;
      await fetch(`${worker.url}/jobs/${encodeURIComponent(target.workerJobId)}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ deleteOutput, cleanupFiles }),
        signal: AbortSignal.timeout(15_000)
      }).catch(() => undefined);
    }

    await this.removeCacheEntry(workspaceId, 'outputs', target.id);
    for (const file of cleanupFiles) {
      await this.removeCacheEntry(workspaceId, 'sources', file);
    }

    await this.jobStore.delete(workspaceId, target.id);
    await this.recordAudit(
      workspaceId,
      userId,
      'character_swap.job_deleted',
      target.id,
      {
        kind: target.kind ?? 'character_swap',
        workerJobId: target.workerJobId,
        deleteOutput,
        cleanupFilesCount: cleanupFiles.length,
        preservedArchivedOutput: Boolean(target.outputVersionId)
      },
      'CharacterSwapJob'
    );

    return {
      ok: true,
      deletedJobId: target.id,
      preservedArchivedOutput: Boolean(target.outputVersionId)
    };
  }
}
