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

async function expectStatus(path, expectedStatus, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

async function register(name, emailPrefix, workspaceName) {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name,
      email: `${emailPrefix}-${id}@example.com`,
      password,
      workspaceName
    })
  });
}

const owner = await register('AI Console Smoke', 'ai-console', 'AI Console Workspace');
const outsider = await register('AI Console Outsider', 'ai-console-outsider', 'AI Console Outsider Workspace');
const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    sourceType: 'manual',
    platform: 'x',
    title: 'AI observability should be boring and useful',
    content: 'Operators need to see model, provider, prompt, status, and cost before routing gets complex.',
    hook: 'Do not scale AI usage you cannot inspect.',
    category: 'AI Operations',
    tags: ['ai', 'ops']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    query: 'AI console observability',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: []
  })
});

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    candidateId: run.topicCandidates[0].id
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    topicId: topic.id,
    brief: 'Generate variants that produce an observable AI task run.'
  })
});

await request('/content-projects/generate-variants', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    platforms: ['x', 'xiaohongshu']
  })
});

const aiTaskRuns = await request(`/workspaces/${owner.workspaceId}/ai-task-runs`, {
  headers: ownerHeaders
});

const variantRun = aiTaskRuns.find((item) => item.capability === 'variant_generation');
if (!variantRun) {
  throw new Error('AI task run history did not include variant generation');
}

if (variantRun.project?.id !== project.id || !variantRun.provider || !variantRun.promptTemplate) {
  throw new Error('AI task run history did not include project/provider/prompt context');
}

if (variantRun.status !== 'completed' || variantRun.cost !== '0') {
  throw new Error('AI task run did not expose completed status and deterministic cost');
}

console.log('listed AI task run history with provider, prompt, project, and cost context');

const summary = await request(`/workspaces/${owner.workspaceId}/ai-console/summary`, {
  headers: ownerHeaders
});

if (
  summary.totals.taskRuns < 1 ||
  summary.totals.providers < 1 ||
  summary.totals.promptTemplates < 1 ||
  summary.totals.totalCost !== '0'
) {
  throw new Error('AI console summary did not expose task, provider, prompt, and cost totals');
}

if (!summary.modelCatalog.some((item) => item.id === 'deterministic-variant-v1')) {
  throw new Error('AI console model catalog did not include deterministic variant model');
}

if (
  !summary.modelCatalog.some((item) => item.capability === 'chat') ||
  !summary.modelCatalog.some((item) => item.capability === 'tts' && item.providerType === 'doubao_voice') ||
  !summary.modelCatalog.some((item) => item.capability === 'tts' && item.providerType === 'aliyun_voice')
) {
  throw new Error('AI console model catalog did not include Chat and staged TTS model entries');
}

console.log('loaded AI console summary with model catalog and cost totals');

const providers = await request(`/workspaces/${owner.workspaceId}/ai-console/providers`, {
  headers: ownerHeaders
});

const testProvider = providers.find((provider) => provider.type === 'test');
if (!testProvider || !testProvider.enabled) {
  throw new Error('AI provider settings did not include enabled test provider');
}
const openAiProvider = providers.find((provider) => provider.type === 'openai');
const anthropicProvider = providers.find((provider) => provider.type === 'anthropic');
const doubaoVoiceProvider = providers.find((provider) => provider.type === 'doubao_voice');
const aliyunVoiceProvider = providers.find((provider) => provider.type === 'aliyun_voice');
if (
  !openAiProvider ||
  openAiProvider.enabled !== false ||
  openAiProvider.defaultModel !== 'gpt-4.1-mini' ||
  !anthropicProvider ||
  anthropicProvider.enabled !== false ||
  anthropicProvider.defaultModel !== 'claude-3-5-haiku-latest' ||
  !doubaoVoiceProvider ||
  doubaoVoiceProvider.defaultModel !== 'doubao-voice-tts-v1' ||
  !aliyunVoiceProvider ||
  aliyunVoiceProvider.defaultModel !== 'aliyun-voice-tts-v1'
) {
  throw new Error('AI provider settings did not expose staged OpenAI, Anthropic, and voice candidates');
}

if (testProvider.defaultModel !== 'deterministic-variant-v1' || testProvider.healthStatus !== 'healthy') {
  throw new Error('AI provider settings did not include default model and health status');
}

if (
  testProvider.secretStatus !== 'not_configured' ||
  testProvider.secretLabel !== null ||
  testProvider.secretLastUpdatedAt !== null
) {
  throw new Error('AI provider secret metadata did not start redacted and unconfigured');
}

console.log('listed AI provider settings with default model and health status');

const providerReadiness = await request(`/workspaces/${owner.workspaceId}/ai-console/provider-readiness`, {
  headers: ownerHeaders
});
const testReadiness = providerReadiness.providers.find((provider) => provider.providerType === 'test');
const openAiReadiness = providerReadiness.providers.find((provider) => provider.providerType === 'openai');
const anthropicReadiness = providerReadiness.providers.find((provider) => provider.providerType === 'anthropic');
if (
  providerReadiness.provider !== 'ai_provider_readiness' ||
  providerReadiness.summary.providerCount < 3 ||
  testReadiness?.status !== 'ready' ||
  testReadiness.liveInvocationReady !== true ||
  openAiReadiness?.status !== 'blocked' ||
  openAiReadiness.credentialEnvName !== 'MAXSOCIAL_OPENAI_API_KEY' ||
  openAiReadiness.rolloutGateEnv !== 'MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED' ||
  anthropicReadiness?.status !== 'blocked' ||
  anthropicReadiness.credentialEnvName !== 'MAXSOCIAL_ANTHROPIC_API_KEY' ||
  anthropicReadiness.rolloutGateEnv !== 'MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED' ||
  typeof openAiReadiness.rolloutGateEnabled !== 'boolean' ||
  typeof openAiReadiness.credentialEnvAvailable !== 'boolean' ||
  !openAiReadiness.blockers.includes('live_invocation') ||
  JSON.stringify(providerReadiness).includes('MAXSOCIAL_OPENAI_API_KEY=')
) {
  throw new Error('AI provider readiness did not expose staged external provider blockers safely');
}

console.log('loaded AI provider readiness without secret leakage');

const initialRoutes = await request(`/workspaces/${owner.workspaceId}/ai-console/provider-routes`, {
  headers: ownerHeaders
});

const variantRoute = initialRoutes.find((route) => route.capability === 'variant_generation');
if (!variantRoute || variantRoute.providerId !== testProvider.id || variantRoute.model !== 'deterministic-variant-v1') {
  throw new Error('AI provider route did not expose default variant generation route');
}

const initialLedger = await request(`/workspaces/${owner.workspaceId}/ai-console/cost-ledger`, {
  headers: ownerHeaders
});

if (
  !initialLedger.some(
    (entry) =>
      entry.taskRunId === variantRun.id &&
      entry.providerId === testProvider.id &&
      entry.model === 'deterministic-variant-v1' &&
      Number(entry.amount) === 0
  )
) {
  throw new Error('AI cost ledger did not include the generated variant task run');
}

console.log('listed AI provider route and cost ledger');

await request(`/workspaces/${owner.workspaceId}/ai-console/providers/${openAiProvider.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ enabled: true })
});

const stagedOpenAiRoute = await request(
  `/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      providerId: openAiProvider.id,
      model: 'gpt-4.1-mini',
      enabled: true,
      priority: 40
    })
  }
);
if (stagedOpenAiRoute.providerId !== openAiProvider.id || stagedOpenAiRoute.model !== 'gpt-4.1-mini') {
  throw new Error('AI provider route did not accept staged OpenAI model routing');
}
await expectStatus('/content-projects/generate-variants', 400, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    platforms: ['x']
  })
});
await request(`/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({
    providerId: testProvider.id,
    model: 'deterministic-variant-v1',
    enabled: true,
    priority: 50
  })
});

console.log('verified staged external AI provider route is blocked before live invocation rollout');

await request(`/workspaces/${owner.workspaceId}/ai-console/providers/${anthropicProvider.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ enabled: true })
});

const stagedAnthropicRoute = await request(
  `/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      providerId: anthropicProvider.id,
      model: 'claude-3-5-haiku-latest',
      enabled: true,
      priority: 45
    })
  }
);
if (stagedAnthropicRoute.providerId !== anthropicProvider.id || stagedAnthropicRoute.model !== 'claude-3-5-haiku-latest') {
  throw new Error('AI provider route did not accept staged Anthropic model routing');
}
await expectStatus('/content-projects/generate-variants', 400, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    platforms: ['x']
  })
});
await request(`/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({
    providerId: testProvider.id,
    model: 'deterministic-variant-v1',
    enabled: true,
    priority: 50
  })
});

console.log('verified staged Anthropic provider route is blocked before live invocation rollout');

const failedProviderRuns = await request(`/workspaces/${owner.workspaceId}/ai-task-runs`, {
  headers: ownerHeaders
});
const failedOpenAiRun = failedProviderRuns.find(
  (item) => item.project?.id === project.id && item.provider?.type === 'openai' && item.status === 'failed'
);
const failedAnthropicRun = failedProviderRuns.find(
  (item) => item.project?.id === project.id && item.provider?.type === 'anthropic' && item.status === 'failed'
);

if (!failedOpenAiRun || !failedAnthropicRun) {
  throw new Error('staged external provider failures did not create visible failed AI task runs');
}

const openAiDiagnostics = await request(
  `/workspaces/${owner.workspaceId}/ai-task-runs/${failedOpenAiRun.id}/diagnostics`,
  { headers: ownerHeaders }
);

const serializedOpenAiDiagnostics = JSON.stringify(openAiDiagnostics);
const configuredOpenAiSecret = process.env.MAXSOCIAL_OPENAI_API_KEY;
if (
  openAiDiagnostics.provider !== 'ai_task_run_diagnostics' ||
  openAiDiagnostics.run.id !== failedOpenAiRun.id ||
  openAiDiagnostics.run.status !== 'failed' ||
  !openAiDiagnostics.checks.some((check) => check.key === 'failure_visible' && check.passed) ||
  !openAiDiagnostics.recommendedActions.some((action) => action.toLowerCase().includes('rollout')) ||
  !openAiDiagnostics.timeline.auditEvents.some((event) => event.action === 'ai_task_run.failed') ||
  serializedOpenAiDiagnostics.includes('MAXSOCIAL_OPENAI_API_KEY=') ||
  (configuredOpenAiSecret && serializedOpenAiDiagnostics.includes(configuredOpenAiSecret))
) {
  throw new Error('AI task run diagnostics did not expose failed provider context safely');
}

await expectStatus(`/workspaces/${owner.workspaceId}/ai-task-runs/${failedOpenAiRun.id}/diagnostics`, 403, {
  headers: outsiderHeaders
});

console.log('loaded failed AI task run diagnostics without provider secret leakage');

await expectStatus(`/workspaces/${owner.workspaceId}/ai-task-runs/${failedOpenAiRun.id}/retry`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

const retryResult = await request(`/workspaces/${owner.workspaceId}/ai-task-runs/${failedOpenAiRun.id}/retry`, {
  method: 'POST',
  headers: ownerHeaders
});

if (
  retryResult.provider !== 'ai_task_run_retry' ||
  retryResult.originalRun.id !== failedOpenAiRun.id ||
  retryResult.retryRun.status !== 'completed' ||
  retryResult.retryRun.provider?.type !== 'test' ||
  retryResult.retryRun.project?.id !== project.id ||
  retryResult.project.id !== project.id
) {
  throw new Error('AI task run retry did not replay failed generation through the restored provider route');
}

await expectStatus(`/workspaces/${owner.workspaceId}/ai-task-runs/${retryResult.retryRun.id}/retry`, 400, {
  method: 'POST',
  headers: ownerHeaders
});

console.log('retried failed AI task run through restored deterministic route');

const fastDefaultProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ defaultModel: 'deterministic-variant-fast-v1' })
  }
);

if (fastDefaultProvider.defaultModel !== 'deterministic-variant-fast-v1') {
  throw new Error('AI provider default model was not updated');
}

await request(`/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ defaultModel: 'deterministic-variant-v1' })
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`, 400, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ defaultModel: 'deterministic-topic-v1' })
});

console.log('updated and validated AI provider default model');

const fastRoute = await request(
  `/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      providerId: testProvider.id,
      model: 'deterministic-variant-fast-v1',
      enabled: true,
      priority: 50
    })
  }
);

if (fastRoute.model !== 'deterministic-variant-fast-v1' || fastRoute.priority !== 50) {
  throw new Error('AI provider route was not updated to the fast model');
}

const routedProject = await request('/content-projects', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    topicId: topic.id,
    title: 'Routed AI generation project',
    brief: 'Verify provider routing controls the generation model.'
  })
});

await request('/content-projects/generate-variants', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: routedProject.id,
    platforms: ['x']
  })
});

const routedRuns = await request(`/workspaces/${owner.workspaceId}/ai-task-runs`, {
  headers: ownerHeaders
});
const fastRun = routedRuns.find(
  (item) => item.project?.id === routedProject.id && item.model === 'deterministic-variant-fast-v1'
);
if (!fastRun) {
  throw new Error('AI generation did not use the configured provider route model');
}

const routedLedger = await request(`/workspaces/${owner.workspaceId}/ai-console/cost-ledger`, {
  headers: ownerHeaders
});
if (
  !routedLedger.some(
    (entry) =>
      entry.taskRunId === fastRun.id &&
      entry.model === 'deterministic-variant-fast-v1' &&
      entry.quantity === 1
  )
) {
  throw new Error('AI cost ledger did not record the routed generation run');
}

console.log('updated AI provider route and recorded routed cost ledger');

const promptV2 = await request(`/workspaces/${owner.workspaceId}/ai-console/prompt-templates`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    key: 'variant_generation',
    baseVersion: 1,
    content:
      'Generate platform-specific content variants from the project brief with a sharper hook, concrete operator value, and one measurable call to action.',
    changeNote: 'Smoke verifies controlled prompt version editing.'
  })
});

if (promptV2.key !== 'variant_generation' || promptV2.version !== 2) {
  throw new Error('AI prompt template version editing did not create v2');
}

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/prompt-templates`, 400, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    key: 'variant_generation',
    baseVersion: 1,
    content:
      'This stale base version should be rejected so operators cannot accidentally fork over the latest prompt version.'
  })
});

const promptProject = await request('/content-projects', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    topicId: topic.id,
    title: 'Prompt versioned generation project',
    brief: 'Verify that controlled prompt editing changes the prompt version used by generation.'
  })
});

await request('/content-projects/generate-variants', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: promptProject.id,
    platforms: ['x']
  })
});

const promptVersionRuns = await request(`/workspaces/${owner.workspaceId}/ai-task-runs`, {
  headers: ownerHeaders
});
const promptVersionRun = promptVersionRuns.find((item) => item.project?.id === promptProject.id);
if (promptVersionRun?.promptTemplate?.version !== 2) {
  throw new Error('AI generation did not use the latest controlled prompt version');
}

console.log('created controlled prompt template version and used it for generation');

const secretConfiguredProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      secretStatus: 'configured',
      secretLabel: 'test secret configured'
    })
  }
);

if (
  secretConfiguredProvider.secretStatus !== 'configured' ||
  secretConfiguredProvider.secretLabel !== 'test secret configured' ||
  !secretConfiguredProvider.secretLastUpdatedAt
) {
  throw new Error('AI provider secret metadata was not marked configured');
}

const secretRotationProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ secretStatus: 'rotation_required' })
  }
);

if (
  secretRotationProvider.secretStatus !== 'rotation_required' ||
  secretRotationProvider.secretLabel !== 'test secret configured'
) {
  throw new Error('AI provider secret metadata did not preserve redacted label for rotation');
}

const secretClearedProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ secretStatus: 'not_configured', secretLabel: null })
  }
);

if (secretClearedProvider.secretStatus !== 'not_configured' || secretClearedProvider.secretLabel !== null) {
  throw new Error('AI provider secret metadata was not cleared');
}

console.log('updated AI provider secret metadata without storing plaintext');

const healthyProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}/health-check`,
  {
    method: 'POST',
    headers: ownerHeaders
  }
);

if (healthyProvider.healthStatus !== 'healthy' || !healthyProvider.lastHealthCheckAt) {
  throw new Error('AI provider health check did not record a healthy result');
}

console.log('checked AI provider health');

const limitedProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ dailyRunLimit: 1, monthlyCostLimit: 5 })
  }
);

if (limitedProvider.dailyRunLimit !== 1 || Number(limitedProvider.monthlyCostLimit) !== 5) {
  throw new Error('AI provider usage limits were not updated');
}

await expectStatus('/content-projects/generate-variants', 429, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    platforms: ['x']
  })
});

console.log('updated and enforced AI provider usage limits');

const disabledProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ enabled: false })
  }
);

if (disabledProvider.enabled !== false) {
  throw new Error('AI provider enabled state was not updated');
}

const disabledHealthProvider = await request(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}/health-check`,
  {
    method: 'POST',
    headers: ownerHeaders
  }
);

if (disabledHealthProvider.healthStatus !== 'disabled') {
  throw new Error('AI provider disabled health state was not recorded');
}

console.log('updated AI provider enabled state and disabled health state');

const promptTemplates = await request(`/workspaces/${owner.workspaceId}/ai-console/prompt-templates`, {
  headers: ownerHeaders
});

if (
  !promptTemplates.some((prompt) => prompt.key === 'variant_generation' && prompt.version === 1) ||
  !promptTemplates.some((prompt) => prompt.key === 'variant_generation' && prompt.version === 2)
) {
  throw new Error('AI prompt template list did not include variant generation v1 and v2');
}

console.log('listed AI prompt versions');

const modelCatalog = await request(`/workspaces/${owner.workspaceId}/ai-console/model-catalog`, {
  headers: ownerHeaders
});

if (
  !modelCatalog.some((model) => model.capability === 'variant_generation') ||
  !modelCatalog.some((model) => model.capability === 'chat') ||
  !modelCatalog.some((model) => model.capability === 'tts')
) {
  throw new Error('AI model catalog did not include variant generation, Chat, and TTS capabilities');
}

console.log('listed AI model catalog');

await expectStatus(`/workspaces/${owner.workspaceId}/ai-task-runs`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/summary`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/provider-routes`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/cost-ledger`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/prompt-templates`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    key: 'variant_generation',
    content: 'Outsiders must not be able to create prompt versions in another workspace.'
  })
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}`, 403, {
  method: 'PATCH',
  headers: outsiderHeaders,
  body: JSON.stringify({ enabled: true })
});

await expectStatus(`/workspaces/${owner.workspaceId}/ai-console/provider-routes/variant_generation`, 403, {
  method: 'PATCH',
  headers: outsiderHeaders,
  body: JSON.stringify({
    providerId: testProvider.id,
    model: 'deterministic-variant-v1'
  })
});

await expectStatus(
  `/workspaces/${owner.workspaceId}/ai-console/providers/${testProvider.id}/health-check`,
  403,
  {
    method: 'POST',
    headers: outsiderHeaders
  }
);

const auditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
  headers: ownerHeaders
});

if (
  !auditEvents.some((event) => event.action === 'ai_provider.updated') ||
  !auditEvents.some((event) => event.action === 'ai_provider.health_checked') ||
  !auditEvents.some((event) => event.action === 'ai_provider_route.updated') ||
  !auditEvents.some(
    (event) =>
      event.action === 'ai_task_run.retry_created' &&
      event.entityId === retryResult.retryRun.id &&
      event.metadata?.originalRunId === failedOpenAiRun.id
  ) ||
  !auditEvents.some(
    (event) =>
      event.action === 'prompt_template.version_created' &&
      event.entityId === promptV2.id &&
      event.metadata?.version === 2
  )
) {
  throw new Error('AI provider control actions did not create audit events');
}

console.log('verified AI provider control audit events');
console.log('outsider cannot read or update another workspace AI console');
console.log('\nPost-MVP AI console smoke passed.');
