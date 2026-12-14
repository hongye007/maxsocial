import { readFile } from 'node:fs/promises';
import { validateLocalProfile } from './local-services';
import { spawn } from 'node:child_process';
import { app } from 'electron';
import { dirname, resolve, join } from 'node:path';

import type {
  DesktopRuntimeResult,
  DesktopRuntimeSetupInput,
  DesktopRuntimeStatus
} from '../shared/desktop-api';
import { ensureUnifiedRuntimeHome, resolveDesktopRuntimeHome } from './runtime-home';
import { redactSensitiveText, validateSetupInput } from './runtime-validation';

type CommandResult = { stdout: string; stderr: string };

const defaultCommandTimeoutMs = 15_000;
const maxOutputBytes = 1024 * 1024;

export class RuntimeManager {
  private pathPromise: Promise<string> | null = null;
  private unifiedHomePromise: Promise<string> | null = null;

  async setup(input: DesktopRuntimeSetupInput): Promise<DesktopRuntimeResult> {
    try {
      validateSetupInput(input);
      const current = await this.status().catch(() => null);
      if (current?.running) {
        // Registration rotates the Runtime token. Stop the daemon first so it
        // cannot keep heartbeating with the now-invalid previous token.
        await this.run(['runtime', 'stop']);
      }
      await this.run([
        'runtime',
        'register',
        '--workspace-id',
        input.workspaceId,
        '--api-url',
        input.apiUrl,
        '--name',
        input.name?.trim() || 'MaxSocial Desktop Runtime'
      ], defaultCommandTimeoutMs, { MAXSOCIAL_REGISTER_USER_TOKEN: input.sessionToken });

      const started = await this.start();
      return started.ok
        ? { ...started, message: '本机 Runtime 已连接并启动。' }
        : started;
    } catch (error) {
      return failureResult(error);
    }
  }

  async start(): Promise<DesktopRuntimeResult> {
    try {
      const current = await this.status();
      if (current.running) {
        return { ok: true, message: '本机 Runtime 已在运行。', status: current };
      }

      await this.run(['runtime', 'start', '--background', '--interval-ms', '2000', '--idle-interval-ms', '8000'], 20_000);
      return { ok: true, message: '本机 Runtime 已启动。', status: await this.status() };
    } catch (error) {
      return failureResult(error);
    }
  }

  async stop(): Promise<DesktopRuntimeResult> {
    try {
      await this.run(['runtime', 'stop']);
      return { ok: true, message: '本机 Runtime 已停止。', status: await this.status() };
    } catch (error) {
      return failureResult(error);
    }
  }

  async restart(): Promise<DesktopRuntimeResult> {
    try {
      const current = await this.status();
      if (current.running) {
        await this.run(['runtime', 'stop']);
      }
      await this.run(['runtime', 'start', '--background', '--interval-ms', '2000', '--idle-interval-ms', '8000'], 20_000);
      return { ok: true, message: '本机 Runtime 已重启。', status: await this.status() };
    } catch (error) {
      return failureResult(error);
    }
  }

  async status(): Promise<DesktopRuntimeStatus> {
    const [runtimeResult, daemonResult, providerResult] = await Promise.all([
      this.run(['runtime', 'status']),
      this.run(['runtime', 'daemon-status']),
      this.run(['provider', 'status'])
    ]);
    const runtime = parseJsonObject(runtimeResult.stdout, 'runtime status');
    const daemon = parseJsonObject(daemonResult.stdout, 'daemon status');
    const providers = parseJsonArray(providerResult.stdout, 'provider status');

    return {
      configured: runtime.configured === true,
      running: daemon.running === true,
      pid: typeof daemon.pid === 'number' ? daemon.pid : null,
      runtimeId: readOptionalString(runtime.runtimeId),
      workspaceId: readOptionalString(runtime.workspaceId),
      name: readOptionalString(runtime.name),
      apiUrl: readOptionalString(runtime.apiUrl),
      startedAt: readOptionalString(daemon.startedAt),
      providers: providers.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.providerId !== 'string') {
          return [];
        }
        return [{
          providerId: entry.providerId,
          configured: entry.configured === true,
          binaryPath: readOptionalString(entry.binaryPath),
          version: readOptionalString(entry.version)
        }];
      })
    };
  }

  async logs(lines = 100): Promise<string> {
    const safeLines = Math.min(500, Math.max(1, Math.floor(lines)));
    return (await this.run(['runtime', 'logs', '--lines', String(safeLines)])).stdout.trim();
  }

  private async run(args: string[], timeoutMs = defaultCommandTimeoutMs, extraEnv: NodeJS.ProcessEnv = {}): Promise<CommandResult> {
    const entrypoint = resolveRuntimeEntrypoint();
    const [path, runtimeHome] = await Promise.all([this.resolvePath(), this.resolveRuntimeHome()]);
    const profile = await readFile(join(app.getPath('userData'), 'local-services.json'), 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error; });
    const localEnvironment = profile ? validateLocalProfile(JSON.parse(profile)).runtimeEnvironment ?? {} : {};

    return new Promise((resolveCommand, reject) => {
      const child = spawn(process.execPath, [entrypoint, ...args], {
        cwd: dirname(entrypoint),
        env: {
          ...process.env,
          ...localEnvironment,
          ...extraEnv,
          ELECTRON_RUN_AS_NODE: '1',
          MAXSOCIAL_HOME: runtimeHome,
          PATH: path
        },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let stdout = '';
      let stderr = '';
      let outputBytes = 0;
      const timeout = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error('Runtime command timed out.'));
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes <= maxOutputBytes) stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes <= maxOutputBytes) stderr += chunk.toString();
      });
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once('close', (code) => {
        clearTimeout(timeout);
        if (outputBytes > maxOutputBytes) {
          reject(new Error('Runtime command produced too much output.'));
          return;
        }
        if (code !== 0) {
          reject(new Error(redactSensitiveText(stderr.trim() || stdout.trim() || `Runtime command failed (${code}).`)));
          return;
        }
        resolveCommand({ stdout, stderr });
      });
    });
  }

  private resolvePath(): Promise<string> {
    this.pathPromise ??= readInteractiveShellPath();
    return this.pathPromise;
  }

  private resolveRuntimeHome(): Promise<string> {
    this.unifiedHomePromise ??= (async () => {
      const userDataPath = app.getPath('userData');
      const unifiedHome = resolveDesktopRuntimeHome(userDataPath);
      await ensureUnifiedRuntimeHome({
        unifiedHome,
        legacyHome: join(userDataPath, 'runtime')
      });
      return unifiedHome;
    })();
    return this.unifiedHomePromise;
  }
}

function resolveRuntimeEntrypoint() {
  return app.isPackaged
    ? resolve(process.resourcesPath, 'runtime/index.mjs')
    : resolve(app.getAppPath(), 'resources/runtime/index.mjs');
}

async function readInteractiveShellPath(): Promise<string> {
  const fallback = process.env.PATH ?? '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
  if (process.platform !== 'darwin') return fallback;

  return new Promise((resolvePath) => {
    const shell = process.env.SHELL || '/bin/zsh';
    const child = spawn(shell, ['-ilc', 'printf %s "$PATH"'], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    let output = '';
    const timeout = setTimeout(() => child.kill('SIGTERM'), 3000);
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    child.once('close', () => {
      clearTimeout(timeout);
      resolvePath(output.trim() || fallback);
    });
    child.once('error', () => {
      clearTimeout(timeout);
      resolvePath(fallback);
    });
  });
}

function parseJsonObject(value: string, label: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed)) throw new Error(`Invalid ${label} response.`);
  return parsed;
}

function parseJsonArray(value: string, label: string): unknown[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error(`Invalid ${label} response.`);
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readOptionalString(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function failureResult(error: unknown): DesktopRuntimeResult {
  return {
    ok: false,
    message: redactSensitiveText(error instanceof Error ? error.message : 'Runtime 操作失败。')
  };
}
