const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `core-smoke-${id}@example.com`;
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

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Core Smoke User',
    email,
    password,
    workspaceName: 'Core Smoke Workspace'
  })
});
const headers = { authorization: `Bearer ${auth.token}` };
console.log('registered user and workspace');

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'telegram',
    accountName: 'Core Smoke Telegram',
    accountHandle: '@core_smoke',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/virtual-team`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'Core Smoke Editorial Team',
    description: 'Runs the MVP content loop.',
    styleGuide: 'Clear, practical, operator-first.',
    roles: [
      {
        role: 'chief_editor',
        name: 'Editor',
        instructions: 'Keep the angle specific and useful.',
        enabled: true
      },
      {
        role: 'compliance_reviewer',
        name: 'Reviewer',
        instructions: 'Check platform fit before packaging.',
        enabled: true
      }
    ]
  })
});
console.log('created channel and virtual team');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'A repeatable content operations loop',
    content:
      'A lean content team can move from inspiration to topic, project, platform variants, validation, and publish package in one operating rhythm.',
    hook: 'The publish package is where strategy becomes executable.',
    category: 'Content Operations',
    tags: ['operations', 'workflow']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MVP content operating loop',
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
console.log('created topic from recommendation');

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Generate variants for the repeatable MVP operating loop.'
  })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['telegram', 'x'] // Text-only core fixture; video finals are exercised by smoke:p1-chain.
  })
});

const variant = generated.variants[0];
await request('/content-versions', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: variant.id,
    title: `${variant.title} - reviewed`,
    body: `${variant.body}\n\nEditor pass: keep the manual package checklist visible and actionable for the operator.`,
    editorNote: 'Core smoke review pass'
  })
});
console.log('generated variants and saved editor revision');

const variantIds = generated.variants.map((item) => item.id);
const validations = await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds
  })
});

if (validations.some((validation) => validation.status === 'blocked')) {
  throw new Error('core smoke variants should not have blocking validation issues');
}
console.log('validated platform variants');

const unreviewedPackage = await request('/publish-packages', { method: 'POST', headers, body: JSON.stringify({ workspaceId: auth.workspaceId, projectId: project.id, variantIds }) });
if (unreviewedPackage.status !== 'draft') throw new Error('Unreviewed copy must not produce a ready package.');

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
console.log('approved variants before publish package');

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds
  })
});

if (publishPackage.status !== 'ready') {
  throw new Error(`expected ready publish package, got ${publishPackage.status}`);
}

const scheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    channelId: channel.id,
    scheduledFor: new Date(Date.now() + 30 * 60 * 1000).toISOString()
  })
});

const mockJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    runImmediately: true
  })
});

if (scheduledJob.status !== 'scheduled' || mockJob.status !== 'published') {
  throw new Error('publish jobs did not reach expected statuses');
}
console.log('created publish package and jobs');

const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });

if (!notifications.some((item) => item.type === 'publish_job.published')) {
  throw new Error('published job notification was not visible');
}

if (!auditEvents.some((item) => item.action === 'publish_package.created')) {
  throw new Error('publish package audit event was not visible');
}

console.log('verified notification and audit trail');
console.log('\nM8 core smoke passed.');
