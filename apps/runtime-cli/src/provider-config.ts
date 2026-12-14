import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isLocalCliProviderId, localCliProviderIds, type LocalCliProviderId } from '@maxsocial/shared';

import { resolveConfigPath } from './config.js';
import {
  getLocalProviderDefinition,
  listLocalProviderDefinitions,
  type LocalCredentialMode,
  type LocalProviderDefinition
} from './provider-registry.js';
import {
  discoverLocalCliProviders,
  getDiscoveredLocalCliProvider
} from './local-cli-discovery.js';

export interface LocalProviderConfigEntry {
  providerId: string;
  credentialMode: LocalCredentialMode;
  credentialEnv?: string;
  settings: Record<string, string>;
  updatedAt: string;
}

export interface LocalExecutorProfileEntry {
  id: string;
  displayName: string;
  providerId: LocalCliProviderId;
  protocolFamily: LocalCliProviderId;
  commandName: string;
  commandPath?: string;
  fixedArgs: string[];
  enabled: boolean;
  isDefault?: boolean;
  updatedAt: string;
}

export interface LocalProviderConfigFile {
  version: 1;
  providers: Record<string, LocalProviderConfigEntry>;
  executorProfiles: Record<string, LocalExecutorProfileEntry>;
}

export interface UpsertLocalProviderConfigInput {
  providerId: string;
  credentialMode: LocalCredentialMode;
  credentialEnv?: string;
  settings?: Record<string, string>;
}

export interface UpsertLocalExecutorProfileInput {
  id: string;
  displayName: string;
  providerId: LocalExecutorProfileEntry['providerId'];
  commandName: string;
  commandPath?: string;
  fixedArgs?: string[];
  enabled?: boolean;
  isDefault?: boolean;
}

export interface LocalProviderStatus {
  providerId: string;
  name: string;
  kind: LocalProviderDefinition['kind'];
  capabilities: string[];
  configured: boolean;
  credentialMode?: LocalCredentialMode;
  credentialEnv?: string;
  credentialAvailable?: boolean;
  settings: Record<string, string>;
  updatedAt?: string;
}

export interface RuntimeProviderManifestEntry {
  providerId: string;
  capabilities: string[];
  configured: boolean;
  credentialMode?: LocalCredentialMode;
  credentialEnv?: string;
  credentialAvailable?: boolean;
  settingKeys: string[];
  profiles?: Array<{
    id: string;
    displayName: string;
    commandName: string;
    fixedArgs: string[];
    enabled: boolean;
    isDefault: boolean;
  }>;
  updatedAt?: string;
}

export interface RuntimeProviderSummary {
  providerSummaryStatus: 'not_configured' | 'incomplete' | 'ready';
  providerCount: number;
  configuredProviderCount: number;
  configuredProviderIds: string[];
  missingCredentialCount: number;
  missingCredentialProviderIds: string[];
}

export interface LocalProviderCheck {
  id: string;
  ok: boolean;
  message: string;
}

export interface LocalProviderTestResult {
  providerId: string;
  name: string;
  ok: boolean;
  checks: LocalProviderCheck[];
}

const emptyLocalProviderConfig: LocalProviderConfigFile = {
  version: 1,
  providers: {},
  executorProfiles: {}
};

export function resolveProviderConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MAXSOCIAL_PROVIDER_CONFIG) {
    return resolve(env.MAXSOCIAL_PROVIDER_CONFIG);
  }

  return join(dirname(resolveConfigPath(env)), 'providers.json');
}

export async function loadLocalProviderConfig(
  configPath = resolveProviderConfigPath()
): Promise<LocalProviderConfigFile> {
  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalProviderConfigFile>;

    if (parsed.version !== 1 || !parsed.providers || typeof parsed.providers !== 'object') {
      throw new Error(`Invalid local provider config at ${configPath}.`);
    }

    const providers: Record<string, LocalProviderConfigEntry> = {};
    for (const [providerId, entry] of Object.entries(parsed.providers)) {
      if (!isLocalProviderConfigEntry(entry)) {
        throw new Error(`Invalid local provider config entry ${providerId} at ${configPath}.`);
      }
      providers[providerId] = entry;
    }

    const executorProfiles: Record<string, LocalExecutorProfileEntry> = {};
    for (const [profileId, entry] of Object.entries(parsed.executorProfiles ?? {})) {
      if (!isLocalExecutorProfileEntry(entry)) {
        throw new Error(`Invalid local executor profile ${profileId} at ${configPath}.`);
      }
      executorProfiles[profileId] = entry;
    }

    return { version: 1, providers, executorProfiles };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { ...emptyLocalProviderConfig };
    }
    throw error;
  }
}

async function saveLocalProviderConfig(
  config: LocalProviderConfigFile,
  configPath = resolveProviderConfigPath()
): Promise<void> {
  await mkdir(dirname(configPath), { recursive: true, mode: 0o700 });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export async function upsertLocalProviderConfig(
  input: UpsertLocalProviderConfigInput,
  configPath = resolveProviderConfigPath()
): Promise<LocalProviderConfigFile> {
  const definition = requireLocalProviderDefinition(input.providerId);
  validateCredentialMode(definition, input.credentialMode);
  const credentialEnv = normalizeCredentialEnv(input.credentialMode, input.credentialEnv);
  const settings = normalizeSettings(input.settings ?? {});
  const config = await loadLocalProviderConfig(configPath);

  config.providers[definition.id] = {
    providerId: definition.id,
    credentialMode: input.credentialMode,
    credentialEnv,
    settings,
    updatedAt: new Date().toISOString()
  };

  await saveLocalProviderConfig(config, configPath);
  return config;
}

export async function upsertLocalExecutorProfile(
  input: UpsertLocalExecutorProfileInput,
  configPath = resolveProviderConfigPath()
): Promise<LocalProviderConfigFile> {
  const providerDefinition = requireLocalProviderDefinition(input.providerId);
  if (providerDefinition.kind !== 'cli_agent') {
    throw new Error(`${input.providerId} is not a CLI executor provider.`);
  }

  const id = normalizeProfileId(input.id);
  const commandName = normalizeCommandName(input.commandName);
  const commandPath = normalizeCommandPath(input.commandPath);
  const fixedArgs = normalizeFixedArgs(input.fixedArgs ?? []);
  const config = await loadLocalProviderConfig(configPath);

  if (input.isDefault) {
    for (const profile of Object.values(config.executorProfiles)) {
      if (profile.providerId === input.providerId) {
        profile.isDefault = false;
      }
    }
  }

  config.executorProfiles[id] = {
    id,
    displayName: input.displayName.trim(),
    providerId: input.providerId,
    protocolFamily: input.providerId,
    commandName,
    ...(commandPath ? { commandPath } : {}),
    fixedArgs,
    enabled: input.enabled ?? true,
    isDefault: input.isDefault ?? false,
    updatedAt: new Date().toISOString()
  };

  await saveLocalProviderConfig(config, configPath);
  return config;
}

export function toLocalProviderStatus(
  providerId: string,
  config: LocalProviderConfigFile,
  env: NodeJS.ProcessEnv = process.env
): LocalProviderStatus {
  const definition = requireLocalProviderDefinition(providerId);
  const entry = config.providers[definition.id];
  const discoveredCli = definition.kind === 'cli_agent' ? getDiscoveredLocalCliProvider(definition.id, env) : null;
  const cliSettings =
    discoveredCli?.configured
      ? {
          command: discoveredCli.command,
          ...(discoveredCli.binaryPath ? { binaryPath: discoveredCli.binaryPath } : {}),
          ...(discoveredCli.version ? { version: discoveredCli.version } : {})
        }
      : {};

  return {
    providerId: definition.id,
    name: definition.name,
    kind: definition.kind,
    capabilities: [...definition.capabilities],
    configured: definition.kind === 'cli_agent' ? Boolean(discoveredCli?.configured) : Boolean(entry),
    credentialMode: definition.kind === 'cli_agent' ? 'none' : entry?.credentialMode,
    credentialEnv: entry?.credentialEnv,
    credentialAvailable: entry?.credentialEnv ? Boolean(env[entry.credentialEnv]) : undefined,
    settings: { ...(entry?.settings ?? {}), ...cliSettings },
    updatedAt: entry?.updatedAt
  };
}

export function createRuntimeProviderManifest(
  config: LocalProviderConfigFile,
  env: NodeJS.ProcessEnv = process.env
): RuntimeProviderManifestEntry[] {
  const availableProfiles = listAvailableExecutorProfiles(config, env);

  return listLocalProviderDefinitions().map((definition) => {
    const status = toLocalProviderStatus(definition.id, config, env);

    return {
      providerId: status.providerId,
      capabilities: [...status.capabilities, ...(status.providerId === 'hyperframes' && env.MAXSOCIAL_RECIPE_PROJECT_ROOT ? ['recipe_github_trending_v1', 'prepared_project_check'] : [])],
      configured: status.configured,
      credentialMode: status.credentialMode,
      credentialEnv: status.credentialEnv,
      credentialAvailable: status.credentialAvailable,
      settingKeys: Object.keys(status.settings).sort(),
      profiles: listManifestProfilesForProvider(availableProfiles, status.providerId),
      updatedAt: status.updatedAt
    };
  });
}

function listEnabledExecutorProfiles(
  config: LocalProviderConfigFile,
  providerId?: LocalExecutorProfileEntry['providerId']
): LocalExecutorProfileEntry[] {
  return Object.values(config.executorProfiles)
    .filter((profile) => profile.enabled)
    .filter((profile) => !providerId || profile.providerId === providerId)
    .sort((left, right) => {
      if (left.isDefault !== right.isDefault) {
        return left.isDefault ? -1 : 1;
      }
      return left.displayName.localeCompare(right.displayName);
    });
}

export function listAvailableExecutorProfiles(
  config: LocalProviderConfigFile,
  env: NodeJS.ProcessEnv = process.env
): LocalExecutorProfileEntry[] {
  const configuredProfiles = listEnabledExecutorProfiles(config);
  const hasConfiguredDefault = configuredProfiles.some((profile) => profile.isDefault);
  const configuredProfileProviders = new Set(configuredProfiles.map((profile) => profile.providerId));
  const discoveredProfiles = discoverLocalCliProviders(env)
    .filter((provider) => provider.configured)
    .filter((provider) => !configuredProfileProviders.has(provider.providerId))
    .map((provider) => createDiscoveredExecutorProfile(provider.providerId, provider.command, provider.binaryPath));

  const sortedProfiles = [...configuredProfiles, ...discoveredProfiles].sort((left, right) => {
    if (left.isDefault !== right.isDefault) {
      return left.isDefault ? -1 : 1;
    }

    const leftPriority = cliProviderPriority(left.providerId);
    const rightPriority = cliProviderPriority(right.providerId);
    if (leftPriority !== rightPriority) {
      return leftPriority - rightPriority;
    }

    return left.displayName.localeCompare(right.displayName);
  });

  if (!hasConfiguredDefault && sortedProfiles[0]) {
    return sortedProfiles.map((profile, index) => ({ ...profile, isDefault: index === 0 }));
  }

  return sortedProfiles;
}

export function summarizeRuntimeProviderManifest(
  manifest: RuntimeProviderManifestEntry[],
  providerConfigExists: boolean
): RuntimeProviderSummary {
  const configuredProviderIds = manifest
    .filter((provider) => provider.configured)
    .map((provider) => provider.providerId)
    .sort();
  const missingCredentialProviderIds = manifest
    .filter((provider) => provider.credentialMode === 'local_env' && provider.credentialAvailable === false)
    .map((provider) => provider.providerId)
    .sort();
  const providerSummaryStatus =
    !providerConfigExists || configuredProviderIds.length === 0
      ? 'not_configured'
      : missingCredentialProviderIds.length > 0
        ? 'incomplete'
        : 'ready';

  return {
    providerSummaryStatus,
    providerCount: manifest.length,
    configuredProviderCount: configuredProviderIds.length,
    configuredProviderIds,
    missingCredentialCount: missingCredentialProviderIds.length,
    missingCredentialProviderIds
  };
}

export function testLocalProviderConfig(
  providerId: string,
  config: LocalProviderConfigFile,
  env: NodeJS.ProcessEnv = process.env
): LocalProviderTestResult {
  const definition = requireLocalProviderDefinition(providerId);
  const entry = config.providers[definition.id];
  const checks: LocalProviderCheck[] = [];

  checks.push({
    id: 'provider_configured',
    ok: Boolean(entry),
    message: entry ? 'Provider has a local config entry.' : 'Provider is not configured locally.'
  });

  if (definition.kind === 'cli_agent') {
    const discoveredCli = getDiscoveredLocalCliProvider(definition.id, env);
    checks[0] = {
      id: 'cli_discovered',
      ok: Boolean(discoveredCli?.configured),
      message: discoveredCli?.configured
        ? `CLI executable ${discoveredCli.command} is available.`
        : `CLI executable for ${definition.name} was not found on PATH.`
    };
  }

  if (entry?.credentialMode === 'local_env') {
    const ok = Boolean(entry.credentialEnv && env[entry.credentialEnv]);
    checks.push({
      id: 'credential_env_present',
      ok,
      message: ok
        ? `Credential environment reference ${entry.credentialEnv} is present.`
        : `Credential environment reference ${entry.credentialEnv ?? '(missing)'} is not present.`
    });
  }

  if (entry?.credentialMode === 'none') {
    checks.push({
      id: 'credential_not_required',
      ok: true,
      message: 'Provider does not require a credential reference in this local config.'
    });
  }

  return {
    providerId: definition.id,
    name: definition.name,
    ok: checks.every((check) => check.ok),
    checks
  };
}

export async function localProviderConfigExists(configPath = resolveProviderConfigPath()): Promise<boolean> {
  try {
    await access(configPath);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

function requireLocalProviderDefinition(providerId: string): LocalProviderDefinition {
  const definition = getLocalProviderDefinition(providerId);
  if (!definition) {
    throw new Error(`Unknown local provider: ${providerId}`);
  }
  return definition;
}

function validateCredentialMode(definition: LocalProviderDefinition, credentialMode: LocalCredentialMode): void {
  if (!definition.credentialModes.includes(credentialMode)) {
    throw new Error(`${definition.id} does not support credential mode ${credentialMode}.`);
  }
}

function normalizeCredentialEnv(
  credentialMode: LocalCredentialMode,
  credentialEnv: string | undefined
): string | undefined {
  if (credentialMode === 'none') {
    return undefined;
  }

  if (!credentialEnv) {
    throw new Error('--credential-env is required when --credential-mode local_env is used.');
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(credentialEnv)) {
    throw new Error('--credential-env must be an environment variable name.');
  }

  return credentialEnv;
}

function normalizeSettings(settings: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(settings)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => {
        validateSettingKey(key);
        return [key, value];
      })
  );
}

function normalizeProfileId(value: string): string {
  const trimmed = value.trim();
  if (!/^[a-z][a-z0-9_]{1,79}$/.test(trimmed)) {
    throw new Error('Executor profile id must use lowercase letters, numbers, and underscores.');
  }
  return trimmed;
}

function normalizeCommandName(value: string): string {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(trimmed)) {
    throw new Error('Executor profile commandName must be a single executable token.');
  }
  return trimmed;
}

function normalizeCommandPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!trimmed.startsWith('/')) {
    throw new Error('Executor profile commandPath must be an absolute local path.');
  }
  if (/(secret|token|password|credential|api.?key)/i.test(trimmed)) {
    throw new Error('Executor profile commandPath must not contain credential-like values.');
  }
  return trimmed;
}

function normalizeFixedArgs(args: string[]): string[] {
  if (args.length > 40) {
    throw new Error('Executor profile fixedArgs can contain at most 40 entries.');
  }

  return args.map((arg) => {
    const trimmed = arg.trim();
    if (!trimmed) {
      throw new Error('Executor profile fixedArgs cannot contain empty values.');
    }
    if (trimmed.length > 300) {
      throw new Error('Executor profile fixedArgs entries must be 300 characters or less.');
    }
    if (/(secret|token|password|credential|api.?key)/i.test(trimmed)) {
      throw new Error('Executor profile fixedArgs must not contain credential-like values.');
    }
    return trimmed;
  });
}

function listManifestProfilesForProvider(profiles: LocalExecutorProfileEntry[], providerId: string) {
  return profiles
    .filter((profile) => profile.providerId === providerId)
    .map((profile) => ({
      id: profile.id,
      displayName: profile.displayName,
      commandName: profile.commandName,
      fixedArgs: profile.fixedArgs,
      enabled: profile.enabled,
      isDefault: Boolean(profile.isDefault)
    }));
}

function createDiscoveredExecutorProfile(
  providerId: LocalExecutorProfileEntry['providerId'],
  commandName: string,
  commandPath?: string
): LocalExecutorProfileEntry {
  const now = new Date(0).toISOString();
  return {
    id: `auto_${providerId}`,
    displayName: `${getLocalProviderDefinition(providerId)?.name ?? providerId} Auto`,
    providerId,
    protocolFamily: providerId,
    commandName,
    ...(commandPath ? { commandPath } : {}),
    fixedArgs: [],
    enabled: true,
    isDefault: false,
    updatedAt: now
  };
}

function cliProviderPriority(providerId: LocalExecutorProfileEntry['providerId']) {
  return localCliProviderIds.indexOf(providerId);
}

function validateSettingKey(key: string): void {
  if (!/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(key)) {
    throw new Error(`Invalid provider setting key: ${key}`);
  }

  if (/(secret|token|password|credential|api.?key)/i.test(key)) {
    throw new Error(`Provider setting ${key} looks sensitive. Store a local env reference instead.`);
  }
}

function isLocalExecutorProfileEntry(value: unknown): value is LocalExecutorProfileEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const entry = value as Partial<LocalExecutorProfileEntry>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.displayName === 'string' &&
    isCliProviderId(entry.providerId) &&
    isCliProviderId(entry.protocolFamily) &&
    typeof entry.commandName === 'string' &&
    (typeof entry.commandPath === 'undefined' || typeof entry.commandPath === 'string') &&
    Array.isArray(entry.fixedArgs) &&
    entry.fixedArgs.every((arg) => typeof arg === 'string') &&
    typeof entry.enabled === 'boolean' &&
    (typeof entry.isDefault === 'undefined' || typeof entry.isDefault === 'boolean') &&
    typeof entry.updatedAt === 'string'
  );
}

function isCliProviderId(value: unknown): value is LocalExecutorProfileEntry['providerId'] {
  return isLocalCliProviderId(value);
}

function isLocalProviderConfigEntry(value: unknown): value is LocalProviderConfigEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const entry = value as Partial<LocalProviderConfigEntry>;
  return (
    typeof entry.providerId === 'string' &&
    (entry.credentialMode === 'none' || entry.credentialMode === 'local_env') &&
    (typeof entry.credentialEnv === 'undefined' || typeof entry.credentialEnv === 'string') &&
    Boolean(entry.settings) &&
    typeof entry.settings === 'object' &&
    Object.values(entry.settings).every((setting) => typeof setting === 'string') &&
    typeof entry.updatedAt === 'string'
  );
}
