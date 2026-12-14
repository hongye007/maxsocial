# MaxSocial Notification Plan

## Decision

MaxSocial should borrow Postiz's notification module as the starting point:

- In-app notification bell.
- Unread count.
- Notification list.
- User email preferences.
- Workflow-triggered success/failure/info messages.
- Digest email workflow later.

MaxSocial should not overbuild notifications in MVP. Notifications should protect the core content operation loop, not become a generic messaging system.

## Postiz References

Relevant Postiz files:

```text
schema.prisma: Notifications, User.lastReadNotifications, User.sendSuccessEmails, User.sendFailureEmails, User.sendStreakEmails
database/prisma/notifications/notification.service.ts
database/prisma/notifications/notifications.repository.ts
apps/backend/src/api/routes/notifications.controller.ts
apps/backend/src/api/routes/users.controller.ts
apps/frontend/src/components/notifications/notification.component.tsx
apps/frontend/src/components/settings/email-notifications.component.tsx
apps/orchestrator/src/workflows/digest.email.workflow.ts
apps/orchestrator/src/workflows/send.email.workflow.ts
```

Postiz design:

```text
Notifications belong to organization.
User stores lastReadNotifications.
Bell count = notifications after lastReadNotifications.
Opening list marks notifications as read by updating lastReadNotifications.
Email preferences are booleans on User.
Workflows create in-app notifications and optionally email users.
```

## What To Borrow

Borrow:

- Workspace-scoped notification list.
- User-level read state.
- Bell unread count.
- Dropdown notification list.
- Email preference toggles.
- Workflow-created notifications.
- Success / fail / info notification types.
- Digest email concept for later.

Improve:

- Store structured notification type, title, body, link, and resource metadata.
- Support action links to the relevant project/job/channel.
- Add channel-specific preferences later.
- Add notification categories that match MaxSocial workflows.

## MVP Notification Scope

MVP should include:

- In-app notification table.
- Bell unread count.
- Notification dropdown/list.
- Mark-as-read behavior.
- Basic email notification provider abstraction later.
- User preferences for critical email notifications later.
- Notifications from core workflows.

Current implemented slice:

- Workspace-scoped in-app notification list.
- App shell notification entry and unread count.
- `POST /workspaces/:workspaceId/notifications/read` for mark-one/all-as-read.
- Focused smoke coverage for unread count, read state, and workspace permission rejection.
- Workspace/user-scoped notification preferences.
- Critical, success, failure, review, and weekly digest toggles.
- Routing preview for email and weekly digest decisions without sending email yet.
- Focused smoke coverage for defaults, updates, routing preview, audit visibility, and permission rejection.
- Persisted no-op delivery jobs for routed email and weekly digest decisions.
- Delivery processing marks pending jobs delivered with the `noop` provider and records an audit event.
- Delivery provider registry exposes the current no-op provider, supported channels, digest worker readiness, and external-delivery boundary.
- Weekly digest processing now records a digest window, subject, preview text, and notification summaries on persisted delivery jobs.
- Optional local runtime task state changes now create operator-facing
  notifications for active workspace owner/admin/operator members. Completed
  tasks route as success, failed and cancelled tasks route as failure, and
  retry-created tasks route as review while preserving the existing
  no-plaintext-secret notification boundary.
- Runtime-imported project assets create operator-facing success notifications
  so completed local outputs are visible from the project and notification
  center without exposing local provider secrets.

Deferred until routing decisions need real external delivery:

- Real external email sending through the configured provider.
- Production scheduler for digest processing.

MVP should not include:

- Push notifications.
- Mobile app notifications.
- Complex notification center filters.
- Per-event granular rules for every workflow.
- Team mention/comment threads.
- Slack/Discord notification routing.
- Full digest email workflow unless needed.

## Notification Events For MVP

Create notifications for:

```text
auth.workspace_invite_sent
auth.workspace_invite_accepted
channel.connected
channel.reconnect_required
channel.disabled
recommendation.completed
recommendation.failed
generation.completed
generation.failed
review.requested
publish_job.created
publish_job.published
publish_job.failed
publish_package.created
agent_task.completed
agent_task.failed
agent_task.cancelled
agent_task.retry_created
asset.imported_from_runtime
provider.test_failed
quota.low later
```

Critical email candidates:

```text
channel.reconnect_required
generation.failed
publish_job.failed
review.requested
workspace_invite_sent
```

Success emails should be optional and off or configurable in early product settings to avoid noisy inboxes.

## Data Model

Recommended records:

```text
Notification
NotificationReadState
NotificationPreference
EmailDelivery
```

`Notification`:

```text
id
workspaceId
type
severity: info | success | warning | error
title
body
link
resourceType
resourceId
actorUserId
metadata
createdAt
deletedAt
```

`NotificationReadState`:

```text
userId
workspaceId
lastReadAt
```

This improves on a single `User.lastReadNotifications` because users may belong to multiple workspaces.

`NotificationPreference`:

```text
userId
workspaceId
criticalEmails
successEmails
failureEmails
reviewEmails
weeklyDigest
```

Per-event and per-channel preferences can be added later when routing volume justifies the complexity.

## API Shape

MVP endpoints:

```text
GET  /notifications/count
GET  /notifications
POST /notifications/read
GET  /settings/notifications
PUT  /settings/notifications
```

Service methods:

```ts
notify(workspaceId, event)
notifyUsers(workspaceId, userIds, event)
markRead(userId, workspaceId)
getUnreadCount(userId, workspaceId)
getRecent(userId, workspaceId)
```

All APIs must filter by workspace membership server-side.

## UI

Top bar:

- Bell icon.
- Unread dot/count.
- Dropdown with recent notifications.
- Empty state: "No notifications".
- Each notification has severity, title, short body, time, and optional link.

Settings:

```text
Settings
  Personal
    Notifications
      Critical emails
      Publish success emails
      Publish failure emails
      Review request emails
```

Use toggles. Keep the first version simple.

## Workflow Integration

Notifications should be emitted from durable workflow boundaries:

- Recommendation workflow.
- Generation workflow.
- Publish workflow.
- Channel refresh workflow.
- Review workflow.

Do not scatter notification creation throughout UI components. The backend/workflow owns notification creation.

## Testing

MVP tests should cover:

- Creating notification for workspace.
- Member sees only workspace notifications.
- Non-member cannot read workspace notifications.
- Unread count increments.
- Opening or marking read clears count.
- Critical workflow failure creates notification.

Smoke path addition:

```text
run recommendation or publish job
-> create notification
-> bell count increments
-> open notification
-> link routes to relevant project/job
```

Do not over-test every event template early.

## Phases

### MVP

- In-app notifications.
- Unread count.
- Simple notification dropdown.
- Basic settings toggles.
- Core workflow events.

### Post-MVP

- SMTP provider settings now exist as a dry-run external email boundary: enabled state, from/reply-to emails, redacted secret posture, last test result, and delivery metadata are persisted without plaintext secrets.
- Worker one-shot and interval scheduler modes can trigger digest/delivery processing through the existing API boundary for scheduled execution dry-runs.
- SMTP non-dry-run mode now skips safely until a reviewed real external SMTP adapter is active, so operators cannot mistake a disabled rollout for a sent email.
- SMTP now has a real-send adapter shell guarded by `MAXSOCIAL_SMTP_REAL_SEND_ENABLED=true`; host, username, and password are read only from environment variables and queue metadata stores only request preview booleans and non-secret delivery context.
- SMTP rollout readiness is exposed as a workspace API and UI panel with provider posture, dry-run state, rollout gate, env-reference booleans, blockers, and runbook steps. It must never return host, username, or password values.
- Delivery diagnostics are available per delivery job and include provider state, checks, recommended actions, and timeline. Diagnostics can reference env variable names and configured booleans, but must not return SMTP secret values.
- Skipped or failed delivery jobs can be retried by creating a new pending delivery with `retryOfDeliveryId` metadata. Retry keeps the original record intact and writes an audit event.
- Delivery provider responses should be structured as `providerResponse`: `category`, `retryable`, and optional `message`, `statusCode`, `errorCode`, and `retryAfterSeconds`. Retry jobs should preserve the original response as lineage and mark the new pending delivery as `not_attempted`.
- Hosted worker monitoring is visible through SMTP rollout readiness: delivery processing audit events record trigger, worker, tick, and timing metadata, and the readiness response exposes last run recency plus queue counts.
- SMTP provider events are accepted as a production callback boundary for delivered, bounced, complained, deferred, and provider-error outcomes. They append `providerEvents`, update `providerResponse`, adjust delivery status, write audit, and remain secret-free.
- Bounce or complaint events suppress future email and weekly digest routing for the affected workspace user. Preferences expose suppression metadata, and owner/admin/operator users can clear suppression after the mailbox or provider issue is verified.
- Real external email sending.
- Provider-specific webhook mapping and production operations.
- Better notification center page.
- Per-event preferences.
- Team review notifications.
- Assignment and mention notifications.

### Commercial Scale

- Slack/Discord routing.
- Webhooks for notification events.
- Mobile/push notifications if a mobile app exists.
- Enterprise retention and audit policy.
