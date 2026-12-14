/**
 * Hermetic smoke test for work finalization & release handoff (docs/02-domain/work-release-handoff.md).
 * Verifies:
 *  - Adding a platform via POST /release-targets creates the variant without regressing creative status.
 *  - Project list returns derived `release` and `lifecycle` fields across all publish packages.
 *  - Requesting a revision on an unfinalized work is rejected with 409.
 */
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `handoff-smoke-${id}@example.com`;
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) }
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${text}`);
  return body;
}

async function expectStatus(path, expectedStatus, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) }
  });
  const text = await response.text();
  if (response.status !== expectedStatus) {
    throw new Error(`${path} expected ${expectedStatus}, got ${response.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    email,
    password,
    name: 'Handoff Smoke',
    workspaceName: `Handoff Smoke ${id}`
  })
});
const headers = { authorization: `Bearer ${auth.token}` };

const topic = await request('/topics', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    title: 'Work handoff smoke topic',
    angle: 'Verify release-target addition does not regress creative state',
    targetPlatforms: ['x']
  })
});

const project = await request('/content-projects', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    topicId: topic.id,
    brief: 'Smoke work for release handoff.'
  })
});

// Before finalization, revision request is rejected with 409.
await expectStatus(`/workspaces/${auth.workspaceId}/content-projects/${project.id}/revision-requests`, 409, {
  method: 'POST',
  headers,
  body: JSON.stringify({ note: 'Should fail before finalization' })
});

const generated = await request('/content-projects/generate-variants', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    platforms: ['x']
  })
});

await request('/publish-packages', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    projectId: project.id,
    variantIds: generated.variants.map((variant) => variant.id)
  })
});

const beforeAdd = await request(`/workspaces/${auth.workspaceId}/content-projects/${project.id}`, { headers });
const afterTargets = await request(`/workspaces/${auth.workspaceId}/content-projects/${project.id}/release-targets`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ platforms: ['linkedin'] })
});

if (!afterTargets.variants.some((variant) => variant.platform === 'linkedin')) {
  throw new Error('release-targets did not create the requested platform variant');
}
if (afterTargets.status !== beforeAdd.status || afterTargets.status === 'editing' || afterTargets.status === 'generating') {
  throw new Error(`release-targets regressed work status (${beforeAdd.status} -> ${afterTargets.status})`);
}

const listed = (await request(`/workspaces/${auth.workspaceId}/content-projects`, { headers }))
  .find((item) => item.id === project.id);
if (!listed?.release || !listed?.lifecycle || listed.release.phase !== 'pending' || listed.lifecycle.group !== 'ready') {
  throw new Error(`unexpected derived lifecycle on project list: ${JSON.stringify(listed?.lifecycle)}`);
}

console.log('smoke:work-handoff passed');
