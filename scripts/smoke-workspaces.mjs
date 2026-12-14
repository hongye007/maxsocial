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

const owner = await register('Workspace Owner Smoke', 'workspace-owner', 'Original Workspace');
const invitee = await register('Workspace Invitee Smoke', 'workspace-invitee', 'Invitee Workspace');
const outsider = await register('Workspace Outsider Smoke', 'workspace-outsider', 'Outsider Workspace');
const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const inviteeHeaders = { authorization: `Bearer ${invitee.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };
const updatedName = 'Renamed Workspace';

const updatedWorkspace = await request(`/workspaces/${owner.workspaceId}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ name: updatedName })
});

if (updatedWorkspace.name !== updatedName || updatedWorkspace.role !== 'owner') {
  throw new Error('workspace update did not return the updated owner workspace');
}

console.log('owner updated workspace name');

const me = await request('/auth/me', { headers: ownerHeaders });
if (me.workspaces[0]?.name !== updatedName) {
  throw new Error('auth/me did not reflect the updated workspace name');
}

console.log('auth/me reflected workspace update');

const auditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
  headers: ownerHeaders
});

if (!auditEvents.some((event) => event.action === 'workspace.updated')) {
  throw new Error('workspace update audit event was not visible');
}

console.log('workspace update audit event visible');

const addedMember = await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `workspace-invitee-${id}@example.com`,
    role: 'editor'
  })
});

if (addedMember.role !== 'editor' || addedMember.user.email !== `workspace-invitee-${id}@example.com`) {
  throw new Error('workspace member add did not return the invited editor');
}

console.log('owner added registered user as workspace member');

const inviteeMe = await request('/auth/me', { headers: inviteeHeaders });
if (!inviteeMe.workspaces.some((workspace) => workspace.id === owner.workspaceId && workspace.role === 'editor')) {
  throw new Error('auth/me did not expose the invited workspace membership');
}

console.log('invited user can see the joined workspace');

const members = await request(`/workspaces/${owner.workspaceId}/members`, {
  headers: ownerHeaders
});

if (!members.some((member) => member.id === addedMember.id && member.role === 'editor')) {
  throw new Error('workspace member list did not include the added member');
}

console.log('workspace member list includes added user');

const updatedMember = await request(`/workspaces/${owner.workspaceId}/members/${addedMember.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ role: 'operator' })
});

if (updatedMember.role !== 'operator') {
  throw new Error('workspace member role was not updated');
}

console.log('owner updated workspace member role');

const disabledMember = await request(`/workspaces/${owner.workspaceId}/members/${addedMember.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ disabled: true })
});

if (!disabledMember.disabledAt) {
  throw new Error('workspace member was not disabled');
}

console.log('owner disabled workspace member');

await expectStatus(`/workspaces/${owner.workspaceId}/members`, 403, {
  headers: inviteeHeaders
});

console.log('disabled member cannot read owner workspace members');

await expectStatus(`/workspaces/${owner.workspaceId}`, 403, {
  method: 'PATCH',
  headers: outsiderHeaders,
  body: JSON.stringify({ name: 'Not Allowed' })
});

console.log('outsider cannot update another workspace');

await expectStatus(`/workspaces/${owner.workspaceId}/members`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({
    email: `workspace-outsider-${id}@example.com`,
    role: 'viewer'
  })
});

console.log('outsider cannot add members to another workspace');
console.log('\nMVP workspace management smoke passed.');
