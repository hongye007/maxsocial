import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface RuntimePidFile {
  pid: number;
  startedAt: string;
  runtimeId: string;
  configPath: string;
  logPath: string;
}

export async function writeRuntimePidFile(pidPath: string, data: RuntimePidFile): Promise<void> {
  await mkdir(dirname(pidPath), { recursive: true, mode: 0o700 });
  await writeFile(pidPath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

export async function readRuntimePidFile(pidPath: string): Promise<RuntimePidFile | null> {
  try {
    const raw = await readFile(pidPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RuntimePidFile>;

    if (
      typeof parsed.pid !== 'number' ||
      typeof parsed.startedAt !== 'string' ||
      typeof parsed.runtimeId !== 'string' ||
      typeof parsed.configPath !== 'string' ||
      typeof parsed.logPath !== 'string'
    ) {
      throw new Error(`Invalid runtime pid file at ${pidPath}.`);
    }

    return {
      pid: parsed.pid,
      startedAt: parsed.startedAt,
      runtimeId: parsed.runtimeId,
      configPath: parsed.configPath,
      logPath: parsed.logPath
    };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function removeRuntimePidFile(pidPath: string): Promise<void> {
  await rm(pidPath, { force: true });
}

export function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'ESRCH' || error.code === 'EINVAL')
    ) {
      return false;
    }
    throw error;
  }
}

export async function stopRuntimeProcess(pid: number, timeoutMs: number): Promise<boolean> {
  if (!isProcessRunning(pid)) {
    return true;
  }

  process.kill(pid, 'SIGTERM');
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (!isProcessRunning(pid)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return !isProcessRunning(pid);
}
