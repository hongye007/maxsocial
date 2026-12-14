const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `system-settings-${id}@example.com`;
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
    name: 'System Settings Smoke',
    email,
    password,
    workspaceName: 'System Settings Smoke Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };

const defaults = await request(`/workspaces/${auth.workspaceId}/system-settings`, { headers });
if (
  defaults.provider !== 'system_settings' ||
  defaults.settings.registrationEnabled !== true ||
  defaults.settings.emailRegistrationEnabled !== true ||
  defaults.secretPolicy.plaintextSecretsAccepted !== false
) {
  throw new Error('system settings defaults were not returned safely');
}
console.log('loaded safe system settings defaults');

const settingsPath = `/workspaces/${auth.workspaceId}/system-settings`;
for (const field of ['registrationEnabled', 'emailRegistrationEnabled', 'turnstileEnabled', 'turnstileSiteKeyConfigured', 'googleLoginEnabled', 'googleClientConfigured']) {
  await expectStatus(settingsPath, 400, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ [field]: true })
  });
}
await expectStatus(settingsPath, 400, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ smtpAllowlistEnabled: true, emailAllowlist: [] })
});
const updated = await request(settingsPath, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    emailAllowlist: ['@example.com', 'allowed@example.org'],
    smtpAllowlistEnabled: true
  })
});
const reloaded = await request(settingsPath, { headers });
if (!updated.settings.smtpAllowlistEnabled || reloaded.settings.emailAllowlist.join(',') !== '@example.com,allowed@example.org') {
  throw new Error('workspace delivery policy did not persist');
}
console.log('workspace admin cannot change instance authentication; delivery policy persists');

const smtpProvider = await request(`/workspaces/${auth.workspaceId}/notification-delivery-providers/smtp`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    enabled: true,
    dryRun: true,
    secretStatus: 'configured',
    secretLabel: 'smtp:system-settings-smoke',
    fromEmail: 'notifications@example.com'
  })
});

if (smtpProvider.status !== 'ready') {
  throw new Error('SMTP provider was not configured for allowlist verification');
}

const blockedRecipient = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Blocked SMTP Recipient',
    email: `blocked-smtp-${id}@blocked.test`,
    password,
    workspaceName: 'Blocked SMTP Recipient Workspace'
  })
});

await request(`/workspaces/${auth.workspaceId}/members`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: `blocked-smtp-${id}@blocked.test`,
    role: 'viewer'
  })
});

const blockedDeliveries = await request(`/workspaces/${auth.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${blockedRecipient.token}` }
});

if (blockedDeliveries.some((delivery) => delivery.provider === 'smtp' && delivery.channel === 'email')) {
  throw new Error('SMTP allowlist created an email delivery for a blocked recipient');
}
const viewerHeaders = { authorization: `Bearer ${blockedRecipient.token}` };
await expectStatus(settingsPath, 403, { headers: viewerHeaders });
await expectStatus(`/workspaces/${auth.workspaceId}/audit-history`, 403, { headers: viewerHeaders });
await expectStatus('/channels', 403, {
  method: 'POST',
  headers: viewerHeaders,
  body: JSON.stringify({ workspaceId: auth.workspaceId, platform: 'douyin', accountName: 'Blocked viewer account' })
});
const auditPage = await request(`/workspaces/${auth.workspaceId}/audit-history?search=system_settings.updated`, { headers });
if (auditPage.total !== 1 || auditPage.events[0]?.actor?.name !== 'System Settings Smoke') {
  throw new Error('workspace audit search did not return the matching actor and event');
}
const channel = await request('/channels', {
  method: 'POST', headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, platform: 'douyin', accountName: 'Settings QA channel' })
});
const channelPath = `/workspaces/${auth.workspaceId}/channels/${channel.id}`;
await expectStatus(channelPath, 403, {
  method: 'PATCH', headers: viewerHeaders, body: JSON.stringify({ accountName: 'Viewer edit' })
});
const teamPath = `${channelPath}/virtual-team`;
const roles = [{ role: 'chief_editor', name: 'Editor', instructions: 'Edit content.', enabled: true }];
const team = await request(teamPath, { method: 'POST', headers, body: JSON.stringify({ name: 'Team', roles }) });
const customSkill = await request('/skills', {
  method: 'POST', headers,
  body: JSON.stringify({ workspaceId: auth.workspaceId, name: 'QA custom skill', content: 'Custom editorial rules.' })
});
await request(`/workspaces/${auth.workspaceId}/virtual-team-roles/${team.roles[0].id}/skills`, {
  method: 'POST', headers, body: JSON.stringify({ skillIds: [customSkill.id] })
});
const renamedTeam = await request(teamPath, { method: 'POST', headers, body: JSON.stringify({ name: 'Renamed team', roles }) });
if (renamedTeam.roles[0]?.id !== team.roles[0].id || renamedTeam.roles[0]?.skills.map((skill) => skill.id).join() !== customSkill.id) {
  throw new Error('editing a team did not preserve its role and skill binding');
}

const pairingPath = `/workspaces/${auth.workspaceId}/runtime-pairing`;
await expectStatus(pairingPath, 403, { method: 'POST', headers: viewerHeaders });
const pairing = await request(pairingPath, { method: 'POST', headers });
const pairingHeaders = { authorization: `Bearer ${pairing.code}` };
const runtimeInput = { workspaceId: auth.workspaceId, name: 'Settings QA helper', provider: 'local-mock', capabilities: ['render'] };
await expectStatus('/auth/me', 401, { headers: pairingHeaders });
await expectStatus('/agent-runtimes', 401, {
  method: 'POST', headers: pairingHeaders, body: JSON.stringify({ ...runtimeInput, workspaceId: blockedRecipient.workspaceId })
});
const pairedRuntime = await request('/agent-runtimes', {
  method: 'POST', headers: pairingHeaders, body: JSON.stringify(runtimeInput)
});
if (pairedRuntime.runtime.workspaceId !== auth.workspaceId || !pairedRuntime.token.startsWith('mrt_')) {
  throw new Error('pairing did not register a runtime for the current workspace');
}
await expectStatus('/agent-runtimes', 401, { method: 'POST', headers: pairingHeaders, body: JSON.stringify(runtimeInput) });
console.log('channel permissions, preserved team bindings and one-time pairing verified');
console.log('SMTP allowlist blocked new SMTP delivery jobs');

await request(`/workspaces/${auth.workspaceId}/system-settings`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    smtpAllowlistEnabled: false
  })
});

const blockedPendingRecipient = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Blocked Pending SMTP Recipient',
    email: `blocked-pending-smtp-${id}@blocked.test`,
    password,
    workspaceName: 'Blocked Pending SMTP Recipient Workspace'
  })
});

await request(`/workspaces/${auth.workspaceId}/members`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: `blocked-pending-smtp-${id}@blocked.test`,
    role: 'operator'
  })
});

const pendingBeforePolicyTightening = await request(`/workspaces/${auth.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${blockedPendingRecipient.token}` }
});
const pendingBlockedDelivery = pendingBeforePolicyTightening.find(
  (delivery) => delivery.provider === 'smtp' && delivery.channel === 'email' && delivery.status === 'pending'
);

if (!pendingBlockedDelivery) {
  throw new Error('SMTP allowlist setup did not create a pending delivery before policy tightening');
}

await request(`/workspaces/${auth.workspaceId}/system-settings`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({
    smtpAllowlistEnabled: true
  })
});

const deliveryProcess = await request(`/workspaces/${auth.workspaceId}/notification-deliveries/process`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ trigger: 'manual_api' })
});

if (deliveryProcess.resultSummary.skipped < 1) {
  throw new Error('SMTP allowlist did not safely skip blocked pending delivery');
}

const processedBlockedDeliveries = await request(`/workspaces/${auth.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${blockedPendingRecipient.token}` }
});
const skippedBlockedDelivery = processedBlockedDeliveries.find(
  (delivery) => delivery.id === pendingBlockedDelivery.id && delivery.status === 'skipped'
);

if (
  !skippedBlockedDelivery ||
  skippedBlockedDelivery.metadata?.smtpAllowlistBlocked !== true ||
  skippedBlockedDelivery.metadata?.providerResponse?.category !== 'validation'
) {
  throw new Error('SMTP allowlist skipped delivery did not expose policy metadata');
}
console.log('SMTP allowlist safely skipped pending blocked delivery');

const auditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (!auditEvents.some((event) => event.action === 'system_settings.updated')) {
  throw new Error('system settings update did not create an audit event');
}
console.log('system settings audit event recorded');

console.log('system settings smoke passed');
