import { access } from 'node:fs/promises';

import {
  loadRuntimeConfig,
  resolveArtifactDir,
  resolveConfigPath,
  resolveLogPath,
  resolvePidPath,
  toRuntimeStatus
} from './config.js';
import {
  createRuntimeProviderManifest,
  loadLocalProviderConfig,
  localProviderConfigExists,
  resolveProviderConfigPath,
  summarizeRuntimeProviderManifest
} from './provider-config.js';
import { defaultLaunchAgentLabel, getLaunchAgentPlistPath, readLaunchAgentStatus } from './runtime-launch-agent.js';
import { isProcessRunning, readRuntimePidFile } from './runtime-process.js';
import { resolveRenderAdapter, type RenderAdapterId } from './render-adapter.js';

export interface RenderEngineDiagnostic {
  id: RenderAdapterId;
  mode: 'builtin' | 'optional_byo';
  defaultEngine: boolean;
  ready: boolean;
  why: string;
  licenseNote: string;
  installHint?: string;
}

export interface RuntimeDoctorReport {
  generatedAt: string;
  runtime: ReturnType<typeof toRuntimeStatus>;
  providerConfigPath: string;
  providerConfigExists: boolean;
  providers: ReturnType<typeof createRuntimeProviderManifest>;
  providerSummary: ReturnType<typeof summarizeRuntimeProviderManifest>;
  daemon: {
    pidPath: string;
    running: boolean;
    stale: boolean;
    pid: number | null;
    runtimeId?: string;
    startedAt?: string;
    configPath?: string;
    logPath?: string;
  };
  logs: {
    logPath: string;
    exists: boolean;
  };
  artifacts: {
    artifactDir: string;
    exists: boolean;
  };
  launchAgent: {
    label: string;
    installed: boolean;
    plistPath: string;
  };
  api: {
    apiUrl: string | null;
    reachable: boolean;
    status: number | null;
    message: string;
  };
  renderEngines: RenderEngineDiagnostic[];
  nextActions: string[];
}

export async function createRuntimeDoctorReport(): Promise<RuntimeDoctorReport> {
  const configPath = resolveConfigPath();
  const config = await loadRuntimeConfig(configPath);
  const providerConfigPath = resolveProviderConfigPath();
  const providerConfigExists = await localProviderConfigExists(providerConfigPath);
  const providerConfig = await loadLocalProviderConfig(providerConfigPath);
  const providers = createRuntimeProviderManifest(providerConfig);
  const providerSummary = summarizeRuntimeProviderManifest(providers, providerConfigExists);
  const daemon = await readDaemonDiagnostic(resolvePidPath());
  const logs = {
    logPath: resolveLogPath(),
    exists: await pathExists(resolveLogPath())
  };
  const artifacts = {
    artifactDir: resolveArtifactDir(),
    exists: await pathExists(resolveArtifactDir())
  };
  const launchAgentStatus = await readLaunchAgentStatus(getLaunchAgentPlistPath(defaultLaunchAgentLabel));
  const launchAgent = {
    label: defaultLaunchAgentLabel,
    installed: launchAgentStatus.installed,
    plistPath: launchAgentStatus.plistPath
  };
  const api = await readApiDiagnostic(config?.apiUrl ?? null);
  const runtime = toRuntimeStatus(config, configPath);
  const renderEngines = await probeRenderEngines();

  return {
    generatedAt: new Date().toISOString(),
    runtime,
    providerConfigPath,
    providerConfigExists,
    providers,
    providerSummary,
    daemon,
    logs,
    artifacts,
    launchAgent,
    api,
    renderEngines,
    nextActions: createNextActions({ runtime, providers, daemon, launchAgent, api })
  };
}

async function probeRenderEngines(): Promise<RenderEngineDiagnostic[]> {
  const htmlProbe = await resolveRenderAdapter('html-player').probe();
  return [
    {
      id: 'html-player',
      mode: 'builtin',
      defaultEngine: true,
      ready: htmlProbe.ok,
      why: htmlProbe.why,
      licenseNote: 'MIT (built-in default engine, GPU/VideoToolbox hardware-accelerated, commercial-safe)'
    }
  ];
}

async function readDaemonDiagnostic(pidPath: string): Promise<RuntimeDoctorReport['daemon']> {
  const pidFile = await readRuntimePidFile(pidPath);
  if (!pidFile) {
    return {
      pidPath,
      running: false,
      stale: false,
      pid: null
    };
  }

  const running = isProcessRunning(pidFile.pid);
  return {
    pidPath,
    running,
    stale: !running,
    pid: pidFile.pid,
    runtimeId: pidFile.runtimeId,
    startedAt: pidFile.startedAt,
    configPath: pidFile.configPath,
    logPath: pidFile.logPath
  };
}

async function readApiDiagnostic(apiUrl: string | null): Promise<RuntimeDoctorReport['api']> {
  if (!apiUrl) {
    return {
      apiUrl: null,
      reachable: false,
      status: null,
      message: 'Runtime config is missing an API URL.'
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`${apiUrl.replace(/\/$/, '')}/health`, {
      signal: controller.signal
    });

    return {
      apiUrl,
      reachable: response.ok,
      status: response.status,
      message: response.ok ? 'API health check passed.' : `API health returned HTTP ${response.status}.`
    };
  } catch (error) {
    return {
      apiUrl,
      reachable: false,
      status: null,
      message: error instanceof Error ? error.message : 'API health check failed.'
    };
  } finally {
    clearTimeout(timeout);
  }
}

function createNextActions(input: {
  runtime: RuntimeDoctorReport['runtime'];
  providers: RuntimeDoctorReport['providers'];
  daemon: RuntimeDoctorReport['daemon'];
  launchAgent: RuntimeDoctorReport['launchAgent'];
  api: RuntimeDoctorReport['api'];
}): string[] {
  const actions: string[] = [];

  if (!input.runtime.configured) {
    actions.push('Register the local runtime with runtime register before starting the daemon.');
  }

  if (input.runtime.configured && !input.daemon.running) {
    actions.push('Start the daemon with runtime start --background or install the LaunchAgent.');
  }

  if (input.runtime.configured && !input.launchAgent.installed) {
    actions.push('Install the LaunchAgent for persistent local runtime execution.');
  }

  if (input.daemon.stale) {
    actions.push('Remove the stale pid file or run runtime stop before restarting the daemon.');
  }

  if (!input.api.reachable) {
    actions.push('Check API_URL or --api-url and confirm the MaxSocial API health endpoint is reachable.');
  }

  for (const provider of input.providers) {
    if (!provider.configured) {
      actions.push(`Configure local provider ${provider.providerId} before running matching tasks.`);
      continue;
    }

    if (provider.credentialMode === 'local_env' && provider.credentialAvailable === false) {
      actions.push(`Set ${provider.credentialEnv} in the runtime daemon environment.`);
    }
  }

  return actions.length ? actions : ['Runtime diagnostics are clean.'];
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
