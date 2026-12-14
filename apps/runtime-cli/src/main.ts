#!/usr/bin/env node

import { parseArgs, getFlag, getRepeatedFlag, type ParsedArgs } from './args.js';
import {
  defaultRuntimeCapabilities,
  loadRuntimeConfig,
  resolveConfigPath,
  resolveLogPath,
  resolvePidPath,
  saveRuntimeConfig,
  toRuntimeStatus,
  type RuntimeConfig
} from './config.js';
import { RuntimeFileLogger, readRuntimeLogTail } from './runtime-log.js';
import {
  isProcessRunning,
  readRuntimePidFile,
  removeRuntimePidFile,
  stopRuntimeProcess,
  writeRuntimePidFile
} from './runtime-process.js';
import { startRuntimeInBackground } from './runtime-background.js';
import {
  buildLaunchAgentPlist,
  defaultLaunchAgentLabel,
  getLaunchAgentPlistPath,
  installLaunchAgentPlist,
  readLaunchAgentStatus,
  uninstallLaunchAgentPlist
} from './runtime-launch-agent.js';
import { RuntimeClient, RuntimeClientError } from './runtime-client.js';
import { createRuntimeDoctorReport } from './runtime-doctor.js';
import { formatRuntimeReadinessSummary } from './runtime-readiness-summary.js';
import { runRuntimeLoop, runRuntimeTick } from './runtime-runner.js';
import {
  loadLocalProviderConfig,
  resolveProviderConfigPath,
  createRuntimeProviderManifest,
  localProviderConfigExists,
  summarizeRuntimeProviderManifest,
  testLocalProviderConfig,
  toLocalProviderStatus,
  upsertLocalProviderConfig,
  type UpsertLocalProviderConfigInput
} from './provider-config.js';
import { listLocalProviderDefinitions, type LocalCredentialMode } from './provider-registry.js';
import { handleProjectCommand } from './project-commands.js';

const defaultApiUrl = process.env.API_URL ?? 'http://localhost:4000';
const defaultRuntimeName = 'MaxSocial Local Runtime';
const defaultCapabilities = defaultRuntimeCapabilities;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [area, action] = args.command;

  if (!area || area === 'help' || getFlag(args, 'help')) {
    printHelp();
    return;
  }

  if (area === 'provider') {
    await handleProvider(args);
    return;
  }

  if (area === 'tool' || area === 'skill') {
    console.log(JSON.stringify(await handleProjectCommand(args, defaultApiUrl), null, 2));
    return;
  }

  if (area === 'setup') {
    await setupRuntime(args);
    return;
  }

  if (area === 'status') {
    await printRuntimeStatus();
    return;
  }

  if (area === 'logs') {
    await printRuntimeLogs(args);
    return;
  }

  if (area === 'stop') {
    await stopRuntime(args);
    return;
  }

  if (area === 'restart') {
    await stopRuntime(args);
    await startRuntime(parseArgs(['runtime', 'start', '--background']), ['runtime', 'start']);
    return;
  }

  if (area !== 'runtime') {
    throw new Error(`Unknown command: ${area}`);
  }

  if (action === 'register') {
    await registerRuntime(args);
    return;
  }

  if (action === 'heartbeat') {
    await heartbeatRuntime();
    return;
  }

  if (action === 'status') {
    await printRuntimeStatus();
    return;
  }

  if (action === 'once') {
    await runOnce();
    return;
  }

  if (action === 'start') {
    await startRuntime(args);
    return;
  }

  if (action === 'logs') {
    await printRuntimeLogs(args);
    return;
  }

  if (action === 'daemon-status') {
    await printDaemonStatus(args);
    return;
  }

  if (action === 'doctor') {
    await printRuntimeDoctor(args);
    return;
  }

  if (action === 'readiness') {
    await printRuntimeReadiness(args);
    return;
  }

  if (action === 'support-bundle') {
    await printRuntimeSupportBundle();
    return;
  }

  if (action === 'stop') {
    await stopRuntime(args);
    return;
  }

  if (action === 'restart') {
    await stopRuntime(args);
    await startRuntime(parseArgs(['runtime', 'start', '--background']), ['runtime', 'start']);
    return;
  }

  if (action === 'launch-agent') {
    await handleLaunchAgent(args);
    return;
  }

  throw new Error(`Unknown runtime command: ${action ?? ''}`);
}

async function setupRuntime(args: ParsedArgs) {
  await registerRuntime(args);
  try {
    await stopRuntime(parseArgs(['runtime', 'stop']));
  } catch {
    // Ignore if no previous daemon was running
  }
  await heartbeatRuntime();
  await startRuntime(parseArgs(['runtime', 'start', '--background']), ['runtime', 'start']);
}

async function registerRuntime(args: ParsedArgs) {
  const userToken = getFlag(args, 'user-token') ?? getFlag(args, 'token') ?? process.env.MAXSOCIAL_REGISTER_USER_TOKEN;
  if (!userToken) throw new Error('Provide --token, --user-token, or MAXSOCIAL_REGISTER_USER_TOKEN.');
  const workspaceId = getFlag(args, 'workspace-id') ?? getFlag(args, 'workspace');
  if (!workspaceId) throw new Error('Missing required flag --workspace or --workspace-id.');
  const apiUrl = getFlag(args, 'api-url') ?? defaultApiUrl;
  const name = getFlag(args, 'name') ?? defaultRuntimeName;
  const capabilities = getRepeatedFlag(args, 'capability');
  const resolvedCapabilities = capabilities.length ? capabilities : defaultCapabilities;

  const client = new RuntimeClient(apiUrl);
  const registration = await client.registerRuntime({
    userToken,
    workspaceId,
    name,
    provider: 'local-mock',
    capabilities: resolvedCapabilities
  });

  const config: RuntimeConfig = {
    apiUrl,
    runtimeToken: registration.token,
    runtimeId: registration.runtime.id,
    workspaceId,
    name,
    capabilities: resolvedCapabilities
  };

  await saveRuntimeConfig(config);

  console.log(`registered runtime ${registration.runtime.id}`);
  console.log(`saved config ${resolveConfigPath()}`);
}

async function heartbeatRuntime() {
  const config = await requireRuntimeConfig();
  const client = new RuntimeClient(config.apiUrl);
  await client.heartbeat(config.runtimeToken, config.capabilities);
  console.log(`heartbeat accepted for runtime ${config.runtimeId}`);
}

async function printRuntimeStatus() {
  const configPath = resolveConfigPath();
  const config = await loadRuntimeConfig(configPath);
  const providerConfigPath = resolveProviderConfigPath();
  const providerConfigExists = await localProviderConfigExists(providerConfigPath);
  const providerConfig = await loadLocalProviderConfig(providerConfigPath);
  const providerManifest = createRuntimeProviderManifest(providerConfig);
  const providerSummary = summarizeRuntimeProviderManifest(providerManifest, providerConfigExists);
  const effectiveCapabilities = mergeEffectiveCapabilities(config?.capabilities ?? [], providerManifest);
  const status = {
    ...toRuntimeStatus(config, configPath),
    effectiveCapabilities,
    providerConfigPath,
    providerConfigExists,
    ...providerSummary
  };

  console.log(JSON.stringify(status, null, 2));
}

async function runOnce() {
  const config = await requireRuntimeConfig();
  const result = await runRuntimeTick(config);

  if (result.status === 'idle') {
    console.log('no pending runtime task');
    return;
  }

  if (result.status === 'completed') {
    console.log(`completed runtime task ${result.taskId}`);
    return;
  }

  console.log(`failed runtime task ${result.taskId}`);
  throw new Error(result.failureReason);
}

async function startRuntime(args: ParsedArgs, spawnArgv?: string[]) {
  if (getFlag(args, 'background') === 'true') {
    const pidPath = getFlag(args, 'pid-path') ?? resolvePidPath();
    const pidFile = await startRuntimeInBackground({
      pidPath,
      waitMs: parseNonNegativeInteger(getFlag(args, 'start-timeout-ms') ?? '5000', '--start-timeout-ms'),
      argv: spawnArgv ?? process.argv.slice(2)
    });
    console.log(`runtime daemon started pid=${pidFile.pid}`);
    return;
  }

  const config = await requireRuntimeConfig();
  const intervalMs = parseNonNegativeInteger(getFlag(args, 'interval-ms') ?? '1000', '--interval-ms');
  const idleIntervalMs = parseNonNegativeInteger(
    getFlag(args, 'idle-interval-ms') ?? '5000',
    '--idle-interval-ms'
  );
  const maxTicksValue = getFlag(args, 'max-ticks');
  const maxTicks = maxTicksValue ? parsePositiveInteger(maxTicksValue, '--max-ticks') : undefined;
  const logPath = getFlag(args, 'log-path') ?? resolveLogPath();
  const pidPath = getFlag(args, 'pid-path') ?? resolvePidPath();
  const existingPid = await readRuntimePidFile(pidPath);
  if (existingPid && existingPid.pid !== process.pid && isProcessRunning(existingPid.pid)) {
    throw new Error(`Runtime daemon is already running with pid ${existingPid.pid}.`);
  }

  const logger = new RuntimeFileLogger(logPath);
  const controller = new AbortController();

  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());

  await writeRuntimePidFile(pidPath, {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    runtimeId: config.runtimeId,
    configPath: resolveConfigPath(),
    logPath
  });

  logger.log(`runtime loop started for ${config.runtimeId}`);
  try {
    const result = await runRuntimeLoop(config, {
      intervalMs,
      idleIntervalMs,
      maxTicks,
      signal: controller.signal,
      logger
    });

    logger.log(
      `runtime loop stopped ticks=${result.ticks} completed=${result.completed} failed=${result.failed} interrupted=${result.interrupted} cancelled=${result.cancelled} idle=${result.idle} aborted=${result.aborted}`
    );
  } finally {
    const currentPid = await readRuntimePidFile(pidPath).catch(() => null);
    if (!currentPid || currentPid.pid === process.pid) {
      await removeRuntimePidFile(pidPath);
    }
  }
}

async function printRuntimeLogs(args: ParsedArgs) {
  const lines = parsePositiveInteger(getFlag(args, 'lines') ?? '50', '--lines');
  const logPath = getFlag(args, 'log-path') ?? resolveLogPath();
  const tail = await readRuntimeLogTail(logPath, lines);

  if (!tail) {
    console.log(`no runtime logs at ${logPath}`);
    return;
  }

  console.log(tail);
}

async function printDaemonStatus(args: ParsedArgs) {
  const pidPath = getFlag(args, 'pid-path') ?? resolvePidPath();
  const pidFile = await readRuntimePidFile(pidPath);

  if (!pidFile) {
    console.log(JSON.stringify({ pidPath, running: false, pid: null }, null, 2));
    return;
  }

  const running = isProcessRunning(pidFile.pid);
  console.log(
    JSON.stringify(
      {
        pidPath,
        running,
        stale: !running,
        pid: pidFile.pid,
        runtimeId: pidFile.runtimeId,
        startedAt: pidFile.startedAt,
        configPath: pidFile.configPath,
        logPath: pidFile.logPath
      },
      null,
      2
    )
  );
}

async function printRuntimeDoctor(args: ParsedArgs) {
  const report = await createRuntimeDoctorReport();

  if (getFlag(args, 'upload') === 'true') {
    const config = await requireRuntimeConfig();
    const client = new RuntimeClient(config.apiUrl);
    await client.reportDiagnostics(config.runtimeToken, report as unknown as Record<string, unknown>);
    console.log(`uploaded runtime diagnostics for ${config.runtimeId}`);
    return;
  }

  console.log(JSON.stringify(report, null, 2));
}

async function printRuntimeSupportBundle() {
  const config = await requireRuntimeConfig();
  const client = new RuntimeClient(config.apiUrl);
  try {
    const supportBundle = await client.getSupportBundle(config.runtimeToken);
    console.log(JSON.stringify(supportBundle, null, 2));
  } catch (error) {
    if (error instanceof RuntimeClientError && error.statusCode === 429) {
      throw new Error(
        `Support bundle export is cooling down; retry after ${readRetryAfterSeconds(error.responseBody)} seconds.`
      );
    }

    throw error;
  }
}

async function printRuntimeReadiness(args: ParsedArgs) {
  const config = await requireRuntimeConfig();
  const client = new RuntimeClient(config.apiUrl);
  const readiness = await client.getReadiness(config.runtimeToken);

  if (getFlag(args, 'summary') === 'true') {
    console.log(formatRuntimeReadinessSummary(readiness));
    return;
  }

  console.log(JSON.stringify(readiness, null, 2));
}

async function stopRuntime(args: ParsedArgs) {
  const pidPath = getFlag(args, 'pid-path') ?? resolvePidPath();
  const timeoutMs = parseNonNegativeInteger(getFlag(args, 'timeout-ms') ?? '5000', '--timeout-ms');
  const pidFile = await readRuntimePidFile(pidPath);

  if (!pidFile) {
    console.log('runtime daemon is not running');
    return;
  }

  if (!isProcessRunning(pidFile.pid)) {
    await removeRuntimePidFile(pidPath);
    console.log('removed stale runtime pid file');
    return;
  }

  const stopped = await stopRuntimeProcess(pidFile.pid, timeoutMs);
  if (!stopped) {
    throw new Error(`Runtime daemon ${pidFile.pid} did not stop within ${timeoutMs}ms.`);
  }

  await removeRuntimePidFile(pidPath);
  console.log(`stopped runtime daemon ${pidFile.pid}`);
}

async function handleLaunchAgent(args: ParsedArgs) {
  const [, , subcommand] = args.command;
  const label = getFlag(args, 'label') ?? defaultLaunchAgentLabel;
  const plistPath = getLaunchAgentPlistPath(label);

  if (subcommand === 'print') {
    const config = await requireRuntimeConfig();
    console.log(buildRuntimeLaunchAgentPlist(config, label));
    return;
  }

  if (subcommand === 'install') {
    const config = await requireRuntimeConfig();
    await installLaunchAgentPlist(plistPath, buildRuntimeLaunchAgentPlist(config, label));
    console.log(`installed launch agent plist ${plistPath}`);
    return;
  }

  if (subcommand === 'status') {
    const status = await readLaunchAgentStatus(plistPath);
    console.log(JSON.stringify({ label, ...status }, null, 2));
    return;
  }

  if (subcommand === 'uninstall') {
    await uninstallLaunchAgentPlist(plistPath);
    console.log(`removed launch agent plist ${plistPath}`);
    return;
  }

  throw new Error('Unknown launch-agent command. Use print, install, status, or uninstall.');
}

async function handleProvider(args: ParsedArgs) {
  const [, action] = args.command;

  if (action === 'list') {
    console.log(JSON.stringify(listLocalProviderDefinitions(), null, 2));
    return;
  }

  if (action === 'configure') {
    const providerId = requireFlag(args, 'provider');
    const credentialMode = parseCredentialMode(getFlag(args, 'credential-mode') ?? 'none');
    const input: UpsertLocalProviderConfigInput = {
      providerId,
      credentialMode,
      credentialEnv: getFlag(args, 'credential-env'),
      settings: parseProviderSettings(getRepeatedFlag(args, 'setting'))
    };
    await upsertLocalProviderConfig(input);
    console.log(`configured local provider ${providerId}`);
    console.log(`saved provider config ${resolveProviderConfigPath()}`);
    return;
  }

  if (action === 'status') {
    const config = await loadLocalProviderConfig();
    const providerId = getFlag(args, 'provider');
    const status = providerId
      ? toLocalProviderStatus(providerId, config)
      : listLocalProviderDefinitions().map((provider) => toLocalProviderStatus(provider.id, config));
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  if (action === 'test') {
    const providerId = requireFlag(args, 'provider');
    const config = await loadLocalProviderConfig();
    console.log(JSON.stringify(testLocalProviderConfig(providerId, config), null, 2));
    return;
  }

  throw new Error('Unknown provider command. Use list, configure, status, or test.');
}

function buildRuntimeLaunchAgentPlist(config: RuntimeConfig, label: string): string {
  const entrypoint = process.argv[1];
  if (!entrypoint) {
    throw new Error('Cannot determine runtime CLI entrypoint.');
  }

  const configPath = resolveConfigPath();
  const logPath = resolveLogPath();
  const pidPath = resolvePidPath();

  return buildLaunchAgentPlist({
    label,
    programArguments: [process.execPath, ...process.execArgv, entrypoint, 'runtime', 'start'],
    workingDirectory: process.cwd(),
    environment: {
      API_URL: config.apiUrl,
      PATH: process.env.PATH,
      MAXSOCIAL_RUNTIME_CONFIG: configPath,
      MAXSOCIAL_RUNTIME_LOG: logPath,
      MAXSOCIAL_RUNTIME_PID: pidPath
    },
    standardOutPath: `${logPath}.stdout.log`,
    standardErrorPath: `${logPath}.stderr.log`
  });
}

async function requireRuntimeConfig(): Promise<RuntimeConfig> {
  const config = await loadRuntimeConfig();
  if (!config) {
    throw new Error(`Runtime is not configured. Run "maxsocial runtime register" first.`);
  }
  return config;
}

function requireFlag(args: ParsedArgs, key: string): string {
  const value = getFlag(args, key);
  if (!value || value === 'true') {
    throw new Error(`Missing required flag --${key}`);
  }
  return value;
}

function parseNonNegativeInteger(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return parsed;
}

function parsePositiveInteger(value: string, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return parsed;
}

function parseCredentialMode(value: string): LocalCredentialMode {
  if (value === 'none' || value === 'local_env') {
    return value;
  }

  throw new Error('--credential-mode must be one of: none, local_env.');
}

function parseProviderSettings(values: string[]): Record<string, string> {
  const settings: Record<string, string> = {};

  for (const value of values) {
    const equalsIndex = value.indexOf('=');
    if (equalsIndex <= 0) {
      throw new Error('--setting must use key=value format.');
    }

    const key = value.slice(0, equalsIndex);
    const settingValue = value.slice(equalsIndex + 1);
    settings[key] = settingValue;
  }

  return settings;
}

function mergeEffectiveCapabilities(
  configuredCapabilities: string[],
  providerManifest: Array<{ configured: boolean; capabilities: string[] }>
) {
  return [
    ...new Set([
      ...configuredCapabilities,
      ...providerManifest
        .filter((provider) => provider.configured)
        .flatMap((provider) => provider.capabilities)
    ])
  ].sort();
}

function readRetryAfterSeconds(body: unknown): number {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 60;
  }

  const retryAfterSeconds = (body as Record<string, unknown>).retryAfterSeconds;
  return typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds)
    ? Math.max(1, Math.ceil(retryAfterSeconds))
    : 60;
}

function printHelp() {
  console.log(`MaxSocial runtime CLI

Commands:
  tool list
  tool describe <name>
  tool run <name> --workspace-id <id> [--project-id <id>] [--sample-version-id <id>] [--task-id <id>] [--input <file|->] [--idempotency-key <key>] [--confirm]
  skill list --workspace-id <id>
  skill show <id> --workspace-id <id> [--builtin]
  skill run github-trending-video --workspace-id <id> --project-id <id> --input <file|-> [--idempotency-key <key>]
  Authenticated tool and skill commands use MAXSOCIAL_USER_TOKEN and accept --api-url <url>.

  runtime register --user-token <token> --workspace-id <id> [--api-url <url>] [--name <name>] [--capability local_cli_agent] [--capability mock_media_render] [--capability voiceover] [--capability render] [--capability media_pipeline]
  runtime heartbeat
  runtime status
  runtime once
  runtime start [--background] [--interval-ms 1000] [--idle-interval-ms 5000] [--max-ticks 10]
  runtime logs [--lines 50]
  runtime daemon-status
  runtime doctor [--upload]
  runtime readiness [--summary]
  runtime support-bundle
  runtime stop [--timeout-ms 5000]
  runtime restart [--timeout-ms 5000]
  runtime launch-agent print|install|status|uninstall [--label com.maxsocial.runtime]
  provider list
  provider configure --provider <id> --credential-mode none|local_env [--credential-env ENV_NAME] [--setting key=value]
  provider status [--provider <id>]
  provider test --provider <id>
`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
