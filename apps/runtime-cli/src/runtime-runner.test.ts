import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readJournal, saveJournal } from './task-journal.js';

import type { RuntimeConfig } from './config.js';
import { RuntimeClientError, type RuntimeProviderManifestEntry } from './runtime-client.js';
import { leaseExpiredAt, runRuntimeLoop, runRuntimeTick, type RuntimeApiClient } from './runtime-runner.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-runner-'));
const previousArtifactsDir = process.env.MAXSOCIAL_RUNTIME_ARTIFACTS;
process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = tempDir;

const config: RuntimeConfig = {
  apiUrl: 'http://localhost:4000',
  runtimeToken: 'mrt_test',
  runtimeId: 'runtime_1',
  workspaceId: 'workspace_1',
  name: 'Runtime Test',
  capabilities: ['mock_media_render']
};

class IdleClient implements RuntimeApiClient {
  heartbeats = 0;
  providerIds: string[] = [];

  async heartbeat(
    _runtimeToken: string,
    _capabilities?: string[],
    providers: RuntimeProviderManifestEntry[] = []
  ) {
    this.heartbeats += 1;
    this.providerIds = providers.map((provider) => provider.providerId);
  }

  async claimTask() {
    return { task: null, run: null };
  }

  async appendEvent() {
    throw new Error('appendEvent should not run for idle ticks');
  }

  async appendArtifact() {
    throw new Error('appendArtifact should not run for idle ticks');
  }

  async completeTask() {
    throw new Error('completeTask should not run for idle ticks');
  }
}

class CompletingClient implements RuntimeApiClient {
  events = 0;
  eventMessages: string[] = [];
  artifacts = 0;
  completions: string[] = [];

  async heartbeat() {}

  async claimTask() {
    return {
      task: {
        id: 'task_1',
        workspaceId: config.workspaceId,
        kind: 'mock_media_render',
        input: { brief: 'test' },
        status: 'running'
      },
      run: { id: 'run_1', status: 'running' }
    };
  }

  async appendEvent(_runtimeToken: string, _taskId: string, input: { message: string }) {
    this.events += 1;
    this.eventMessages.push(input.message);
  }

  async appendArtifact() {
    this.artifacts += 1;
  }

  async completeTask(_runtimeToken: string, _taskId: string, input: { status: string }) {
    this.completions.push(input.status);
  }
}

class RecoveringClient extends IdleClient {
  attempts = 0;

  override async heartbeat(
    runtimeToken: string,
    capabilities?: string[],
    providers: RuntimeProviderManifestEntry[] = []
  ) {
    this.attempts += 1;
    if (this.attempts === 1) {
      throw new TypeError('fetch failed');
    }
    if (this.attempts === 2) {
      throw new DOMException('The operation timed out', 'TimeoutError');
    }
    await super.heartbeat(runtimeToken, capabilities, providers);
  }
}

class UnauthorizedClient extends IdleClient {
  override async heartbeat() {
    throw new RuntimeClientError('Invalid runtime token.', 401, null);
  }
}

const idleClient = new IdleClient();
const loop = await runRuntimeLoop(config, {
  client: idleClient,
  providerManifest: [
    {
      providerId: 'doubao_voice',
      capabilities: ['voiceover'],
      configured: true,
      credentialMode: 'local_env',
      credentialEnv: 'DOUBAO_API_KEY',
      credentialAvailable: false,
      settingKeys: ['speaker']
    }
  ],
  maxTicks: 2,
  intervalMs: 0,
  idleIntervalMs: 0,
  logger: { log() {}, error() {} }
});

assert.equal(loop.ticks, 2);
assert.equal(loop.idle, 2);
assert.equal(loop.completed, 0);
assert.equal(idleClient.heartbeats, 2);
assert.deepEqual(idleClient.providerIds, ['doubao_voice']);

const recoveringClient = new RecoveringClient();
const retryLogs: string[] = [];
const recoverySignal = new AbortController().signal;
const recoveredLoop = await runRuntimeLoop(config, {
  client: recoveringClient,
  providerManifest: [],
  maxTicks: 3,
  intervalMs: 0,
  idleIntervalMs: 1,
  signal: recoverySignal,
  logger: { log() {}, error(message) { retryLogs.push(message); } }
});

assert.equal(recoveredLoop.ticks, 3);
assert.equal(recoveredLoop.idle, 1);
assert.equal(recoveringClient.attempts, 3);
assert.equal(retryLogs.length, 2);
assert.ok(retryLogs.every(message => message.includes('temporarily unavailable')));
assert.equal(getEventListeners(recoverySignal, 'abort').length, 0);

await assert.rejects(
  runRuntimeLoop(config, {
    client: new UnauthorizedClient(),
    providerManifest: [],
    maxTicks: 1,
    intervalMs: 0,
    idleIntervalMs: 0,
    logger: { log() {}, error() {} }
  }),
  /Invalid runtime token/
);

const completingClient = new CompletingClient();
const tick = await runRuntimeTick(config, { client: completingClient, providerManifest: [] });

assert.deepEqual(tick, { status: 'completed', taskId: 'task_1' });
assert.ok(completingClient.events >= 2);
assert.ok(completingClient.eventMessages.some((message) => message.includes('Runtime task execution started')));
assert.equal(completingClient.artifacts, 1);
assert.deepEqual(completingClient.completions, ['completed']);

let copilotArtifactAttempts = 0;
const copilotClient: RuntimeApiClient = {
  heartbeat: async () => undefined,
  claimTask: async () => ({
    task: { id: 'copilot_task', workspaceId: config.workspaceId, kind: 'project_copilot', input: {}, status: 'running' },
    run: { id: 'copilot_run', status: 'running' }
  }),
  appendEvent: async () => undefined,
  appendArtifact: async () => { copilotArtifactAttempts++; throw new Error('Copilot artifacts are forbidden.'); },
  completeTask: async () => undefined
};
const copilotTick = await runRuntimeTick(config, {
  client: copilotClient,
  providerManifest: [],
  execute: async () => ({
    eventMessage: 'Copilot completed.',
    artifact: { kind: 'report', filename: 'copilot.json', contentType: 'application/json', byteSize: 0 },
    result: { displayText: 'Ready.', model: 'test-model' }
  })
});
assert.deepEqual(copilotTick, { status: 'completed', taskId: 'copilot_task' });
assert.equal(copilotArtifactAttempts, 0);

// Provider shutdown can surface verbose stderr even when the runtime has already
// received cancellation. The acknowledgement must still fit the API contract.
let cancellationTestStarted = false;
const acknowledgements: Array<Parameters<RuntimeApiClient['completeTask']>[2]> = [];
const cancellingClient: RuntimeApiClient = {
  ...copilotClient,
  claimTask: async () => ({
    task: { id: 'cancel_copilot', workspaceId: config.workspaceId, kind: 'project_copilot', input: {}, status: 'running' },
    run: { id: 'cancel_copilot_run', status: 'running' }
  }),
  renewTaskLease: async () => {
    const cancelRequested = cancellationTestStarted;
    return { status: cancelRequested ? 'cancel_requested' : 'running', cancelRequested, leaseExpiresAt: null, phase: 'executing' };
  },
  completeTask: async (_token, _id, input) => { acknowledgements.push(input); }
};
const cancelled = await runRuntimeTick(config, {
  client: cancellingClient, providerManifest: [], leaseHeartbeatMs: 5, executionTimeoutMs: 1000,
  execute: async (_task, options) => new Promise((_, reject) => {
    assert.ok(options?.signal);
    options.signal.addEventListener('abort', () => reject(new Error('provider timeout log: ' + 'x'.repeat(4000))), { once: true });
    cancellationTestStarted = true;
  })
});
assert.equal(cancelled.status, 'cancelled');
assert.deepEqual(acknowledgements, [{
  runId: 'cancel_copilot_run', status: 'cancelled', completionKey: 'cancel-cancel_copilot_run',
  failureReason: 'Cancelled by the user.'
}]);

// The API may commit a binary upload while its response is lost. Preserve the
// already-created artifact ID before upload, so a new checkpoint attempt retains lineage.
const output = join(tempDir, 'lineage-output.mp4');
const bytes = Buffer.from('controlled unit-test bytes'); await writeFile(output, bytes);
let executionCount = 0;
const lostUploadClient: RuntimeApiClient = {
  heartbeat: async () => undefined,
  claimTask: async () => ({ task: { id: 'lost_upload', workspaceId: config.workspaceId, kind: 'render', input: {}, status: 'running' }, run: { id: 'lost_run', status: 'running' } }),
  appendEvent: async () => undefined,
  appendArtifact: async () => ({ id: 'original_artifact' }),
  uploadArtifactContent: async () => { throw new TypeError('Upload committed; response lost'); },
  completeTask: async () => { throw new Error('Cannot complete before upload acknowledgement'); }
};
const lost = await runRuntimeTick(config, { client: lostUploadClient, providerManifest: [], execute: async () => {
  executionCount++;
  return { eventMessage: 'Computed', artifact: { kind: 'video', filename: 'final.mp4', contentType: 'video/mp4', byteSize: bytes.length, localFilePath: output,
    metadata: { production: { role: 'final_video', dryRun: false, sha256: createHash('sha256').update(bytes).digest('hex') } } }, result: { dryRun: false } };
} });
assert.equal(lost.status, 'interrupted');
const retained = (await readJournal('lost_upload'))!;
assert.deepEqual(Object.values(retained.uploaded ?? {}), ['original_artifact']);
// Model the original being superseded: it remains retained, never replayed.
retained.phase = 'blocked'; await saveJournal(retained);
let sourceArtifactId: unknown;
const retryClient: RuntimeApiClient = {
  ...lostUploadClient,
  claimTask: async () => ({ task: { id: 'checkpoint_retry', workspaceId: config.workspaceId, kind: 'render', input: {}, status: 'running', retryOfTaskId: 'lost_upload', rootTaskId: 'lost_upload', retryMode: 'checkpoint', attempt: 2 }, run: { id: 'retry_run', status: 'running' } }),
  appendArtifact: async (_token, _id, input) => { sourceArtifactId = (input.metadata?.lineage as Record<string, unknown>)?.sourceArtifactId; return { id: 'retry_artifact' }; },
  uploadArtifactContent: async () => undefined,
  completeTask: async () => undefined
};
const checkpointRetry = await runRuntimeTick(config, { client: retryClient, providerManifest: [], execute: async () => { throw new Error('Checkpoint retry must not execute'); } });
assert.equal(checkpointRetry.status, 'completed'); assert.equal(executionCount, 1);
assert.equal(sourceArtifactId, 'original_artifact');

// Reference analysis has its own bounded manifest. Transport must upload its real
// bytes and must retain the primary report even when additional artifacts exist.
const referenceUploaded:string[]=[];
const referenceClient:RuntimeApiClient={...retryClient,
  claimTask:async()=>({task:{id:'reference_upload',workspaceId:config.workspaceId,kind:'local_cli_agent',input:{},status:'running'},run:{id:'reference_run',status:'running'}}),
  appendArtifact:async(_token,_id,input)=>({id:input.filename}),
  uploadArtifactContent:async(_token,_task,id)=>{referenceUploaded.push(id);}
};
const referenceOutput=(role:string)=>({kind:'report',filename:role+'.json',contentType:'application/json',byteSize:bytes.length,localFilePath:output,
  metadata:{referenceExtraction:{id:'reference-a',role,sha256:createHash('sha256').update(bytes).digest('hex')}}});
const reference=await runRuntimeTick(config,{client:referenceClient,providerManifest:[],execute:async()=>({eventMessage:'reference done',
  artifact:referenceOutput('breakdown'),artifacts:[referenceOutput('review')],result:{}})});
assert.equal(reference.status,'completed');
assert.deepEqual(referenceUploaded,['breakdown.json','review.json']);

// Dual-lane loop concurrency: while worker 0 holds a slow render task, worker 1 must claim and finish
// a project_copilot task concurrently instead of getting blocked by the process-level runtime lock.
{
  const pendingTasks = [
    { id: 'slow_render', workspaceId: config.workspaceId, kind: 'render', input: {}, status: 'running' as const },
    { id: 'fast_copilot', workspaceId: config.workspaceId, kind: 'project_copilot', input: {}, status: 'running' as const }
  ];
  let releaseRender!: () => void;
  const renderGate = new Promise<void>((resolve) => { releaseRender = resolve; });
  let copilotFinishedWhileRenderRunning = false;
  let renderInFlight = false;
  const loopController = new AbortController();
  const concurrentClient: RuntimeApiClient = {
    heartbeat: async () => undefined,
    claimTask: async () => {
      const next = pendingTasks.shift();
      return next ? { task: next, run: { id: `run_${next.id}`, status: 'running' } } : { task: null, run: null };
    },
    appendEvent: async () => undefined,
    appendArtifact: async () => ({ id: 'art_concurrent' }),
    completeTask: async (_token, taskId) => {
      if (taskId === 'fast_copilot') {
        copilotFinishedWhileRenderRunning = renderInFlight;
        releaseRender();
      }
      if (taskId === 'slow_render') loopController.abort();
    }
  };
  const loopSummary = await runRuntimeLoop(config, {
    client: concurrentClient,
    providerManifest: [],
    workerCount: 2,
    intervalMs: 10,
    idleIntervalMs: 20,
    signal: loopController.signal,
    logger: { log: () => undefined, error: () => undefined },
    execute: async (task) => {
      if (task.id === 'slow_render') {
        renderInFlight = true;
        await renderGate;
        renderInFlight = false;
      }
      return {
        eventMessage: 'ok',
        artifact: { kind: 'mock', filename: `${task.id}.txt`, contentType: 'text/plain', byteSize: 2, contentBase64: Buffer.from('ok').toString('base64') },
        result: { dryRun: true }
      };
    }
  });
  assert.equal(copilotFinishedWhileRenderRunning, true, 'project_copilot must complete concurrently while render is in flight');
  assert.equal(loopSummary.completed, 2);
}

if (previousArtifactsDir === undefined) {
  delete process.env.MAXSOCIAL_RUNTIME_ARTIFACTS;
} else {
  process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = previousArtifactsDir;
}
await rm(tempDir, { recursive: true, force: true });

console.log('runtime runner tests passed');

// A transient API outage must not abort an in-flight task: the API can restart while a long render runs.
assert.equal(leaseExpiredAt({ now: 100, deadline: 200, apiDownSince: null, graceMs: 5000 }), false, 'before the deadline');
assert.equal(leaseExpiredAt({ now: 200, deadline: 200, apiDownSince: null, graceMs: 5000 }), true, 'expired without an outage');
assert.equal(leaseExpiredAt({ now: 300, deadline: 200, apiDownSince: 250, graceMs: 5000 }), false, 'within the outage grace');
assert.equal(leaseExpiredAt({ now: 5300, deadline: 200, apiDownSince: 250, graceMs: 5000 }), true, 'grace exhausted');
assert.equal(leaseExpiredAt({ now: 300, deadline: 200, apiDownSince: 250, graceMs: 0 }), true, 'no grace');
console.log('runtime-runner lease grace tests passed');
