import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const execFileAsync = promisify(execFile);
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

async function runNotificationDigestWorker(workspaceId, token) {
  const { stdout } = await execFileAsync('pnpm', ['worker:notification-digest-scheduler'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      API_URL: apiUrl,
      MAXSOCIAL_WORKSPACE_ID: workspaceId,
      MAXSOCIAL_AUTH_TOKEN: token,
      MAXSOCIAL_WORKER_INTERVAL_MS: '1000',
      MAXSOCIAL_WORKER_MAX_TICKS: '1'
    },
    maxBuffer: 1024 * 1024
  });
  const lines = stdout
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{') && line.endsWith('}'));
  const result = lines.map((line) => JSON.parse(line)).find(
    (entry) => entry.worker === 'notification_digest_scheduler_tick'
  );

  if (!result) {
    throw new Error(`notification scheduler returned unexpected output: ${stdout}`);
  }

  return result;
}

const owner = await register('Notification Owner Smoke', 'notification-owner', 'Notification Owner Workspace');
const invitee = await register('Notification Invitee Smoke', 'notification-invitee', 'Notification Invitee Workspace');
const outsider = await register('Notification Outsider Smoke', 'notification-outsider', 'Notification Outsider Workspace');

const ownerHeaders = { authorization: `Bearer ${owner.token}` };
const inviteeHeaders = { authorization: `Bearer ${invitee.token}` };
const outsiderHeaders = { authorization: `Bearer ${outsider.token}` };

await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `notification-invitee-${id}@example.com`,
    role: 'viewer'
  })
});

console.log('created workspace notification event');

const notifications = await request(`/workspaces/${owner.workspaceId}/notifications`, {
  headers: inviteeHeaders
});

const memberNotification = notifications.find((notification) => notification.type === 'workspace.member_added');
if (!memberNotification || memberNotification.status !== 'unread') {
  throw new Error('workspace member notification was not visible as unread');
}

console.log('listed unread workspace notification');

const initialDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: inviteeHeaders
});

if (
  !initialDeliveries.some(
    (delivery) =>
      delivery.notificationId === memberNotification.id &&
      delivery.channel === 'email' &&
      delivery.status === 'pending'
  )
) {
  throw new Error('workspace notification did not create a pending email delivery job');
}

console.log('queued notification email delivery job');

const unreadBefore = await request(`/workspaces/${owner.workspaceId}/notifications/unread-count`, {
  headers: inviteeHeaders
});

if (unreadBefore.unreadCount < 1) {
  throw new Error('unread notification count did not include the workspace notification');
}

console.log('unread notification count incremented');

const readResult = await request(`/workspaces/${owner.workspaceId}/notifications/read`, {
  method: 'POST',
  headers: inviteeHeaders,
  body: JSON.stringify({ notificationIds: [memberNotification.id] })
});

if (readResult.readCount !== 1) {
  throw new Error('mark notification read did not update one notification');
}

console.log('marked one notification as read');

const unreadAfter = await request(`/workspaces/${owner.workspaceId}/notifications/unread-count`, {
  headers: inviteeHeaders
});

if (unreadAfter.unreadCount !== 0) {
  throw new Error('unread notification count did not clear');
}

const readNotifications = await request(`/workspaces/${owner.workspaceId}/notifications`, {
  headers: inviteeHeaders
});

const readNotification = readNotifications.find((notification) => notification.id === memberNotification.id);
if (!readNotification || readNotification.status !== 'read' || !readNotification.readAt) {
  throw new Error('read notification did not expose read status and timestamp');
}

console.log('listed read notification state');

const defaultPreferences = await request(`/workspaces/${owner.workspaceId}/notification-preferences`, {
  headers: inviteeHeaders
});

if (
  defaultPreferences.criticalEmails !== true ||
  defaultPreferences.successEmails !== false ||
  defaultPreferences.failureEmails !== true ||
  defaultPreferences.weeklyDigest !== false
) {
  throw new Error('default notification preferences were not initialized as expected');
}

console.log('loaded default notification preferences');

const updatedPreferences = await request(`/workspaces/${owner.workspaceId}/notification-preferences`, {
  method: 'PATCH',
  headers: inviteeHeaders,
  body: JSON.stringify({
    successEmails: true,
    failureEmails: false,
    weeklyDigest: true
  })
});

if (
  updatedPreferences.successEmails !== true ||
  updatedPreferences.failureEmails !== false ||
  updatedPreferences.weeklyDigest !== true
) {
  throw new Error('notification preferences were not updated');
}

console.log('updated notification email and digest preferences');

const routingPreview = await request(
  `/workspaces/${owner.workspaceId}/notification-preferences/routing-preview`,
  {
    headers: inviteeHeaders
  }
);

const packageRoute = routingPreview.routes.find((route) => route.eventType === 'publish_package.created');
const failedRoute = routingPreview.routes.find((route) => route.eventType === 'publish_job.failed');
if (
  !packageRoute?.email ||
  failedRoute?.email ||
  !routingPreview.digest.enabled ||
  !routingPreview.digest.eventTypes.includes('publish_job.failed')
) {
  throw new Error('notification routing preview did not reflect saved email and digest preferences');
}

console.log('previewed notification email and digest routing');

const deliveryProviders = await request(`/workspaces/${owner.workspaceId}/notification-delivery-providers`, {
  headers: inviteeHeaders
});

const noopProvider = deliveryProviders.find((provider) => provider.id === 'noop');
const smtpProvider = deliveryProviders.find((provider) => provider.id === 'smtp');
if (
  !noopProvider ||
  noopProvider.status !== 'ready' ||
  noopProvider.externalDelivery !== false ||
  noopProvider.digestWorker !== true ||
  !noopProvider.channels.includes('email') ||
  !noopProvider.channels.includes('weekly_digest')
) {
  throw new Error('notification delivery provider registry did not expose the no-op provider boundary');
}
if (
  !smtpProvider ||
  smtpProvider.status !== 'disabled' ||
  smtpProvider.secretStatus !== 'not_configured' ||
  smtpProvider.externalDelivery !== true ||
  smtpProvider.dryRun !== true
) {
  throw new Error('notification delivery provider registry did not expose the SMTP provider boundary');
}

console.log('listed notification delivery provider readiness');

await expectStatus(`/workspaces/${owner.workspaceId}/notification-delivery-readiness`, 403, {
  headers: inviteeHeaders
});

const initialDeliveryReadiness = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-readiness`,
  {
    headers: ownerHeaders
  }
);
if (
  initialDeliveryReadiness.provider !== 'notification_smtp_real_delivery_readiness' ||
  initialDeliveryReadiness.status !== 'disabled' ||
  initialDeliveryReadiness.summary.rolloutGateEnabled !== false ||
  initialDeliveryReadiness.scheduler.status !== 'not_seen' ||
  initialDeliveryReadiness.scheduler.queue.duePendingJobs < 1 ||
  initialDeliveryReadiness.smtp.env.passwordConfigured !== false ||
  JSON.stringify(initialDeliveryReadiness).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP delivery readiness did not expose the default safe disabled and scheduler state');
}

await expectStatus(`/workspaces/${owner.workspaceId}/notification-delivery-providers/smtp`, 403, {
  method: 'PATCH',
  headers: inviteeHeaders,
  body: JSON.stringify({ enabled: true })
});

const updatedSmtpProvider = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-providers/smtp`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      enabled: true,
      dryRun: true,
      secretStatus: 'configured',
      secretLabel: 'smtp:resend-...1234',
      fromEmail: 'notifications@example.com',
      replyToEmail: 'reply@example.com'
    })
  }
);

if (
  updatedSmtpProvider.status !== 'ready' ||
  updatedSmtpProvider.secretStatus !== 'configured' ||
  updatedSmtpProvider.secretLabel !== 'smtp:resend-...1234' ||
  updatedSmtpProvider.fromEmail !== 'notifications@example.com' ||
  JSON.stringify(updatedSmtpProvider).includes('plaintextStored') ||
  JSON.stringify(updatedSmtpProvider).includes('metadata')
) {
  throw new Error('SMTP provider settings did not persist redacted readiness fields');
}

const dryRunDeliveryReadiness = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-readiness`,
  {
    headers: ownerHeaders
  }
);
if (
  dryRunDeliveryReadiness.status !== 'dry_run' ||
  dryRunDeliveryReadiness.summary.providerReady !== true ||
  dryRunDeliveryReadiness.summary.dryRun !== true ||
  !dryRunDeliveryReadiness.smtp.blockers.some((blocker) => blocker.includes('dry-run')) ||
  dryRunDeliveryReadiness.smtp.env.passwordConfigured !== false
) {
  throw new Error('SMTP delivery readiness did not reflect configured dry-run boundary');
}

const smtpTest = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-providers/smtp/test`,
  {
    method: 'POST',
    headers: ownerHeaders
  }
);

if (
  smtpTest.provider !== 'notification_delivery_provider_test' ||
  smtpTest.status !== 'delivered' ||
  smtpTest.deliveryProvider.lastTestStatus !== 'delivered'
) {
  throw new Error('SMTP provider dry-run test did not return delivered boundary state');
}

const smtpInvitee = await register(
  'Notification SMTP Invitee Smoke',
  'notification-smtp-invitee',
  'Notification SMTP Invitee Workspace'
);

await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `notification-smtp-invitee-${id}@example.com`,
    role: 'viewer'
  })
});

const smtpInviteeDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${smtpInvitee.token}` }
});

const smtpPendingDelivery = smtpInviteeDeliveries.find(
  (delivery) => delivery.provider === 'smtp' && delivery.channel === 'email' && delivery.status === 'pending'
);
if (!smtpPendingDelivery || smtpPendingDelivery.metadata?.providerMode !== 'smtp') {
  throw new Error('SMTP-enabled workspace did not queue new notification email through SMTP boundary');
}

console.log('configured SMTP provider dry-run boundary');

await expectStatus(`/workspaces/${owner.workspaceId}/notification-deliveries/process`, 403, {
  method: 'POST',
  headers: inviteeHeaders
});

const deliveryProcess = await runNotificationDigestWorker(owner.workspaceId, owner.token);

if (
  deliveryProcess.processedJobs < 1 ||
  deliveryProcess.enqueuedDigestJobs < 1 ||
  deliveryProcess.resultSummary.delivered < 1 ||
  deliveryProcess.trigger !== 'worker_scheduler' ||
  deliveryProcess.digest.candidateUsers < 1 ||
  deliveryProcess.digest.notificationCount < 1
) {
  throw new Error('notification digest scheduler did not handle email and digest jobs');
}

const schedulerDeliveryReadiness = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-readiness`,
  {
    headers: ownerHeaders
  }
);
if (
  schedulerDeliveryReadiness.scheduler.status !== 'recent' ||
  schedulerDeliveryReadiness.scheduler.recent !== true ||
  schedulerDeliveryReadiness.scheduler.lastRun?.trigger !== 'worker_scheduler' ||
  schedulerDeliveryReadiness.scheduler.lastRun?.worker !== 'notification_digest_scheduler'
) {
  throw new Error('notification delivery readiness did not expose recent hosted scheduler evidence');
}

const processedDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: inviteeHeaders
});
const noopProcessedDelivery = processedDeliveries.find(
  (delivery) =>
    delivery.notificationId === memberNotification.id &&
    delivery.channel === 'email' &&
    delivery.status === 'delivered' &&
    delivery.provider === 'noop'
);
const smtpDryRunProcessedDelivery = processedDeliveries.find(
  (delivery) =>
    delivery.id === smtpPendingDelivery.id &&
    delivery.channel === 'email' &&
    delivery.status === 'delivered' &&
    delivery.provider === 'smtp'
);

if (
  !noopProcessedDelivery ||
  noopProcessedDelivery.metadata?.providerMode !== 'noop' ||
  noopProcessedDelivery.metadata?.providerResponse?.category !== 'noop_delivered' ||
  noopProcessedDelivery.metadata?.providerResponse?.retryable !== false ||
  !smtpDryRunProcessedDelivery ||
  smtpDryRunProcessedDelivery.metadata?.providerMode !== 'smtp' ||
  smtpDryRunProcessedDelivery.metadata?.dryRun !== true ||
  smtpDryRunProcessedDelivery.metadata?.providerResponse?.category !== 'dry_run_delivered' ||
  smtpDryRunProcessedDelivery.metadata?.providerResponse?.retryable !== false ||
  !processedDeliveries.some(
    (delivery) =>
      delivery.channel === 'weekly_digest' &&
      delivery.status === 'delivered' &&
      delivery.metadata?.renderedDigest === true &&
      ['noop_delivered', 'dry_run_delivered'].includes(delivery.metadata?.providerResponse?.category) &&
      Array.isArray(delivery.metadata?.notificationSummaries)
  )
) {
  throw new Error('notification delivery jobs did not expose delivered email and digest states');
}

await expectStatus(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${smtpDryRunProcessedDelivery.id}/provider-events`,
  403,
  {
    method: 'POST',
    headers: inviteeHeaders,
    body: JSON.stringify({
      eventType: 'bounced',
      providerEventId: `bounce-forbidden-${id}`
    })
  }
);

const bouncedProviderEvent = await request(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${smtpDryRunProcessedDelivery.id}/provider-events`,
  {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      eventType: 'bounced',
      providerEventId: `bounce-${id}`,
      message: 'Mailbox unavailable in provider callback.',
      statusCode: 550,
      errorCode: 'mailbox_unavailable'
    })
  }
);

if (
  bouncedProviderEvent.provider !== 'notification_delivery_provider_event' ||
  bouncedProviderEvent.providerEvent.eventType !== 'bounced' ||
  !bouncedProviderEvent.suppression?.emailSuppressedAt ||
  bouncedProviderEvent.delivery.status !== 'failed' ||
  bouncedProviderEvent.delivery.metadata?.providerResponse?.category !== 'provider_bounced' ||
  bouncedProviderEvent.delivery.metadata?.providerResponse?.retryable !== false ||
  !Array.isArray(bouncedProviderEvent.delivery.metadata?.providerEvents) ||
  JSON.stringify(bouncedProviderEvent).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP provider event did not record bounce state safely');
}

const bouncedDiagnostics = await request(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${smtpDryRunProcessedDelivery.id}/diagnostics`,
  {
    headers: ownerHeaders
  }
);

if (
  bouncedDiagnostics.providerResponse?.category !== 'provider_bounced' ||
  bouncedDiagnostics.providerEvents.length < 1 ||
  !bouncedDiagnostics.recommendedActions.some((action) => action.toLowerCase().includes('recipient'))
) {
  throw new Error('SMTP bounced provider event did not appear in delivery diagnostics');
}

const suppressedPreferences = await request(`/workspaces/${owner.workspaceId}/notification-preferences`, {
  headers: { authorization: `Bearer ${smtpInvitee.token}` }
});
const suppressedRoutingPreview = await request(
  `/workspaces/${owner.workspaceId}/notification-preferences/routing-preview`,
  {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  }
);

if (
  !suppressedPreferences.emailSuppressedAt ||
  suppressedPreferences.emailSuppressionSource !== 'bounced' ||
  suppressedPreferences.emailSuppressionDeliveryId !== smtpDryRunProcessedDelivery.id ||
  suppressedRoutingPreview.routes.some((route) => route.email || route.digest) ||
  suppressedRoutingPreview.digest.enabled !== false
) {
  throw new Error('SMTP bounce did not suppress future email and digest routing');
}

const smtpMember = (await request(`/workspaces/${owner.workspaceId}/members`, { headers: ownerHeaders })).find(
  (member) => member.user.email === `notification-smtp-invitee-${id}@example.com`
);
if (!smtpMember) {
  throw new Error('SMTP invitee member was not visible for suppression verification');
}

const smtpInviteeDeliveryCountBeforeSuppressedNotification = (
  await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  })
).length;

await request(`/workspaces/${owner.workspaceId}/members/${smtpMember.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ disabled: true })
});
await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `notification-smtp-invitee-${id}@example.com`,
    role: 'viewer'
  })
});

const smtpInviteeDeliveryCountAfterSuppressedNotification = (
  await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  })
).length;

if (smtpInviteeDeliveryCountAfterSuppressedNotification !== smtpInviteeDeliveryCountBeforeSuppressedNotification) {
  throw new Error('suppressed SMTP recipient received a new email delivery job');
}

await expectStatus(
  `/workspaces/${owner.workspaceId}/notification-preferences/email-suppression/clear`,
  403,
  {
    method: 'POST',
    headers: { authorization: `Bearer ${smtpInvitee.token}` },
    body: JSON.stringify({
      userId: suppressedPreferences.userId,
      reason: 'viewer should not clear suppression'
    })
  }
);

const clearedSuppression = await request(
  `/workspaces/${owner.workspaceId}/notification-preferences/email-suppression/clear`,
  {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      userId: suppressedPreferences.userId,
      reason: 'mailbox verified after bounce'
    })
  }
);

const restoredRoutingPreview = await request(
  `/workspaces/${owner.workspaceId}/notification-preferences/routing-preview`,
  {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  }
);

if (
  clearedSuppression.provider !== 'notification_email_suppression_clear' ||
  clearedSuppression.preference.emailSuppressedAt !== null ||
  clearedSuppression.preference.emailSuppressionSource !== null ||
  !restoredRoutingPreview.routes.some((route) => route.email) ||
  restoredRoutingPreview.digest.enabled !== clearedSuppression.preference.weeklyDigest
) {
  throw new Error('email suppression clear did not restore notification routing');
}

const suppressionClearAuditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
  headers: ownerHeaders
});
if (
  !suppressionClearAuditEvents.some(
    (event) =>
      event.action === 'notification_preference.email_suppression_cleared' &&
      event.metadata?.targetUserId === suppressedPreferences.userId &&
      event.metadata?.previousSuppression?.emailSuppressionDeliveryId === smtpDryRunProcessedDelivery.id
  )
) {
  throw new Error('email suppression clear audit event was not visible');
}

const smtpInviteeDeliveryCountBeforeRestoredNotification = (
  await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  })
).length;

await request(`/workspaces/${owner.workspaceId}/members/${smtpMember.id}`, {
  method: 'PATCH',
  headers: ownerHeaders,
  body: JSON.stringify({ disabled: true })
});
await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `notification-smtp-invitee-${id}@example.com`,
    role: 'viewer'
  })
});

const smtpInviteeDeliveryCountAfterRestoredNotification = (
  await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
    headers: { authorization: `Bearer ${smtpInvitee.token}` }
  })
).length;

if (smtpInviteeDeliveryCountAfterRestoredNotification <= smtpInviteeDeliveryCountBeforeRestoredNotification) {
  throw new Error('restored SMTP recipient did not receive a new email delivery job');
}

console.log('processed notification delivery queue through scheduler boundary');

const realSendBoundaryProvider = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-providers/smtp`,
  {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({
      dryRun: false,
      secretStatus: 'configured',
      secretLabel: 'smtp:external-send-disabled',
      fromEmail: 'notifications@example.com',
      replyToEmail: 'reply@example.com'
    })
  }
);

if (realSendBoundaryProvider.dryRun !== false || realSendBoundaryProvider.status !== 'ready') {
  throw new Error('SMTP real-send boundary setting did not persist ready non-dry-run state');
}

const realSendDeliveryReadiness = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-readiness`,
  {
    headers: ownerHeaders
  }
);
if (
  realSendDeliveryReadiness.status !== 'blocked' ||
  realSendDeliveryReadiness.summary.dryRun !== false ||
  realSendDeliveryReadiness.summary.rolloutGateEnabled !== false ||
  realSendDeliveryReadiness.smtp.rolloutGateEnv !== 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED' ||
  realSendDeliveryReadiness.smtp.env.passwordEnv !== 'MAXSOCIAL_SMTP_PASSWORD' ||
  realSendDeliveryReadiness.smtp.env.passwordConfigured !== false ||
  JSON.stringify(realSendDeliveryReadiness).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP delivery readiness did not expose safe real-send blockers');
}

const realSendTest = await request(
  `/workspaces/${owner.workspaceId}/notification-delivery-providers/smtp/test`,
  {
    method: 'POST',
    headers: ownerHeaders
  }
);

if (
  realSendTest.status !== 'skipped' ||
  realSendTest.deliveryProvider.lastTestStatus !== 'skipped' ||
  realSendTest.deliveryProvider.lastTestMessage.includes('MAXSOCIAL_SMTP_PASSWORD')
) {
  throw new Error('SMTP real-send boundary test did not skip safely without external adapter');
}

const realSendInvitee = await register(
  'Notification Real Send Invitee Smoke',
  'notification-real-send-invitee',
  'Notification Real Send Invitee Workspace'
);

await request(`/workspaces/${owner.workspaceId}/members`, {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    email: `notification-real-send-invitee-${id}@example.com`,
    role: 'viewer'
  })
});

const realSendPendingDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${realSendInvitee.token}` }
});
const realSendPendingDelivery = realSendPendingDeliveries.find(
  (delivery) => delivery.provider === 'smtp' && delivery.channel === 'email' && delivery.status === 'pending'
);
if (!realSendPendingDelivery || realSendPendingDelivery.metadata?.dryRun !== false) {
  throw new Error('SMTP real-send boundary did not queue a non-dry-run email job');
}

const realSendProcess = await runNotificationDigestWorker(owner.workspaceId, owner.token);
if (realSendProcess.resultSummary.skipped < 1) {
  throw new Error('SMTP real-send boundary did not skip safely during scheduler processing');
}

const realSendProcessedDeliveries = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
  headers: { authorization: `Bearer ${realSendInvitee.token}` }
});
const realSendSkippedDelivery = realSendProcessedDeliveries.find(
  (delivery) => delivery.id === realSendPendingDelivery.id
);
if (
  !realSendSkippedDelivery ||
  realSendSkippedDelivery.status !== 'skipped' ||
  realSendSkippedDelivery.metadata?.externalSendEnabled !== false ||
  realSendSkippedDelivery.metadata?.providerMode !== 'smtp' ||
  realSendSkippedDelivery.metadata?.adapter !== 'smtp_email' ||
  realSendSkippedDelivery.metadata?.rolloutGateEnv !== 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED' ||
  realSendSkippedDelivery.metadata?.providerResponse?.category !== 'rollout_disabled' ||
  realSendSkippedDelivery.metadata?.providerResponse?.retryable !== false ||
  realSendSkippedDelivery.metadata?.requestPreview?.realSendEnabled !== false ||
  realSendSkippedDelivery.metadata?.requestPreview?.passwordConfigured !== false ||
  JSON.stringify(realSendSkippedDelivery).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP real-send boundary did not persist skipped delivery metadata');
}

const realSendDiagnostics = await request(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${realSendPendingDelivery.id}/diagnostics`,
  {
    headers: { authorization: `Bearer ${realSendInvitee.token}` }
  }
);
if (
  realSendDiagnostics.provider !== 'notification_delivery_diagnostics' ||
  realSendDiagnostics.delivery.id !== realSendPendingDelivery.id ||
  realSendDiagnostics.providerState.id !== 'smtp' ||
  realSendDiagnostics.providerResponse?.category !== 'rollout_disabled' ||
  realSendDiagnostics.providerResponse?.retryable !== false ||
  !realSendDiagnostics.checks.some((check) => check.key === 'provider_response_recorded' && check.passed === true) ||
  !realSendDiagnostics.checks.some((check) => check.key === 'external_send_gate' && check.passed === false) ||
  !realSendDiagnostics.recommendedActions.some((action) =>
    action.includes('MAXSOCIAL_SMTP_REAL_SEND_ENABLED')
  ) ||
  JSON.stringify(realSendDiagnostics).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP delivery diagnostics did not expose safe skipped-delivery guidance');
}

const deliveryRetry = await request(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${realSendPendingDelivery.id}/retry`,
  {
    method: 'POST',
    headers: ownerHeaders
  }
);
if (
  deliveryRetry.provider !== 'notification_delivery_retry' ||
  deliveryRetry.original.id !== realSendPendingDelivery.id ||
  deliveryRetry.retry.status !== 'pending' ||
  deliveryRetry.retry.provider !== 'smtp' ||
  deliveryRetry.retry.metadata?.retryOfDeliveryId !== realSendPendingDelivery.id ||
  deliveryRetry.retry.metadata?.retryOfStatus !== 'skipped' ||
  deliveryRetry.retry.metadata?.retryOfProviderResponse?.category !== 'rollout_disabled' ||
  deliveryRetry.retry.metadata?.providerResponse?.category !== 'not_attempted' ||
  JSON.stringify(deliveryRetry).includes('MAXSOCIAL_SMTP_PASSWORD=')
) {
  throw new Error('SMTP skipped delivery retry did not create a safe pending retry job');
}

const retryDiagnostics = await request(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${deliveryRetry.retry.id}/diagnostics`,
  {
    headers: ownerHeaders
  }
);
if (
  retryDiagnostics.delivery.id !== deliveryRetry.retry.id ||
  retryDiagnostics.providerResponse?.category !== 'not_attempted' ||
  !retryDiagnostics.checks.some((check) => check.key === 'delivery_processed' && check.passed === false) ||
  !retryDiagnostics.recommendedActions.some((action) => action.includes('delivery processor'))
) {
  throw new Error('notification delivery retry diagnostics did not expose pending retry guidance');
}

console.log('verified SMTP readiness, diagnostics, retry, and real-send adapter gate skip safely');

const auditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
  headers: inviteeHeaders
});

if (!auditEvents.some((event) => event.action === 'notification_preference.updated')) {
  throw new Error('notification preference update did not create an audit event');
}
if (!auditEvents.some((event) => event.action === 'notification_delivery_provider.updated')) {
  throw new Error('notification delivery provider update did not create an audit event');
}
if (!auditEvents.some((event) => event.action === 'notification_delivery_provider.tested')) {
  throw new Error('notification delivery provider test did not create an audit event');
}
if (!auditEvents.some((event) => event.action === 'notification_delivery.retry_created')) {
  throw new Error('notification delivery retry did not create an audit event');
}
if (!auditEvents.some((event) => event.action === 'notification_delivery.provider_event_recorded')) {
  throw new Error('notification delivery provider event did not create an audit event');
}

console.log('verified notification preference audit event');

await expectStatus(`/workspaces/${owner.workspaceId}/notifications`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/notifications/read`, 403, {
  method: 'POST',
  headers: outsiderHeaders,
  body: JSON.stringify({})
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-preferences`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-preferences`, 403, {
  method: 'PATCH',
  headers: outsiderHeaders,
  body: JSON.stringify({ weeklyDigest: true })
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-preferences/routing-preview`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-deliveries`, 403, {
  headers: outsiderHeaders
});

await expectStatus(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${realSendPendingDelivery.id}/diagnostics`,
  403,
  {
    headers: outsiderHeaders
  }
);

await expectStatus(
  `/workspaces/${owner.workspaceId}/notification-deliveries/${realSendPendingDelivery.id}/retry`,
  403,
  {
    method: 'POST',
    headers: outsiderHeaders
  }
);

await expectStatus(`/workspaces/${owner.workspaceId}/notification-delivery-providers`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-delivery-readiness`, 403, {
  headers: outsiderHeaders
});

await expectStatus(`/workspaces/${owner.workspaceId}/notification-deliveries/process`, 403, {
  method: 'POST',
  headers: outsiderHeaders
});

console.log('outsider cannot read or update workspace notifications');
console.log('\nMVP notification smoke passed.');
