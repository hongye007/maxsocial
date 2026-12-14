const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-ai-console-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectPage(path) {
  const response = await fetch(`${webUrl}${path}`);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }

  if (!text.includes('</html>')) {
    throw new Error(`${path} did not return an HTML document`);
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

await expectPage('/ai-console');
console.log('AI Console route responded');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web AI Console Smoke',
    email,
    password,
    workspaceName: 'Web AI Console Workspace'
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
    title: 'Prompt governance for social teams',
    content: 'Content operators need prompt versions that are visible, auditable, and safe to update.',
    hook: 'Prompt edits should behave like release changes.',
    category: 'AI Operations',
    tags: ['ai', 'prompts']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    query: 'prompt governance',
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
    brief: 'Initialize the default AI prompt through generation.'
  })
});

await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['x']
  })
});

const promptV2 = await request(`/workspaces/${auth.workspaceId}/ai-console/prompt-templates`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    key: 'variant_generation',
    baseVersion: 1,
    content:
      'Generate platform-specific content variants with a clear hook, concrete operational value, and a measurable next step.',
    changeNote: 'Web smoke verifies the AI Console prompt editing dependency.'
  })
});

if (promptV2.key !== 'variant_generation' || promptV2.version !== 2) {
  throw new Error('AI Console prompt editing dependency did not create v2');
}

const prompts = await request(`/workspaces/${auth.workspaceId}/ai-console/prompt-templates`, { headers });
if (
  !prompts.some((prompt) => prompt.key === 'variant_generation' && prompt.version === 1) ||
  !prompts.some((prompt) => prompt.key === 'variant_generation' && prompt.version === 2)
) {
  throw new Error('AI Console prompt list dependency did not include v1 and v2');
}

const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (!auditEvents.some((event) => event.action === 'prompt_template.version_created')) {
  throw new Error('AI Console prompt editing dependency did not create an audit event');
}

console.log('AI Console API contract supports prompt version editing');
console.log('\nWeb AI Console smoke passed.');
