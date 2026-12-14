# Publishing Real Delivery Rollout

This runbook defines how MaxSocial should move Telegram, Slack, and Discord from controlled dry-run/mock delivery to reviewed real provider delivery.

It is intentionally provider-specific and staged. Do not use it to enable broad platform automation, browser publishing, OAuth-heavy providers, or an unreviewed provider matrix.

## Scope

Current controlled real-delivery candidates:

| Platform | Adapter | Channel setting env reference | Secret env value | Rollout gate |
| --- | --- | --- | --- | --- |
| Telegram | `telegram_official_api` | `telegramBotTokenEnv`, defaults to `MAXSOCIAL_TELEGRAM_BOT_TOKEN` | `MAXSOCIAL_TELEGRAM_BOT_TOKEN` | `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED` |
| Slack | `slack_incoming_webhook` | `slackWebhookUrlEnv` | `MAXSOCIAL_SLACK_WEBHOOK_URL` | `MAXSOCIAL_SLACK_REAL_SEND_ENABLED` |
| Discord | `discord_webhook` | `discordWebhookUrlEnv` | `MAXSOCIAL_DISCORD_WEBHOOK_URL` | `MAXSOCIAL_DISCORD_REAL_SEND_ENABLED` |

MaxSocial stores the channel setting env reference name only. Provider token or webhook values must live in the API process environment and must not be stored in the database, returned by API responses, shown in UI, committed to git, or written into audit metadata.

Slack also has a Postiz-style OAuth/channel-select rollout path. That path is separate from the incoming-webhook V1 adapter and requires these API process environment variables:

```bash
SLACK_ID=""
SLACK_SECRET=""
SLACK_SIGNING_SECRET=""
```

`SLACK_ID` is the Slack app client id. `SLACK_SECRET` is the Slack app client secret. `SLACK_SIGNING_SECRET` is used later for Slack callback/event verification. The environment readiness API may report whether these variables exist, but it must never return the secret values.

## Telegram V1 Hardening Goal

The first hard provider chain is Telegram. It is accepted only when the user can complete this focused loop:

```text
Settings -> Channel Configuration
-> configure Telegram chat destination and credential posture, with env reference, dry-run flag, and adapter mode available as advanced overrides
-> run a channel API test
-> create an approved Telegram variant and ready publish package
-> create a scheduled publish job
-> run provider preflight
-> run dry-run, mock-success, or gated real-send delivery
-> inspect job result, provider response category, audit event, and notification
```

This goal does not require broad Postiz provider parity. Slack and Discord can keep following the same contract after Telegram is stable.

Telegram supports two setup paths:

- Recommended: add the MaxSocial Telegram bot to a target group or channel, send the generated `/connect <word>` command, and let MaxSocial resolve the destination chat id from Telegram `getUpdates`.
- Advanced: manually enter the Telegram chat id or public channel handle and optionally override the bot-token env reference.

Both paths use the same protected credential model. The bot token stays in the API process environment, defaults to `MAXSOCIAL_TELEGRAM_BOT_TOKEN`, and is never returned by API responses.

## Rollout Stages

### Stage 0: Default Safe State

- `.env.example` keeps all real-send gates set to `false`.
- Channels may use dry-run delivery and `mock_success` rehearsal.
- Publishing real-delivery readiness may show env names, booleans, blockers, and runbook steps only.
- Smoke tests must not require live provider credentials or outbound provider network access.

### Stage 1: Workspace Channel Preparation

For each channel:

1. Create or update the channel with `publishingMode: automatic`.
2. Set `authStatus: connected`.
3. Set redacted credential posture to `credentialSecretStatus: configured`.
4. Confirm the provider-specific channel settings reference:
   - Telegram defaults to `telegramBotTokenEnv: "MAXSOCIAL_TELEGRAM_BOT_TOKEN"` when the setting is omitted.
   - Override `telegramBotTokenEnv` only when the API process uses a different bot-token env name.
   - Slack: `slackWebhookUrlEnv: "MAXSOCIAL_SLACK_WEBHOOK_URL"`
   - Discord: `discordWebhookUrlEnv: "MAXSOCIAL_DISCORD_WEBHOOK_URL"`
5. Put the actual token or webhook value in the API process environment using that referenced env var name.
6. For Slack OAuth/channel-select rollout, also configure `SLACK_ID`, `SLACK_SECRET`, and `SLACK_SIGNING_SECRET` in the API process environment.

At this stage the rollout gate still stays disabled.

### Telegram Bot Command Connect

The Postiz-inspired minimum-fill Telegram setup uses a platform bot instead of asking the user for a chat id:

```text
POST /workspaces/:workspaceId/telegram-connect/start
-> returns /connect <word> and the configured bot username

User adds @MAXSOCIAL_TELEGRAM_BOT_USERNAME to the Telegram destination and sends /connect <word>

POST /workspaces/:workspaceId/telegram-connect/poll
-> calls Telegram getUpdates with the API-process bot token
-> creates or updates a connected Telegram channel when the matching command is found
```

This endpoint only reads Telegram updates. It does not call `sendMessage`, does not require `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED`, does not return the bot token value, and rejects poll requests for commands that were not generated in the current workspace.

## Stage 2: Readiness Review

Before enabling a real-send gate:

1. Open the Publishing workbench and review the real delivery rollout section.
2. Confirm the target provider has the expected adapter and channel.
3. Confirm blockers are limited to the rollout gate, or intentionally accepted by the rollout owner.
4. Run the focused publishing smoke:

```bash
pnpm smoke:telegram-v1
pnpm smoke:publishing
```

5. Confirm `pnpm smoke:telegram-v1` passes before treating Telegram V1 as stable. It exercises channel configuration, read-only connection test, approved variant, ready package, scheduled job, provider preflight, dry-run delivery, gated real-send safe failure, mock-success delivery, diagnostics, audit, and notifications without requiring live Telegram credentials.
6. Confirm provider preflight is ready for at least one scheduled job on the target channel.
7. Confirm no API response, audit metadata, notification metadata, or UI surface exposes plaintext provider secrets.
8. Telegram and Discord channel API tests may run read-only remote checks while the real-send gate is still disabled. Slack webhook tests remain gated because the test itself sends a webhook message.

## Stage 3: Enable One Provider Gate

Enable only one provider gate at a time:

```bash
# Example: Slack only
MAXSOCIAL_SLACK_REAL_SEND_ENABLED=true
MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=false
MAXSOCIAL_DISCORD_REAL_SEND_ENABLED=false
```

Restart the API process after changing environment variables.

Do not enable multiple new provider gates in the same rollout unless the previous provider has already completed monitoring.

## Stage 4: Controlled Live Send

Use one low-risk scheduled publish job:

1. Run provider preflight for the job.
2. Run external delivery for the job.
3. Confirm `job.status`, `provider`, `externalId`, `releaseUrl` where applicable, and `manualNote`.
4. Confirm provider response metadata has a clear category and retryability flag.
5. Confirm the destination platform received exactly the expected message.
6. Capture the result in the release notes or rollout log outside MaxSocial.

For Telegram, `releaseUrl` can be available when the destination has a public handle. Slack and Discord webhooks do not guarantee a public release URL.

### Delivery Evidence Types

External delivery audit events and notifications must describe what actually happened:

| Boundary | Audit/notification type | Meaning |
| --- | --- | --- |
| Controlled dry-run | `publish_job.external_delivery_dry_run` | No external send was attempted. Provider request and response are a safe preview. |
| Mock adapter success | `publish_job.external_delivery_mock_run` | The adapter rehearsed a successful result without contacting the provider. |
| Safe skip | `publish_job.external_delivery_safe_skip` | Real delivery was requested but blocked by readiness, credential, rollout, validation, or provider safety checks. |
| Reviewed live send | `publish_job.external_delivery_live_run` | The provider accepted a real external delivery after explicit confirmation and rollout gates. |

Diagnostics must treat all four event families as external-delivery evidence. Do not record a non-dry-run safe skip as `external_delivery_dry_run`; that hides the difference between a harmless preview and a blocked real-send attempt.

### Telegram Live Smoke

Before sending a live message, run the readiness-only smoke:

```bash
pnpm smoke:telegram-live-readiness
```

In its default mode this verifies the safe blocked posture: the command creates a Telegram channel candidate, reads the real-delivery readiness endpoint, and confirms missing API env and disabled rollout gate are surfaced as blockers without attempting Telegram delivery.

After restarting the API with `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true` and the referenced bot token env available, run the readiness-only smoke in live-readiness mode:

```bash
MAXSOCIAL_TELEGRAM_LIVE_READINESS_ENABLED=true \
MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID="@your_public_or_private_test_chat" \
MAXSOCIAL_TELEGRAM_LIVE_BOT_TOKEN_ENV="MAXSOCIAL_TELEGRAM_BOT_TOKEN" \
pnpm smoke:telegram-live-readiness
```

This verifies the API process can see the rollout gate and token env reference before any message is sent. Live-readiness mode requires an explicit `MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID` so the readiness check is tied to the intended destination instead of the default safe placeholder. After readiness is green, it also runs Telegram read-only `getMe/getChat` checks through MaxSocial's channel test API, verifies the channel-test audit event is visible, and still does not call `sendMessage`.

After restarting the API with `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true` and the referenced bot token env available, run the explicit live smoke:

```bash
MAXSOCIAL_TELEGRAM_LIVE_SMOKE_ENABLED=true \
MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID="@your_public_or_private_test_chat" \
MAXSOCIAL_TELEGRAM_LIVE_BOT_TOKEN_ENV="MAXSOCIAL_TELEGRAM_BOT_TOKEN" \
MAXSOCIAL_TELEGRAM_LIVE_CONFIRM_SEND=send-one-telegram-message \
pnpm smoke:telegram-live
```

This command intentionally fails unless `MAXSOCIAL_TELEGRAM_LIVE_SMOKE_ENABLED=true`, `MAXSOCIAL_TELEGRAM_LIVE_CHAT_ID`, and `MAXSOCIAL_TELEGRAM_LIVE_CONFIRM_SEND=send-one-telegram-message` are present. It creates a fresh workspace/channel, runs Telegram `getMe/getChat`, creates an approved Telegram variant and scheduled job, sends one real Telegram message through `sendMessage`, then verifies job persistence, provider response, diagnostics, audit events, and notifications without returning the token value. The message title includes a `MaxSocial Telegram live smoke <id>` marker, and the script prints the same marker so the received Telegram message can be manually confirmed. A green script exit proves the API/provider path accepted the send; Telegram V1 rollout is not accepted until an operator confirms the destination received that marker.

If a bot token was pasted into chat, issue trackers, terminal logs, or any other non-secret channel during setup, rotate the token in BotFather before using it for production or shared staging.

Before it calls Telegram `sendMessage`, the live smoke also reads MaxSocial's real-delivery readiness endpoint and fails early unless the API process reports:

- `MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true`.
- The default or configured `telegramBotTokenEnv` reference is resolved.
- The referenced token env exists in the API process.
- The Telegram channel has no readiness blockers.

If the same shell environment exposes the token value to the smoke process, the smoke asserts that the token value is absent from delivery, diagnostics, notification, audit, and job responses.

## Stage 5: Monitor And Decide

Monitor for at least one controlled send window:

- Provider failures by category: `credential_missing`, `validation`, `rate_limited`, `provider_unavailable`, `provider_error`.
- Duplicate sends.
- Missing release tracking.
- Unexpected audit or notification metadata.
- Operator confusion in the Publishing workbench.

If provider behavior is unclear, turn the rollout gate back to `false` and keep dry-run/mock-success enabled.

## Rollback

Set the provider gate back to `false` and restart the API process:

```bash
MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=false
MAXSOCIAL_SLACK_REAL_SEND_ENABLED=false
MAXSOCIAL_DISCORD_REAL_SEND_ENABLED=false
```

Rollback should not delete channel credential metadata. Keep the redacted posture and env reference so the team can inspect readiness and safely retry after fixing the blocker.

### Failed Or Accidental Delivery Rollback

If a live send fails, sends to the wrong destination, sends duplicate content, or shows unexpected provider metadata:

1. Immediately set the affected provider gate to `false` and restart only the API processes that own publishing delivery.
2. Keep the affected `PublishJob`, `AuditEvent`, `Notification`, provider response, and request preview records intact. Do not edit or delete evidence.
3. Mark the incident in the rollout log with the job id, channel id, provider adapter, external id, release URL, provider response category, and timestamp.
4. If the provider accepted an unwanted message, remove or correct the message in the provider UI when the platform allows it. Record that remediation outside MaxSocial and link it from the rollout log.
5. Keep channel credential posture configured but leave the real-send gate disabled until `pnpm smoke:publishing`, `pnpm smoke:telegram-v1`, and the readiness-only live smoke pass again.
6. Retry by creating a new publish job. Do not mutate the failed job into a successful one.

## Smoke Boundary

Current required checks:

```bash
pnpm typecheck
pnpm lint
pnpm smoke:telegram-v1
pnpm smoke:publishing
pnpm smoke:web-publishing
pnpm smoke:baseline
```

The smoke suite should continue to focus on:

- Dry-run success.
- Mock-success rehearsal.
- Real-send disabled safety.
- Credential posture and env-reference boundaries.
- Real delivery rollout readiness.
- No plaintext provider secret exposure.

Do not expand into a broad provider matrix before the commercial MVP loop is stable.
