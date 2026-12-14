const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-calendar-${id}@example.com`;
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

await expectPage('/calendar', '发布日历');
console.log('calendar page rendered');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Calendar Smoke',
    email,
    password,
    workspaceName: 'Web Calendar Smoke Workspace'
  })
});
const headers = { authorization: `Bearer ${auth.token}` };

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'Calendar-first publishing operations',
    content: 'A publish calendar should connect ready packages to scheduled jobs and provider checks.',
    hook: 'Treat every scheduled post as an auditable operation.',
    category: 'Publishing Operations',
    tags: ['calendar', 'publishing']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'calendar publishing',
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
    platforms: ['telegram']
  })
});
const [variant] = generated.variants;

await request('/content-validations', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantIds: [variant.id]
  })
});

for (const status of ['ready_for_review', 'approved']) {
  await request('/content-variant-review', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspaceId: auth.workspaceId,
      variantId: variant.id,
      status
    })
  });
}

const publishPackage = await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds: [variant.id]
  })
});

if (publishPackage.status !== 'ready') {
  throw new Error('calendar dependency did not create a ready publish package');
}

const scheduledFor = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
scheduledFor.setMinutes(0, 0, 0);
const scheduledJob = await request('/publish-jobs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    publishPackageId: publishPackage.id,
    scheduledFor: scheduledFor.toISOString(),
    runImmediately: false
  })
});

if (scheduledJob.status !== 'scheduled') {
  throw new Error('calendar dependency did not create a scheduled publish job');
}

const calendar = await request(`/workspaces/${auth.workspaceId}/publishing-calendar`, { headers });
const scheduledDate = scheduledFor.toISOString().slice(0, 10);
const day = calendar.days.find((item) => item.date === scheduledDate);

if (!day || !day.jobs.some((job) => job.id === scheduledJob.id)) {
  throw new Error('publishing calendar did not include the scheduled publish job');
}

console.log('calendar API contract supports ready package scheduling');
console.log('\nWeb calendar smoke passed.');
