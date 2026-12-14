import { access, copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface UnifiedRuntimeHomeOptions {
  unifiedHome: string;
  legacyHome: string;
}

export interface UnifiedRuntimeHomeResult {
  migratedFiles: string[];
  stoppedLegacyPid: number | null;
}

export function resolveDesktopRuntimeHome(
  userDataPath: string,
  env: NodeJS.ProcessEnv = process.env,
  userHome: string = homedir()
): string {
  if (env.MAXSOCIAL_HOME?.trim()) {
    return resolve(env.MAXSOCIAL_HOME.trim());
  }
  if (env.MAXSOCIAL_DESKTOP_USER_DATA?.trim()) {
    return join(userDataPath, 'runtime');
  }
  return join(userHome, '.maxsocial');
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function stopLegacyDaemonIfRunning(legacyPidPath: string): Promise<number | null> {
  let raw: string;
  try {
    raw = await readFile(legacyPidPath, 'utf8');
  } catch {
    return null;
  }

  let pid: number | null = null;
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown };
    if (typeof parsed.pid === 'number' && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      pid = parsed.pid;
    }
  } catch {
    pid = null;
  }

  let stoppedPid: number | null = null;
  if (pid && pid !== process.pid && isPidAlive(pid)) {
    try {
      process.kill(pid, 'SIGTERM');
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline && isPidAlive(pid)) {
        await new Promise((r) => setTimeout(r, 100));
      }
      stoppedPid = pid;
    } catch {
      // Ignore permission or already-exited errors.
    }
  }

  await rm(legacyPidPath, { force: true }).catch(() => undefined);
  return stoppedPid;
}

/**
 * Unifies Desktop and CLI runtime state under ~/.maxsocial so a single machine
 * never registers duplicate runtime nodes or runs two competing daemons.
 */
export async function ensureUnifiedRuntimeHome(
  options: UnifiedRuntimeHomeOptions
): Promise<UnifiedRuntimeHomeResult> {
  const unifiedHome = resolve(options.unifiedHome);
  const legacyHome = resolve(options.legacyHome);

  if (unifiedHome === legacyHome) {
    return { migratedFiles: [], stoppedLegacyPid: null };
  }

  const stoppedLegacyPid = await stopLegacyDaemonIfRunning(join(legacyHome, 'runtime.pid'));
  const legacyConfigPath = join(legacyHome, 'runtime.json');
  const unifiedConfigPath = join(unifiedHome, 'runtime.json');

  if (!(await fileExists(legacyConfigPath)) || (await fileExists(unifiedConfigPath))) {
    return { migratedFiles: [], stoppedLegacyPid };
  }

  await mkdir(unifiedHome, { recursive: true, mode: 0o700 });
  const migratedFiles: string[] = [];

  for (const filename of ['runtime.json', 'providers.json']) {
    const source = join(legacyHome, filename);
    const target = join(unifiedHome, filename);
    if ((await fileExists(source)) && !(await fileExists(target))) {
      await copyFile(source, target);
      migratedFiles.push(filename);
    }
  }

  return { migratedFiles, stoppedLegacyPid };
}
