import { Prisma } from '@maxsocial/db';
import { decryptCreationKey } from './creation-channel-connection.js';

export const SEARCH_SETTINGS_KEY = 'search_settings';
export const SEARCH_PROVIDER_IDS = ['qianfang'] as const;
export type SearchProviderId = (typeof SEARCH_PROVIDER_IDS)[number];

export const SEARCH_DEPTHS = ['basic', 'advanced'] as const;
export type SearchDepth = (typeof SEARCH_DEPTHS)[number];

export const DEFAULT_QIANFANG_BASE_URL = 'https://qianfang.infranic.cn';

export type StoredSearchSettings = {
  enabled?: boolean;
  provider?: SearchProviderId;
  baseUrl?: string;
  apiKeyEncrypted?: string;
  depth?: SearchDepth;
  extractTopN?: number;
};

export type ResolvedSearchSettings = {
  enabled: boolean;
  provider: SearchProviderId;
  baseUrl: string;
  apiKey: string;
  hasWorkspaceKey: boolean;
  hasEnvKey: boolean;
  keySource: 'workspace' | 'env_default' | 'none';
  apiKeyPreview: string;
  depth: SearchDepth;
  extractTopN: number;
  updatedAt: string | null;
};

export function normalizeSearchBaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_QIANFANG_BASE_URL;
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return `${trimmed.slice(0, 3)}••••`;
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export async function readWorkspaceSearchSettings(
  prisma: Prisma.TransactionClient | { systemSetting: { findUnique: (args: { where: { scope_key: { scope: string; key: string } } }) => Promise<{ value: Prisma.JsonValue; updatedAt: Date } | null> } },
  workspaceId: string
): Promise<ResolvedSearchSettings> {
  const row = await prisma.systemSetting.findUnique({
    where: {
      scope_key: {
        scope: `workspace:${workspaceId}`,
        key: SEARCH_SETTINGS_KEY
      }
    }
  });
  const stored: StoredSearchSettings = isRecord(row?.value) ? (row.value as StoredSearchSettings) : {};

  let workspaceKey = '';
  if (typeof stored.apiKeyEncrypted === 'string' && stored.apiKeyEncrypted.trim()) {
    try {
      workspaceKey = decryptCreationKey(stored.apiKeyEncrypted).trim();
    } catch {
      workspaceKey = '';
    }
  }

  const envKey = (process.env.QIANFANG_RESEARCH_API_KEY ?? '').trim();
  const envBaseUrl = (process.env.QIANFANG_RESEARCH_BASE_URL ?? '').trim();

  const apiKey = workspaceKey || envKey;
  const keySource: ResolvedSearchSettings['keySource'] = workspaceKey
    ? 'workspace'
    : envKey
      ? 'env_default'
      : 'none';

  const provider: SearchProviderId = stored.provider === 'qianfang' ? 'qianfang' : 'qianfang';
  const baseUrl = normalizeSearchBaseUrl(stored.baseUrl || envBaseUrl || DEFAULT_QIANFANG_BASE_URL);
  const depth: SearchDepth = stored.depth === 'basic' || stored.depth === 'advanced' ? stored.depth : 'advanced';
  const rawTopN = typeof stored.extractTopN === 'number' && Number.isFinite(stored.extractTopN) ? Math.round(stored.extractTopN) : 3;
  const extractTopN = Math.max(1, Math.min(5, rawTopN));
  const enabled = typeof stored.enabled === 'boolean' ? stored.enabled : true;

  return {
    enabled,
    provider,
    baseUrl,
    apiKey,
    hasWorkspaceKey: Boolean(workspaceKey),
    hasEnvKey: Boolean(envKey),
    keySource,
    apiKeyPreview: maskApiKey(apiKey),
    depth,
    extractTopN,
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null
  };
}

export function serializeSearchSettings(state: ResolvedSearchSettings) {
  return {
    enabled: state.enabled,
    provider: state.provider,
    baseUrl: state.baseUrl,
    configured: Boolean(state.apiKey),
    hasWorkspaceKey: state.hasWorkspaceKey,
    hasEnvKey: state.hasEnvKey,
    keySource: state.keySource,
    apiKeyPreview: state.apiKeyPreview,
    depth: state.depth,
    extractTopN: state.extractTopN,
    updatedAt: state.updatedAt
  };
}
