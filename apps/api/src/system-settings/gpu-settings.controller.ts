import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { encryptCreationKey } from './creation-channel-connection.js';
import type { ChannelConfig } from './creation-channel-status.js';
import { GpuLifecycleService } from './gpu-lifecycle.service.js';
import {
  COLAB_GPU_TYPES,
  deriveComfyUrl,
  GPU_PROVIDER_IDS,
  GPU_SETTINGS_KEY,
  LEGACY_GPU_CHANNEL_KEY,
  normalizeBaseUrl,
  readWorkspaceGpuSettingsState,
  type GpuProviderId,
  type StoredGpuProviderEntry,
  type StoredGpuSettings,
  type WorkspaceGpuSettingsState
} from './gpu-settings.js';

const providerIdSchema = z.enum(GPU_PROVIDER_IDS);
const colabGpuSchema = z.enum(COLAB_GPU_TYPES);

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((val) => val === '' || /^https?:\/\/.+/.test(val), 'Must be a valid http(s) URL');

const saveGpuSettingsSchema = z
  .object({
    providerId: providerIdSchema.optional(),
    workerUrl: optionalUrlSchema.optional(),
    comfyUrl: optionalUrlSchema.optional(),
    apiKey: z.string().trim().max(4096).optional(),
    clearApiKey: z.boolean().optional().default(false),
    makeDefault: z.boolean().optional().default(false),
    defaultProvider: providerIdSchema.optional(),
    // Colab lifecycle settings
    colabSessionName: z.string().trim().max(64).optional(),
    colabGpu: colabGpuSchema.optional(),
    tunnelToken: z.string().trim().max(4096).optional(),
    clearTunnelToken: z.boolean().optional().default(false),
    driveAuthTimeoutSec: z.number().int().min(30).max(600).optional(),
    // CompShare lifecycle settings
    compshareInstanceId: z.string().trim().max(120).optional(),
    compsharePublicKey: z.string().trim().max(512).optional(),
    compsharePrivateKey: z.string().trim().max(512).optional(),
    clearCompshareCredentials: z.boolean().optional().default(false)
  })
  .strict();

const testGpuSettingsSchema = z
  .object({
    providerId: providerIdSchema.optional(),
    workerUrl: optionalUrlSchema.optional(),
    comfyUrl: optionalUrlSchema.optional(),
    apiKey: z.string().trim().max(4096).optional(),
    clearApiKey: z.boolean().optional().default(false)
  })
  .strict();

const colabStartSchema = z
  .object({
    gpu: colabGpuSchema.optional(),
    snipe: z.boolean().optional().default(false),
    sessionName: z.string().trim().max(64).optional()
  })
  .strict();

const colabStopSchema = z
  .object({
    sessionName: z.string().trim().max(64).optional()
  })
  .strict();

const compshareActionSchema = z
  .object({
    instanceId: z.string().trim().max(120).optional()
  })
  .strict();

function serializeState(state: WorkspaceGpuSettingsState) {
  const providers = {} as Record<
    GpuProviderId,
    {
      id: GpuProviderId;
      workerUrl: string;
      comfyUrl: string;
      effectiveComfyUrl: string;
      hasApiKey: boolean;
      configured: boolean;
      source: 'workspace' | 'legacy' | 'env' | 'none';
      colabSessionName: string;
      colabGpu: (typeof COLAB_GPU_TYPES)[number];
      hasTunnelToken: boolean;
      driveAuthTimeoutSec: number;
      compshareInstanceId: string;
      hasCompshareCredentials: boolean;
    }
  >;
  for (const id of GPU_PROVIDER_IDS) {
    const p = state.providers[id];
    providers[id] = {
      id: p.id,
      workerUrl: p.workerUrl,
      comfyUrl: p.comfyUrl,
      effectiveComfyUrl: p.effectiveComfyUrl,
      hasApiKey: p.hasApiKey,
      configured: p.configured,
      source: p.source,
      colabSessionName: p.colabSessionName,
      colabGpu: p.colabGpu,
      hasTunnelToken: p.hasTunnelToken,
      driveAuthTimeoutSec: p.driveAuthTimeoutSec,
      compshareInstanceId: p.compshareInstanceId,
      hasCompshareCredentials: p.hasCompshareCredentials
    };
  }
  return {
    defaultProvider: state.defaultProvider,
    providers
  };
}

@Controller('workspaces/:workspaceId/gpu-settings')
export class GpuSettingsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService,
    @Inject(GpuLifecycleService) private readonly lifecycle: GpuLifecycleService
  ) {}

  @Get()
  async read(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireMembership(session.userId, workspaceId);
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    return serializeState(state);
  }

  @Patch()
  async update(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = parseBody(saveGpuSettingsSchema, body);
    const scope = `workspace:${workspaceId}`;

    const [existingRow, legacyRow] = await Promise.all([
      this.prisma.systemSetting.findUnique({ where: { scope_key: { scope, key: GPU_SETTINGS_KEY } } }),
      this.prisma.systemSetting.findUnique({ where: { scope_key: { scope, key: LEGACY_GPU_CHANNEL_KEY } } })
    ]);
    const existing = (existingRow?.value as StoredGpuSettings | undefined) ?? {};
    const legacy = legacyRow?.value as ChannelConfig | undefined;

    const currentState = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const nextProviders: Partial<Record<GpuProviderId, StoredGpuProviderEntry>> = {
      ...(existing.providers ?? {})
    };

    for (const id of GPU_PROVIDER_IDS) {
      if (!nextProviders[id] && currentState.providers[id].source === 'legacy') {
        nextProviders[id] = {
          workerUrl: currentState.providers[id].workerUrl,
          comfyUrl: currentState.providers[id].comfyUrl,
          ...(legacy?.encryptedKey ? { encryptedKey: legacy.encryptedKey } : {}),
          updatedAt: new Date().toISOString()
        };
      }
    }

    if (input.providerId) {
      const prevEntry = nextProviders[input.providerId] ?? {};
      let encryptedKey = prevEntry.encryptedKey;
      if (input.clearApiKey) encryptedKey = undefined;
      else if (input.apiKey && input.apiKey.length > 0) encryptedKey = encryptCreationKey(input.apiKey);

      let encryptedTunnelToken = prevEntry.encryptedTunnelToken;
      if (input.clearTunnelToken) encryptedTunnelToken = undefined;
      else if (input.tunnelToken && input.tunnelToken.length > 0) {
        const cleanToken = input.tunnelToken.match(/eyJ[A-Za-z0-9_=-]+/)?.[0] ?? input.tunnelToken;
        encryptedTunnelToken = encryptCreationKey(cleanToken);
      }

      let encryptedPublicKey = prevEntry.encryptedPublicKey;
      let encryptedPrivateKey = prevEntry.encryptedPrivateKey;
      if (input.clearCompshareCredentials) {
        encryptedPublicKey = undefined;
        encryptedPrivateKey = undefined;
      } else {
        if (input.compsharePublicKey && input.compsharePublicKey.length > 0) {
          encryptedPublicKey = encryptCreationKey(input.compsharePublicKey);
        }
        if (input.compsharePrivateKey && input.compsharePrivateKey.length > 0) {
          encryptedPrivateKey = encryptCreationKey(input.compsharePrivateKey);
        }
      }

      nextProviders[input.providerId] = {
        ...prevEntry,
        workerUrl: input.workerUrl !== undefined ? normalizeBaseUrl(input.workerUrl) : prevEntry.workerUrl ?? '',
        comfyUrl: input.comfyUrl !== undefined ? normalizeBaseUrl(input.comfyUrl) : prevEntry.comfyUrl ?? '',
        ...(encryptedKey ? { encryptedKey } : { encryptedKey: undefined }),
        ...(input.colabSessionName !== undefined ? { colabSessionName: input.colabSessionName } : {}),
        ...(input.colabGpu !== undefined ? { colabGpu: input.colabGpu } : {}),
        ...(encryptedTunnelToken ? { encryptedTunnelToken } : { encryptedTunnelToken: undefined }),
        ...(input.driveAuthTimeoutSec !== undefined ? { driveAuthTimeoutSec: input.driveAuthTimeoutSec } : {}),
        ...(input.compshareInstanceId !== undefined ? { compshareInstanceId: input.compshareInstanceId } : {}),
        ...(encryptedPublicKey ? { encryptedPublicKey } : { encryptedPublicKey: undefined }),
        ...(encryptedPrivateKey ? { encryptedPrivateKey } : { encryptedPrivateKey: undefined }),
        updatedAt: new Date().toISOString()
      };
    }

    const nextDefault: GpuProviderId =
      input.defaultProvider ??
      (input.makeDefault && input.providerId ? input.providerId : currentState.defaultProvider);

    const nextValue: StoredGpuSettings = {
      defaultProvider: nextDefault,
      providers: nextProviders,
      updatedAt: new Date().toISOString()
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.systemSetting.upsert({
        where: { scope_key: { scope, key: GPU_SETTINGS_KEY } },
        create: { workspaceId, scope, key: GPU_SETTINGS_KEY, value: nextValue as never },
        update: { value: nextValue as never }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: session.userId,
          action: 'gpu_settings.updated',
          entityType: 'SystemSetting',
          metadata: {
            providerId: input.providerId ?? null,
            defaultProvider: nextDefault,
            makeDefault: input.makeDefault
          }
        }
      });
    });

    const updatedState = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    return serializeState(updatedState);
  }

  @Post('test')
  async test(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const draft = body && Object.keys(body).length ? parseBody(testGpuSettingsSchema, body) : undefined;
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const targetId: GpuProviderId = draft?.providerId ?? state.defaultProvider;
    const stored = state.providers[targetId];

    const workerUrl = normalizeBaseUrl(draft?.workerUrl !== undefined ? draft.workerUrl : stored.workerUrl);
    const explicitComfy = normalizeBaseUrl(draft?.comfyUrl !== undefined ? draft.comfyUrl : stored.comfyUrl);
    const comfyUrl = deriveComfyUrl(workerUrl, explicitComfy);
    const apiKey = draft?.clearApiKey
      ? undefined
      : draft?.apiKey && draft.apiKey.length > 0
        ? draft.apiKey
        : stored.apiKey;

    const workerResult: {
      configured: boolean;
      ok: boolean;
      url: string;
      gpu?: string;
      comfyReady?: boolean;
      hyperswapReady?: boolean;
      queueDepth?: number;
      error?: string;
    } = { configured: Boolean(workerUrl), ok: false, url: workerUrl };

    if (workerUrl) {
      try {
        const headers: Record<string, string> = { 'User-Agent': 'MaxSocial-API/1.0' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const res = await fetch(`${workerUrl}/health`, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(10_000)
        });
        if (!res.ok) {
          workerResult.error = `HTTP ${res.status}`;
        } else {
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            gpu?: string;
            comfyReady?: boolean;
            hyperswapReady?: boolean;
            queueDepth?: number;
          } | null;
          if (!data?.ok) {
            workerResult.error = 'invalid_response';
          } else {
            workerResult.ok = true;
            workerResult.gpu = data.gpu;
            workerResult.comfyReady = data.comfyReady;
            workerResult.hyperswapReady = data.hyperswapReady;
            workerResult.queueDepth = data.queueDepth;
          }
        }
      } catch (err) {
        workerResult.error = err instanceof Error ? err.message : 'connection_failed';
      }
    }

    const comfyResult: {
      configured: boolean;
      ok: boolean;
      url: string;
      version?: string;
      deviceName?: string;
      vramTotalGb?: number;
      qwenAnchorReady?: boolean;
      error?: string;
    } = { configured: Boolean(comfyUrl), ok: false, url: comfyUrl };

    if (comfyUrl) {
      try {
        const res = await fetch(`${comfyUrl}/system_stats`, {
          headers: { 'User-Agent': 'MaxSocial-API/1.0' },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000)
        });
        if (!res.ok) {
          comfyResult.error = `HTTP ${res.status}`;
        } else {
          const stats = (await res.json().catch(() => null)) as {
            system?: { comfyui_version?: string };
            devices?: Array<{ name?: string; vram_total?: number }>;
          } | null;
          comfyResult.ok = true;
          comfyResult.version = stats?.system?.comfyui_version;
          const dev = stats?.devices?.[0];
          comfyResult.deviceName = dev?.name;
          if (typeof dev?.vram_total === 'number' && dev.vram_total > 0) {
            comfyResult.vramTotalGb = Math.round((dev.vram_total / 1024 ** 3) * 10) / 10;
          }
          try {
            const nodeRes = await fetch(`${comfyUrl}/object_info/TextEncodeQwenImage21`, {
              headers: { 'User-Agent': 'MaxSocial-API/1.0' },
              signal: AbortSignal.timeout(5_000)
            });
            if (nodeRes.ok) {
              const nodeJson = (await nodeRes.json().catch(() => null)) as Record<string, unknown> | null;
              comfyResult.qwenAnchorReady = Boolean(nodeJson && 'TextEncodeQwenImage21' in nodeJson);
            }
          } catch {
            comfyResult.qwenAnchorReady = false;
          }
        }
      } catch (err) {
        comfyResult.error = err instanceof Error ? err.message : 'connection_failed';
      }
    }

    return {
      providerId: targetId,
      ok:
        (workerResult.configured ? workerResult.ok : true) &&
        (comfyResult.configured ? comfyResult.ok : true) &&
        (workerResult.configured || comfyResult.configured),
      worker: workerResult,
      comfy: comfyResult
    };
  }

  // -------------------- Colab Lifecycle Endpoints --------------------

  @Get('colab/status')
  async colabStatus(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    return this.lifecycle.getColabStatus(workspaceId);
  }

  @Post('colab/start')
  async colabStart(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = body && Object.keys(body).length ? parseBody(colabStartSchema, body) : { snipe: false };
    return this.lifecycle.startColab(workspaceId, input);
  }

  @Post('colab/drive-auth-confirm')
  async colabDriveConfirm(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    return this.lifecycle.confirmColabDriveAuth(workspaceId);
  }

  @Post('colab/cancel')
  async colabCancel(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    return this.lifecycle.cancelColab(workspaceId);
  }

  @Post('colab/stop')
  async colabStop(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = body && Object.keys(body).length ? parseBody(colabStopSchema, body) : {};
    return this.lifecycle.stopColab(workspaceId, input.sessionName);
  }

  // -------------------- CompShare Lifecycle Endpoints --------------------

  @Get('compshare/status')
  async compshareStatus(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    return this.lifecycle.getCompshareStatus(workspaceId);
  }

  @Post('compshare/start')
  async compshareStart(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = body && Object.keys(body).length ? parseBody(compshareActionSchema, body) : {};
    return this.lifecycle.startCompshare(workspaceId, input.instanceId);
  }

  @Post('compshare/stop')
  async compshareStop(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = body && Object.keys(body).length ? parseBody(compshareActionSchema, body) : {};
    return this.lifecycle.stopCompshare(workspaceId, input.instanceId);
  }
}
