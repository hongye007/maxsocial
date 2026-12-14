const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-projects-${id}@example.com`;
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

await expectPage('/projects', '</html>');
console.log('projects route responded');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Projects Smoke',
    email,
    password,
    workspaceName: 'Web Projects Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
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
    tags: ['web', 'projects']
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

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: topic.angle
  })
});

if (!project.id || project.topicId !== topic.id) {
  throw new Error('content project was not created from topic');
}
console.log('created project from topic');

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['xiaohongshu', 'x']
  })
});

if (generated.variants.length !== 2 || generated.aiTaskRuns.length < 1) {
  throw new Error('project workbench dependency did not generate variants and task run');
}
console.log('generated variants');

const variant = generated.variants[0];
const saved = await request('/content-versions', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    variantId: variant.id,
    title: variant.title,
    body: variant.body,
    editorNote: 'Web projects smoke save'
  })
});

if (saved.versions.length < 2 || saved.status !== 'editing') {
  throw new Error('project workbench dependency did not save a new content version');
}
console.log('saved variant version');

const projects = await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers });
const listed = projects.find((item) => item.id === project.id);
if (!listed || listed.variants.length !== 2) {
  throw new Error('project list did not include generated variants');
}

console.log('projects API contract supports web workbench flow');
console.log('\nWeb projects smoke passed.');
