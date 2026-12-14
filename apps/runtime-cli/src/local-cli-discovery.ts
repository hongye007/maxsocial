import { execFileSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalCliProviderId } from '@maxsocial/shared';

export interface LocalCliDiscoveryResult {
  providerId: LocalCliProviderId;
  command: string;
  configured: boolean;
  binaryPath?: string;
  version?: string;
}

const localCliDefinitions: Array<{
  providerId: LocalCliProviderId;
  command: string;
  versionArgs: string[];
}> = [
  { providerId: 'codex_cli', command: 'codex', versionArgs: ['--version'] },
  { providerId: 'claude_cli', command: 'claude', versionArgs: ['--version'] },
  { providerId: 'opencode_cli', command: 'opencode', versionArgs: ['--version'] },
  { providerId: 'antigravity_cli', command: 'agy', versionArgs: ['--version'] }
];

const versionCache = new Map<string, { at: number; version?: string }>();
const versionCacheTtlMs = 30000;

export function discoverLocalCliProviders(env: NodeJS.ProcessEnv = process.env): LocalCliDiscoveryResult[] {
  const pathEnv = env.PATH;

  return localCliDefinitions.map((definition) => {
    const binaryPath = findCommand(definition.command, pathEnv)
      ?? (definition.providerId === 'antigravity_cli' && env.HOME ? findAntigravityInstall(env.HOME) : undefined);
    if (!binaryPath) {
      return {
        providerId: definition.providerId,
        command: definition.command,
        configured: false
      };
    }

    let cacheKey = binaryPath;
    try {
      cacheKey = `${binaryPath}:${statSync(binaryPath).mtimeMs}`;
    } catch { /* ignore */ }
    const cached = versionCache.get(cacheKey);
    const version = cached && Date.now() - cached.at < versionCacheTtlMs
      ? cached.version
      : readCommandVersion(binaryPath, definition.versionArgs, env);
    if (!cached || Date.now() - cached.at >= versionCacheTtlMs) {
      versionCache.set(cacheKey, { at: Date.now(), version });
    }
    return {
      providerId: definition.providerId,
      command: definition.command,
      configured: true,
      binaryPath,
      version
    };
  });
}

function findAntigravityInstall(homeDirectory: string) {
  const binaryPath = join(homeDirectory, '.gemini', 'bin', 'agy');
  try {
    accessSync(binaryPath, constants.X_OK);
    return statSync(binaryPath).isFile() ? binaryPath : undefined;
  } catch { return undefined; }
}

export function getDiscoveredLocalCliProvider(
  providerId: string,
  env: NodeJS.ProcessEnv = process.env
): LocalCliDiscoveryResult | null {
  return discoverLocalCliProviders(env).find((provider) => provider.providerId === providerId) ?? null;
}

export function findCommand(command: string, pathEnv?: string): string | undefined {
  if (!pathEnv) {
    return undefined;
  }

  try {
    const output = execFileSync('/bin/sh', ['-lc', `command -v ${shellQuote(command)}`], {
      encoding: 'utf8',
      env: { PATH: pathEnv ?? '' },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500
    }).trim();

    return output || undefined;
  } catch {
    return undefined;
  }
}

function readCommandVersion(binaryPath: string, versionArgs: string[], env: NodeJS.ProcessEnv): string | undefined {
  try {
    const output = execFileSync(binaryPath, versionArgs, {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 8000
    }).trim();

    return output.split('\n')[0]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
