const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `publishing-smoke-${id}@example.com`;
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const normalizedOptions = withExternalDeliveryConfirmation(path, options);
  const response = await fetch(`${apiUrl}${path}`, {
    ...normalizedOptions,
    headers: {
      'content-type': 'application/json',
      ...(normalizedOptions.headers ?? {})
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
  const normalizedOptions = withExternalDeliveryConfirmation(path, options);
  const response = await fetch(`${apiUrl}${path}`, {
    ...normalizedOptions,
    headers: {
      'content-type': 'application/json',
      ...(normalizedOptions.headers ?? {})
    }
  });

  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
}

function withExternalDeliveryConfirmation(path, options) {
  if (!path.includes('/external-delivery/run') || options.body) {
    return options;
  }

  return {
    ...options,
    body: JSON.stringify({
      confirmation: 'RUN_EXTERNAL_DELIVERY',
      note: 'Publishing smoke external delivery run.'
    })
  };
}

async function approveVariants(workspaceId, headers, variantIds) {
  for (const variantId of variantIds) {
    await request('/content-variant-review', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspaceId,
        variantId,
        status: 'ready_for_review'
      })
    });

    await request('/content-variant-review', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspaceId,
        variantId,
        status: 'approved'
      })
    });
  }
}

async function runPostizStyleProviderDryRunSmoke(input) {
  const channel = await request('/channels', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      platform: input.platform,
      accountName: `Publishing Smoke ${input.label}`,
      accountHandle: input.accountHandle,
      connectionMode: input.connectionMode,
      publishingMode: 'automatic'
    })
  });

  await request(`/workspaces/${input.workspaceId}/channels/${channel.id}`, {
    method: 'PATCH',
    headers: input.headers,
    body: JSON.stringify({
      authStatus: 'connected',
      credentialSecretStatus: 'configured',
      credentialSecretLabel: `${input.platform}:env-ref`
    })
  });

  const project = await request('/content-projects', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      topicId: input.topicId,
      brief: `Create a clean ${input.label} package for Postiz-style provider dry-run.`
    })
  });

  const generated = await request('/content-projects/generate-variants', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      projectId: project.id,
      platforms: [input.platform]
    })
  });

  const variantIds = generated.variants.map((variant) => variant.id);
  await request('/content-validations', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      variantIds
    })
  });
  await approveVariants(input.workspaceId, input.headers, variantIds);

  const publishPackage = await request('/publish-packages', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      projectId: project.id,
      variantIds
    })
  });

  if (publishPackage.status !== 'ready') {
    throw new Error(`ready ${input.label} package was not created for provider dry-run`);
  }

  const job = await request('/publish-jobs', {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      workspaceId: input.workspaceId,
      publishPackageId: publishPackage.id,
      channelId: channel.id,
      scheduledFor: new Date(Date.now() + input.minutesFromNow * 60 * 1000).toISOString()
    })
  });

  const preflight = await request(
    `/workspaces/${input.workspaceId}/publish-jobs/${job.id}/provider-preflight/run`,
    {
      method: 'POST',
      headers: input.headers
    }
  );

  if (
    preflight.preflight.status !== 'ready' ||
    preflight.preflight.externalDeliveryReady !== true ||
    preflight.preflight.adapter !== input.adapter ||
    preflight.preflight.runbook?.providerExecutionPlan?.currentBoundary !== 'controlled_dry_run' ||
    preflight.preflight.runbook?.providerImplementation?.smokeStrategy !== 'representative_family'
  ) {
    throw new Error(`${input.label} preflight did not expose Postiz-style dry-run adapter readiness`);
  }

  const dryRun = await request(
    `/workspaces/${input.workspaceId}/publish-jobs/${job.id}/external-delivery/run`,
    {
      method: 'POST',
      headers: input.headers
    }
  );

  if (
    dryRun.delivery.adapter !== input.adapter ||
    dryRun.delivery.dryRun !== true ||
    dryRun.delivery.providerResponse?.category !== 'not_attempted' ||
    dryRun.delivery.providerRequest?.payloadPlan?.kind !== input.payloadKind ||
    !dryRun.delivery.providerRequest?.payloadPlan?.requiredFields?.includes(input.requiredField) ||
    dryRun.delivery.providerRequest?.providerExecutionPlan?.currentBoundary !== 'controlled_dry_run' ||
    dryRun.delivery.providerRequest?.providerImplementation?.smokeStrategy !== 'representative_family' ||
    dryRun.job.status !== 'published' ||
    dryRun.job.provider !== input.adapter ||
    !dryRun.job.releaseUrl ||
    !dryRun.job.externalId
  ) {
    throw new Error(`${input.label} dry-run adapter did not publish through the controlled provider boundary`);
  }
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Publishing Smoke User',
    email,
    password,
    workspaceName: 'Publishing Smoke Workspace'
  })
});

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Publishing Smoke Outsider',
    email: `publishing-outsider-${id}@example.com`,
    password,
    workspaceName: 'Publishing Outsider Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Publishing Smoke Telegram',
    accountHandle: '@publishing_smoke',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

const reconnectChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Publishing Smoke Reconnect',
    accountHandle: '@publishing_reconnect',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

const connectedChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Publishing Smoke Connected',
    accountHandle: '@publishing_connected',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

const disabledChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'x',
    accountName: 'Publishing Smoke Disabled',
    accountHandle: '@publishing_disabled',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${disabledChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ authStatus: 'disabled' })
});

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ authStatus: 'connected' })
});

const initialChannelHealth = await request(`/workspaces/${auth.workspaceId}/publishing-channel-health`, {
  headers
});

if (
  !initialChannelHealth.channels.some(
    (item) => item.channel.id === channel.id && item.status === 'manual_ready'
  ) ||
  !initialChannelHealth.channels.some(
    (item) => item.channel.id === reconnectChannel.id && item.status === 'needs_reconnect'
  ) ||
  !initialChannelHealth.channels.some(
    (item) => item.channel.id === disabledChannel.id && item.status === 'disabled' && item.blocking
  )
) {
  throw new Error('publishing channel health did not expose manual, reconnect, and disabled states');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-channel-health`, 403, {
  headers: outsiderHeaders
});

console.log('checked publishing channel health states');

const initialAdapterChecks = await request(`/workspaces/${auth.workspaceId}/publishing-adapter-checks`, {
  headers
});

if (!Array.isArray(initialAdapterChecks) || initialAdapterChecks.length !== 0) {
  throw new Error('publishing adapter checks should start empty for a new workspace');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-adapter-checks`, 403, {
  headers: outsiderHeaders
});

const adapterCheckRun = await request(`/workspaces/${auth.workspaceId}/publishing-adapter-checks/run`, {
  method: 'POST',
  headers
});

if (adapterCheckRun.provider !== 'publishing_adapter_dry_run' || adapterCheckRun.checked < 3) {
  throw new Error('publishing adapter dry-run did not return the expected provider summary');
}

const adapterChecks = await request(`/workspaces/${auth.workspaceId}/publishing-adapter-checks`, {
  headers
});

const manualTelegramCheck = adapterChecks.find(
  (check) => check.channelId === channel.id && check.platform === 'telegram'
);
const reconnectTelegramCheck = adapterChecks.find(
  (check) => check.channelId === reconnectChannel.id && check.platform === 'telegram'
);
const disabledXCheck = adapterChecks.find((check) => check.channelId === disabledChannel.id && check.platform === 'x');
const unsupportedYoutubeCheck = adapterChecks.find((check) => !check.channelId && check.platform === 'youtube');

if (
  manualTelegramCheck?.status !== 'manual_only' ||
  reconnectTelegramCheck?.status !== 'reconnect_required' ||
  disabledXCheck?.status !== 'disabled' ||
  unsupportedYoutubeCheck?.status !== 'unsupported'
) {
  throw new Error('publishing adapter dry-run did not expose manual, reconnect, disabled, and unsupported states');
}

if (
  !manualTelegramCheck.dryRun ||
  !Array.isArray(manualTelegramCheck.checks) ||
  !manualTelegramCheck.checks.some((check) => check.key === 'adapter_registered' && check.passed)
) {
  throw new Error('publishing adapter check did not expose readiness checks');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-adapter-checks/run`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

const adapterCheckAuditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (!adapterCheckAuditEvents.some((item) => item.action === 'publishing_adapter.checked')) {
  throw new Error('publishing adapter check audit event was not visible');
}

console.log('checked publishing adapter dry-run states');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'A weekly content operating checklist',
    content:
      'The best teams validate the message, package platform-specific copy, and schedule work from one review queue.',
    hook: 'Publishing gets easier when review and packaging are one motion.',
    category: 'Publishing Operations',
    tags: ['publishing', 'operations']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MVP publish workflow',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: [channel.id]
  })
});

const topic = await request('/topics/from-candidate', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    candidateId: run.topicCandidates[0].id
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create platform variants that can become a manual publish package.'
  })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['telegram', 'x', 'instagram', 'linkedin']
  })
});

console.log('prepared project variants for publishing');

const variantIds = generated.variants.map((variant) => variant.id);
await request('/content-versions', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: variantIds[0],
    title: 'Needs publishing fix',
    body: 'Too short.',
    editorNote: 'Smoke intentionally creates a blocking validation issue.'
  })
});

const validations = await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds
  })
});

if (validations.length !== variantIds.length) {
  throw new Error('validation did not return one result per variant');
}
console.log('validated content variants');

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds
  })
});

if (!publishPackage.id || !['ready', 'draft'].includes(publishPackage.status)) {
  throw new Error('publish package was not created with a visible status');
}
const instagramPackageItem = publishPackage.packageItems.find((item) => item.platform === 'instagram');
const linkedinPackageItem = publishPackage.packageItems.find((item) => item.platform === 'linkedin');
if (
  instagramPackageItem?.platformName !== 'Instagram' ||
  !instagramPackageItem.manualChecklist.some((item) => item.includes('final image')) ||
  !instagramPackageItem.validationIssues.some((issue) => issue.message.includes('hashtags'))
) {
  throw new Error('Instagram publish package item did not include platform-specific handoff and validation');
}
if (
  linkedinPackageItem?.platformName !== 'LinkedIn' ||
  !linkedinPackageItem.manualChecklist.some((item) => item.includes('Company Page')) ||
  !linkedinPackageItem.manualChecklist.some((item) => item.includes('link preview'))
) {
  throw new Error('LinkedIn publish package item did not include platform-specific handoff');
}
if (
  !publishPackage.checklist.some((item) =>
    item.key === 'manual_package' && item.label.includes('Instagram') && item.label.includes('LinkedIn')
  )
) {
  throw new Error('publish package checklist did not name platform-specific handoff coverage');
}
console.log('created publish package');

// Work release handoff (docs/02-domain/work-release-handoff.md): adding a platform to a work that is already
// in release must not move the creative lifecycle back, and the list exposes a derived release summary.
{
  const handoffProject = await request('/content-projects', {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, topicId: topic.id, brief: 'Release handoff smoke: add a platform after packaging.' })
  });
  const handoffGenerated = await request('/content-projects/generate-variants', {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: handoffProject.id, platforms: ['x'] })
  });
  await request('/publish-packages', {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: handoffProject.id, variantIds: handoffGenerated.variants.map((variant) => variant.id) })
  });
  const beforeAdd = await request(`/workspaces/${auth.workspaceId}/content-projects/${handoffProject.id}`, { headers });
  await request('/content-projects/generate-variants', {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: handoffProject.id, platforms: ['linkedin'] })
  });
  const afterAdd = await request(`/workspaces/${auth.workspaceId}/content-projects/${handoffProject.id}`, { headers });
  if (afterAdd.status !== beforeAdd.status || afterAdd.status === 'editing') {
    throw new Error(`adding a platform after packaging moved the work back (${beforeAdd.status} -> ${afterAdd.status})`);
  }
  const listed = (await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers })).find((item) => item.id === handoffProject.id);
  if (!listed?.release || listed.release.phase !== 'pending' || listed.release.required !== 1) {
    throw new Error('project list did not expose the derived release summary across packages');
  }
  console.log('verified adding a platform keeps the work in release');
}

const scheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: channel.id,
    scheduledFor: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  })
});

if (scheduledJob.status !== 'scheduled') {
  throw new Error('scheduled publish job did not stay scheduled');
}
if (!Array.isArray(scheduledJob.manualChecklist) || scheduledJob.manualChecklist.length < 1 || !scheduledJob.manualNote) {
  throw new Error('scheduled publish job did not include default manual assistance');
}
console.log('created scheduled publish job');

const reconnectScheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: reconnectChannel.id,
    scheduledFor: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
  })
});

const connectedScheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString()
  })
});

const initialPreflights = await request(`/workspaces/${auth.workspaceId}/publishing-provider-preflights`, {
  headers
});

if (!Array.isArray(initialPreflights) || initialPreflights.length !== 0) {
  throw new Error('publishing provider preflights should start empty for a new workspace');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-provider-preflights`, 403, {
  headers: outsiderHeaders
});

const manualPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

const reconnectPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${reconnectScheduledJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

const connectedPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${connectedScheduledJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  manualPreflightRun.provider !== 'publishing_provider_preflight' ||
  manualPreflightRun.preflight.status !== 'manual_only' ||
  reconnectPreflightRun.preflight.status !== 'reconnect_required' ||
  connectedPreflightRun.preflight.status !== 'package_not_ready' ||
  connectedPreflightRun.preflight.adapter !== 'telegram_official_api' ||
  connectedPreflightRun.preflight.runbook.mode !== 'dry_run_preflight' ||
  connectedPreflightRun.preflight.runbook.payload.itemCount < 1 ||
  connectedPreflightRun.preflight.runbook.payloadPlan?.kind !== 'chat_message' ||
  !connectedPreflightRun.preflight.runbook.payloadPlan?.requiredFields?.includes('chat_id') ||
  connectedPreflightRun.preflight.runbook.providerCatalog?.rolloutStage !== 'dry_run_adapter' ||
  connectedPreflightRun.preflight.runbook.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate'
) {
  throw new Error('publishing provider preflight did not expose manual, reconnect, and package readiness states');
}

await expectStatus(
  `/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}/provider-preflight/run`,
  403,
  {
    method: 'POST',
    headers: outsiderHeaders
  }
);

const providerPreflights = await request(`/workspaces/${auth.workspaceId}/publishing-provider-preflights`, {
  headers
});

if (
  !providerPreflights.some((preflight) => preflight.publishJobId === scheduledJob.id && preflight.status === 'manual_only') ||
  !providerPreflights.some(
    (preflight) => preflight.publishJobId === reconnectScheduledJob.id && preflight.status === 'reconnect_required'
  ) ||
  !providerPreflights.some(
    (preflight) =>
      preflight.publishJobId === connectedScheduledJob.id &&
      preflight.status === 'package_not_ready' &&
      preflight.externalDeliveryReady === false
  )
) {
  throw new Error('publishing provider preflight list did not include the expected job-level states');
}

console.log('checked publishing provider job preflight states');

await expectStatus(
  `/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}/external-delivery/run`,
  400,
  {
    method: 'POST',
    headers
  }
);

const readyProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a clean Telegram package for external delivery dry-run.'
  })
});

const readyGenerated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: readyProject.id,
    platforms: ['telegram']
  })
});

const readyVariantIds = readyGenerated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: readyVariantIds
  })
});

const unreviewedReadyPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: readyProject.id,
    variantIds: readyVariantIds
  })
});

if (
  unreviewedReadyPackage.status !== 'draft' ||
  !unreviewedReadyPackage.checklist.some((item) => item.key === 'review_approved' && item.passed === false)
) {
  throw new Error('unapproved variants should keep publish package in draft review-gate state');
}

await approveVariants(auth.workspaceId, headers, readyVariantIds);

const readyPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: readyProject.id,
    variantIds: readyVariantIds
  })
});

if (readyPackage.status !== 'ready') {
  throw new Error('ready publish package was not created for external delivery dry-run');
}

const externalDeliveryJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: readyPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()
  })
});

const readyPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${externalDeliveryJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  readyPreflightRun.preflight.status !== 'ready' ||
  readyPreflightRun.preflight.externalDeliveryReady !== true ||
  readyPreflightRun.preflight.adapter !== 'telegram_official_api'
) {
  throw new Error('ready external delivery preflight did not expose controlled adapter readiness');
}

await expectStatus(
  `/workspaces/${auth.workspaceId}/publish-jobs/${externalDeliveryJob.id}/external-delivery/run`,
  403,
  {
    method: 'POST',
    headers: outsiderHeaders
  }
);

const externalDeliveryRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${externalDeliveryJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  externalDeliveryRun.provider !== 'publishing_external_delivery_dry_run' ||
  externalDeliveryRun.delivery.adapter !== 'telegram_official_api' ||
  externalDeliveryRun.delivery.dryRun !== true ||
  externalDeliveryRun.delivery.tokenRefresh.status !== 'skipped' ||
  externalDeliveryRun.delivery.providerRequest?.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate' ||
  externalDeliveryRun.delivery.providerRequest?.providerImplementation?.status !== 'real_rollout_candidate' ||
  externalDeliveryRun.job.status !== 'published' ||
  externalDeliveryRun.job.provider !== 'telegram_official_api' ||
  !externalDeliveryRun.job.releaseUrl ||
  !externalDeliveryRun.job.externalId
) {
  throw new Error('external delivery dry-run did not publish through the controlled provider boundary');
}

console.log('ran controlled external delivery dry-run');

const externalDeliveryDiagnostics = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${externalDeliveryRun.job.id}/diagnostics`,
  {
    headers
  }
);

if (
  externalDeliveryDiagnostics.providerContext?.adapter !== 'telegram_official_api' ||
  externalDeliveryDiagnostics.providerContext?.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate' ||
  externalDeliveryDiagnostics.providerContext?.providerImplementation?.status !== 'real_rollout_candidate' ||
  externalDeliveryDiagnostics.providerContext?.providerResponse?.category !== 'not_attempted' ||
  externalDeliveryDiagnostics.providerContext?.plaintextCredentialIncluded !== false ||
  !externalDeliveryDiagnostics.checks.some(
    (check) => check.key === 'provider_execution_context_recorded' && check.passed
  ) ||
  !externalDeliveryDiagnostics.checks.some((check) => check.key === 'provider_secrets_redacted' && check.passed)
) {
  throw new Error('publish job diagnostics did not expose provider execution context safely');
}

console.log('verified publish job provider execution diagnostics');

const mediumChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'medium',
    accountName: 'Publishing Smoke Medium',
    accountHandle: '@publishing-medium',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${mediumChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected'
  })
});

const mediumProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a clean Medium story package for Postiz-style provider dry-run.'
  })
});

const mediumGenerated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: mediumProject.id,
    platforms: ['medium']
  })
});

const mediumVariantIds = mediumGenerated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: mediumVariantIds
  })
});
await approveVariants(auth.workspaceId, headers, mediumVariantIds);

const mediumPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: mediumProject.id,
    variantIds: mediumVariantIds
  })
});

if (mediumPackage.status !== 'ready') {
  throw new Error('ready Medium package was not created for provider dry-run');
}

const mediumDryRunJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: mediumPackage.id,
    channelId: mediumChannel.id,
    scheduledFor: new Date(Date.now() + 4.25 * 60 * 60 * 1000).toISOString()
  })
});

const mediumPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${mediumDryRunJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  mediumPreflightRun.preflight.status !== 'ready' ||
  mediumPreflightRun.preflight.externalDeliveryReady !== true ||
  mediumPreflightRun.preflight.adapter !== 'medium_publication_api' ||
  mediumPreflightRun.preflight.runbook?.providerExecutionPlan?.currentBoundary !== 'controlled_dry_run' ||
  mediumPreflightRun.preflight.runbook?.providerExecutionPlan?.nextMilestone?.includes('preflight') !== true ||
  mediumPreflightRun.preflight.runbook?.providerImplementation?.family !== 'content_article'
) {
  throw new Error('Medium preflight did not expose Postiz-style dry-run adapter readiness');
}

const mediumDryRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${mediumDryRunJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  mediumDryRun.delivery.adapter !== 'medium_publication_api' ||
  mediumDryRun.delivery.dryRun !== true ||
  mediumDryRun.delivery.providerResponse?.category !== 'not_attempted' ||
  mediumDryRun.delivery.providerRequest?.payloadPlan?.kind !== 'story' ||
  !mediumDryRun.delivery.providerRequest?.payloadPlan?.requiredFields?.includes('publish_status') ||
  mediumDryRun.job.status !== 'published' ||
  mediumDryRun.job.provider !== 'medium_publication_api' ||
  !mediumDryRun.job.releaseUrl ||
  !mediumDryRun.job.externalId
) {
  throw new Error('Medium dry-run adapter did not publish through the controlled provider boundary');
}

console.log('verified representative Postiz-style content provider dry-run adapter');

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false
    }
  })
});

const realDeliveryBlockedJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: readyPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 4.5 * 60 * 60 * 1000).toISOString()
  })
});

const blockedDeliveryRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${realDeliveryBlockedJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  blockedDeliveryRun.provider !== 'publishing_external_delivery_safe_skip' ||
  blockedDeliveryRun.delivery.adapter !== 'telegram_official_api' ||
  blockedDeliveryRun.delivery.dryRun !== false ||
  blockedDeliveryRun.delivery.realDeliveryReady !== false ||
  blockedDeliveryRun.delivery.status !== 'failed' ||
  blockedDeliveryRun.delivery.mode !== 'credential_not_ready' ||
  blockedDeliveryRun.delivery.providerResponse?.category !== 'credential_missing' ||
  blockedDeliveryRun.delivery.providerResponse?.retryable !== false ||
  !blockedDeliveryRun.delivery.providerRequest?.missing?.includes('channel_credential') ||
  blockedDeliveryRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  blockedDeliveryRun.job.status !== 'failed' ||
  blockedDeliveryRun.job.releaseUrl !== null ||
  !blockedDeliveryRun.job.failureReason?.includes('configured redacted credential metadata')
) {
  throw new Error('Telegram real delivery safety gate did not require credential posture');
}

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot-token:env-ref'
  })
});

const defaultEnvReferenceJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: readyPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 4.6 * 60 * 60 * 1000).toISOString()
  })
});

const defaultEnvReferenceRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${defaultEnvReferenceJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  defaultEnvReferenceRun.delivery.mode !== 'real_send_disabled' ||
  defaultEnvReferenceRun.delivery.providerResponse?.category !== 'rollout_disabled' ||
  defaultEnvReferenceRun.delivery.providerResponse?.retryable !== false ||
  defaultEnvReferenceRun.delivery.providerRequest?.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  defaultEnvReferenceRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  !defaultEnvReferenceRun.delivery.providerRequest?.missing?.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED') ||
  defaultEnvReferenceRun.job.status !== 'failed' ||
  !defaultEnvReferenceRun.job.failureReason?.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED')
) {
  throw new Error('Telegram real delivery safety gate did not apply the default env credential reference');
}

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      telegramBotTokenEnv: 'MAXSOCIAL_TELEGRAM_BOT_TOKEN'
    }
  })
});

const realSendDisabledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: readyPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 4.65 * 60 * 60 * 1000).toISOString()
  })
});

const realSendDisabledRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${realSendDisabledJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  realSendDisabledRun.delivery.mode !== 'real_send_disabled' ||
  realSendDisabledRun.delivery.providerResponse?.category !== 'rollout_disabled' ||
  realSendDisabledRun.delivery.providerResponse?.retryable !== false ||
  realSendDisabledRun.delivery.providerRequest?.credentialReference !== 'MAXSOCIAL_TELEGRAM_BOT_TOKEN' ||
  realSendDisabledRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  realSendDisabledRun.delivery.providerRequest?.chatId !== '@publishing_connected' ||
  !realSendDisabledRun.delivery.providerRequest?.missing?.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED') ||
  typeof realSendDisabledRun.delivery.providerRequest?.textBytes !== 'number' ||
  realSendDisabledRun.job.status !== 'failed' ||
  !realSendDisabledRun.job.failureReason?.includes('MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED')
) {
  throw new Error('Telegram real delivery safety gate did not preserve env credential reference boundary');
}

console.log('verified Telegram credential reference safety gate');

const providerRetryJob = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${realSendDisabledRun.job.id}/retry`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({ runImmediately: true })
  }
);

if (
  providerRetryJob.status !== 'scheduled' ||
  providerRetryJob.provider !== 'telegram_official_api' ||
  providerRetryJob.channelId !== connectedChannel.id ||
  providerRetryJob.publishedAt !== null ||
  providerRetryJob.releaseUrl !== null ||
  providerRetryJob.externalId !== null ||
  !providerRetryJob.manualNote?.includes('Provider retry staged') ||
  !providerRetryJob.manualChecklist?.some((item) => /provider preflight/i.test(item))
) {
  throw new Error('provider-aware publish retry did not stage a safe provider retry job');
}

console.log('verified provider-aware publish retry staging');

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'mock_success'
    }
  })
});

const telegramMockAdapterJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: readyPackage.id,
    channelId: connectedChannel.id,
    scheduledFor: new Date(Date.now() + 4.75 * 60 * 60 * 1000).toISOString()
  })
});

const telegramMockAdapterRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${telegramMockAdapterJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  telegramMockAdapterRun.provider !== 'publishing_external_delivery_dry_run' ||
  telegramMockAdapterRun.delivery.adapter !== 'telegram_official_api' ||
  telegramMockAdapterRun.delivery.dryRun !== false ||
  telegramMockAdapterRun.delivery.mode !== 'mock_success' ||
  telegramMockAdapterRun.delivery.providerResponse?.category !== 'mock_delivered' ||
  telegramMockAdapterRun.delivery.providerResponse?.retryable !== false ||
  telegramMockAdapterRun.delivery.providerRequest?.mock !== true ||
  telegramMockAdapterRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  telegramMockAdapterRun.job.status !== 'published' ||
  !telegramMockAdapterRun.job.releaseUrl?.startsWith('https://t.me/')
) {
  throw new Error('Telegram mock adapter contract did not complete controlled delivery');
}

console.log('verified Telegram mock adapter contract');

const slackChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'slack',
    accountName: 'Publishing Smoke Slack',
    accountHandle: '#publishing-connected',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'slack-webhook:env-ref'
  })
});

const slackProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a clean Slack package for webhook adapter dry-run.'
  })
});

const slackGenerated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: slackProject.id,
    platforms: ['slack']
  })
});

const slackVariantIds = slackGenerated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: slackVariantIds
  })
});
await approveVariants(auth.workspaceId, headers, slackVariantIds);

const slackPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: slackProject.id,
    variantIds: slackVariantIds
  })
});

if (slackPackage.status !== 'ready') {
  throw new Error('ready Slack package was not created for webhook adapter dry-run');
}

const slackDryRunJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: slackPackage.id,
    channelId: slackChannel.id,
    scheduledFor: new Date(Date.now() + 4.8 * 60 * 60 * 1000).toISOString()
  })
});

const slackPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${slackDryRunJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  slackPreflightRun.preflight.status !== 'ready' ||
  slackPreflightRun.preflight.externalDeliveryReady !== true ||
  slackPreflightRun.preflight.adapter !== 'slack_incoming_webhook'
) {
  throw new Error('Slack preflight did not expose incoming webhook adapter readiness');
}

const slackDryRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${slackDryRunJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  slackDryRun.delivery.adapter !== 'slack_incoming_webhook' ||
  slackDryRun.delivery.dryRun !== true ||
  slackDryRun.delivery.providerResponse?.category !== 'not_attempted' ||
  slackDryRun.delivery.providerRequest?.payloadPlan?.kind !== 'incoming_webhook_message' ||
  !slackDryRun.delivery.providerRequest?.payloadPlan?.requiredFields?.includes('text') ||
  slackDryRun.job.status !== 'published'
) {
  throw new Error('Slack webhook adapter dry-run did not publish through the controlled provider boundary');
}

await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      slackWebhookUrlEnv: 'MAXSOCIAL_SLACK_WEBHOOK_URL'
    }
  })
});

const slackRealSendDisabledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: slackPackage.id,
    channelId: slackChannel.id,
    scheduledFor: new Date(Date.now() + 4.85 * 60 * 60 * 1000).toISOString()
  })
});

const slackRealSendDisabledRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${slackRealSendDisabledJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  slackRealSendDisabledRun.delivery.mode !== 'real_send_disabled' ||
  slackRealSendDisabledRun.delivery.providerResponse?.category !== 'rollout_disabled' ||
  slackRealSendDisabledRun.delivery.providerResponse?.retryable !== false ||
  slackRealSendDisabledRun.delivery.providerRequest?.credentialReference !== 'MAXSOCIAL_SLACK_WEBHOOK_URL' ||
  slackRealSendDisabledRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  !slackRealSendDisabledRun.delivery.providerRequest?.missing?.includes('MAXSOCIAL_SLACK_REAL_SEND_ENABLED') ||
  typeof slackRealSendDisabledRun.delivery.providerRequest?.textBytes !== 'number' ||
  slackRealSendDisabledRun.job.status !== 'failed'
) {
  throw new Error('Slack real delivery safety gate did not preserve env credential reference boundary');
}

await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'mock_success'
    }
  })
});

const slackMockAdapterJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: slackPackage.id,
    channelId: slackChannel.id,
    scheduledFor: new Date(Date.now() + 4.9 * 60 * 60 * 1000).toISOString()
  })
});

const slackMockAdapterRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${slackMockAdapterJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  slackMockAdapterRun.delivery.adapter !== 'slack_incoming_webhook' ||
  slackMockAdapterRun.delivery.dryRun !== false ||
  slackMockAdapterRun.delivery.mode !== 'mock_success' ||
  slackMockAdapterRun.delivery.providerResponse?.category !== 'mock_delivered' ||
  slackMockAdapterRun.delivery.providerRequest?.mock !== true ||
  slackMockAdapterRun.job.status !== 'published'
) {
  throw new Error('Slack mock adapter contract did not complete controlled delivery');
}

console.log('verified Slack webhook adapter contract');

const discordChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'discord',
    accountName: 'Publishing Smoke Discord',
    accountHandle: '#publishing-connected',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${discordChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'discord-webhook:env-ref'
  })
});

const discordProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a clean Discord package for webhook adapter dry-run.'
  })
});

const discordGenerated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: discordProject.id,
    platforms: ['discord']
  })
});

const discordVariantIds = discordGenerated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: discordVariantIds
  })
});
await approveVariants(auth.workspaceId, headers, discordVariantIds);

const discordPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: discordProject.id,
    variantIds: discordVariantIds
  })
});

if (discordPackage.status !== 'ready') {
  throw new Error('ready Discord package was not created for webhook adapter dry-run');
}

const discordDryRunJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: discordPackage.id,
    channelId: discordChannel.id,
    scheduledFor: new Date(Date.now() + 4.92 * 60 * 60 * 1000).toISOString()
  })
});

const discordPreflightRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${discordDryRunJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  discordPreflightRun.preflight.status !== 'ready' ||
  discordPreflightRun.preflight.externalDeliveryReady !== true ||
  discordPreflightRun.preflight.adapter !== 'discord_webhook'
) {
  throw new Error('Discord preflight did not expose webhook adapter readiness');
}

const discordDryRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${discordDryRunJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  discordDryRun.delivery.adapter !== 'discord_webhook' ||
  discordDryRun.delivery.dryRun !== true ||
  discordDryRun.delivery.providerResponse?.category !== 'not_attempted' ||
  discordDryRun.delivery.providerRequest?.payloadPlan?.kind !== 'incoming_webhook_message' ||
  !discordDryRun.delivery.providerRequest?.payloadPlan?.requiredFields?.includes('content') ||
  discordDryRun.job.status !== 'published'
) {
  throw new Error('Discord webhook adapter dry-run did not publish through the controlled provider boundary');
}

await request(`/workspaces/${auth.workspaceId}/channels/${discordChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      discordWebhookUrlEnv: 'MAXSOCIAL_DISCORD_WEBHOOK_URL'
    }
  })
});

const discordRealSendDisabledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: discordPackage.id,
    channelId: discordChannel.id,
    scheduledFor: new Date(Date.now() + 4.95 * 60 * 60 * 1000).toISOString()
  })
});

const discordRealSendDisabledRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${discordRealSendDisabledJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  discordRealSendDisabledRun.delivery.mode !== 'real_send_disabled' ||
  discordRealSendDisabledRun.delivery.providerResponse?.category !== 'rollout_disabled' ||
  discordRealSendDisabledRun.delivery.providerResponse?.retryable !== false ||
  discordRealSendDisabledRun.delivery.providerRequest?.credentialReference !== 'MAXSOCIAL_DISCORD_WEBHOOK_URL' ||
  discordRealSendDisabledRun.delivery.providerRequest?.plaintextCredentialIncluded !== false ||
  !discordRealSendDisabledRun.delivery.providerRequest?.missing?.includes('MAXSOCIAL_DISCORD_REAL_SEND_ENABLED') ||
  typeof discordRealSendDisabledRun.delivery.providerRequest?.textBytes !== 'number' ||
  discordRealSendDisabledRun.job.status !== 'failed'
) {
  throw new Error('Discord real delivery safety gate did not preserve env credential reference boundary');
}

await request(`/workspaces/${auth.workspaceId}/channels/${discordChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'mock_success'
    }
  })
});

const discordMockAdapterJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: discordPackage.id,
    channelId: discordChannel.id,
    scheduledFor: new Date(Date.now() + 4.98 * 60 * 60 * 1000).toISOString()
  })
});

const discordMockAdapterRun = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${discordMockAdapterJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  discordMockAdapterRun.delivery.adapter !== 'discord_webhook' ||
  discordMockAdapterRun.delivery.dryRun !== false ||
  discordMockAdapterRun.delivery.mode !== 'mock_success' ||
  discordMockAdapterRun.delivery.providerResponse?.category !== 'mock_delivered' ||
  discordMockAdapterRun.delivery.providerRequest?.mock !== true ||
  discordMockAdapterRun.job.status !== 'published'
) {
  throw new Error('Discord mock adapter contract did not complete controlled delivery');
}

console.log('verified Discord webhook adapter contract');

await request(`/workspaces/${auth.workspaceId}/channels/${connectedChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      telegramBotTokenEnv: 'MAXSOCIAL_TELEGRAM_BOT_TOKEN'
    }
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${slackChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      slackWebhookUrlEnv: 'MAXSOCIAL_SLACK_WEBHOOK_URL'
    }
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${discordChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    settings: {
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      discordWebhookUrlEnv: 'MAXSOCIAL_DISCORD_WEBHOOK_URL'
    }
  })
});

await expectStatus(`/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`, 403, {
  headers: outsiderHeaders
});

const realDeliveryReadiness = await request(
  `/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`,
  { headers }
);

const telegramRollout = realDeliveryReadiness.providers.find((item) => item.platform === 'telegram');
const slackRollout = realDeliveryReadiness.providers.find((item) => item.platform === 'slack');
const discordRollout = realDeliveryReadiness.providers.find((item) => item.platform === 'discord');

if (
  realDeliveryReadiness.provider !== 'publishing_real_delivery_readiness' ||
  realDeliveryReadiness.summary.providerCount !== 3 ||
  realDeliveryReadiness.summary.configuredChannelCount < 3 ||
  realDeliveryReadiness.summary.realNetworkDeliveryEnabled !== false ||
  !telegramRollout ||
  !slackRollout ||
  !discordRollout
) {
  throw new Error('real delivery rollout readiness did not expose provider summary');
}

const expectedRollouts = [
  {
    rollout: telegramRollout,
    adapter: 'telegram_official_api',
    credentialReference: 'MAXSOCIAL_TELEGRAM_BOT_TOKEN',
    gate: 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED'
  },
  {
    rollout: slackRollout,
    adapter: 'slack_incoming_webhook',
    credentialReference: 'MAXSOCIAL_SLACK_WEBHOOK_URL',
    gate: 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED'
  },
  {
    rollout: discordRollout,
    adapter: 'discord_webhook',
    credentialReference: 'MAXSOCIAL_DISCORD_WEBHOOK_URL',
    gate: 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED'
  }
];

for (const expected of expectedRollouts) {
  const channelReadiness = expected.rollout.channels.find(
    (channel) => channel.credentialReference === expected.credentialReference
  );
  if (
    expected.rollout.adapter !== expected.adapter ||
    expected.rollout.rolloutGateEnv !== expected.gate ||
    expected.rollout.rolloutGateEnabled !== false ||
    expected.rollout.status !== 'blocked' ||
    !Array.isArray(expected.rollout.runbook) ||
    expected.rollout.runbook.length < 3 ||
    channelReadiness?.credentialReference !== expected.credentialReference ||
    typeof channelReadiness.credentialEnvAvailable !== 'boolean' ||
    channelReadiness.rolloutGateEnabled !== false ||
    channelReadiness.ready !== false ||
    !channelReadiness.blockers.includes('rollout_gate')
  ) {
    throw new Error(`${expected.adapter} rollout readiness did not expose safe blockers`);
  }
}

console.log('checked real delivery rollout readiness gates');

const youtubeChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'youtube',
    accountName: 'Publishing Smoke YouTube',
    accountHandle: '@publishing_youtube',
    connectionMode: 'oauth',
    publishingMode: 'automatic'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${youtubeChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'oauth-token:yt-...smoke'
  })
});

const youtubeProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create a clean YouTube package for token refresh dry-run.'
  })
});

const youtubeGenerated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: youtubeProject.id,
    platforms: ['youtube']
  })
});

const youtubeVariantIds = youtubeGenerated.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: youtubeVariantIds
  })
});
await approveVariants(auth.workspaceId, headers, youtubeVariantIds);

const youtubePackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: youtubeProject.id,
    variantIds: youtubeVariantIds
  })
});

// Video platforms now require an approved final render before a package can be ready, so a
// text-only YouTube package must stay in draft. The OAuth token-refresh path is covered by
// apps/api/src/publishing/youtube-api.test.ts.
if (youtubePackage.status !== 'draft') {
  throw new Error(`text-only YouTube package should stay draft until final media is approved, got ${youtubePackage.status}`);
}

console.log('kept text-only YouTube package in draft until final media is approved');

await runPostizStyleProviderDryRunSmoke({
  workspaceId: auth.workspaceId,
  headers,
  topicId: topic.id,
  platform: 'devto',
  label: 'DEV.to',
  accountHandle: '@publishing-devto',
  connectionMode: 'api_key',
  adapter: 'devto_api',
  payloadKind: 'developer_article',
  requiredField: 'markdown_body',
  minutesFromNow: 5.1 * 60
});

await runPostizStyleProviderDryRunSmoke({
  workspaceId: auth.workspaceId,
  headers,
  topicId: topic.id,
  platform: 'listmonk',
  label: 'Listmonk',
  accountHandle: 'publishing-list',
  connectionMode: 'api_key',
  adapter: 'listmonk_api',
  payloadKind: 'email_campaign',
  requiredField: 'list_ids',
  minutesFromNow: 5.2 * 60
});

console.log('verified representative Postiz-style article and campaign dry-run adapters');

const rescheduledFor = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();
const rescheduledJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ scheduledFor: rescheduledFor })
});

if (rescheduledJob.status !== 'scheduled' || new Date(rescheduledJob.scheduledFor).toISOString() !== rescheduledFor) {
  throw new Error('scheduled publish job was not rescheduled');
}
console.log('rescheduled publish job');

const assistedJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    manualNote: 'Use this handoff for the manual publishing operator.',
    manualChecklist: ['Open native platform', 'Copy approved body', 'Capture release URL']
  })
});

if (
  assistedJob.manualNote !== 'Use this handoff for the manual publishing operator.' ||
  assistedJob.manualChecklist.length !== 3
) {
  throw new Error('manual publishing assistance was not saved on the job');
}
console.log('updated manual publish assistance');

const calendar = await request(`/workspaces/${auth.workspaceId}/publishing-calendar`, { headers });
if (
  !calendar.days.some((day) =>
    day.jobs.some((job) => job.id === assistedJob.id && job.manualChecklist?.length === 3)
  )
) {
  throw new Error('publishing calendar did not include assisted scheduled job');
}
console.log('listed publishing calendar with manual assistance');

const cancelledJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ cancel: true })
});

if (cancelledJob.status !== 'cancelled') {
  throw new Error('scheduled publish job was not cancelled');
}
console.log('cancelled scheduled publish job');

const mockJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: channel.id,
    runImmediately: true
  })
});

if (mockJob.status !== 'failed' || !mockJob.provider.includes('mock')) {
  throw new Error('controlled mock publish job did not report the expected failure status');
}
console.log('ran controlled mock publish job with visible failure');

const channelHealthAfterFailure = await request(`/workspaces/${auth.workspaceId}/publishing-channel-health`, {
  headers
});

if (
  !channelHealthAfterFailure.channels.some(
    (item) => item.channel.id === channel.id && item.status === 'attention' && item.recentJobs.failed >= 1
  )
) {
  throw new Error('publishing channel health did not reflect recent failed publish jobs');
}

console.log('updated channel health after failed publish job');

const failedDiagnostics = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${mockJob.id}/diagnostics`,
  { headers }
);

if (
  failedDiagnostics.job.id !== mockJob.id ||
  !failedDiagnostics.recommendedActions.some((action) => action.toLowerCase().includes('retry')) ||
  !failedDiagnostics.checks.some((check) => check.key === 'failure_visible' && check.passed) ||
  failedDiagnostics.timeline.auditEvents.length < 1 ||
  failedDiagnostics.timeline.notifications.length < 1
) {
  throw new Error('publish job diagnostics did not expose failure context and timeline');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publish-jobs/${mockJob.id}/diagnostics`, 403, {
  headers: outsiderHeaders
});

console.log('loaded failed publish job diagnostics');

// The controlled mock provider fails precisely because this package is not ready, and retries
// require a ready approved package, so the retry must be refused here.
await expectStatus(`/workspaces/${auth.workspaceId}/publish-jobs/${mockJob.id}/retry`, 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({ runImmediately: true })
});
console.log('refused retry for a job whose package is not ready');

// Continue the release -> metrics chain with a published job from a ready package.
const releaseProject = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, topicId: topic.id, brief: 'Ready package for the release metrics chain.' })
});
const releaseVariants = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: releaseProject.id, platforms: ['telegram'] })
});
const releaseVariantIds = releaseVariants.variants.map((variant) => variant.id);
await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, variantIds: releaseVariantIds })
});
await approveVariants(auth.workspaceId, headers, releaseVariantIds);
const releasePackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: releaseProject.id, variantIds: releaseVariantIds })
});
if (releasePackage.status !== 'ready') {
  throw new Error(`release chain package should be ready, got ${releasePackage.status}`);
}
const retryJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, publishPackageId: releasePackage.id, channelId: channel.id, runImmediately: true })
});
if (retryJob.status !== 'published') {
  throw new Error(`controlled mock job on a ready package should publish, got ${retryJob.status}`);
}
console.log('published controlled mock job from a ready package');

await expectStatus(`/workspaces/${auth.workspaceId}/publish-jobs/${retryJob.id}/metrics`, 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishJobId: retryJob.id,
    impressions: 500,
    engagements: 40
  })
});

const trackedRetryJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${retryJob.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    releaseUrl: `https://maxsocial.local/releases/${retryJob.id}`,
    externalId: `retry-${retryJob.id.slice(0, 8)}`
  })
});

if (!trackedRetryJob.releaseUrl || !trackedRetryJob.externalId) {
  throw new Error('publish job release tracking fields were not saved');
}
console.log('tracked retry release URL and external ID');

const metricSnapshot = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${trackedRetryJob.id}/metrics`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishJobId: trackedRetryJob.id,
    impressions: 1200,
    engagements: 96,
    clicks: 24,
    shares: 8,
    comments: 11,
    saves: 17,
    source: 'manual_smoke',
    note: 'Manual metric snapshot from publishing smoke.'
  })
});

if (
  metricSnapshot.publishJobId !== trackedRetryJob.id ||
  metricSnapshot.impressions !== 1200 ||
  metricSnapshot.engagements !== 96 ||
  metricSnapshot.publishJob.id !== trackedRetryJob.id
) {
  throw new Error('publish metric snapshot was not created for the tracked publish job');
}

const metricSnapshots = await request(`/workspaces/${auth.workspaceId}/publish-metrics`, { headers });
const metricsSummary = await request(`/workspaces/${auth.workspaceId}/publish-metrics/summary`, { headers });
const topicPerformance = await request(`/workspaces/${auth.workspaceId}/topic-performance`, { headers });
const weeklyReview = await request(`/workspaces/${auth.workspaceId}/weekly-review`, { headers });
const distributionPerformance = await request(`/workspaces/${auth.workspaceId}/distribution-performance`, { headers });
const distributionExperiments = await request(`/workspaces/${auth.workspaceId}/distribution-experiments`, { headers });
if (
  !metricSnapshots.some((item) => item.id === metricSnapshot.id) ||
  metricsSummary.provider !== 'manual_publish_metrics' ||
  metricsSummary.trackedJobCount < 1 ||
  metricsSummary.totals.impressions < 1200 ||
  metricsSummary.engagementRate <= 0 ||
  !metricsSummary.variantComparisons.some(
    (item) =>
      item.publishJobId === trackedRetryJob.id &&
      item.platform === channel.platform &&
      item.impressions >= 1200 &&
      item.engagementRate > 0 &&
      item.title.length > 0
  ) ||
  !metricsSummary.topJobs.some((item) => item.id === metricSnapshot.id)
) {
  throw new Error('publish metric snapshots and summary did not expose manual analytics loop');
}

if (
  topicPerformance.provider !== 'manual_topic_performance' ||
  topicPerformance.trackedPublishJobCount < 1 ||
  !topicPerformance.topics.some(
    (item) =>
      item.topic.id === topic.id &&
      item.totals.impressions >= 1200 &&
      item.engagementRate > 0 &&
      item.recommendationSeed.includes(topic.title)
  )
) {
  throw new Error('topic performance did not connect publish metrics back to the next-topic loop');
}

if (
  weeklyReview.provider !== 'manual_weekly_review' ||
  weeklyReview.trackedPublishJobCount < 1 ||
  weeklyReview.totals.impressions < 1200 ||
  weeklyReview.engagementRate <= 0 ||
  !weeklyReview.summary.includes('topic') ||
  !weeklyReview.winningTopics.some((item) => item.topic.id === topic.id) ||
  !weeklyReview.recommendedActions.some((action) => action.includes(topic.title))
) {
  throw new Error('weekly review did not summarize tracked publishing metrics for next-topic planning');
}

if (
  distributionPerformance.provider !== 'manual_distribution_performance' ||
  distributionPerformance.trackedPublishJobCount < 1 ||
  !distributionPerformance.platforms.some(
    (item) =>
      item.platform === channel.platform &&
      item.totals.impressions >= 1200 &&
      item.engagementRate > 0 &&
      item.recommendationSeed.includes(channel.platform)
  ) ||
  !distributionPerformance.channels.some(
    (item) =>
      item.channel.id === channel.id &&
      item.totals.impressions >= 1200 &&
      item.engagementRate > 0 &&
      item.recommendationSeed.includes(channel.accountName)
  )
) {
  throw new Error('distribution performance did not summarize platform and channel metrics');
}

if (
  distributionExperiments.provider !== 'manual_distribution_experiments' ||
  distributionExperiments.source !== 'distribution_performance' ||
  distributionExperiments.trackedPublishJobCount < 1 ||
  !distributionExperiments.experiments.some(
    (item) =>
      item.scope === 'channel' &&
      item.channel?.id === channel.id &&
      item.styleExperiment.length > 20 &&
      item.postingTimeExperiment.includes(':00') &&
      item.feedbackAction.includes(channel.accountName)
  )
) {
  throw new Error('distribution experiments did not translate metrics into channel-specific tests');
}

const weeklyReviewRecommendation = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'weekly review next topic',
    inspirationItemIds: [],
    selectedChannelIds: [],
    feedbackSeed: {
      source: 'weekly_review',
      summary: weeklyReview.summary,
      actions: weeklyReview.recommendedActions,
      topicIds: weeklyReview.winningTopics.map((item) => item.topic.id)
    }
  })
});

if (
  weeklyReviewRecommendation.status !== 'completed' ||
  weeklyReviewRecommendation.input?.feedbackSeed?.source !== 'weekly_review' ||
  weeklyReviewRecommendation.topicCandidates.length < 1 ||
  !weeklyReviewRecommendation.topicCandidates.some((candidate) =>
    candidate.angle.includes('weekly review feedback')
  )
) {
  throw new Error('weekly review feedback did not feed the next recommendation run');
}

const distributionExperimentRecommendation = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'distribution experiment next topic',
    inspirationItemIds: [],
    selectedChannelIds: [channel.id],
    feedbackSeed: {
      source: 'distribution_performance',
      summary: distributionExperiments.summary,
      actions: distributionExperiments.recommendedActions,
      topicIds: []
    }
  })
});

if (
  distributionExperimentRecommendation.status !== 'completed' ||
  distributionExperimentRecommendation.input?.feedbackSeed?.source !== 'distribution_performance' ||
  distributionExperimentRecommendation.topicCandidates.length < 1 ||
  !distributionExperimentRecommendation.topicCandidates.some((candidate) =>
    candidate.angle.includes('distribution performance feedback')
  )
) {
  throw new Error('distribution experiments did not feed the next recommendation run');
}

await expectStatus(`/workspaces/${auth.workspaceId}/publish-metrics`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/publish-metrics/summary`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/topic-performance`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/weekly-review`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/distribution-performance`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/distribution-experiments`, 403, {
  headers: outsiderHeaders
});
await expectStatus(`/workspaces/${auth.workspaceId}/publish-jobs/${trackedRetryJob.id}/metrics`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishJobId: trackedRetryJob.id,
    impressions: 1
  })
});

console.log(
  'recorded manual publish metrics, topic/distribution signals, weekly review, and feedback-seeded recommendation'
);

const packages = await request(`/workspaces/${auth.workspaceId}/publish-packages`, { headers });
const jobs = await request(`/workspaces/${auth.workspaceId}/publish-jobs`, { headers });
const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events?limit=200`, { headers });

if (!packages.some((item) => item.id === publishPackage.id)) {
  throw new Error('publish package list did not include created package');
}

if (jobs.length < 3) {
  throw new Error('publish job list did not include cancelled, failed, and retry jobs');
}

if (!jobs.some((item) => item.id === trackedRetryJob.id && item.releaseUrl && item.externalId)) {
  throw new Error('publish job list did not include tracked release details');
}

if (!notifications.some((item) => item.type === 'publish_package.created')) {
  throw new Error('package notification was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.scheduled')) {
  throw new Error('publish job audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.rescheduled')) {
  throw new Error('publish job reschedule audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.cancelled')) {
  throw new Error('publish job cancellation audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.retry_created')) {
  throw new Error('publish job retry audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.release_tracked')) {
  throw new Error('publish job release tracking audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.manual_assist_updated')) {
  throw new Error('publish job manual assistance audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_metrics.snapshot_created')) {
  throw new Error('publish metric snapshot audit event was not visible');
}

if (
  !auditEvents.some(
    (item) =>
      item.action === 'recommendation.completed' &&
      item.entityId === weeklyReviewRecommendation.id &&
      item.metadata?.feedbackSeedSource === 'weekly_review'
  )
) {
  throw new Error('weekly review seeded recommendation audit event was not visible');
}

if (
  !auditEvents.some(
    (item) =>
      item.action === 'recommendation.completed' &&
      item.entityId === distributionExperimentRecommendation.id &&
      item.metadata?.feedbackSeedSource === 'distribution_performance'
  )
) {
  throw new Error('distribution experiment seeded recommendation audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publishing_provider.preflighted')) {
  throw new Error('publishing provider preflight audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.external_delivery_dry_run')) {
  throw new Error('publish job external delivery dry-run audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.external_delivery_safe_skip')) {
  throw new Error('publish job external delivery safe-skip audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_job.external_delivery_mock_run')) {
  throw new Error('publish job external delivery mock-run audit event was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.cancelled')) {
  throw new Error('publish job cancellation notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.release_tracked')) {
  throw new Error('publish job release tracking notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.manual_assist_updated')) {
  throw new Error('publish job manual assistance notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.external_delivery_dry_run')) {
  throw new Error('publish job external delivery dry-run notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.external_delivery_safe_skip')) {
  throw new Error('publish job external delivery safe-skip notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_job.external_delivery_mock_run')) {
  throw new Error('publish job external delivery mock-run notification was not visible');
}

if (!notifications.some((item) => item.type === 'publish_metrics.snapshot_created')) {
  throw new Error('publish metric snapshot notification was not visible');
}

console.log('listed publishing notifications and audit events');
console.log('\nM7 publishing smoke passed.');
