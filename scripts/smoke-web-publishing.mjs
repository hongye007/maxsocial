const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-publishing-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectPage(path, expectedText) {
  const response = await fetch(`${webUrl}${path}`);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }

  if (!text.includes(expectedText)) {
    throw new Error(`${path} did not render expected text: ${expectedText}`);
  }
}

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

function withExternalDeliveryConfirmation(path, options) {
  if (!path.includes('/external-delivery/run') || options.body) {
    return options;
  }

  return {
    ...options,
    body: JSON.stringify({
      confirmation: 'RUN_EXTERNAL_DELIVERY',
      note: 'Web publishing smoke external delivery run.'
    })
  };
}

await expectPage('/publishing', '我的发布');
console.log('publishing workspace page rendered');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Publishing Smoke',
    email,
    password,
    workspaceName: 'Web Publishing Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const initialRealDeliveryReadiness = await request(
  `/workspaces/${auth.workspaceId}/publishing-real-delivery-readiness`,
  { headers }
);

if (
  initialRealDeliveryReadiness.provider !== 'publishing_real_delivery_readiness' ||
  initialRealDeliveryReadiness.summary.providerCount !== 3 ||
  !initialRealDeliveryReadiness.providers.some((provider) => provider.platform === 'telegram') ||
  !initialRealDeliveryReadiness.providers.some((provider) => provider.platform === 'slack') ||
  !initialRealDeliveryReadiness.providers.some((provider) => provider.platform === 'discord')
) {
  throw new Error('web publishing readiness dependency did not expose real delivery rollout providers');
}

const slackReadiness = initialRealDeliveryReadiness.providers.find((provider) => provider.platform === 'slack');
const slackOAuthEnvKeys = slackReadiness?.oauthApp?.env.map((item) => item.key).sort() ?? [];
if (
  slackReadiness?.oauthApp?.plaintextIncluded !== false ||
  slackOAuthEnvKeys.join(',') !== 'SLACK_ID,SLACK_SECRET,SLACK_SIGNING_SECRET'
) {
  throw new Error('Slack OAuth app env readiness did not expose the expected non-secret env contract');
}

console.log('loaded real delivery rollout readiness for publishing page');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'A repeatable release-note publishing workflow',
    content:
      'Strong publishing operations validate platform variants, prepare a manual package, and run a controlled job before launch.',
    hook: 'Treat publishing as an operations loop, not a last-minute copy task.',
    category: 'Publishing Operations',
    tags: ['web', 'publishing']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MVP publish workflow',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: []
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
    brief: topic.angle
  })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['telegram', 'x']
  })
});

const variantIds = generated.variants.map((variant) => variant.id);
if (variantIds.length !== 2) {
  throw new Error('web publishing dependency did not generate two variants');
}
console.log('generated variants for publishing');

const validations = await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds
  })
});

if (validations.length !== variantIds.length) {
  throw new Error('publishing page dependency did not validate every variant');
}
console.log('validated variants');

for (const variantId of variantIds) {
  await request('/content-variant-review', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspaceId: auth.workspaceId,
      variantId,
      status: 'ready_for_review'
    })
  });
  await request('/content-variant-review', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspaceId: auth.workspaceId,
      variantId,
      status: 'approved'
    })
  });
}
console.log('approved variants for publishing');

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds
  })
});

if (!publishPackage.id || publishPackage.projectId !== project.id) {
  throw new Error('publishing page dependency did not create a package for the selected project');
}

if (
  publishPackage.status !== 'ready' ||
  !publishPackage.checklist.some((item) => item.key === 'review_approved' && item.passed === true) ||
  !publishPackage.packageItems.every((item) => item.reviewStatus === 'approved')
) {
  throw new Error('publishing page dependency did not expose publish package review readiness');
}
console.log('created publish package');

const telegramChannel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Web Publishing Telegram',
    accountHandle: '@web_publishing_smoke',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${telegramChannel.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    authStatus: 'connected',
    credentialSecretStatus: 'configured',
    credentialSecretLabel: 'telegram-bot:configured'
  })
});

const scheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: telegramChannel.id,
    scheduledFor: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  })
});

const providerPreflight = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}/provider-preflight/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  providerPreflight.preflight.adapter !== 'telegram_official_api' ||
  providerPreflight.preflight.runbook?.payloadPlan?.kind !== 'chat_message' ||
  !providerPreflight.preflight.runbook?.payloadPlan?.requiredFields?.includes('chat_id') ||
  providerPreflight.preflight.runbook?.providerCatalog?.rolloutStage !== 'dry_run_adapter' ||
  providerPreflight.preflight.runbook?.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate'
) {
  throw new Error('web publishing dependency did not expose provider preflight payload-plan data');
}

console.log('loaded provider preflight payload plan and execution plan for publishing page');

const externalDelivery = await request(
  `/workspaces/${auth.workspaceId}/publish-jobs/${scheduledJob.id}/external-delivery/run`,
  {
    method: 'POST',
    headers
  }
);

if (
  externalDelivery.delivery.providerRequest?.payloadPlan?.kind !== 'chat_message' ||
  externalDelivery.delivery.providerRequest?.providerExecutionPlan?.currentBoundary !== 'real_rollout_candidate' ||
  externalDelivery.delivery.providerRequest?.providerImplementation?.status !== 'real_rollout_candidate' ||
  externalDelivery.job.status !== 'published'
) {
  throw new Error('web publishing dependency did not expose external delivery execution plan data');
}

console.log('loaded external delivery payload plan and execution plan for publishing page');

const mockJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    runImmediately: true
  })
});

if (!['published', 'failed'].includes(mockJob.status) || mockJob.publishPackageId !== publishPackage.id) {
  throw new Error('publishing page dependency did not create a controlled mock job');
}
console.log('created controlled mock publish job');

const trackedJob = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${mockJob.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    releaseUrl: `https://maxsocial.local/web-publishing/${mockJob.id}`,
    externalId: `web-${mockJob.id.slice(0, 8)}`
  })
});

const metricSnapshot = await request(`/workspaces/${auth.workspaceId}/publish-jobs/${trackedJob.id}/metrics`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishJobId: trackedJob.id,
    impressions: 900,
    engagements: 81,
    clicks: 18,
    shares: 5,
    comments: 7,
    saves: 9,
    source: 'manual_web_smoke',
    note: 'Manual web smoke snapshot for the publish-to-next-topic loop.'
  })
});

// The weekly review only counts works whose release is complete on every required platform
// (see apps/api/src/feedback/feedback-evidence.ts). This single mock job is not, so only the
// raw metric summary is asserted here; the policy itself is covered by feedback-policy.test.ts.
const weeklyReview = await request(`/workspaces/${auth.workspaceId}/weekly-review`, { headers });
const metricsSummary = await request(`/workspaces/${auth.workspaceId}/publish-metrics/summary`, { headers });
if (
  metricSnapshot.publishJobId !== trackedJob.id ||
  !Array.isArray(weeklyReview.recommendedActions) ||
  !metricsSummary.variantComparisons.some(
    (item) =>
      item.publishJobId === trackedJob.id &&
      item.impressions >= 900 &&
      item.engagementRate > 0 &&
      ['telegram', 'x'].includes(item.platform)
  )
) {
  throw new Error('web publishing dependency did not feed publish metrics into the variant comparison summary');
}

console.log('fed manual publish metrics into the variant comparison summary');

const seriesization = await request(`/content-projects/${project.id}/seriesize`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId })
});
if (
  seriesization.provider !== 'content_seriesization' ||
  seriesization.project.seriesId !== seriesization.series.id ||
  seriesization.performance.engagementRate < 0.08
) {
  throw new Error('high-performing published work did not become a content series');
}
console.log('seriesized a high-performing published work');

const packages = await request(`/workspaces/${auth.workspaceId}/publish-packages`, { headers });
const jobs = await request(`/workspaces/${auth.workspaceId}/publish-jobs`, { headers });
const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });

if (!packages.some((item) => item.id === publishPackage.id && item.projectId === project.id)) {
  throw new Error('publish package list did not include the created package');
}

if (!jobs.some((item) => item.id === mockJob.id && item.publishPackageId === publishPackage.id)) {
  throw new Error('publish job list did not include the controlled mock job');
}

if (!notifications.some((item) => item.type === 'publish_package.created')) {
  throw new Error('publishing notifications did not include the created package event');
}

if (!auditEvents.some((item) => item.action === 'publish_job.mock_published')) {
  throw new Error('publishing audit events did not include the controlled mock job event');
}
if (!auditEvents.some((item) => item.action === 'content_project.seriesized')) {
  throw new Error('publishing audit events did not include the content seriesization event');
}

const archivedPackage = await request(
  `/workspaces/${auth.workspaceId}/publish-packages/${publishPackage.id}/archive`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspaceId: auth.workspaceId,
      reason: 'Publishing smoke archive and restore check.'
    })
  }
);
if (archivedPackage.status !== 'archived' || !archivedPackage.archivedAt) {
  throw new Error('publish package archive did not persist archived status');
}

const activePackagesAfterArchive = await request(`/workspaces/${auth.workspaceId}/publish-packages`, { headers });
const allPackagesAfterArchive = await request(
  `/workspaces/${auth.workspaceId}/publish-packages?includeArchived=true`,
  { headers }
);
if (
  activePackagesAfterArchive.some((item) => item.id === publishPackage.id) ||
  !allPackagesAfterArchive.some((item) => item.id === publishPackage.id && item.status === 'archived')
) {
  throw new Error('publish package archive filters did not separate active and archived views');
}

const restoredPackage = await request(
  `/workspaces/${auth.workspaceId}/publish-packages/${publishPackage.id}/restore`,
  { method: 'POST', headers }
);
if (restoredPackage.status !== 'ready' || restoredPackage.archivedAt !== null) {
  throw new Error('publish package restore did not return the package to its previous status');
}

const archivedProject = await request(
  `/workspaces/${auth.workspaceId}/content-projects/${project.id}/archive`,
  {
    method: 'POST',
    headers,
    body: JSON.stringify({ workspaceId: auth.workspaceId, reason: 'Publishing smoke work archive check.' })
  }
);
if (archivedProject.status !== 'archived' || !archivedProject.archivedAt) {
  throw new Error('content project archive did not persist archived status');
}

const activeProjectsAfterArchive = await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers });
const allProjectsAfterArchive = await request(
  `/workspaces/${auth.workspaceId}/content-projects?includeArchived=true`,
  { headers }
);
if (
  activeProjectsAfterArchive.some((item) => item.id === project.id) ||
  !allProjectsAfterArchive.some((item) => item.id === project.id && item.status === 'archived')
) {
  throw new Error('content project archive filters did not separate active and archived views');
}

const restoredProject = await request(
  `/workspaces/${auth.workspaceId}/content-projects/${project.id}/restore`,
  { method: 'POST', headers }
);
if (restoredProject.status !== 'reviewing' || restoredProject.archivedAt !== null) {
  throw new Error('content project restore did not return the project to its previous status');
}
console.log('publish package and content project archive/restore flow passed');

console.log('publishing API contract supports web publishing flow');
console.log('\nWeb publishing smoke passed.');
