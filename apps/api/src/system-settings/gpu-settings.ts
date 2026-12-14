import type { PrismaService } from '../prisma.service.js';
import { decryptCreationKey } from './creation-channel-connection.js';
import type { ChannelConfig } from './creation-channel-status.js';

export const GPU_SETTINGS_KEY = 'gpu_compute.config';
export const LEGACY_GPU_CHANNEL_KEY = 'creation_channel.video.gpu_worker';

export const GPU_PROVIDER_IDS = ['colab', 'compshare', 'custom'] as const;
export type GpuProviderId = (typeof GPU_PROVIDER_IDS)[number];

export const COLAB_GPU_TYPES = ['G4', 'A100', 'H100'] as const;
export type ColabGpuType = (typeof COLAB_GPU_TYPES)[number];

export interface StoredGpuProviderEntry {
  workerUrl?: string;
  comfyUrl?: string;
  encryptedKey?: string;
  // Colab lifecycle fields
  colabSessionName?: string;
  colabGpu?: ColabGpuType;
  encryptedTunnelToken?: string;
  driveAuthTimeoutSec?: number;
  // CompShare lifecycle fields
  compshareInstanceId?: string;
  encryptedPublicKey?: string;
  encryptedPrivateKey?: string;
  updatedAt?: string;
}

export interface StoredGpuSettings {
  defaultProvider?: GpuProviderId;
  providers?: Partial<Record<GpuProviderId, StoredGpuProviderEntry>>;
  // Legacy single-slot fields (auto-migrated into providers[inferred])
  workerUrl?: string;
  comfyUrl?: string;
  encryptedKey?: string;
  providerPreset?: GpuProviderId;
  updatedAt?: string;
}

export interface ResolvedGpuProviderState {
  id: GpuProviderId;
  workerUrl: string;
  comfyUrl: string;
  effectiveComfyUrl: string;
  apiKey?: string;
  hasApiKey: boolean;
  configured: boolean;
  source: 'workspace' | 'legacy' | 'env' | 'none';
  // Colab lifecycle resolved fields
  colabSessionName: string;
  colabGpu: ColabGpuType;
  tunnelToken?: string;
  hasTunnelToken: boolean;
  driveAuthTimeoutSec: number;
  // CompShare lifecycle resolved fields
  compshareInstanceId: string;
  compsharePublicKey?: string;
  compsharePrivateKey?: string;
  hasCompshareCredentials: boolean;
}

export interface WorkspaceGpuSettingsState {
  defaultProvider: GpuProviderId;
  providers: Record<GpuProviderId, ResolvedGpuProviderState>;
}

export interface ResolvedGpuConfig {
  providerId: GpuProviderId;
  workerUrl: string;
  comfyUrl: string;
  explicitComfyUrl: string;
  apiKey?: string;
  hasApiKey: boolean;
  source: 'workspace' | 'legacy' | 'env' | 'none';
}

export function normalizeBaseUrl(raw?: string | null): string {
  return (raw ?? '').trim().replace(/\/+$/, '');
}

export function deriveComfyUrl(workerUrl?: string | null, explicitComfyUrl?: string | null): string {
  const explicit = normalizeBaseUrl(explicitComfyUrl);
  if (explicit) return explicit;
  const fromEnv = normalizeBaseUrl(process.env.MAXSOCIAL_COMFYUI_URL);
  if (fromEnv) return fromEnv;
  const worker = normalizeBaseUrl(workerUrl);
  if (!worker) return '';
  if (worker.includes('://colab-worker.')) return worker.replace('://colab-worker.', '://colab-comfy.');
  if (worker.includes('://8190-')) return worker.replace('://8190-', '://8188-');
  if (worker.includes(':8190')) return worker.replace(':8190', ':8188');
  return '';
}

export function inferGpuProviderId(workerUrl: string, stored?: GpuProviderId): GpuProviderId {
  if (stored && GPU_PROVIDER_IDS.includes(stored)) return stored;
  const lower = workerUrl.toLowerCase();
  if (lower.includes('colab')) return 'colab';
  if (lower.includes('compshare') || lower.includes('://8190-')) return 'compshare';
  return 'custom';
}

function decryptSafe(encryptedKey?: string): string | undefined {
  if (!encryptedKey) return undefined;
  try {
    return decryptCreationKey(encryptedKey);
  } catch {
    return undefined;
  }
}

export async function readWorkspaceGpuSettingsState(
  prisma: PrismaService,
  workspaceId: string
): Promise<WorkspaceGpuSettingsState> {
  const scope = `workspace:${workspaceId}`;
  const [currentRow, legacyRow] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { scope_key: { scope, key: GPU_SETTINGS_KEY } } }),
    prisma.systemSetting.findUnique({ where: { scope_key: { scope, key: LEGACY_GPU_CHANNEL_KEY } } })
  ]);
  const current = (currentRow?.value as StoredGpuSettings | undefined) ?? {};
  const legacy = legacyRow?.value as ChannelConfig | undefined;

  const mergedStored: Partial<Record<GpuProviderId, StoredGpuProviderEntry & { source: 'workspace' | 'legacy' }>> = {};

  const legacyUrl = normalizeBaseUrl(legacy?.url);
  if (legacyUrl || legacy?.encryptedKey) {
    const legacyId = inferGpuProviderId(legacyUrl);
    mergedStored[legacyId] = {
      workerUrl: legacyUrl,
      comfyUrl: '',
      encryptedKey: legacy?.encryptedKey,
      source: 'legacy'
    };
  }

  const singleUrl = normalizeBaseUrl(current.workerUrl);
  const singleComfy = normalizeBaseUrl(current.comfyUrl);
  if ((singleUrl || singleComfy || current.encryptedKey) && !current.providers) {
    const singleId = inferGpuProviderId(singleUrl, current.providerPreset);
    mergedStored[singleId] = {
      workerUrl: singleUrl,
      comfyUrl: singleComfy,
      encryptedKey: current.encryptedKey,
      source: 'workspace'
    };
  }

  for (const id of GPU_PROVIDER_IDS) {
    const entry = current.providers?.[id];
    if (entry) {
      mergedStored[id] = {
        ...entry,
        source: 'workspace'
      };
    }
  }

  const envUrl = normalizeBaseUrl(process.env.MAXSOCIAL_GPU_WORKER_URL);
  const envComfy = normalizeBaseUrl(process.env.MAXSOCIAL_COMFYUI_URL);
  const envKey = process.env.MAXSOCIAL_GPU_WORKER_KEY?.trim() || undefined;
  const envId = envUrl ? inferGpuProviderId(envUrl) : null;

  const envTunnelToken = process.env.MAXSOCIAL_COLAB_CF_TUNNEL_TOKEN?.trim() || undefined;
  const envCsPub = process.env.COMPSHARE_PUBLIC_KEY?.trim() || undefined;
  const envCsPriv = process.env.COMPSHARE_PRIVATE_KEY?.trim() || undefined;

  const providers = {} as Record<GpuProviderId, ResolvedGpuProviderState>;
  for (const id of GPU_PROVIDER_IDS) {
    const stored = mergedStored[id];
    const useEnv = !stored && envId === id;
    const workerUrl = normalizeBaseUrl(stored?.workerUrl || (useEnv ? envUrl : ''));
    const explicitComfyUrl = normalizeBaseUrl(stored?.comfyUrl || (useEnv ? envComfy : ''));
    const apiKey = stored ? decryptSafe(stored.encryptedKey) : useEnv ? envKey : undefined;
    const effectiveComfyUrl = deriveComfyUrl(workerUrl, explicitComfyUrl);
    const configured = Boolean(workerUrl || explicitComfyUrl);

    const tunnelToken = decryptSafe(stored?.encryptedTunnelToken) || (id === 'colab' ? envTunnelToken : undefined);
    const compsharePublicKey = decryptSafe(stored?.encryptedPublicKey) || (id === 'compshare' ? envCsPub : undefined);
    const compsharePrivateKey = decryptSafe(stored?.encryptedPrivateKey) || (id === 'compshare' ? envCsPriv : undefined);

    // Auto-extract cpod-xxx from CompShare workerUrl if instanceId not explicitly saved
    let compshareInstanceId = (stored?.compshareInstanceId ?? '').trim();
    if (!compshareInstanceId && id === 'compshare' && workerUrl) {
      const m = workerUrl.match(/(cpod-[a-z0-9]+)/i);
      if (m) compshareInstanceId = m[1];
    }

    providers[id] = {
      id,
      workerUrl,
      comfyUrl: explicitComfyUrl,
      effectiveComfyUrl,
      apiKey,
      hasApiKey: Boolean(apiKey),
      configured,
      source: stored ? stored.source : useEnv ? 'env' : 'none',
      colabSessionName: (stored?.colabSessionName ?? '').trim() || 'maxsocial-g4',
      colabGpu:
        stored?.colabGpu && COLAB_GPU_TYPES.includes(stored.colabGpu) ? stored.colabGpu : 'G4',
      tunnelToken,
      hasTunnelToken: Boolean(tunnelToken),
      driveAuthTimeoutSec:
        typeof stored?.driveAuthTimeoutSec === 'number' && stored.driveAuthTimeoutSec >= 30 && stored.driveAuthTimeoutSec <= 600
          ? stored.driveAuthTimeoutSec
          : 180,
      compshareInstanceId,
      compsharePublicKey,
      compsharePrivateKey,
      hasCompshareCredentials: Boolean(compsharePublicKey && compsharePrivateKey)
    };
  }

  let defaultProvider: GpuProviderId =
    current.defaultProvider && GPU_PROVIDER_IDS.includes(current.defaultProvider)
      ? current.defaultProvider
      : providers.compshare.configured
        ? 'compshare'
        : providers.colab.configured
          ? 'colab'
          : providers.custom.configured
            ? 'custom'
            : 'colab';

  if (!current.defaultProvider && !providers[defaultProvider].configured) {
    const firstConfigured = GPU_PROVIDER_IDS.find((id) => providers[id].configured);
    if (firstConfigured) defaultProvider = firstConfigured;
  }

  return { defaultProvider, providers };
}

export async function resolveWorkspaceGpuConfig(
  prisma: PrismaService,
  workspaceId: string
): Promise<ResolvedGpuConfig> {
  const state = await readWorkspaceGpuSettingsState(prisma, workspaceId);
  const active = state.providers[state.defaultProvider];
  return {
    providerId: active.id,
    workerUrl: active.workerUrl,
    comfyUrl: active.effectiveComfyUrl,
    explicitComfyUrl: active.comfyUrl,
    apiKey: active.apiKey,
    hasApiKey: active.hasApiKey,
    source: active.source
  };
}
