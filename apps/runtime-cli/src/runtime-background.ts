import { spawn } from 'node:child_process';

import {
  isProcessRunning,
  readRuntimePidFile,
  removeRuntimePidFile,
  type RuntimePidFile
} from './runtime-process.js';

export interface RuntimeBackgroundOptions {
  pidPath: string;
  waitMs: number;
  argv: string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export function removeBackgroundFlag(argv: string[]): string[] {
  return argv.filter((arg) => arg !== '--background' && arg !== '--background=true');
}

export async function startRuntimeInBackground(options: RuntimeBackgroundOptions): Promise<RuntimePidFile> {
  const existing = await readRuntimePidFile(options.pidPath);

  if (existing && isProcessRunning(existing.pid)) {
    throw new Error(`Runtime daemon is already running with pid ${existing.pid}.`);
  }

  if (existing) {
    await removeRuntimePidFile(options.pidPath);
  }

  const entrypoint = process.argv[1];
  if (!entrypoint) {
    throw new Error('Cannot determine runtime CLI entrypoint.');
  }

  const child = spawn(
    process.execPath,
    [...process.execArgv, entrypoint, ...removeBackgroundFlag(options.argv)],
    {
      cwd: options.cwd ?? process.cwd(),
      detached: true,
      env: options.env ?? process.env,
      stdio: 'ignore'
    }
  );

  child.unref();
  return waitForRuntimePid(options.pidPath, options.waitMs);
}

export async function waitForRuntimePid(pidPath: string, waitMs: number): Promise<RuntimePidFile> {
  const deadline = Date.now() + waitMs;

  while (Date.now() <= deadline) {
    const pidFile = await readRuntimePidFile(pidPath);
    if (pidFile && isProcessRunning(pidFile.pid)) {
      return pidFile;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Runtime daemon did not start within ${waitMs}ms.`);
}
