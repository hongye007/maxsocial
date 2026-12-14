import { workspaceAssistantCapability } from '@maxsocial/shared';
import { referenceToolsAvailable } from './reference-extraction.js';
import { referenceExtractionCapability } from '@maxsocial/shared';
import { graphicPostCapability, projectMediaCapability } from '@maxsocial/shared';
import { materializeCustomBgm, materializeProjectMedia } from './project-media.js';
import { websiteResearchCapability } from '@maxsocial/shared';
import { websiteToolsAvailable } from './website-tools.js';
import { graphicRendererAvailable } from './graphic-renderer.js';
import { remotionMaterialCapability, remotionProductionCapability } from '@maxsocial/shared';
import { mixedSourceAvailable } from './mixed-source-video.js';
import { localCopilotConfig } from './project-copilot.js';

import { nativeProductionAvailable } from './native-production.js';
import { alignmentAvailable, materializeAlignmentInputs } from './narration-alignment.js';
import { nativeProductionCapability, mixedSourceCapability, mixedSourceEvidenceCapability, mixedSourcePinnedNarrationCapability, mixedSourceMaterialRevisionCapability } from '@maxsocial/shared';
import { createHash } from 'node:crypto';
import { motionSkillCapability, skillPackageCapability, runtimeSkillCapability } from '@maxsocial/shared';
import { motionSkillAvailable } from './motion-skill-bundle.js';
import { readFile } from 'node:fs/promises';
import { acquireRuntimeLock, readJournal, recoveryJournals, saveJournal, type TaskJournal } from './task-journal.js';
import { executeRuntimeTask } from './runtime-executor.js';
import { materializeRuntimeArtifact, materializeRuntimeTaskWorkspace } from './runtime-artifact-store.js';
import {
  RuntimeClient,
  RuntimeClientError,
  type AgentArtifactInput,
  type AgentRun,
  type AgentTask,
  type RuntimeProviderManifestEntry
} from './runtime-client.js';
import type { RuntimeConfig } from './config.js';
import { createRuntimeProviderManifest, loadLocalProviderConfig } from './provider-config.js';

export interface RuntimeApiClient {
  heartbeat(
    runtimeToken: string,
    capabilities?: string[],
    providers?: RuntimeProviderManifestEntry[]
  ): Promise<unknown>;
  claimTask(runtimeToken: string, capabilities?: string[]): Promise<{ task: AgentTask | null; run: AgentRun | null }>;
  downloadAttachment?(runtimeToken: string, attachmentId: string): Promise<Uint8Array>;
  remotionVoice?: RuntimeClient['remotionVoice'];
  graphicIllustration?: RuntimeClient['graphicIllustration'];
  remotionIllustration?: RuntimeClient['remotionIllustration'];
  mixedSourceVoice?: RuntimeClient['mixedSourceVoice'];
  githubNarration?: RuntimeClient['githubNarration'];
  downloadMixedMaterial?: RuntimeClient['downloadMixedMaterial'];
  downloadAlignmentInput?: RuntimeClient['downloadAlignmentInput'];
  downloadProjectMedia?: RuntimeClient['downloadProjectMedia'];
  workspaceTool?: RuntimeClient['workspaceTool'];
  appendEvent(runtimeToken: string, taskId: string, input: {
    runId: string;
    level: 'info' | 'warning' | 'error';
    message: string;
    metadata?: Record<string, unknown>;
  }): Promise<unknown>;
  appendArtifact(runtimeToken: string, taskId: string, input: AgentArtifactInput): Promise<unknown>;
  uploadArtifactContent?(
    runtimeToken: string,
    taskId: string,
    artifactId: string,
    path: string,
    signal?: AbortSignal,
    onProgress?: (progress: { uploadedBytes: number; totalBytes: number; chunkIndex: number; chunkTotal: number }) => void
  ): Promise<unknown>;
  renewTaskLease?: RuntimeClient['renewTaskLease'];
  completeTask(runtimeToken: string, taskId: string, input: Parameters<RuntimeClient['completeTask']>[2]): Promise<unknown>;

}

export interface RuntimeLogger {
  log(message: string): void;
  error(message: string): void;
}

export type RuntimeTickResult =
  | { status: 'idle' }
  | { status: 'completed'; taskId: string }
  | { status: 'failed' | 'interrupted' | 'cancelled'; taskId: string; failureReason: string };

export interface RuntimeLoopResult {
  ticks: number;
  idle: number;
  completed: number;
  failed: number;
  interrupted: number;
  cancelled: number;
  aborted: boolean;
}

export interface RuntimeTickOptions {
  execute?: typeof executeRuntimeTask;
  leaseHeartbeatMs?: number;
  /** How long a transient API outage may keep an in-flight task alive before the lease counts as lost. */
  leaseGraceMs?: number;
  executionTimeoutMs?: number;
  signal?: AbortSignal;
  client?: RuntimeApiClient;
  providerManifest?: RuntimeProviderManifestEntry[];
  /** Internal: skips per-tick process lock and journal scan when managed by runRuntimeLoop. */
  skipJournalRecovery?: boolean;
}

export interface RuntimeLoopOptions extends RuntimeTickOptions {
  intervalMs?: number;
  idleIntervalMs?: number;
  maxTicks?: number;
  workerCount?: number;
  signal?: AbortSignal;
  logger?: RuntimeLogger;
}

export async function runRuntimeTick(config: RuntimeConfig, options: RuntimeTickOptions = {}): Promise<RuntimeTickResult> {
  const unlock = await acquireRuntimeLock(config.runtimeId);
  if (!unlock) return { status: 'idle' };
  try { return await runOwnedTick(config, options); } finally { await unlock(); }
}

/**
 * A lease counts as lost once it expires, unless the API has been unreachable: a transient outage (for example the
 * local API restarting) gets a bounded grace period instead of killing a running task.
 */
export function leaseExpiredAt(input: { now: number; deadline: number; apiDownSince: number | null; graceMs: number }) {
  if (input.now < input.deadline) return false;
  return input.apiDownSince === null || input.now - input.apiDownSince >= input.graceMs;
}

async function runOwnedTick(config: RuntimeConfig, options: RuntimeTickOptions): Promise<RuntimeTickResult> {
  const client = options.client ?? new RuntimeClient(config.apiUrl);
  const providers = options.providerManifest ?? createRuntimeProviderManifest(await loadLocalProviderConfig());
  const localMediaReady = nativeProductionAvailable();
  const cliCopilotReady = providers.some(provider => provider.configured && provider.capabilities.includes('local_cli_agent'));
  const capabilities = [...new Set([...mergeRuntimeCapabilities(config.capabilities, providers), ...(cliCopilotReady ? [runtimeSkillCapability, skillPackageCapability, ...(providers.some(provider=>provider.configured&&['codex_cli','claude_cli','antigravity_cli'].includes(provider.providerId))?[workspaceAssistantCapability]:[]), ...(referenceToolsAvailable() && providers.some(provider=>provider.configured&&['codex_cli','claude_cli'].includes(provider.providerId)) ? [referenceExtractionCapability] : [])] : []), 'creator_contract_v1', projectMediaCapability, ...(providers.some(provider => provider.configured && ['codex_cli', 'claude_cli', 'antigravity_cli'].includes(provider.providerId)) && websiteToolsAvailable() ? [websiteResearchCapability] : []), ...(localMediaReady && motionSkillAvailable() ? [remotionProductionCapability, remotionMaterialCapability, ...(cliCopilotReady ? [motionSkillCapability] : [])] : []), ...(localCopilotConfig() || cliCopilotReady ? ['project_copilot'] : []), ...(process.platform==='darwin' && localMediaReady ? ['prepared_project_check','recipe_github_trending_v1'] : []), ...(localMediaReady && mixedSourceAvailable() ? [mixedSourceCapability, mixedSourceEvidenceCapability, mixedSourcePinnedNarrationCapability, mixedSourceMaterialRevisionCapability] : []), ...(localMediaReady ? [nativeProductionCapability, 'render', ...(graphicRendererAvailable() ? [graphicPostCapability] : []), ...(alignmentAvailable() ? ['conversation_alignment_v1'] : [])] : [])])];
  const advertisedProviders = providers.map(provider => localMediaReady && provider.configured &&
    provider.capabilities.includes('local_cli_agent')
    ? { ...provider, capabilities: [...provider.capabilities, runtimeSkillCapability, skillPackageCapability] }
    : provider);
  await client.heartbeat(config.runtimeToken, capabilities, advertisedProviders);
  // Only resume delivery of durable completed outputs. Never restart a running command from a claim response.
  if (client.renewTaskLease && !options.skipJournalRecovery) for (const journal of await recoveryJournals(config.runtimeId, config.workspaceId)) {
    try {
      const control = await client.renewTaskLease(config.runtimeToken, journal.task.id, { runId: journal.run.id, phase: 'finalizing', resumeFinalization: true });
      if (control.status === 'completed') { journal.phase = 'done'; await saveJournal(journal); return { status: 'completed', taskId: journal.task.id }; }
      if (control.cancelRequested) {
        if (control.status !== 'cancelled') await client.completeTask(config.runtimeToken, journal.task.id, { runId: journal.run.id, status: 'cancelled', completionKey: `cancel-${journal.run.id}` });
        journal.phase = 'blocked'; await saveJournal(journal); return { status: 'cancelled', taskId: journal.task.id, failureReason: 'Cancelled; outputs retained.' };
      }
      return await finishJournal(config, client, journal, options.leaseHeartbeatMs, control.leaseDurationMs);
    } catch (error) {
      if ((error as { code?: string }).code === 'CHECKPOINT_INVALID') {
        journal.phase = 'blocked'; journal.error = (error as Error).message; await saveJournal(journal);
        await client.completeTask(config.runtimeToken, journal.task.id, { runId: journal.run.id, status: 'failed', completionKey: `integrity-${journal.run.id}`, failureCode: 'execution_failed', failureReason: journal.error });
        return { status: 'failed', taskId: journal.task.id, failureReason: journal.error };
      }
      if (error instanceof RuntimeClientError && error.statusCode < 500) {
        journal.phase = 'blocked'; journal.error = error.message; await saveJournal(journal);
        if (error.statusCode === 400 || error.statusCode === 413 || error.statusCode === 422) {
          await client.completeTask(config.runtimeToken, journal.task.id, {
            runId: journal.run.id,
            status: 'failed',
            completionKey: `delivery-4xx-${journal.run.id}`,
            failureCode: 'execution_failed',
            failureReason: journal.error
          }).catch(() => undefined);
          return { status: 'failed', taskId: journal.task.id, failureReason: journal.error };
        }
        continue;
      }
      const errMsg = error instanceof Error ? error.message : String(error);
      journal.error = errMsg; await saveJournal(journal);
      return { status: 'interrupted', taskId: journal.task.id, failureReason: `Output delivery interrupted (${errMsg}); durable checkpoint retained.` };
    }
  }
  const claim = await client.claimTask(config.runtimeToken, capabilities);
  if (!claim.task || !claim.run) return { status: 'idle' };
  const task = claim.task; const run = claim.run;
  const previous = await readJournal(task.id);
  if (previous?.run.id === run.id && previous.phase === 'done') return { status: 'completed', taskId: task.id };
  const journal: TaskJournal = { version: 1, runtimeId: config.runtimeId, task, run, phase: 'executing' };
  await saveJournal(journal);
  const controller = new AbortController();
  let stoppedBy: 'cancelled' | 'timeout' | 'lease_lost' | null = null;
  let leaseDeadline = task.leaseDurationMs !== undefined ? Date.now() + task.leaseDurationMs : task.leaseExpiresAt ? new Date(task.leaseExpiresAt).getTime() : Date.now() + 90000;
  let polling = false;
  const abort = (reason: 'cancelled' | 'timeout' | 'lease_lost') => { stoppedBy ??= reason; controller.abort(new Error(reason)); };
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  // A transient API outage is not a lost lease: the API can restart while a long task runs (a local API started
  // from a terminal dies with it). Wait out a bounded grace period before treating the lease as lost; a real
  // rejection (4xx) still stops immediately.
  const leaseGraceMs = options.leaseGraceMs ?? (Number(process.env.MAXSOCIAL_LEASE_GRACE_MS) || 10 * 60 * 1000);
  let apiDownSince: number | null = null;
  const leaseExpired = (now = Date.now()) => leaseExpiredAt({ now, deadline: leaseDeadline, apiDownSince, graceMs: leaseGraceMs });
  const armWatchdog = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (leaseExpired()) abort('lease_lost');
      else armWatchdog();
    }, Math.max(1, leaseDeadline - Date.now() - 1000));
  };
  armWatchdog();
  const outerAbort = () => abort('lease_lost');
  options.signal?.addEventListener('abort', outerAbort, { once: true });
  if (options.signal?.aborted) outerAbort();
  const timeout = setTimeout(() => abort('timeout'), options.executionTimeoutMs ?? (Number(process.env.MAXSOCIAL_TASK_TIMEOUT_MS) || (task.input.remotionProduction ? 56 : 31) * 60 * 1000));
  const timer = setInterval(() => {
    if (leaseExpired()) abort('lease_lost');
    if (polling || controller.signal.aborted) return;
    polling = true;
    void (async () => {
      try {
        await client.heartbeat(config.runtimeToken, capabilities, advertisedProviders);
        if (client.renewTaskLease) {
          const control = await client.renewTaskLease(config.runtimeToken, task.id, { runId: run.id, phase: 'executing' });
          if (control.cancelRequested) abort('cancelled');
          else if (control.leaseExpiresAt) { leaseDeadline = control.leaseDurationMs !== undefined ? Date.now() + control.leaseDurationMs : new Date(control.leaseExpiresAt).getTime(); armWatchdog(); }
        } else leaseDeadline = Date.now() + 90000;
        apiDownSince = null;
      } catch (error) {
        if (error instanceof RuntimeClientError && error.statusCode < 500) abort('lease_lost');
        else apiDownSince ??= Date.now();
      }
      finally { polling = false; }
    })();
  }, options.leaseHeartbeatMs ?? (task.kind === 'project_copilot' ? 3000 : 10000));
  try {
    if (client.renewTaskLease) {
      const initial = await client.renewTaskLease(config.runtimeToken, task.id, { runId: run.id, phase: 'executing' });
      if (initial.cancelRequested) { abort('cancelled'); throw new Error('cancelled'); }
    }
    let reuse: TaskJournal | null = null;
    if (task.retryMode === 'checkpoint') {
      reuse = task.retryOfTaskId ? await readJournal(task.retryOfTaskId) : null;
      if (!reuse?.execution && task.rootTaskId) reuse = await readJournal(task.rootTaskId);
      if (reuse && reuse.task.workspaceId !== config.workspaceId) throw new Error('Checkpoint workspace mismatch.');
      if (!reuse?.execution) throw new Error('No completed local output checkpoint. Explicit restart is required; execution was not replayed.');
      journal.sourceTaskId = reuse.task.id; journal.sourceRunId = reuse.run.id;
      journal.execution = reuse.execution;
    } else {
      const workspace = await materializeRuntimeTaskWorkspace(task, { downloadAttachment: (id) => {
        if (!client.downloadAttachment) throw new Error('Attachment download unsupported.');
        return client.downloadAttachment(config.runtimeToken, id);
      } });
      if (task.input.conversationAlignment) await materializeAlignmentInputs(task, workspace.workdir, async versionId => {
        if (!client.downloadAlignmentInput) throw new Error('Runtime does not support pinned alignment inputs.');
        return client.downloadAlignmentInput(config.runtimeToken, task.id, versionId, controller.signal);
      });
      const localProjectMedia = await materializeProjectMedia(task, workspace.workdir, versionId => {
        if (!client.downloadProjectMedia) throw Error('Runtime does not support pinned project images.');
        return client.downloadProjectMedia(config.runtimeToken, task.id, versionId, controller.signal);
      });
      const localCustomBgm = await materializeCustomBgm(task, workspace.workdir, versionId => {
        if (!client.downloadProjectMedia) throw Error('Runtime does not support pinned custom BGM.');
        return client.downloadProjectMedia(config.runtimeToken, task.id, versionId, controller.signal);
      });
      await client.appendEvent(config.runtimeToken, task.id, { runId: run.id, level: 'info', message: localProjectMedia.length ? `已读取并校验 ${localProjectMedia.length} 份项目图片，交给 Agent 识别。` : 'Runtime task execution started.', metadata: { executor: 'runtime-cli', workspaceMaterialized: true, inputFileCount: workspace.inputFiles.length, skillCount: workspace.skillCount, attachmentCount: workspace.attachments.length, projectImageCount: localProjectMedia.length } });
      journal.execution = await (options.execute ?? executeRuntimeTask)({ ...task, input: { ...task.input, localAttachments: workspace.attachments, localProjectMedia, ...(localCustomBgm ? { localCustomBgm } : {}) } }, {
        cwd: workspace.workdir, signal: controller.signal,
        ...(task.input.workspaceAssistant && client.workspaceTool && client.downloadProjectMedia?{workspaceTool:(call:{callId:string;tool:import('@maxsocial/shared').WorkspaceAssistantTool})=>client.workspaceTool!(config.runtimeToken,task.id,{...call,runId:run.id}),workspaceInput:(versionId:string)=>client.downloadProjectMedia!(config.runtimeToken,task.id,versionId,controller.signal)}:{}),
        ...(task.input.reusableVisualAssets && client.downloadProjectMedia ? {reusableInput: (versionId: string) => client.downloadProjectMedia!(config.runtimeToken,task.id,versionId,controller.signal)} : {}),
        ...(task.input.referenceExtraction && client.downloadProjectMedia ? {referenceInput: (versionId: string) => client.downloadProjectMedia!(config.runtimeToken,task.id,versionId,controller.signal)} : {}),
        ...(task.input.remotionProduction && client.remotionVoice ? {
          remotionVoice: () => client.remotionVoice!(config.runtimeToken, task.id, run.id, controller.signal)
        } : {}),
        ...(task.input.nativeProduction && client.graphicIllustration ? {
          graphicIllustration: (section: number) => client.graphicIllustration!(config.runtimeToken, task.id, run.id, section, controller.signal)
        } : {}),
        ...(task.input.remotionShotMaterials && client.remotionIllustration ? {
          remotionIllustration: (section: number) => client.remotionIllustration!(config.runtimeToken, task.id, run.id, section, controller.signal)
        } : {}),
        ...(task.input.mixedSource && client.mixedSourceVoice ? {
          mixedVoice: () => client.mixedSourceVoice!(config.runtimeToken, task.id, controller.signal)
        } : {}),
        ...(task.input.githubNarrationProvider === 'elevenlabs' && client.githubNarration ? {
          githubNarration: () => client.githubNarration!(config.runtimeToken, task.id, controller.signal)
        } : {}),
        ...(task.input.materialRevision && client.downloadMixedMaterial ? {
          mixedMaterial: (versionId: string) => client.downloadMixedMaterial!(config.runtimeToken, task.id, versionId, controller.signal)
        } : {}),
        onEvent: async (event) => { try { await client.appendEvent(config.runtimeToken, task.id, { runId: run.id, ...event }); } catch { /* Progress loss must not discard completed computation. */ } }
      });
    }
    // Save completed computation before attempting any network delivery, including cancellation races.
    journal.phase = 'computed'; await saveJournal(journal);
    controller.signal.throwIfAborted();
    clearTimeout(timeout); clearInterval(timer); clearTimeout(watchdog);
    let finalizeLeaseMs: number | undefined;
    if (client.renewTaskLease) {
      const control = await client.renewTaskLease(config.runtimeToken, task.id, { runId: run.id, phase: 'finalizing' });
      if (control.cancelRequested) { abort('cancelled'); throw new Error('cancelled'); }
      finalizeLeaseMs = control.leaseDurationMs;
    }
    return await finishJournal(config, client, journal, options.leaseHeartbeatMs, finalizeLeaseMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Runtime task failed.';
    // Once computation is saved, a network timeout while delivering is a transport problem, not an execution
    // timeout: keep the checkpoint and let journal recovery resume the upload instead of failing the task.
    const delivering = journal.phase === 'computed';
    if (!stoppedBy) {
      if (message === 'cancelled') stoppedBy = 'cancelled';
      else if (message === 'lease_lost') stoppedBy = 'lease_lost';
      else if (!delivering && /\b(?:timed out|timeout)\b/i.test(message)) stoppedBy = 'timeout';
    }
    if ((error as { code?: string }).code === 'CHECKPOINT_INVALID') {
      journal.phase = 'blocked'; journal.error = message; await saveJournal(journal);
      await client.completeTask(config.runtimeToken, task.id, { runId: run.id, status: 'failed', completionKey: `integrity-${run.id}`, failureCode: 'execution_failed', failureReason: message });
      return { status: 'failed', taskId: task.id, failureReason: message };
    }
    if (journal.execution && !stoppedBy) {
      journal.error = message; await saveJournal(journal);
      return { status: 'interrupted', taskId: task.id, failureReason: `Output checkpoint retained for idempotent delivery recovery (${message}).` };
    }
    if (stoppedBy === 'lease_lost') { journal.error = message; await saveJournal(journal); return { status: 'interrupted', taskId: task.id, failureReason: 'Lease lost; process stopped and local files retained.' }; }
    const status = stoppedBy === 'cancelled' ? 'cancelled' : 'failed';
    journal.phase = journal.execution ? 'blocked' : 'failed'; journal.error = message; await saveJournal(journal);
    try {
      if (status === 'cancelled') await client.completeTask(config.runtimeToken, task.id, { runId: run.id, status, completionKey: `cancel-${run.id}`, failureReason: 'Cancelled by the user.' });
      else await client.completeTask(config.runtimeToken, task.id, { runId: run.id, status, completionKey: `failure-${run.id}`, failureCode: String(stoppedBy) === 'timeout' ? 'timeout' : 'execution_failed', failureReason: message.slice(0, 2000) });
    } catch { return { status: 'interrupted', taskId: task.id, failureReason: 'Failure acknowledgement interrupted; files retained and no automatic replay.' }; }
    return { status, taskId: task.id, failureReason: message };
  } finally { clearTimeout(timeout); clearInterval(timer); clearTimeout(watchdog); options.signal?.removeEventListener('abort', outerAbort); }
}

async function finishJournal(config: RuntimeConfig, client: RuntimeApiClient, journal: TaskJournal, heartbeatMs = 10000, initialLeaseMs?: number): Promise<RuntimeTickResult> {
  // Start from the finalizing lease the server just granted (10 min) instead of a blind 90 s, so a congested
  // uplink that delays one renewal does not abort an upload that is still making progress.
  const seedLeaseMs = initialLeaseMs !== undefined && initialLeaseMs > 5000 ? initialLeaseMs : 90000;
  const controller = new AbortController(); let renewing = false; let deadline = Date.now() + seedLeaseMs;
  let watchdog = setTimeout(() => controller.abort(new Error('lease_lost')), Math.max(1000, seedLeaseMs - 1000));
  const timer = setInterval(() => {
    if (Date.now() >= deadline) controller.abort(new Error('lease_lost'));
    if (!client.renewTaskLease || renewing) return;
    renewing = true;
    void (async () => {
      try {
        await client.heartbeat(config.runtimeToken);
        const lease = await client.renewTaskLease!(config.runtimeToken, journal.task.id, { runId: journal.run.id, phase: 'finalizing' });
        if (lease.cancelRequested) controller.abort(new Error('cancelled'));
        else if (lease.leaseExpiresAt) { deadline = lease.leaseDurationMs !== undefined ? Date.now() + lease.leaseDurationMs : new Date(lease.leaseExpiresAt).getTime(); clearTimeout(watchdog); watchdog = setTimeout(() => controller.abort(new Error('lease_lost')), Math.max(1, deadline - Date.now() - 1000)); }
      } catch (error) { if (error instanceof RuntimeClientError && error.statusCode < 500) controller.abort(new Error('lease_lost')); }
      finally { renewing = false; }
    })();
  }, heartbeatMs);
  try {
  const execution = journal.execution!;
  const manifest: Array<Record<string, unknown>> = [];
  const sourceJournal = journal.sourceTaskId ? await readJournal(journal.sourceTaskId) : null;
  await client.appendEvent(config.runtimeToken, journal.task.id, { runId: journal.run.id, level: 'info', message: execution.eventMessage });
  const listed=execution.artifacts??[];
  const unordered = journal.task.kind === 'project_copilot' ? [] : listed.some(item=>item.filename===execution.artifact.filename&&item.kind===execution.artifact.kind)?listed:[execution.artifact,...listed];
  // Deliver what the reviewer needs first: small records, then preview, final video, and bulky editable projects last.
  const deliveryRank = (output: typeof unordered[number]) => {
    const role = String((output.metadata?.production as { role?: unknown } | undefined)?.role ?? '');
    return role === 'editable_project' ? 3 : role === 'final_video' ? 2 : role === 'preview' ? 1 : 0;
  };
  const outputs = unordered.map((output, index) => ({ output, index }))
    .sort((a, b) => deliveryRank(a.output) - deliveryRank(b.output) || a.index - b.index)
    .map(item => item.output);
  const reportDelivery = (itemId: string, kind: string, label: string, status: 'running' | 'completed') =>
    client.appendEvent(config.runtimeToken, journal.task.id, {
      runId: journal.run.id,
      level: 'info',
      message: label,
      metadata: { progress: true, category: 'plan', kind, itemId, label, status }
    }).catch(() => undefined);
  if (outputs.length > 0) {
    await reportDelivery('artifact_upload', 'artifact_upload', `正在校验并上传交付产物（0/${outputs.length} 项 · 0%）。`, 'running');
  }
  for (const [outputIndex, output] of outputs.entries()) {
    controller.signal.throwIfAborted();
    const binaryManifest = output.metadata?.production ?? output.metadata?.referenceExtraction;
    if (output.localFilePath && binaryManifest) {
      const actual = createHash('sha256').update(await readFile(output.localFilePath)).digest('hex');
      if (actual !== (binaryManifest as Record<string, unknown>).sha256) throw Object.assign(new Error('Checkpoint artifact checksum mismatch. Original files were retained.'), { code: 'CHECKPOINT_INVALID' });
    }
    const basePct = Math.min(99, Math.round((outputIndex / Math.max(1, outputs.length)) * 100));
    const sizeLabel = output.byteSize >= 1024 * 1024
      ? `${(output.byteSize / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(output.byteSize / 1024))} KB`;
    void reportDelivery(
      'artifact_upload',
      'artifact_upload',
      `正在上传产物（${outputIndex + 1}/${outputs.length}）：${output.filename}（${sizeLabel}）· ${basePct}%`,
      'running'
    );
    const artifact = await materializeRuntimeArtifact(journal.task, output, execution.result);
    const legacyKey=createHash('sha256').update(JSON.stringify([artifact.filename,artifact.kind,artifact.byteSize,artifact.metadata?.production])).digest('hex');
    const clientKey=artifact.metadata?.referenceExtraction&&journal.uploaded?.[legacyKey]?legacyKey:
      createHash('sha256').update(JSON.stringify([artifact.filename,artifact.kind,artifact.byteSize,artifact.metadata?.production??artifact.metadata?.referenceExtraction])).digest('hex');
    const created = await client.appendArtifact(config.runtimeToken, journal.task.id, { runId: journal.run.id, ...artifact, clientKey,
      metadata: { ...artifact.metadata, lineage: { rootTaskId: journal.task.rootTaskId ?? journal.task.id, retryOfTaskId: journal.task.retryOfTaskId ?? null,
        sourceTaskId: journal.sourceTaskId ?? journal.task.id, sourceRunId: journal.sourceRunId ?? journal.run.id, sourceArtifactId: sourceJournal?.uploaded?.[clientKey] ?? sourceJournal?.uploaded?.[legacyKey] ?? null } } }) as { id: string } | undefined;
    // Persist the committed metadata ID before binary transport can lose its response.
    // This map tracks lineage; uploads are always retried and never skipped from it.
    journal.uploaded ??= {}; journal.uploaded[clientKey] = created?.id ?? clientKey; await saveJournal(journal);
    if (binaryManifest) {
      if (!client.uploadArtifactContent || !output.localFilePath || !created?.id) throw new Error('Recipe artifacts require binary upload support.');
      await client.uploadArtifactContent(
        config.runtimeToken,
        journal.task.id,
        created.id,
        output.localFilePath,
        controller.signal,
        ({ uploadedBytes, totalBytes, chunkIndex, chunkTotal }) => {
          const pct = Math.min(100, Math.round((uploadedBytes / Math.max(1, totalBytes)) * 100));
          const mbDone = (uploadedBytes / (1024 * 1024)).toFixed(1);
          const mbTotal = (totalBytes / (1024 * 1024)).toFixed(1);
          void reportDelivery(
            'artifact_upload',
            'artifact_upload',
            `正在上传 ${output.filename}（${outputIndex + 1}/${outputs.length}）· ${pct}%（${mbDone}/${mbTotal} MB，分片 ${chunkIndex + 1}/${chunkTotal}）`,
            'running'
          );
        }
      );
      if(output.metadata?.production)manifest.push({ artifactId: created.id, ...(output.metadata.production as Record<string, unknown>) });
    }
  }
  if (outputs.length > 0) {
    await reportDelivery('artifact_upload', 'artifact_upload', `全部 ${outputs.length} 项交付产物已上传完成。`, 'completed');
  }
  await reportDelivery('task_finalize', 'task_finalize', '正在提交成片记录并写入项目库。', 'running');
  const result = { ...execution.result, ...(manifest.length ? { manifest } : {}), recovery: { sourceTaskId: journal.sourceTaskId ?? journal.task.id, executionReplayed: false } };
  await client.completeTask(config.runtimeToken, journal.task.id, { runId: journal.run.id, status: 'completed', completionKey: `completion-${journal.run.id}`, result });
  journal.phase = 'done'; await saveJournal(journal);
  return { status: 'completed', taskId: journal.task.id };
  } finally { clearInterval(timer); clearTimeout(watchdog); }
}

function mergeRuntimeCapabilities(
  configuredCapabilities: string[],
  providerManifest: RuntimeProviderManifestEntry[]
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

export async function runRuntimeLoop(
  config: RuntimeConfig,
  options: RuntimeLoopOptions = {}
): Promise<RuntimeLoopResult> {
  const intervalMs = options.intervalMs ?? 1000;
  const idleIntervalMs = options.idleIntervalMs ?? 5000;
  const maxTicks = options.maxTicks ?? Number.POSITIVE_INFINITY;
  const logger = options.logger ?? console;
  const result: RuntimeLoopResult = {
    ticks: 0,
    idle: 0,
    completed: 0,
    failed: 0,
    interrupted: 0,
    cancelled: 0,
    aborted: false
  };

  const workerCount = options.workerCount ?? (Number.isFinite(maxTicks) ? 1 : 3);
  const unlock = await acquireRuntimeLock(config.runtimeId);
  if (!unlock) {
    logger.log(`runtime ${config.runtimeId} is already active in another process`);
    return result;
  }

  let journalRecovered = false;
  async function runWorker(workerIndex: number) {
    if (workerIndex > 0) await sleep(workerIndex * 250, options.signal);
    while (!options.signal?.aborted && result.ticks < maxTicks) {
      let tick: RuntimeTickResult;
      const shouldRecoverJournals = workerIndex === 0 && !journalRecovered;
      try {
        tick = await runOwnedTick(config, {
          ...options,
          skipJournalRecovery: !shouldRecoverJournals
        });
        if (shouldRecoverJournals && tick.status !== 'interrupted') journalRecovered = true;
        // If any worker hits a transient delivery interruption, re-enable journal recovery so worker 0
        // resumes uploading the saved checkpoint on the next tick instead of leaving it stranded forever.
        if (tick.status === 'interrupted') journalRecovered = false;
        result.ticks += 1;
      } catch (error) {
        if (!isRetryableRuntimeLoopError(error)) {
          throw error;
        }

        result.ticks += 1;
        logger.error(`runtime API temporarily unavailable: ${formatErrorMessage(error)}`);
        await sleep(idleIntervalMs, options.signal);
        continue;
      }

      if (tick.status === 'idle') {
        result.idle += 1;
        if (workerIndex === 0) logger.log('no pending runtime task');
        await sleep(idleIntervalMs, options.signal);
        continue;
      }

      if (tick.status === 'completed') {
        result.completed += 1;
        logger.log(`completed runtime task ${tick.taskId}`);
        await sleep(intervalMs, options.signal);
        continue;
      }

      if (tick.status === 'cancelled') result.cancelled += 1;
      else if (tick.status === 'interrupted') result.interrupted += 1;
      else result.failed += 1;
      logger.error(`${tick.status} runtime task ${tick.taskId}: ${tick.failureReason}`);
      await sleep(tick.status === 'interrupted' ? idleIntervalMs : intervalMs, options.signal);
    }
  }

  try {
    await Promise.all(Array.from({ length: workerCount }, (_, index) => runWorker(index)));
  } finally {
    await unlock();
  }

  result.aborted = Boolean(options.signal?.aborted);
  return result;
}

function isRetryableRuntimeLoopError(error: unknown) {
  if (error instanceof RuntimeClientError) {
    return error.statusCode === 408 || error.statusCode === 429 || error.statusCode >= 500;
  }

  return error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError');
}

function formatErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown runtime API error.';
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const timeout = setTimeout(finish, ms);
    signal?.addEventListener('abort', finish, { once: true });

    function finish() {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', finish);
      resolve();
    }
  });
}
