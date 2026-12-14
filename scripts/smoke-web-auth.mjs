const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-auth-${id}@example.com`;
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

await expectPage('/login', '登录 MaxSocial');
await expectPage('/register', '创建 MaxSocial 账号');
console.log('auth pages rendered');

const registered = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Auth Smoke',
    email,
    password,
    workspaceName: 'Web Auth Smoke Workspace'
  })
});

if (!registered.token || !registered.workspaceId) {
  throw new Error('register did not return token and workspaceId');
}

const loggedIn = await request('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email, password, rememberMe: true })
});

if (!loggedIn.token || loggedIn.workspaceId !== registered.workspaceId) {
  throw new Error('login did not return expected workspace');
}

const me = await request('/auth/me', {
  headers: { authorization: `Bearer ${loggedIn.token}` }
});

if (me.user.email !== email || me.workspaces.length !== 1) {
  throw new Error('auth/me did not return expected user session');
}

console.log('auth API contract supports web login flow');
console.log('\nWeb auth smoke passed.');
