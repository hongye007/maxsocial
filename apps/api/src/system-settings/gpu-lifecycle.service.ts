import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { PrismaService } from '../prisma.service.js';
import { readWorkspaceGpuSettingsState, type ColabGpuType } from './gpu-settings.js';

const execFileAsync = promisify(execFile);

export type ColabOperationPhase =
  | 'idle'
  | 'sniping'
  | 'provisioning'
  | 'authorizing_drive'
  | 'bootstrapping'
  | 'running'
  | 'failed'
  | 'cancelled';

interface ActiveColabOperation {
  phase: ColabOperationPhase;
  gpu: ColabGpuType;
  sessionName: string;
  snipeMode: boolean;
  attempt: number;
  maxAttempts: number;
  driveAuthUrl: string | null;
  startedAt: string;
  updatedAt: string;
  error: string | null;
  logs: string[];
  proc: ChildProcess | null;
}

const MAX_LOG_LINES = 80;

@Injectable()
export class GpuLifecycleService {
  private readonly colabOps = new Map<string, ActiveColabOperation>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private colabBinary(): string {
    return process.env.MAXSOCIAL_COLAB_BIN?.trim() || 'colab';
  }

  private compshareBinary(): string {
    return process.env.MAXSOCIAL_COMPSHARE_BIN?.trim() || 'compshare';
  }

  private colabDeployScript(): string {
    return process.env.MAXSOCIAL_COLAB_DEPLOY_SCRIPT?.trim() || '/opt/common-workflow/colab/deploy_colab.sh';
  }

  private colabEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
    return {
      ...process.env,
      PYTHON_KEYRING_BACKEND: process.env.PYTHON_KEYRING_BACKEND || 'keyrings.alt.file.PlaintextKeyring',
      PATH: `/root/.local/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`,
      ...(extra ?? {})
    };
  }

  private appendLog(op: ActiveColabOperation, chunk: string) {
    const lines = chunk.replace(/\r/g, '\n').split('\n');
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line) continue;

      // Filter noisy Python Rich traceback box-drawing frames while keeping error summaries
      const trimmed = line.trim();
      const isRichTraceNoise =
        /^[╭╰│]/.test(trimmed) ||
        /^\/root\/\.local\/share\/uv\/tools\//.test(trimmed) ||
        /^(in _issue_request|in assign|in new|Traceback \(most recent call last\))/i.test(trimmed);

      if (/Service Unavailable/i.test(line)) {
        op.error = `Google Colab 503 Service Unavailable（${op.gpu} 当前暂无可用余量）`;
      } else if (/ColabRequestError:/i.test(line)) {
        op.error = trimmed.replace(/^ColabRequestError:\s*/i, '').slice(0, 200);
      }

      if (!isRichTraceNoise) {
        op.logs.push(line);
        if (op.logs.length > MAX_LOG_LINES) op.logs.shift();
      }
      op.updatedAt = new Date().toISOString();

      const attemptMatch = line.match(/Attempt\s+(\d+)\/(\d+)/i);
      if (attemptMatch) {
        op.phase = 'sniping';
        op.attempt = Number(attemptMatch[1]);
        op.maxAttempts = Number(attemptMatch[2]);
        op.error = null;
      }
      if (line.includes('SUCCESS! Provisioned') || line.includes('[2/5] Mounting Google Drive')) {
        op.phase = 'provisioning';
        op.error = null;
      }
      if (line.includes('https://accounts.google.com/o/oauth2/v2/auth')) {
        const urlMatch = line.match(/https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\S+/);
        if (urlMatch) {
          op.driveAuthUrl = urlMatch[0];
          op.phase = 'authorizing_drive';
        }
      }
      if (line.includes('Mounted at /content/drive') || line.includes('Continuing without Google Drive')) {
        op.driveAuthUrl = null;
        op.phase = 'bootstrapping';
      }
      if (line.includes('[5/5] Running remote bootstrap') || line.includes('[colab-bootstrap]')) {
        op.driveAuthUrl = null;
        op.phase = 'bootstrapping';
      }
      if (line.includes('=== ALL SERVICES READY ===') || line.includes('Deployment Complete!')) {
        op.driveAuthUrl = null;
        op.phase = 'running';
        op.error = null;
      }
    }
  }

  private serializeOp(op?: ActiveColabOperation) {
    if (!op) {
      return {
        phase: 'idle' as ColabOperationPhase,
        active: false,
        gpu: null,
        sessionName: null,
        snipeMode: false,
        attempt: 0,
        maxAttempts: 0,
        driveAuthUrl: null,
        startedAt: null,
        updatedAt: null,
        error: null,
        logs: [] as string[]
      };
    }
    return {
      phase: op.phase,
      active: Boolean(op.proc && op.proc.exitCode === null),
      gpu: op.gpu,
      sessionName: op.sessionName,
      snipeMode: op.snipeMode,
      attempt: op.attempt,
      maxAttempts: op.maxAttempts,
      driveAuthUrl: op.driveAuthUrl,
      startedAt: op.startedAt,
      updatedAt: op.updatedAt,
      error: op.error,
      logs: op.logs
    };
  }

  async getColabStatus(workspaceId: string) {
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const colabCfg = state.providers.colab;
    const env = this.colabEnv();

    let cliAvailable = true;
    let balance: string | null = null;
    let usageRate: string | null = null;
    let activeAssignments: number | null = null;
    let sessions: string[] = [];
    let sessionOnline = false;
    let statusError: string | null = null;

    try {
      const [{ stdout: usageOut }, { stdout: sessOut }] = await Promise.all([
        execFileAsync(this.colabBinary(), ['usage'], { env, timeout: 15_000 }),
        execFileAsync(this.colabBinary(), ['sessions'], { env, timeout: 15_000 })
      ]);
      const balMatch = usageOut.match(/Current balance:\s*(.+)/i);
      const rateMatch = usageOut.match(/Usage rate:\s*(.+)/i);
      const assignMatch = usageOut.match(/Active assignments:\s*(\d+)/i);
      if (balMatch) balance = balMatch[1].trim();
      if (rateMatch) usageRate = rateMatch[1].trim();
      if (assignMatch) activeAssignments = Number(assignMatch[1]);

      sessions = sessOut
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('[colab]'));
      sessionOnline = sessions.some((line) => line.includes(colabCfg.colabSessionName));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('ENOENT')) {
        cliAvailable = false;
        statusError = 'colab_cli_not_installed';
      } else {
        statusError = msg.slice(0, 240);
      }
    }

    const op = this.colabOps.get(workspaceId);
    return {
      cliAvailable,
      deployScriptReady: existsSync(this.colabDeployScript()),
      sessionName: colabCfg.colabSessionName,
      gpu: colabCfg.colabGpu,
      sessionOnline,
      balance,
      usageRate,
      activeAssignments,
      sessions,
      statusError,
      operation: this.serializeOp(op)
    };
  }

  async startColab(
    workspaceId: string,
    opts: { gpu?: ColabGpuType; snipe?: boolean; sessionName?: string }
  ) {
    const existing = this.colabOps.get(workspaceId);
    if (existing?.proc && existing.proc.exitCode === null) {
      throw new BadRequestException('A Colab start or snipe operation is already running.');
    }

    const scriptPath = this.colabDeployScript();
    if (!existsSync(scriptPath)) {
      throw new BadRequestException(`Colab deploy script not found at ${scriptPath}.`);
    }

    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const colabCfg = state.providers.colab;
    const gpu: ColabGpuType = opts.gpu ?? colabCfg.colabGpu ?? 'G4';
    const sessionName = (opts.sessionName ?? colabCfg.colabSessionName ?? 'maxsocial-g4').trim() || 'maxsocial-g4';
    const snipe = Boolean(opts.snipe);

    const now = new Date().toISOString();
    const op: ActiveColabOperation = {
      phase: snipe ? 'sniping' : 'provisioning',
      gpu,
      sessionName,
      snipeMode: snipe,
      attempt: 0,
      maxAttempts: snipe ? 90 : 1,
      driveAuthUrl: null,
      startedAt: now,
      updatedAt: now,
      error: null,
      logs: [`[maxsocial] Starting Colab ${snipe ? 'snipe' : 'provision'} for ${gpu} (session: ${sessionName})...`],
      proc: null
    };
    this.colabOps.set(workspaceId, op);

    const fallbackTunnelToken = readDotEnvValue(join(dirname(scriptPath), '.env.colab'), 'CF_TUNNEL_TOKEN');
    const resolvedTunnelToken = colabCfg.tunnelToken?.trim() || process.env.CF_TUNNEL_TOKEN?.trim() || fallbackTunnelToken || '';
    const fallbackWorkerKey = readDotEnvValue(join(dirname(scriptPath), '.env.colab'), 'WORKER_API_KEY');
    const resolvedWorkerKey = colabCfg.apiKey?.trim() || process.env.MAXSOCIAL_GPU_WORKER_KEY?.trim() || fallbackWorkerKey || '';

    const env = this.colabEnv({
      COLAB_SESSION: sessionName,
      COLAB_GPU: gpu,
      SNIPE_MODE: snipe ? '1' : '0',
      SNIPE_INTERVAL: '20',
      SNIPE_MAX_ATTEMPTS: '90',
      DRIVE_AUTH_TIMEOUT: String(colabCfg.driveAuthTimeoutSec || 180),
      CF_TUNNEL_TOKEN: resolvedTunnelToken,
      WORKER_API_KEY: resolvedWorkerKey
    });

    const child = spawn('bash', [scriptPath], { env, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    op.proc = child;

    child.stdout?.on('data', (buf: Buffer) => this.appendLog(op, buf.toString('utf8')));
    child.stderr?.on('data', (buf: Buffer) => this.appendLog(op, buf.toString('utf8')));
    child.on('error', (err) => {
      op.phase = 'failed';
      op.error = err.message;
      op.proc = null;
      op.updatedAt = new Date().toISOString();
    });
    child.on('close', (code, signal) => {
      op.proc = null;
      op.updatedAt = new Date().toISOString();
      if (op.phase === 'cancelled') return;
      if (code === 0) {
        op.phase = 'running';
        op.driveAuthUrl = null;
        op.error = null;
      } else {
        op.phase = 'failed';
        if (!op.error) {
          op.error = signal ? `Terminated by ${signal}` : `Exited with code ${code}`;
        }
      }
    });

    return { ok: true, operation: this.serializeOp(op) };
  }

  confirmColabDriveAuth(workspaceId: string) {
    const op = this.colabOps.get(workspaceId);
    if (!op?.proc || op.proc.exitCode !== null) {
      throw new BadRequestException('No active Colab Drive authorization is waiting.');
    }
    op.proc.stdin?.write('\n');
    op.logs.push('[maxsocial] Sent Enter to resume Google Drive mount...');
    op.driveAuthUrl = null;
    op.phase = 'bootstrapping';
    op.updatedAt = new Date().toISOString();
    return { ok: true, operation: this.serializeOp(op) };
  }

  cancelColab(workspaceId: string) {
    const op = this.colabOps.get(workspaceId);
    if (op?.proc && op.proc.exitCode === null) {
      op.phase = 'cancelled';
      op.driveAuthUrl = null;
      op.logs.push('[maxsocial] Operation cancelled by user.');
      const pid = op.proc.pid;
      if (pid) {
        try {
          process.kill(-pid, 'SIGTERM');
        } catch {
          op.proc.kill('SIGTERM');
        }
      } else {
        op.proc.kill('SIGTERM');
      }
      op.proc = null;
      op.updatedAt = new Date().toISOString();
    }
    return { ok: true, operation: this.serializeOp(op) };
  }

  async stopColab(workspaceId: string, sessionName?: string) {
    this.cancelColab(workspaceId);
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const targetSession = (sessionName ?? state.providers.colab.colabSessionName ?? 'maxsocial-g4').trim() || 'maxsocial-g4';
    const env = this.colabEnv();

    try {
      const { stdout, stderr } = await execFileAsync(this.colabBinary(), ['stop', '-s', targetSession], {
        env,
        timeout: 30_000
      });
      const op = this.colabOps.get(workspaceId);
      if (op) {
        op.phase = 'idle';
        op.logs.push(`[maxsocial] Stopped Colab session '${targetSession}'.`);
        op.updatedAt = new Date().toISOString();
      }
      return {
        ok: true,
        sessionName: targetSession,
        output: (stdout || stderr || '').trim()
      };
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Failed to stop Colab session.');
    }
  }

  // -------------------- CompShare Lifecycle --------------------

  private async runCompshareJson(
    publicKey: string,
    privateKey: string,
    args: string[],
    timeout = 30_000
  ): Promise<unknown> {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      COMPSHARE_PUBLIC_KEY: publicKey.trim(),
      COMPSHARE_PRIVATE_KEY: privateKey.trim(),
      PATH: `/root/.local/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin'}`
    };
    const { stdout } = await execFileAsync(this.compshareBinary(), ['--json', ...args], { env, timeout });
    return JSON.parse(stdout);
  }

  async getCompshareStatus(workspaceId: string) {
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const cs = state.providers.compshare;
    if (!cs.compsharePublicKey || !cs.compsharePrivateKey) {
      return {
        configured: false,
        instanceId: cs.compshareInstanceId,
        instances: [],
        current: null,
        error: 'missing_compshare_credentials'
      };
    }

    try {
      const raw = (await this.runCompshareJson(
        cs.compsharePublicKey,
        cs.compsharePrivateKey,
        ['instance', 'list', '--all'],
        25_000
      )) as Record<string, unknown>;

      const dataField = raw?.data as unknown;
      const list = Array.isArray(dataField)
        ? dataField
        : Array.isArray((dataField as { items?: unknown[] })?.items)
          ? ((dataField as { items: unknown[] }).items)
          : Array.isArray((dataField as { instances?: unknown[] })?.instances)
            ? ((dataField as { instances: unknown[] }).instances)
            : [];

      const instances = list.map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          id: String(rec.id ?? rec.instance_id ?? rec.UHostId ?? ''),
          name: String(rec.name ?? rec.Name ?? ''),
          state: String(rec.state ?? rec.status ?? rec.State ?? 'unknown'),
          gpu: String(rec.gpu ?? rec.gpu_type ?? rec.GPU ?? ''),
          region: String(rec.region ?? rec.Region ?? ''),
          zone: String(rec.zone ?? rec.Zone ?? '')
        };
      }).filter((x) => x.id);

      const current = cs.compshareInstanceId
        ? instances.find((i) => i.id === cs.compshareInstanceId) ?? null
        : instances[0] ?? null;

      return {
        configured: true,
        instanceId: cs.compshareInstanceId,
        instances,
        current,
        error: null
      };
    } catch (err) {
      return {
        configured: true,
        instanceId: cs.compshareInstanceId,
        instances: [],
        current: null,
        error: err instanceof Error ? err.message.slice(0, 240) : 'compshare_status_failed'
      };
    }
  }

  async startCompshare(workspaceId: string, instanceId?: string) {
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const cs = state.providers.compshare;
    const targetId = (instanceId ?? cs.compshareInstanceId ?? '').trim();
    if (!cs.compsharePublicKey || !cs.compsharePrivateKey) {
      throw new BadRequestException('Please save CompShare PublicKey and PrivateKey first.');
    }
    if (!targetId) {
      throw new BadRequestException('Please specify a CompShare Instance ID.');
    }
    try {
      const result = await this.runCompshareJson(
        cs.compsharePublicKey,
        cs.compsharePrivateKey,
        ['instance', 'start', targetId],
        60_000
      );
      return { ok: true, instanceId: targetId, result };
    } catch (err) {
      const detail =
        (err as { stderr?: string; stdout?: string; message?: string })?.stderr?.trim() ||
        (err as { stdout?: string })?.stdout?.trim() ||
        (err instanceof Error ? err.message : 'Failed to start CompShare instance.');
      throw new BadRequestException(detail.slice(0, 400));
    }
  }

  async stopCompshare(workspaceId: string, instanceId?: string) {
    const state = await readWorkspaceGpuSettingsState(this.prisma, workspaceId);
    const cs = state.providers.compshare;
    const targetId = (instanceId ?? cs.compshareInstanceId ?? '').trim();
    if (!cs.compsharePublicKey || !cs.compsharePrivateKey) {
      throw new BadRequestException('Please save CompShare PublicKey and PrivateKey first.');
    }
    if (!targetId) {
      throw new BadRequestException('Please specify a CompShare Instance ID.');
    }
    try {
      const result = await this.runCompshareJson(
        cs.compsharePublicKey,
        cs.compsharePrivateKey,
        ['instance', 'stop', targetId, '--yes'],
        60_000
      );
      return { ok: true, instanceId: targetId, result };
    } catch (err) {
      const detail =
        (err as { stderr?: string; stdout?: string; message?: string })?.stderr?.trim() ||
        (err as { stdout?: string })?.stdout?.trim() ||
        (err instanceof Error ? err.message : 'Failed to stop CompShare instance.');
      throw new BadRequestException(detail.slice(0, 400));
    }
  }
}

function readDotEnvValue(filePath: string, key: string): string {
  try {
    if (!existsSync(filePath)) return '';
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      if (trimmed.slice(0, idx).trim() !== key) continue;
      return trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
    }
    return '';
  } catch {
    return '';
  }
}
