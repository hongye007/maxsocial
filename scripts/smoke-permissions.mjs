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

const owner = await register('Owner Smoke User', 'owner-smoke', 'Owner Smoke Workspace');
const outsider = await register('Outsider Smoke User', 'outsider-smoke', 'Outsider Smoke Workspace');
const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

const channel = await request('/channels', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    platform: 'telegram',
    accountName: 'Owner Telegram',
    accountHandle: '@owner_smoke',
    connectionMode: 'api_key',
    publishingMode: 'automatic'
  })
});

if (!channel.credential || 'secret' in channel.credential || 'token' in channel.credential) {
  throw new Error('channel credential response leaked secret-like fields');
}

console.log('non-manual channel credential stayed redacted');

const inspiration = await request('/inspiration-items', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    sourceType: 'manual',
    platform: 'telegram',
    title: 'Permission smoke source',
    content: 'Workspace data must stay private across every content workflow.',
    hook: 'Private workspace means private content.',
    category: 'Security',
    tags: ['security']
  })
});

const run = await request('/recommendation-runs', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    query: 'Workspace isolation',
    inspirationItemIds: [inspiration.id],
    selectedChannelIds: [channel.id]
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
    brief: 'Permission smoke project'
  })
});

await expectStatus(`/workspaces/${owner.workspaceId}/channels`, 403, { headers: outsiderHeaders });
await expectStatus(`/workspaces/${owner.workspaceId}/content-projects/${project.id}`, 403, {
  headers: outsiderHeaders
});
await expectStatus('/publish-packages', 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    projectId: project.id,
    variantIds: ['not-owned']
  })
});

console.log('outsider cannot access owner workspace resources');
console.log('\nM8 permission smoke passed.');
