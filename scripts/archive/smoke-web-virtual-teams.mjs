const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const email = `web-virtual-teams-${id}@example.com`;
const password = 'MaxSocial123!';

async function expectTeamRedirect(path) {
  const response = await fetch(`${webUrl}${path}`, { redirect: 'manual' });
  if (response.status !== 307 || response.headers.get('location') !== '/settings#creation') {
    throw new Error(`${path} did not redirect to creation tools settings`);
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

async function requestRaw(path, options = {}) {
  return fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });
}

await expectTeamRedirect('/squads');
await expectTeamRedirect('/virtual-teams');
console.log('squads page rendered');
await expectTeamRedirect('/virtual-teams');
console.log('legacy virtual teams page remains compatible');

const auth = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Squads Smoke',
    email,
    password,
    workspaceName: 'Web Squads Smoke Workspace'
  })
});

const viewer = await request('/auth/register', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Web Squads Viewer',
    email: `web-virtual-teams-viewer-${id}@example.com`,
    password,
    workspaceName: 'Web Squads Viewer Workspace'
  })
});

const headers = { authorization: `Bearer ${auth.token}` };
const viewerHeaders = { authorization: `Bearer ${viewer.token}` };
await request(`/workspaces/${auth.workspaceId}/members`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    email: `web-virtual-teams-viewer-${id}@example.com`,
    role: 'viewer'
  })
});

const channel = await request('/channels', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    platform: 'xiaohongshu',
    accountName: 'Squad Demo',
    accountHandle: '@virtual-team-demo',
    connectionMode: 'manual',
    publishingMode: 'manual_package'
  })
});

const virtualTeam = await request(`/workspaces/${auth.workspaceId}/channels/${channel.id}/virtual-team`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'Web Operating Team',
    description: 'Web smoke virtual team',
    styleGuide: 'Clear and practical.',
    roles: [
      {
        role: 'chief_editor',
        name: 'Chief Editor',
        instructions: 'Own the angle.',
        enabled: true
      },
      {
        role: 'copywriter',
        name: 'Copywriter',
        instructions: 'Draft the copy.',
        enabled: true
      },
      {
        role: 'compliance_reviewer',
        name: 'Reviewer',
        instructions: 'Check risk.',
        enabled: true
      }
    ]
  })
});

if (virtualTeam.name !== 'Web Operating Team' || virtualTeam.roles.length !== 3) {
  throw new Error('virtual team was not saved with roles');
}

const chiefEditor = virtualTeam.roles.find((role) => role.role === 'chief_editor');
if (!chiefEditor) {
  throw new Error('virtual team did not include a chief editor role');
}

const skill = await request('/skills', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    name: 'Hook Review Skill',
    description: 'Review hooks before local runtime execution.',
    content: 'Check the opening hook, audience promise, evidence, and final review boundary.',
    tags: ['hook', 'review']
  })
});

const skills = await request(`/workspaces/${auth.workspaceId}/skills`, { headers });
const listedSkill = skills.find((item) => item.id === skill.id);
if (!listedSkill || 'content' in listedSkill) {
  throw new Error('workspace skills should list summaries without full content');
}

const binding = await request(`/workspaces/${auth.workspaceId}/virtual-team-roles/${chiefEditor.id}/skills`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ skillIds: [skill.id] })
});

if (!binding.skills.some((item) => item.id === skill.id)) {
  throw new Error('role skill binding was not saved');
}

const task = await request('/agent-tasks', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    workspaceId: auth.workspaceId,
    kind: 'mock_media_render',
    virtualTeamRoleId: chiefEditor.id,
    skillIds: [skill.id],
    input: {
      brief: 'Web smoke runtime task',
      expectedOutput: 'mock-report.json'
    }
  })
});

if (
  task.input?.virtualEmployee?.id !== chiefEditor.id ||
  task.input?.skillBundle?.skills?.[0]?.id !== skill.id ||
  task.input?.skillBundle?.skills?.[0]?.content !== skill.content
) {
  throw new Error('created runtime task did not include virtual employee and skill bundle');
}

const tasks = await request(`/workspaces/${auth.workspaceId}/agent-tasks`, { headers });
if (!tasks.some((item) => item.id === task.id && item.input?.skillBundle?.skills?.length === 1)) {
  throw new Error('runtime task list did not include the skill-bound task');
}

const readiness = await request(`/workspaces/${auth.workspaceId}/local-runtime-readiness`, { headers });
const supportBundleDoubaoProvider = readiness.supportBundle?.providers?.find(
  (provider) => provider.providerId === 'doubao_voice'
);
const configurationChangeActions = readiness.configurationEvidence?.recentChanges?.map((change) => change.action) ?? [];
const roleSkillChange = readiness.configurationEvidence?.recentChanges?.find(
  (change) => change.action === 'virtual_team_role.skills_updated'
);
const skillCreatedChange = readiness.configurationEvidence?.recentChanges?.find(
  (change) => change.action === 'skill.created'
);
const supportBundleConfigurationChangeActions =
  readiness.supportBundle?.configurationEvidence?.recentChanges?.map((change) => change.action) ?? [];
if (
  readiness.provider !== 'local_runtime_readiness' ||
  readiness.status !== 'blocked' ||
  readiness.summary.runtimeCount !== 0 ||
  readiness.runtimeHealthEvidence?.provider !== 'local_runtime_health_evidence' ||
  readiness.runtimeHealthEvidence.status !== 'not_registered' ||
  readiness.runtimeHealthEvidence.runtimeCount !== 0 ||
  readiness.runtimeHealthEvidence.onlineRuntimeCount !== 0 ||
  readiness.runtimeHealthEvidence.freshRuntimeCount !== 0 ||
  readiness.runtimeHealthEvidence.latestHeartbeatAt !== null ||
  readiness.runtimeHealthEvidence.latestHeartbeatFresh !== false ||
  readiness.runtimeHealthEvidence.safeToShare !== true ||
  readiness.recoveryEvidence?.provider !== 'local_runtime_recovery_evidence' ||
  readiness.recoveryEvidence.status !== 'action_required' ||
  readiness.recoveryEvidence.primaryAction !==
    'Register a local runtime with mock_media_render, voiceover, render, and media_pipeline capabilities.' ||
  readiness.recoveryEvidence.nextStepId !== 'register_runtime' ||
  readiness.recoveryEvidence.doctorUploaded !== false ||
  readiness.recoveryEvidence.daemonRunning !== false ||
  readiness.recoveryEvidence.launchAgentInstalled !== false ||
  readiness.recoveryEvidence.safeToShare !== true ||
  readiness.summary.pendingTaskCount < 1 ||
  readiness.configurationEvidence?.provider !== 'local_runtime_configuration_evidence' ||
  readiness.configurationEvidence.status !== 'configured' ||
  readiness.configurationEvidence.virtualTeamCount !== 1 ||
  readiness.configurationEvidence.virtualEmployeeCount !== 3 ||
  readiness.configurationEvidence.skillCount !== 1 ||
  readiness.configurationEvidence.roleSkillBindingCount !== 1 ||
  readiness.configurationEvidence.containsSkillContent !== false ||
  readiness.configurationEvidence.safeToShare !== true ||
  typeof readiness.configurationEvidence.latestConfiguredAt !== 'string' ||
  readiness.configurationEvidence.missingRequirements.length !== 0 ||
  !configurationChangeActions.includes('virtual_team.created') ||
  !configurationChangeActions.includes('skill.created') ||
  !configurationChangeActions.includes('virtual_team_role.skills_updated') ||
  readiness.configurationEvidence.recentChanges.some(
    (change) =>
      typeof change.auditEventId !== 'string' ||
      typeof change.changedAt !== 'string' ||
      'actorUserId' in change ||
      JSON.stringify(change).includes(password) ||
      JSON.stringify(change).includes(skill.content)
  ) ||
  roleSkillChange?.metadataSummary?.skillCount !== 1 ||
  skillCreatedChange?.metadataSummary?.plaintextSecretStored !== false ||
  !readiness.blockers.includes('no_runtime_registered') ||
  readiness.supportSummary?.safeToShare !== true ||
  readiness.supportSummary?.overallStatus !== 'blocked' ||
  readiness.supportSummary?.runbookProgress !== '0/5' ||
  readiness.supportSummary?.recentActivity !== false ||
  readiness.supportSummary?.providerValidationPassedCount !== 3 ||
  readiness.supportSummary?.containsSecrets !== false ||
  readiness.supportBundle?.exportPolicy?.currentRole !== 'owner' ||
  readiness.supportBundle.exportPolicy.canExport !== true ||
  readiness.supportBundle.exportPolicy.roleAllowed !== true ||
  readiness.supportBundle.exportPolicy.cooldownActive !== false ||
  readiness.supportBundle.exportPolicy.exportSource !== 'web_squads' ||
  readiness.supportBundle.exportPolicy.retryAfterSeconds !== 0 ||
  readiness.supportBundle.exportPolicy.nextAllowedAt !== null ||
  !readiness.supportBundle.exportPolicy.allowedRoles.includes('operator') ||
  readiness.supportBundle.exportPolicy.deniedAuditAction !== 'agent_runtime.support_bundle_export_denied' ||
  readiness.supportBundle?.provider !== 'local_runtime_support_bundle' ||
  readiness.supportBundle?.bundleSchemaVersion !== 1 ||
  readiness.supportBundle?.safeToShare !== true ||
  readiness.supportBundle?.supportTicket?.status !== 'open' ||
  readiness.supportBundle.supportTicket.severity !== 'setup_required' ||
  readiness.supportBundle.supportTicket.owner !== 'workspace_admin' ||
  readiness.supportBundle.supportTicket.issueCode !== 'no_runtime_registered' ||
  !readiness.supportBundle.supportTicket.recommendedAction.includes('Register a local runtime') ||
  !readiness.supportBundle?.handoffChecklist?.some(
    (item) => item.id === 'required_runbook_complete' && item.status === 'failed'
  ) ||
  !readiness.supportBundle.handoffChecklist.some(
    (item) => item.id === 'support_ticket_closed' && item.status === 'failed'
  ) ||
  readiness.supportBundle?.summary?.overallStatus !== 'blocked' ||
  readiness.supportBundle?.runbook?.progress !== '0/5' ||
  readiness.supportBundle?.runbook?.nextStepId !== 'register_runtime' ||
  readiness.supportBundle?.runtimeHealthEvidence?.status !== 'not_registered' ||
  readiness.supportBundle.runtimeHealthEvidence.latestHeartbeatAt !== null ||
  readiness.supportBundle?.recoveryEvidence?.primaryAction !== readiness.recoveryEvidence.primaryAction ||
  readiness.supportBundle.recoveryEvidence.nextStepId !== 'register_runtime' ||
  !readiness.supportBundle?.redactionChecks?.some(
    (check) => check.id === 'no_runtime_tokens' && check.status === 'passed'
  ) ||
  !readiness.supportBundle.redactionChecks.some(
    (check) => check.id === 'no_provider_secret_values' && check.status === 'passed'
  ) ||
  !readiness.supportBundle.redactionChecks.some(
    (check) => check.id === 'no_task_inputs_or_results' && check.status === 'passed'
  ) ||
  !readiness.supportBundle.redactionChecks.some(
    (check) => check.id === 'no_artifact_local_paths' && check.status === 'passed'
  ) ||
  readiness.supportBundle?.providers?.length !== 3 ||
  readiness.supportBundle.providers.some((provider) => provider.validationPassed !== true) ||
  supportBundleDoubaoProvider?.status !== 'pending' ||
  supportBundleDoubaoProvider?.detail !== 'provider_not_configured' ||
  readiness.supportBundle?.configurationEvidence?.virtualTeamCount !== 1 ||
  readiness.supportBundle.configurationEvidence.virtualEmployeeCount !== 3 ||
  readiness.supportBundle.configurationEvidence.skillCount !== 1 ||
  readiness.supportBundle.configurationEvidence.roleSkillBindingCount !== 1 ||
  readiness.supportBundle.configurationEvidence.containsSkillContent !== false ||
  !supportBundleConfigurationChangeActions.includes('virtual_team.created') ||
  !supportBundleConfigurationChangeActions.includes('skill.created') ||
  !supportBundleConfigurationChangeActions.includes('virtual_team_role.skills_updated') ||
  JSON.stringify(readiness.supportBundle.configurationEvidence).includes(skill.content) ||
  !readiness.supportBundle?.commands?.some(
    (command) =>
      command.stepId === 'register_runtime' &&
      command.commandTemplate.includes('--user-token <session-token>')
  ) ||
  JSON.stringify(readiness.supportBundle).includes(password)
) {
  throw new Error('local runtime readiness did not report blocked no-runtime state');
}

const viewerReadiness = await request(`/workspaces/${auth.workspaceId}/local-runtime-readiness`, {
  headers: viewerHeaders
});
if (
  viewerReadiness.supportBundle?.exportPolicy?.currentRole !== 'viewer' ||
  viewerReadiness.supportBundle.exportPolicy.canExport !== false ||
  viewerReadiness.supportBundle.exportPolicy.roleAllowed !== false ||
  viewerReadiness.supportBundle.exportPolicy.cooldownActive !== false ||
  viewerReadiness.supportBundle.exportPolicy.deniedAuditAction !== 'agent_runtime.support_bundle_export_denied' ||
  JSON.stringify(viewerReadiness.supportBundle.exportPolicy).includes(password) ||
  JSON.stringify(viewerReadiness.supportBundle.exportPolicy).includes('mrt_')
) {
  throw new Error('viewer local runtime readiness did not expose safe export policy');
}

const exportedSupportBundle = await request(`/workspaces/${auth.workspaceId}/local-runtime-support-bundle/export`, {
  method: 'POST',
  headers
});
const exportedSupportBundleText = JSON.stringify(exportedSupportBundle);
if (
  exportedSupportBundle.provider !== 'local_runtime_support_bundle' ||
  exportedSupportBundle.supportTicket?.status !== 'open' ||
  exportedSupportBundle.exportEvidence?.action !== 'agent_runtime.support_bundle_exported' ||
  exportedSupportBundle.exportEvidence?.exportSource !== 'web_squads' ||
  exportedSupportBundle.exportEvidence?.entityType !== 'Workspace' ||
  exportedSupportBundle.exportEvidence?.entityId !== auth.workspaceId ||
  typeof exportedSupportBundle.exportEvidence?.auditEventId !== 'string' ||
  typeof exportedSupportBundle.exportEvidence?.exportedAt !== 'string' ||
  !Array.isArray(exportedSupportBundle.exportEvidence?.notificationIds) ||
  exportedSupportBundle.exportEvidence.notificationIds.length < 1 ||
  exportedSupportBundle.exportEvidence.notificationCount !==
    exportedSupportBundle.exportEvidence.notificationIds.length ||
  !Array.isArray(exportedSupportBundle.exportEvidence?.deliveryJobIds) ||
  exportedSupportBundle.exportEvidence.deliveryJobIds.length < 1 ||
  exportedSupportBundle.exportEvidence.deliveryJobCount !==
    exportedSupportBundle.exportEvidence.deliveryJobIds.length ||
  exportedSupportBundleText.includes(password) ||
  exportedSupportBundleText.includes('mrt_')
) {
  throw new Error('web local runtime support bundle export did not return safe evidence');
}

const viewerSupportBundleExport = await requestRaw(
  `/workspaces/${auth.workspaceId}/local-runtime-support-bundle/export`,
  {
    method: 'POST',
    headers: viewerHeaders
  }
);
if (viewerSupportBundleExport.status !== 403) {
  const text = await viewerSupportBundleExport.text();
  throw new Error(`viewer support bundle export expected 403, got ${viewerSupportBundleExport.status}: ${text}`);
}

const duplicateSupportBundleExport = await requestRaw(
  `/workspaces/${auth.workspaceId}/local-runtime-support-bundle/export`,
  {
    method: 'POST',
    headers
  }
);
if (duplicateSupportBundleExport.status !== 429) {
  const text = await duplicateSupportBundleExport.text();
  throw new Error(`duplicate support bundle export expected 429, got ${duplicateSupportBundleExport.status}: ${text}`);
}

const supportBundleAuditEvents = await request(`/workspaces/${auth.workspaceId}/audit-events`, { headers });
if (
  JSON.stringify(supportBundleAuditEvents).includes(password) ||
  !supportBundleAuditEvents.some(
    (event) =>
      event.id === exportedSupportBundle.exportEvidence.auditEventId &&
      event.action === 'agent_runtime.support_bundle_exported' &&
      event.entityType === 'Workspace' &&
      event.entityId === auth.workspaceId &&
      event.metadata?.exportSource === exportedSupportBundle.exportEvidence.exportSource &&
      event.metadata?.supportTicketStatus === 'open' &&
      event.metadata?.handoffChecklistCount === 5 &&
      event.metadata?.notificationCount === exportedSupportBundle.exportEvidence.notificationCount &&
      event.metadata?.deliveryJobCount === exportedSupportBundle.exportEvidence.deliveryJobCount &&
      Array.isArray(event.metadata?.notificationIds) &&
      exportedSupportBundle.exportEvidence.notificationIds.every((id) =>
        event.metadata.notificationIds.includes(id)
      ) &&
      Array.isArray(event.metadata?.deliveryJobIds) &&
      exportedSupportBundle.exportEvidence.deliveryJobIds.every((id) =>
        event.metadata.deliveryJobIds.includes(id)
      )
  ) ||
  !supportBundleAuditEvents.some(
    (event) =>
      event.action === 'agent_runtime.support_bundle_export_denied' &&
      event.entityType === 'Workspace' &&
      event.entityId === auth.workspaceId &&
      event.metadata?.role === 'viewer' &&
      event.metadata?.reason === 'insufficient_role' &&
      event.metadata?.requestedAction === 'agent_runtime.support_bundle_exported'
  ) ||
  !supportBundleAuditEvents.some(
    (event) =>
      event.action === 'agent_runtime.support_bundle_export_rate_limited' &&
      event.entityType === 'Workspace' &&
      event.entityId === auth.workspaceId &&
      event.metadata?.exportSource === 'web_squads' &&
      event.metadata?.reason === 'cooldown_active' &&
      event.metadata?.requestedAction === 'agent_runtime.support_bundle_exported' &&
      typeof event.metadata?.retryAfterSeconds === 'number'
  )
) {
  throw new Error('web local runtime support bundle export was not audited safely');
}

const supportBundleNotifications = await request(`/workspaces/${auth.workspaceId}/notifications`, { headers });
if (
  JSON.stringify(supportBundleNotifications).includes(password) ||
  !supportBundleNotifications.some(
    (notification) =>
      notification.type === 'agent_runtime.support_bundle_exported' &&
      notification.entityType === 'Workspace' &&
      notification.entityId === auth.workspaceId &&
      notification.metadata?.auditEventId === exportedSupportBundle.exportEvidence.auditEventId &&
      exportedSupportBundle.exportEvidence.notificationIds.includes(notification.id)
  )
) {
  throw new Error('web local runtime support bundle export did not create a safe operator notification');
}

const supportBundleDeliveryJobs = await request(`/workspaces/${auth.workspaceId}/notification-deliveries`, { headers });
if (
  JSON.stringify(supportBundleDeliveryJobs).includes(password) ||
  !supportBundleDeliveryJobs.some(
    (delivery) =>
      delivery.eventType === 'agent_runtime.support_bundle_exported' &&
      delivery.notificationId &&
      exportedSupportBundle.exportEvidence.notificationIds.includes(delivery.notificationId) &&
      exportedSupportBundle.exportEvidence.deliveryJobIds.includes(delivery.id)
  )
) {
  throw new Error('web local runtime support bundle export did not create safe delivery queue evidence');
}

const readinessAfterSupportExport = await request(`/workspaces/${auth.workspaceId}/local-runtime-readiness`, { headers });
const deniedSupportBundleExportAuditEvent = supportBundleAuditEvents.find(
  (event) =>
    event.action === 'agent_runtime.support_bundle_export_denied' &&
    event.entityType === 'Workspace' &&
    event.entityId === auth.workspaceId
);
const rateLimitedSupportBundleExportAuditEvent = supportBundleAuditEvents.find(
  (event) =>
    event.action === 'agent_runtime.support_bundle_export_rate_limited' &&
    event.entityType === 'Workspace' &&
    event.entityId === auth.workspaceId
);
if (
  readinessAfterSupportExport.supportBundle?.lastExportEvidence?.auditEventId !==
    exportedSupportBundle.exportEvidence.auditEventId ||
  readinessAfterSupportExport.supportBundle.lastExportEvidence.notificationCount !==
    exportedSupportBundle.exportEvidence.notificationCount ||
  readinessAfterSupportExport.supportBundle.lastExportEvidence.deliveryJobCount !==
    exportedSupportBundle.exportEvidence.deliveryJobCount ||
  readinessAfterSupportExport.supportBundle.lastExportEvidence.exportSource !==
    exportedSupportBundle.exportEvidence.exportSource ||
  readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.auditEventId !==
    deniedSupportBundleExportAuditEvent?.id ||
  readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.action !==
    'agent_runtime.support_bundle_export_denied' ||
  readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.role !== 'viewer' ||
  readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.reason !== 'insufficient_role' ||
  readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.requestedAction !==
    'agent_runtime.support_bundle_exported' ||
  typeof readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence?.deniedAt !== 'string' ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.auditEventId !==
    rateLimitedSupportBundleExportAuditEvent?.id ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.action !==
    'agent_runtime.support_bundle_export_rate_limited' ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.entityType !== 'Workspace' ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.entityId !== auth.workspaceId ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.exportSource !== 'web_squads' ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.reason !== 'cooldown_active' ||
  readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.requestedAction !==
    'agent_runtime.support_bundle_exported' ||
  typeof readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.retryAfterSeconds !== 'number' ||
  typeof readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence?.rateLimitedAt !== 'string' ||
  readinessAfterSupportExport.supportBundle.exportPolicy.canExport !== false ||
  readinessAfterSupportExport.supportBundle.exportPolicy.roleAllowed !== true ||
  readinessAfterSupportExport.supportBundle.exportPolicy.cooldownActive !== true ||
  readinessAfterSupportExport.supportBundle.exportPolicy.exportSource !== 'web_squads' ||
  typeof readinessAfterSupportExport.supportBundle.exportPolicy.retryAfterSeconds !== 'number' ||
  readinessAfterSupportExport.supportBundle.exportPolicy.retryAfterSeconds < 1 ||
  typeof readinessAfterSupportExport.supportBundle.exportPolicy.nextAllowedAt !== 'string' ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.exportPolicy).includes(password) ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.exportPolicy).includes('mrt_') ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastExportEvidence).includes(password) ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastExportEvidence).includes('mrt_') ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence).includes(password) ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastDeniedExportEvidence).includes('mrt_') ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence).includes(password) ||
  JSON.stringify(readinessAfterSupportExport.supportBundle.lastRateLimitedExportEvidence).includes('mrt_')
) {
  throw new Error('local runtime readiness did not preserve the last safe support export evidence');
}

const runbookText = JSON.stringify(readiness.runbook);
const registerStep = readiness.runbook?.steps?.find((step) => step.id === 'register_runtime');
const doubaoStep = readiness.runbook?.steps?.find((step) => step.id === 'configure_doubao_voice');
const startStep = readiness.runbook?.steps?.find((step) => step.id === 'start_background_runtime');
const doubaoDraft = readiness.runbook?.providerConfigDrafts?.find((draft) => draft.providerId === 'doubao_voice');
const hyperframesDraft = readiness.runbook?.providerConfigDrafts?.find((draft) => draft.providerId === 'hyperframes');
if (
  readiness.runbook?.provider !== 'local_runtime_handoff_runbook' ||
  readiness.runbook?.version !== 1 ||
  readiness.runbook?.secretPolicy !== 'placeholder_only' ||
  readiness.runbook?.summary?.requiredStepCount !== 5 ||
  readiness.runbook.summary.doneRequiredStepCount !== 0 ||
  readiness.runbook.summary.nextStepId !== 'register_runtime' ||
  registerStep?.status !== 'pending' ||
  !registerStep?.commandTemplate?.includes('--api-url <api-url>') ||
  !registerStep.commandTemplate.includes('--user-token <session-token>') ||
  !registerStep.commandTemplate.includes('--workspace-id <workspace-id>') ||
  !doubaoStep?.commandTemplate?.includes('--credential-env DOUBAO_API_KEY') ||
  !startStep?.commandTemplate?.includes('runtime start --background') ||
  readiness.runbook.providerConfigDrafts?.length !== 3 ||
  doubaoDraft?.status !== 'pending' ||
  doubaoDraft?.credentialPolicy !== 'local_env_reference_only' ||
  doubaoDraft?.credentialEnv !== 'DOUBAO_API_KEY' ||
  doubaoDraft?.storage?.localPath !== '~/.maxsocial/providers.json' ||
  doubaoDraft?.storage?.serverPersistence !== 'status_and_env_reference_only' ||
  doubaoDraft?.storage?.secretStorage !== 'user_local_environment' ||
  doubaoDraft?.configPreview?.version !== 1 ||
  doubaoDraft?.configPreview?.providers?.doubao_voice?.credentialEnv !== 'DOUBAO_API_KEY' ||
  doubaoDraft?.configPreview?.providers?.doubao_voice?.settings?.speaker !== 'zh_male_liufei_uranus_bigtts' ||
  !doubaoDraft?.validationChecks?.some((check) => check.id === 'env_reference_only' && check.status === 'passed') ||
  !doubaoDraft?.validationChecks?.some((check) => check.id === 'no_plaintext_secret' && check.status === 'passed') ||
  !doubaoDraft?.validationChecks?.some((check) => check.id === 'cli_schema_preview' && check.status === 'passed') ||
  doubaoDraft?.settingDefaults?.speaker !== 'zh_male_liufei_uranus_bigtts' ||
  hyperframesDraft?.credentialMode !== 'none' ||
  hyperframesDraft?.storage?.secretStorage !== 'no_secret_required' ||
  hyperframesDraft?.configPreview?.providers?.hyperframes?.credentialMode !== 'none' ||
  !hyperframesDraft?.validationChecks?.some((check) => check.id === 'credential_not_required' && check.status === 'passed') ||
  hyperframesDraft?.settingDefaults?.outputPath !== 'output/demo.mp4' ||
  runbookText.includes(password)
) {
  throw new Error('local runtime readiness did not expose a safe handoff runbook');
}

const channels = await request(`/workspaces/${auth.workspaceId}/channels`, { headers });
const reloadedChannel = channels.find((item) => item.id === channel.id);
if (reloadedChannel?.virtualTeam?.name !== 'Web Operating Team') {
  throw new Error('channel list did not include saved virtual team');
}

const reloadedChiefEditor = reloadedChannel.virtualTeam.roles.find((role) => role.role === 'chief_editor');
if (!reloadedChiefEditor?.skills.some((item) => item.id === skill.id)) {
  throw new Error('channel list did not include role skill binding');
}

console.log('squads API contract supports web team, skill, and runtime task flow');
console.log('\nWeb squads smoke passed.');
