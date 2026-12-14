const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `smoke-${id}@example.com`;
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

  return { response, body };
}

const register = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Smoke User',
    email,
    password,
    workspaceName: 'Smoke Workspace'
  })
});

if (!register.body.token || !register.body.workspaceId) {
  throw new Error('register response did not include token and workspaceId');
}

console.log('registered user and default workspace');

const temporary = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({ name: 'Temporary Session User', email: `temporary-${id}@example.com`, password })
});
const temporaryLogin = await request('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email: `temporary-${id}@example.com`, password, rememberMe: false })
});
if (!temporaryLogin.response.headers.get('set-cookie')?.includes('Max-Age=86400')) {
  throw new Error('non-remembered session did not use a one-day cookie');
}
const temporarySession = await request('/auth/me', {
  headers: { authorization: `Bearer ${temporaryLogin.body.token}` }
});
const rememberedLogin = await request('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email: `temporary-${id}@example.com`, password, rememberMe: true })
});
if (!rememberedLogin.response.headers.get('set-cookie')?.includes('Max-Age=2592000')) {
  throw new Error('remembered session did not use a thirty-day cookie');
}
const rememberedSession = await request('/auth/me', {
  headers: { authorization: `Bearer ${rememberedLogin.body.token}` }
});
if (temporarySession.response.status !== 200 || rememberedSession.response.status !== 200) {
  throw new Error('remember-me session failed');
}

const authHeader = { authorization: `Bearer ${register.body.token}` };
const me = await request('/auth/me', { headers: authHeader });

if (me.body.user.email !== email) {
  throw new Error('auth/me returned unexpected user');
}

if (me.body.workspaces.length !== 1 || me.body.workspaces[0].role !== 'owner') {
  throw new Error('auth/me did not return owner workspace');
}

console.log('auth/me returned user and owner workspace');

const workspaces = await request('/workspaces', { headers: authHeader });
if (workspaces.body.length !== 1) {
  throw new Error('workspace list did not return expected workspace');
}

console.log('workspace list returned accessible workspace');

await request('/auth/logout', {
  method: 'POST',
  headers: authHeader
});

const expired = await fetch(`${apiUrl}/auth/me`, {
  headers: authHeader
});

if (expired.status !== 401) {
  throw new Error(`expected auth/me after logout to return 401, got ${expired.status}`);
}

console.log('logout revoked session');
console.log('\nM2 auth smoke passed.');
