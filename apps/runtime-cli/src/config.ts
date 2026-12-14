import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export interface RuntimeConfig {
  apiUrl: string;
  runtimeToken: string;
  runtimeId: string;
  workspaceId: string;
  name: string;
  capabilities: string[];
}

export interface RuntimeStatus {
  configured: boolean;
  configPath: string;
  logPath: string;
  pidPath: string;
  providerConfigPath?: string;
  providerConfigExists?: boolean;
  providerSummaryStatus?: 'not_configured' | 'incomplete' | 'ready';
  providerCount?: number;
  configuredProviderCount?: number;
  configuredProviderIds?: string[];
  missingCredentialCount?: number;
  missingCredentialProviderIds?: string[];
  apiUrl?: string;
  runtimeId?: string;
  workspaceId?: string;
  name?: string;
  capabilities?: string[];
  hasRuntimeToken: boolean;
}

export const defaultRuntimeCapabilities = [
  'local_cli_agent',
  'mock_media_render',
  'voiceover',
  'render',
  'media_pipeline'
];

export function resolveConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_RUNTIME_CONFIG) {
    return resolve(env.MAXSOCIAL_RUNTIME_CONFIG);
  }

  const home = env.MAXSOCIAL_HOME ? resolve(env.MAXSOCIAL_HOME) : join(homedir(), '.maxsocial');
  return join(home, 'runtime.json');
}

export function resolveLogPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_RUNTIME_LOG) {
    return resolve(env.MAXSOCIAL_RUNTIME_LOG);
  }

  return join(dirname(resolveConfigPath(env)), 'runtime.log');
}

export function resolvePidPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_RUNTIME_PID) {
    return resolve(env.MAXSOCIAL_RUNTIME_PID);
  }

  return join(dirname(resolveConfigPath(env)), 'runtime.pid');
}

export function resolveArtifactDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_RUNTIME_ARTIFACTS) {
    return resolve(env.MAXSOCIAL_RUNTIME_ARTIFACTS);
  }

  return join(dirname(resolveConfigPath(env)), 'artifacts');
}

export async function loadRuntimeConfig(configPath = resolveConfigPath()): Promise<RuntimeConfig | null> {
  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;

    if (
      typeof parsed.apiUrl !== 'string' ||
      typeof parsed.runtimeToken !== 'string' ||
      typeof parsed.runtimeId !== 'string' ||
      typeof parsed.workspaceId !== 'string' ||
      typeof parsed.name !== 'string' ||
      !Array.isArray(parsed.capabilities) ||
      !parsed.capabilities.every((capability) => typeof capability === 'string')
    ) {
      throw new Error(`Invalid runtime config at ${configPath}.`);
    }

    return {
      apiUrl: parsed.apiUrl,
      runtimeToken: parsed.runtimeToken,
      runtimeId: parsed.runtimeId,
      workspaceId: parsed.workspaceId,
      name: parsed.name,
      capabilities: normalizeRuntimeCapabilities(parsed.capabilities)
    };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function saveRuntimeConfig(config: RuntimeConfig, configPath = resolveConfigPath()): Promise<void> {
  await mkdir(dirname(configPath), { recursive: true, mode: 0o700 });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export function normalizeRuntimeCapabilities(capabilities: string[]): string[] {
  return [...new Set([...capabilities, ...defaultRuntimeCapabilities])].sort();
}

export function toRuntimeStatus(config: RuntimeConfig | null, configPath = resolveConfigPath()): RuntimeStatus {
  return {
    configured: config !== null,
    configPath,
    logPath: resolveLogPath(),
    pidPath: resolvePidPath(),
    apiUrl: config?.apiUrl,
    runtimeId: config?.runtimeId,
    workspaceId: config?.workspaceId,
    name: config?.name,
    capabilities: config?.capabilities,
    hasRuntimeToken: Boolean(config?.runtimeToken)
  };
}
