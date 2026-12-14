const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `project-smoke-${id}@example.com`;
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

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Project Smoke User',
    email,
    password,
    workspaceName: 'Project Smoke Workspace'
  })
});

const outsider = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Project Smoke Outsider',
    email: `project-outsider-${id}@example.com`,
    password,
    workspaceName: 'Project Smoke Outsider Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'x',
    title: 'A compact launch thread with a strong operational angle',
    content: 'The example turns product planning into a repeatable weekly publishing loop.',
    hook: 'Your content system should start before you write.',
    category: 'Launch Operations',
    tags: ['launch', 'workflow']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'MVP content workflow',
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

console.log('prepared topic from recommendation');

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Create two platform variants for the MVP workflow.'
  })
});

if (!project.id || project.topic.id !== topic.id) {
  throw new Error('content project was not created from topic');
}
console.log('created content project from topic');

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['x', 'xiaohongshu']
  })
});

if (generated.variants.length !== 2 || generated.aiTaskRuns.length < 1) {
  throw new Error('variant generation did not create variants and AI task run');
}
console.log('generated platform variants');

const variant = generated.variants[0];
const saved = await request('/content-versions', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: variant.id,
    title: `${variant.title} edited`,
    body: `${variant.body}\n\nEditor pass: tighten the CTA.`,
    editorNote: 'Smoke edit'
  })
});

if (saved.versions.length < 2 || !saved.currentVersionId) {
  throw new Error('content version was not saved');
}
console.log('saved edited variant version');

await expectStatus('/content-variant-review', 400, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: saved.id,
    status: 'approved',
    reviewNote: 'Drafts must not be approved before review.'
  })
});

const readyForReview = await request('/content-variant-review', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: saved.id,
    status: 'ready_for_review',
    reviewNote: 'Smoke sends edited variant to review.'
  })
});

if (readyForReview.status !== 'ready_for_review') {
  throw new Error('variant was not marked ready for review');
}

await expectStatus('/content-variant-review', 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: saved.id,
    status: 'approved'
  })
});

const approved = await request('/content-variant-review', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: saved.id,
    status: 'approved',
    reviewNote: 'Smoke approves edited variant.'
  })
});

if (approved.status !== 'approved') {
  throw new Error('review-ready variant was not approved');
}

const secondVariant = generated.variants.find((item) => item.id !== saved.id);
if (!secondVariant) {
  throw new Error('second generated variant was not available for review gate');
}

await request('/content-variant-review', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: secondVariant.id,
    status: 'ready_for_review'
  })
});

await request('/content-variant-review', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: secondVariant.id,
    status: 'approved'
  })
});

console.log('moved variants through review and approval');

const detail = await request(`/workspaces/${auth.workspaceId}/content-projects/${project.id}`, {
  headers
});

if (detail.variants.length !== 2) {
  throw new Error('project detail did not include variants');
}

if (detail.status !== 'approved' || !detail.variants.every((item) => item.status === 'approved')) {
  throw new Error('project detail did not reflect approved review state');
}
console.log('loaded project detail with variants');

const notifications = await request(`/workspaces/${auth.workspaceId}/notifications`, {
  headers
});
const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, {
  headers
});

if (!notifications.some((item) => item.type === 'content_variant.review_requested')) {
  throw new Error('review request notification was not visible');
}

if (!notifications.some((item) => item.type === 'content_variant.approved')) {
  throw new Error('approval notification was not visible');
}

if (!auditEvents.some((item) => item.action === 'content_variant.review_requested')) {
  throw new Error('review request audit event was not visible');
}

if (!auditEvents.some((item) => item.action === 'content_variant.approved')) {
  throw new Error('approval audit event was not visible');
}

console.log('listed review notifications and audit events');

console.log('\nM6 project smoke passed.');
