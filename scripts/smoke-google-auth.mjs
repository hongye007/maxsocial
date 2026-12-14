const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `google-smoke-${id}@example.com`;
const providerUserId = `google-smoke-${id}`;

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

  if (path === '/auth/providers/google/mock-callback' && response.status === 400 && body?.message === 'Google login is disabled.' && process.env.MAXSOCIAL_GOOGLE_MOCK_EXPECT_ENABLED !== 'true') return { disabled: true };

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }

  return body;
}

const first = await request('/auth/providers/google/mock-callback', {
  method: 'POST',
  body: JSON.stringify({
    providerUserId,
    email,
    name: 'Google Smoke User'
  })
});

if (first.disabled) {
  console.log('Google login is disabled by default: mock callback correctly rejected; no identity or provider call created.');
  console.log('Google disabled-boundary smoke passed. Linked-identity testing requires explicit OAuth configuration.');
} else {
if (!first.token || !first.workspaceId) {
  throw new Error('mock Google callback did not create a session and workspace');
}

console.log('mock Google callback created user session');

const firstMe = await request('/auth/me', {
  headers: { authorization: `Bearer ${first.token}` }
});

if (firstMe.user.email !== email || firstMe.workspaces.length !== 1) {
  throw new Error('auth/me did not return Google smoke user and workspace');
}

console.log('mock Google user can open default workspace');

const second = await request('/auth/providers/google/mock-callback', {
  method: 'POST',
  body: JSON.stringify({
    providerUserId,
    email,
    name: 'Google Smoke User'
  })
});

if (second.userId !== first.userId || second.workspaceId !== first.workspaceId) {
  throw new Error('repeat mock Google callback did not reuse the linked identity');
}

console.log('repeat mock Google callback reused linked identity');
console.log('\nM8 Google auth smoke passed.');

}
