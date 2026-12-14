const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }

  return body;
}

async function requestRaw(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null
  };
}

async function register() {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Local Runtime Smoke',
      email: `local-runtime-${id}@example.com`,
      password,
      workspaceName: 'Local Runtime Workspace'
    })
  });
}

const owner = await register();
const ownerHeaders = { authorization: `Bearer ${owner.token}` };

const runtimeRegistration = await request('/agent-runtimes', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: 'Smoke Local Runtime',
    provider: 'local-mock',
    capabilities: ['mock_media_render', 'voiceover', 'render', 'media_pipeline']
  })
});

if (!runtimeRegistration.token?.startsWith('mrt_')) {
  throw new Error('runtime registration did not return a runtime token');
}

console.log('registered local runtime');

const runtimeHeaders = { authorization: `Bearer ${runtimeRegistration.token}` };

const heartbeat = await request('/runtime/heartbeat', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    capabilities: ['mock_media_render', 'voiceover', 'render', 'media_pipeline'],
    providers: [
      {
        providerId: 'doubao_voice',
        capabilities: ['voiceover'],
        configured: true,
        credentialMode: 'local_env',
        credentialEnv: 'DOUBAO_API_KEY',
        credentialAvailable: false,
        settingKeys: ['format', 'speaker']
      },
      {
        providerId: 'hyperframes',
        capabilities: ['render'],
        configured: true,
        credentialMode: 'none',
        settingKeys: ['outputPath']
      },
      {
        providerId: 'openmontage',
        capabilities: ['media_pipeline'],
        configured: true,
        credentialMode: 'none',
        settingKeys: ['outputDir']
      }
    ]
  })
});

if (heartbeat.status !== 'online') {
  throw new Error('runtime heartbeat did not mark runtime online');
}

console.log('runtime heartbeat accepted');

const readiness = await request(`/workspaces/${owner.workspaceId}/local-runtime-readiness`, {
  headers: ownerHeaders
});

const doubaoProvider = readiness.providerCoverage?.find((provider) => provider.providerId === 'doubao_voice');
const hyperframesProvider = readiness.providerCoverage?.find((provider) => provider.providerId === 'hyperframes');
const openMontageProvider = readiness.providerCoverage?.find((provider) => provider.providerId === 'openmontage');
const readinessText = JSON.stringify(readiness);

if (
  !doubaoProvider?.configured ||
  doubaoProvider.credentialEnv !== 'DOUBAO_API_KEY' ||
  doubaoProvider.credentialAvailable !== false ||
  !doubaoProvider.settingKeys.includes('speaker') ||
  !hyperframesProvider?.configured ||
  hyperframesProvider.credentialMode !== 'none' ||
  !openMontageProvider?.configured ||
  openMontageProvider.credentialMode !== 'none' ||
  !readiness.capabilityCoverage?.media_pipeline ||
  readinessText.includes('secret-smoke-doubao-value')
) {
  throw new Error('local runtime readiness did not expose safe provider pointer coverage');
}

console.log('runtime readiness exposes provider pointer coverage');

const topic = await request('/topics', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    title: 'Runtime asset import topic',
    angle: 'Show local runtime outputs as project assets.',
    category: 'Runtime',
    sourceType: 'manual',
    targetPlatforms: ['telegram']
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    topicId: topic.id,
    title: 'Runtime asset import project',
    brief: 'Import runtime artifact metadata into the project asset list.'
  })
});

console.log('created project for runtime asset import');

const task = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    kind: 'mock_media_render',
    input: {
      brief: 'Create a mock vertical short asset for smoke testing.',
      expectedOutput: 'mock-report.json'
    }
  })
});

if (task.status !== 'pending') {
  throw new Error('created task was not pending');
}

console.log('created mock media task');

const claim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (claim.task?.id !== task.id || !claim.run?.id) {
  throw new Error('runtime did not claim the expected task');
}

console.log('runtime claimed task');

await request(`/runtime/tasks/${task.id}/events`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    level: 'info',
    message: 'Mock executor rendered metadata.',
    metadata: { step: 'mock-render' }
  })
});

console.log('runtime appended event');

const artifact = await request(`/runtime/tasks/${task.id}/artifacts`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    kind: 'mock',
    filename: 'mock-report.json',
    contentType: 'application/json',
    byteSize: 42,
    metadata: { renderer: 'local-mock' }
  })
});

if (artifact.filename !== 'mock-report.json') {
  throw new Error('artifact metadata was not recorded');
}

console.log('runtime appended artifact');

const completed = await request(`/runtime/tasks/${task.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    status: 'completed',
    result: {
      summary: 'Mock render complete.',
      artifacts: [artifact.id]
    }
  })
});

if (completed.status !== 'completed' || completed.artifacts.length !== 1) {
  throw new Error('completed task did not include artifact');
}

console.log('runtime completed task');

const duplicateCompletion = await requestRaw(`/runtime/tasks/${task.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    status: 'failed',
    failureReason: 'Smoke test duplicate completion must not overwrite a terminal task.'
  })
});

if (duplicateCompletion.status !== 400) {
  throw new Error('terminal runtime task accepted a duplicate completion');
}

console.log('terminal runtime task rejected duplicate completion');

const terminalEventAppend = await requestRaw(`/runtime/tasks/${task.id}/events`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    level: 'info',
    message: 'Smoke test terminal event must be rejected.',
    metadata: { staleCallback: true }
  })
});

if (terminalEventAppend.status !== 400) {
  throw new Error('terminal runtime task accepted a stale event');
}

const terminalArtifactAppend = await requestRaw(`/runtime/tasks/${task.id}/artifacts`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    kind: 'mock',
    filename: 'late-mock-report.json',
    contentType: 'application/json',
    byteSize: 12,
    metadata: { staleCallback: true }
  })
});

if (terminalArtifactAppend.status !== 400) {
  throw new Error('terminal runtime task accepted a stale artifact');
}

console.log('terminal runtime task rejected stale event and artifact appends');

const tasks = await request(`/workspaces/${owner.workspaceId}/agent-tasks`, {
  headers: ownerHeaders
});

if (!tasks.some((item) => item.id === task.id && item.status === 'completed')) {
  throw new Error('workspace task list did not expose completed runtime task');
}

console.log('workspace task list includes completed task');

const projectWithAssets = await request(
  `/workspaces/${owner.workspaceId}/content-projects/${project.id}`,
  {
    headers: ownerHeaders
  }
);
const importedRuntimeAsset = projectWithAssets.assets?.find(
  (asset) =>
    asset.source === 'local_runtime' &&
    asset.agentTaskId === task.id &&
    asset.agentArtifactId === artifact.id &&
    asset.filename === 'mock-report.json' &&
    asset.kind === 'mock' &&
    asset.storageMode === 'metadata_only' &&
    asset.metadata?.runtimeId === runtimeRegistration.runtime.id
);

if (!importedRuntimeAsset) {
  throw new Error('completed runtime artifact was not imported as a project asset');
}

const importedRuntimeAssetCount = projectWithAssets.assets?.filter(
  (asset) => asset.source === 'local_runtime' && asset.agentArtifactId === artifact.id
).length;

if (importedRuntimeAssetCount !== 1) {
  throw new Error('duplicate completion created duplicate project assets');
}

console.log('runtime artifact imported as project asset');

const diagnostics = await request(`/workspaces/${owner.workspaceId}/agent-tasks/${task.id}/diagnostics`, {
  headers: ownerHeaders
});

if (
  diagnostics.provider !== 'agent_task_diagnostics' ||
  diagnostics.task?.id !== task.id ||
  diagnostics.task?.status !== 'completed' ||
  !diagnostics.runtime?.id ||
  !diagnostics.checks?.some((check) => check.id === 'task_completed' && check.status === 'passed') ||
  !diagnostics.checks?.some((check) => check.id === 'artifact_available' && check.status === 'passed') ||
  !diagnostics.timeline?.some((event) => event.message === 'Mock executor rendered metadata.') ||
  !diagnostics.artifacts?.some((item) => item.filename === 'mock-report.json') ||
  JSON.stringify(diagnostics).includes(runtimeRegistration.token)
) {
  throw new Error('agent task diagnostics did not expose safe task recovery context');
}

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Runtime Diagnostics Outsider',
    email: `local-runtime-outsider-${id}@example.com`,
    password,
    workspaceName: 'Runtime Diagnostics Outsider Workspace'
  })
});

const outsiderDiagnostics = await requestRaw(
  `/workspaces/${owner.workspaceId}/agent-tasks/${task.id}/diagnostics`,
  {
    headers: { authorization: `Bearer ${outsider.token}` }
  }
);

if (outsiderDiagnostics.status !== 403) {
  throw new Error('outsider could read agent task diagnostics');
}

const outsiderProject = await requestRaw(
  `/workspaces/${owner.workspaceId}/content-projects/${project.id}`,
  {
    headers: { authorization: `Bearer ${outsider.token}` }
  }
);

if (outsiderProject.status !== 403) {
  throw new Error('outsider could read project assets imported from runtime artifacts');
}

console.log('agent task diagnostics expose safe recovery context');

const concurrentTask = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    kind: 'mock_media_render',
    input: {
      brief: 'Race two terminal callbacks against the same local runtime task.',
      expectedOutput: 'race-report.json'
    }
  })
});

const concurrentClaim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (concurrentClaim.task?.id !== concurrentTask.id || !concurrentClaim.run?.id) {
  throw new Error('runtime did not claim the concurrent completion task');
}

await request(`/runtime/tasks/${concurrentTask.id}/artifacts`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: concurrentClaim.run.id,
    kind: 'mock',
    filename: 'race-report.json',
    contentType: 'application/json',
    byteSize: 28,
    metadata: { renderer: 'local-race-smoke' }
  })
});

const concurrentCompletions = await Promise.all([
  requestRaw(`/runtime/tasks/${concurrentTask.id}/complete`, {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({
      runId: concurrentClaim.run.id,
      status: 'completed',
      result: { summary: 'First concurrent completion should win.' }
    })
  }),
  requestRaw(`/runtime/tasks/${concurrentTask.id}/complete`, {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({
      runId: concurrentClaim.run.id,
      status: 'completed',
      result: { summary: 'Second concurrent completion should be rejected.' }
    })
  })
]);

const concurrentSuccessCount = concurrentCompletions.filter(
  (response) => response.status >= 200 && response.status < 300
).length;
const concurrentRejectedCount = concurrentCompletions.filter((response) => [400, 409].includes(response.status)).length;

if (concurrentSuccessCount !== 1 || concurrentRejectedCount !== 1) {
  throw new Error(
    `concurrent runtime completions were not serialized to one success: ${concurrentCompletions
      .map((response) => response.status)
      .join(', ')}`
  );
}

console.log('concurrent runtime completions serialized to one terminal transition');

const appendRaceTask = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    kind: 'mock_media_render',
    input: {
      brief: 'Race terminal completion against runtime event and artifact appends.',
      expectedOutput: 'append-race-report.json'
    }
  })
});

const appendRaceClaim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (appendRaceClaim.task?.id !== appendRaceTask.id || !appendRaceClaim.run?.id) {
  throw new Error('runtime did not claim the append race task');
}

const appendRaceRequests = [
  requestRaw(`/runtime/tasks/${appendRaceTask.id}/complete`, {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({
      runId: appendRaceClaim.run.id,
      status: 'completed',
      result: { summary: 'Append race completion should set the terminal boundary.' }
    })
  }),
  ...Array.from({ length: 12 }, (_item, index) =>
    requestRaw(`/runtime/tasks/${appendRaceTask.id}/events`, {
      method: 'POST',
      headers: runtimeHeaders,
      body: JSON.stringify({
        runId: appendRaceClaim.run.id,
        level: 'info',
        message: `Append race event ${index}`,
        metadata: { appendRace: true, index }
      })
    })
  ),
  ...Array.from({ length: 12 }, (_item, index) =>
    requestRaw(`/runtime/tasks/${appendRaceTask.id}/artifacts`, {
      method: 'POST',
      headers: runtimeHeaders,
      body: JSON.stringify({
        runId: appendRaceClaim.run.id,
        kind: 'mock',
        filename: `append-race-${index}.json`,
        contentType: 'application/json',
        byteSize: 12,
        metadata: { appendRace: true, index }
      })
    })
  )
];

const [appendRaceCompletion, ...appendRaceAppends] = await Promise.all(appendRaceRequests);

if (appendRaceCompletion.status < 200 || appendRaceCompletion.status >= 300) {
  throw new Error(`append race completion failed: ${appendRaceCompletion.status}`);
}

const appendRaceCompletedAt = new Date(appendRaceCompletion.body.completedAt).getTime();
const staleAppend = appendRaceAppends.find(
  (response) =>
    response.status >= 200 &&
    response.status < 300 &&
    new Date(response.body.createdAt).getTime() > appendRaceCompletedAt
);

if (staleAppend) {
  throw new Error('runtime append was accepted after task completion became terminal');
}

console.log('runtime append callbacks did not cross the terminal completion boundary');

for (let index = 0; index < 6; index += 1) {
  const cancelRaceTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'mock_media_render',
      input: {
        brief: `Race operator cancel against runtime completion ${index}.`
      }
    })
  });

  const cancelRaceClaim = await request('/runtime/tasks/claim', {
    method: 'POST',
    headers: runtimeHeaders,
    body: JSON.stringify({ capabilities: ['mock_media_render'] })
  });

  if (cancelRaceClaim.task?.id !== cancelRaceTask.id || !cancelRaceClaim.run?.id) {
    throw new Error('runtime did not claim the cancel race task');
  }

  const [cancelRaceCompletion, cancelRaceCancellation] = await Promise.all([
    requestRaw(`/runtime/tasks/${cancelRaceTask.id}/complete`, {
      method: 'POST',
      headers: runtimeHeaders,
      body: JSON.stringify({
        runId: cancelRaceClaim.run.id,
        status: 'completed',
        result: { summary: 'Cancel race completion should not be overwritten.' }
      })
    }),
    requestRaw(`/workspaces/${owner.workspaceId}/agent-tasks/${cancelRaceTask.id}/cancel`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        confirmation: 'CANCEL_AGENT_TASK',
        reason: 'Smoke test races cancellation with completion.'
      })
    })
  ]);

  const terminalSuccessCount = [cancelRaceCompletion, cancelRaceCancellation].filter(
    (response) => response.status >= 200 && response.status < 300
  ).length;
  const terminalRejectedCount = [cancelRaceCompletion, cancelRaceCancellation].filter(
    (response) => [400, 409].includes(response.status)
  ).length;

  if (terminalSuccessCount !== 1 || terminalRejectedCount !== 1) {
    throw new Error(
      `cancel and complete race did not serialize to one terminal transition: ${cancelRaceCompletion.status}, ${cancelRaceCancellation.status}`
    );
  }
  if (cancelRaceCancellation.body?.status === 'cancel_requested') {
    await request(`/runtime/tasks/${cancelRaceTask.id}/complete`, {
      method: 'POST', headers: runtimeHeaders,
      body: JSON.stringify({ runId: cancelRaceClaim.run.id, status: 'cancelled', completionKey: `cancel-race-${cancelRaceTask.id}` })
    });
  }

}

console.log('operator cancel and runtime completion serialize to one terminal transition');

const retryRaceSource = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    kind: 'mock_media_render',
    input: {
      brief: 'Race duplicate retry creation from the same cancelled task.'
    }
  })
});

await request(`/workspaces/${owner.workspaceId}/agent-tasks/${retryRaceSource.id}/cancel`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    confirmation: 'CANCEL_AGENT_TASK',
    reason: 'Smoke test prepares retry race source.'
  })
});

const retryRaceResponses = await Promise.all([
  requestRaw(`/workspaces/${owner.workspaceId}/agent-tasks/${retryRaceSource.id}/retry`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      reason: 'Smoke test races retry creation A.'
    })
  }),
  requestRaw(`/workspaces/${owner.workspaceId}/agent-tasks/${retryRaceSource.id}/retry`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      reason: 'Smoke test races retry creation B.'
    })
  })
]);

if (retryRaceResponses.some((response) => response.status < 200 || response.status >= 300) ||
  retryRaceResponses[0].body.id !== retryRaceResponses[1].body.id ||
  retryRaceResponses[0].body.retryOfTaskId !== retryRaceSource.id) {
  throw new Error('concurrent retry requests did not replay the same structurally linked replacement');
}

console.log('concurrent retry creation serializes to one replacement task');

const cancellableTask = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    kind: 'media_pipeline',
    input: {
      brief: 'Cancel this stale media pipeline task before runtime claim.'
    }
  })
});

const outsiderCancel = await requestRaw(
  `/workspaces/${owner.workspaceId}/agent-tasks/${cancellableTask.id}/cancel`,
  {
    method: 'POST',
    headers: { authorization: `Bearer ${outsider.token}` },
    body: JSON.stringify({
      confirmation: 'CANCEL_AGENT_TASK',
      reason: 'Outsider should not cancel this task.'
    })
  }
);

if (outsiderCancel.status !== 403) {
  throw new Error('outsider could cancel agent task');
}

const cancelledTask = await request(`/workspaces/${owner.workspaceId}/agent-tasks/${cancellableTask.id}/cancel`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    confirmation: 'CANCEL_AGENT_TASK',
    reason: 'Smoke test cancels stale local runtime task.'
  })
});

if (
  cancelledTask.status !== 'cancelled' ||
  cancelledTask.failureReason !== 'Smoke test cancels stale local runtime task.'
) {
  throw new Error('agent task cancel endpoint did not mark task cancelled');
}

const claimAfterCancel = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['media_pipeline'] })
});

if (claimAfterCancel.task !== null || claimAfterCancel.run !== null) {
  throw new Error('runtime claimed a cancelled task');
}

console.log('agent task cancellation blocks stale runtime claim');

const outsiderRetry = await requestRaw(
  `/workspaces/${owner.workspaceId}/agent-tasks/${cancelledTask.id}/retry`,
  {
    method: 'POST',
    headers: { authorization: `Bearer ${outsider.token}` },
    body: JSON.stringify({
      reason: 'Outsider should not retry this task.'
    })
  }
);

if (outsiderRetry.status !== 403) {
  throw new Error('outsider could retry agent task');
}

const nonTerminalRetry = await requestRaw(`/workspaces/${owner.workspaceId}/agent-tasks/${task.id}/retry`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    reason: 'Completed task should not be retried.'
  })
});

if (nonTerminalRetry.status !== 400) {
  throw new Error('completed agent task could be retried');
}

const retryTask = await request(`/workspaces/${owner.workspaceId}/agent-tasks/${cancelledTask.id}/retry`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    reason: 'Smoke test retries cancelled local runtime task.'
  })
});

if (
  retryTask.status !== 'pending' ||
  retryTask.kind !== cancellableTask.kind ||
  retryTask.input?.brief !== 'Cancel this stale media pipeline task before runtime claim.' ||
  retryTask.id === cancelledTask.id
) {
  throw new Error('agent task retry did not create a new pending task from the cancelled task');
}

const retryClaim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['media_pipeline'] })
});

if (retryClaim.task?.id !== retryTask.id || !retryClaim.run?.id) {
  throw new Error('runtime did not claim retried agent task');
}

console.log('agent task retry creates claimable replacement task');

const failedRetryTask = await request(`/runtime/tasks/${retryTask.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: retryClaim.run.id,
    status: 'failed',
    failureReason: 'Smoke test media pipeline failed safely.'
  })
});

if (
  failedRetryTask.status !== 'failed' ||
  failedRetryTask.failureReason !== 'Smoke test media pipeline failed safely.'
) {
  throw new Error('runtime failed task completion did not persist failure state');
}

console.log('runtime failed task completion persisted failure state');

const disabledRuntime = await request(
  `/workspaces/${owner.workspaceId}/agent-runtimes/${runtimeRegistration.runtime.id}/disable`,
  {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      confirmation: 'DISABLE_RUNTIME',
      reason: 'Smoke test runtime no longer trusted.'
    })
  }
);

if (disabledRuntime.status !== 'disabled' || !disabledRuntime.disabledAt) {
  throw new Error('runtime disable endpoint did not mark the runtime disabled');
}

console.log('owner disabled local runtime');

const disabledHeartbeat = await requestRaw('/runtime/heartbeat', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (disabledHeartbeat.status !== 401) {
  throw new Error('disabled runtime token was still accepted for heartbeat');
}

const disabledReadiness = await request(`/workspaces/${owner.workspaceId}/local-runtime-readiness`, {
  headers: ownerHeaders
});

if (
  disabledReadiness.status !== 'blocked' ||
  !disabledReadiness.blockers.includes('no_online_runtime') ||
  !disabledReadiness.blockers.includes('missing_capability:mock_media_render') ||
  !disabledReadiness.blockers.includes('missing_capability:media_pipeline')
) {
  throw new Error(`runtime readiness did not reflect disabled runtime state: ${JSON.stringify({status: disabledReadiness.status, blockers: disabledReadiness.blockers})}`);
}

const auditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
  headers: ownerHeaders
});

if (JSON.stringify(auditEvents).includes(runtimeRegistration.token)) {
  throw new Error('runtime disable audit event leaked the runtime token');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'agent_runtime.disabled' &&
      event.entityId === runtimeRegistration.runtime.id &&
      event.metadata?.reason === 'Smoke test runtime no longer trusted.'
  )
) {
  throw new Error('runtime disable action was not audited');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'agent_task.cancelled' &&
      event.entityId === cancellableTask.id &&
      event.metadata?.reason === 'Smoke test cancels stale local runtime task.'
  )
) {
  throw new Error('agent task cancellation was not audited');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'agent_task.retry_created' &&
      event.entityId === retryTask.id &&
      event.metadata?.originalTaskId === cancelledTask.id &&
      event.metadata?.reason === 'Smoke test retries cancelled local runtime task.'
  )
) {
  throw new Error('agent task retry was not audited');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'agent_task.completed' &&
      event.entityId === task.id &&
      event.metadata?.kind === 'mock_media_render' &&
      event.metadata?.runtimeId === runtimeRegistration.runtime.id &&
      event.metadata?.artifactCount === 1 &&
      event.metadata?.runId === claim.run.id
  )
) {
  throw new Error('agent task completion was not audited');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'asset.imported_from_runtime' &&
      event.entityType === 'Asset' &&
      event.entityId === importedRuntimeAsset.id &&
      event.metadata?.projectId === project.id &&
      event.metadata?.agentTaskId === task.id &&
      event.metadata?.agentArtifactId === artifact.id &&
      event.metadata?.runtimeId === runtimeRegistration.runtime.id &&
      event.metadata?.filename === 'mock-report.json' &&
      event.metadata?.storageMode === 'metadata_only'
  )
) {
  throw new Error('runtime asset import was not audited');
}

if (
  !auditEvents.some(
    (event) =>
      event.action === 'agent_task.failed' &&
      event.entityId === retryTask.id &&
      event.metadata?.kind === 'media_pipeline' &&
      event.metadata?.runtimeId === runtimeRegistration.runtime.id &&
      event.metadata?.runId === retryClaim.run.id &&
      event.metadata?.failureReason === 'Smoke test media pipeline failed safely.'
  )
) {
  throw new Error('agent task failure was not audited');
}

const runtimeNotifications = await request(`/workspaces/${owner.workspaceId}/notifications`, {
  headers: ownerHeaders
});

for (const expectedNotification of [
  { type: 'agent_task.completed', entityId: task.id },
  { type: 'asset.imported_from_runtime', entityId: importedRuntimeAsset.id },
  { type: 'agent_task.cancelled', entityId: cancellableTask.id },
  { type: 'agent_task.retry_created', entityId: retryTask.id },
  { type: 'agent_task.failed', entityId: retryTask.id }
]) {
  if (
    !runtimeNotifications.some(
      (notification) =>
        notification.type === expectedNotification.type &&
        notification.entityType ===
          (expectedNotification.type === 'asset.imported_from_runtime' ? 'Asset' : 'AgentTask') &&
        notification.entityId === expectedNotification.entityId &&
        notification.status === 'unread'
    )
  ) {
    throw new Error(`runtime task notification missing: ${expectedNotification.type}`);
  }
}

const runtimeNotificationDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: ownerHeaders
});

if (
  !runtimeNotificationDeliveries.some(
    (delivery) =>
      delivery.eventType === 'agent_task.failed' &&
      delivery.category === 'failure' &&
      delivery.notification?.entityId === retryTask.id
  )
) {
  throw new Error('runtime task failure did not create a failure-routed delivery job');
}

console.log('disabled runtime token rejected and audit event recorded');
console.log('\nLocal runtime smoke passed.');
