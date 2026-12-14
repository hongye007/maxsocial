# MaxSocial Auth And Channel Plan

## Decision

MaxSocial should reference Postiz for both authentication and first-batch channel providers.

The implementation should borrow the architecture:

- Auth providers for login and registration.
- Channel providers for social accounts.
- Provider manager for discovery and routing.
- Server-side validation and permission checks.

Do not mix login providers with channel providers. Google login and YouTube channel connection may both use Google OAuth, but they are different product flows with different scopes, redirect URLs, and stored credentials.

## Auth Strategy

MVP auth should support:

- Email/password registration.
- Email/password login.
- Google login.
- Session or JWT cookie.
- Default workspace creation during registration.
- Workspace switch after login.
- Disabled user handling.

Post-MVP auth can add:

- GitHub login.
- Generic OAuth / OIDC.
- SSO for enterprise.
- Magic link if needed.

## Postiz Auth References

Relevant Postiz files:

- `apps/backend/src/services/auth/auth.service.ts`
- `apps/backend/src/services/auth/providers.interface.ts`
- `apps/backend/src/services/auth/providers/providers.manager.ts`
- `apps/backend/src/services/auth/providers/google.provider.ts`
- `apps/backend/src/services/auth/auth.middleware.ts`
- `libraries/nestjs-libraries/src/database/prisma/organizations/organization.service.ts`

Postiz ideas to borrow:

- Provider interface with `generateLink`, `getToken`, and `getUser`.
- Provider manager that resolves providers by identifier.
- Local auth plus OAuth auth in one service boundary.
- Registration creates user and organization/workspace together.
- Middleware resolves authenticated user and active organization/workspace.
- Disabled or inactive users are rejected server-side.

MaxSocial changes:

- Use `Workspace` terminology instead of `Organization` in product language.
- Separate `Workspace` and optional `CompanyProfile`.
- Use clearer roles: `owner`, `admin`, `editor`, `operator`, `viewer`.
- Keep Google login redirect separate from YouTube channel OAuth redirect.
- Store auth account links separately from channel credentials.

## Auth Provider Interface

Recommended shape:

```ts
interface AuthProvider {
  id: 'local' | 'google' | 'github' | 'generic_oauth';
  generateAuthUrl(input: AuthUrlInput): Promise<AuthUrlResult>;
  exchangeCode(input: ExchangeCodeInput): Promise<AuthTokenResult>;
  getProfile(input: AuthTokenResult): Promise<AuthProfile>;
}
```

Suggested records:

```text
User
UserIdentity
Session
Workspace
WorkspaceMember
WorkspaceInvite
AuditEvent
```

`UserIdentity` stores provider identity:

```text
userId
provider
providerUserId
email
linkedAt
lastLoginAt
```

Do not store channel OAuth credentials in `UserIdentity`.

## Registration Flow

```text
Register with email/password
-> create User
-> create Workspace
-> create WorkspaceMember as owner
-> create session
-> route to onboarding checklist
```

Google registration:

```text
Click Continue with Google
-> redirect to Google
-> exchange code
-> fetch Google profile
-> find or create UserIdentity
-> create User if needed
-> create default Workspace if first login
-> create session
-> route to onboarding checklist
```

## Login UI

Auth screens should include:

- Email login.
- Password login.
- Continue with Google.
- Link to registration.
- Forgot password later.

Errors should be specific:

- Invalid credentials.
- Account disabled.
- Google account email unavailable.
- OAuth callback expired.
- Workspace unavailable.

## Channel Strategy

Channels are platform accounts. A channel connection is not the same as a login identity.

Channel providers should reference Postiz's `SocialProvider` and `IntegrationManager` pattern.

Current execution decision:

- Use Postiz as the mature publishing-channel reference for provider coverage, account connection shape, provider routing, validation, and dry-run/live-delivery boundaries.
- Bring platforms into MaxSocial in batches as native registry metadata, manual package support, credential posture, and controlled dry-run adapters. Do not paste Postiz AGPL source into this codebase unless the project explicitly accepts the license impact.
- Prioritize usable publishing functionality over a broad test matrix. Smoke coverage should prove provider discovery, one representative channel path, credential/secret safety, permission rejection, and the main publish feedback loop.
- Promote providers from catalog to dry-run to live delivery one at a time, based on commercial demand and API feasibility.
- Expose provider setup schema in the channel registry before wiring live APIs: credential fields must be env-reference-only, setting fields should describe the channel/account data needed by publishing, and publish actions should name the safe operations currently available.

Postiz references:

- `libraries/nestjs-libraries/src/integrations/integration.manager.ts`
- `libraries/nestjs-libraries/src/integrations/social/social.integrations.interface.ts`
- `libraries/nestjs-libraries/src/integrations/social/telegram.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/youtube.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/x.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/linkedin.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/reddit.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/wordpress.provider.ts`
- `libraries/nestjs-libraries/src/integrations/social/medium.provider.ts`

## Channel Provider Interface

Recommended MaxSocial shape:

```ts
interface ChannelProvider {
  id: string;
  name: string;
  capabilities: ChannelCapabilities;
  connectionMode: 'oauth' | 'api_key' | 'manual' | 'extension';
  generateAuthUrl?(input: ChannelAuthUrlInput): Promise<ChannelAuthUrlResult>;
  exchangeCode?(input: ChannelExchangeCodeInput): Promise<ChannelAuthResult>;
  refreshToken?(input: RefreshTokenInput): Promise<RefreshTokenResult>;
  validateContent(input: ValidateContentInput): Promise<ValidationResult>;
  publish?(input: PublishInput): Promise<PublishResult>;
  fetchMetrics?(input: MetricsInput): Promise<MetricSnapshot[]>;
  generatePublishPackage(input: PublishPackageInput): Promise<PublishPackage>;
}
```

Every provider must support `validateContent` and `generatePublishPackage`. Only stable providers need `publish` in MVP.

## First-Batch Channel Plan

### MVP Automatic Providers

Start with a small automatic provider set:

```text
Telegram
YouTube
Slack
Discord
X
LinkedIn
LinkedIn Page
Facebook Page
Instagram
Threads
Reddit
Mastodon
Bluesky
Pinterest
TikTok
Google Business Profile
Dribbble
VK
WordPress
Medium
DEV.to
Hashnode
Listmonk
```

Reason:

- They are good references in Postiz.
- They fit creator workflows.
- They are more realistic for controlled MVP automation than restricted domestic platforms.
- Most stay controlled dry-run only until a provider-specific real API rollout is reviewed.
- Postiz-style provider identifiers such as `gmb`, `google_my_business`, `twitter`, `facebook_pages`, `linkedin_company`, and `dev.to` normalize to MaxSocial canonical platform IDs at channel creation time.

### MVP Manual / Publish Package Providers

Support these as manual channels through publish packages:

```text
Instagram
Facebook
Facebook Page
Threads
LinkedIn
LinkedIn Page
Reddit
Mastodon
Bluesky
Pinterest
TikTok
WordPress
Medium
Farcaster
Xiaohongshu
Douyin
WeChat Official Account
Bilibili
X
```

Manual support means:

- Store channel metadata.
- Generate platform-specific content.
- Validate known platform rules.
- Export text and assets.
- Provide copy/download/checklist UI.
- Allow marking as manually published.

Implementation note:

- Postiz is used as an architectural reference only. Do not copy AGPL source into MaxSocial.
- The first broader provider batch should enter MaxSocial as registry metadata, manual package support, channel credential posture, and publishing preflight readiness before any real API delivery.
- Postiz-style platform coverage can be added as small manual-package batches before adapter work. These entries should expose content types, publishing surfaces, asset requirements, limits, and handoff checklist only.
- Current manual-package coverage includes Moltbook as a submolt/community handoff surface; it must stay catalog-only until a provider-specific adapter rollout is reviewed.
- First Postiz-style dry-run adapter promotion covers X, LinkedIn, LinkedIn Page, Facebook Page, WordPress, and Medium. This is a MaxSocial-native adapter boundary for preflight and dry-run delivery, not copied Postiz source and not a live API rollout.
- Each provider becomes automatic only after a reviewed adapter rollout adds OAuth/API scopes, token refresh, validation, remote credential checks, and focused smoke coverage.

`X` can become automatic only after API cost, permissions, and product need are confirmed.

### Post-MVP Provider Candidates From Postiz

Add according to customer demand and API feasibility:

```text
X
LinkedIn
LinkedIn Page
Instagram
Facebook
Threads
Reddit
Pinterest
Medium
WordPress
Bluesky
Mastodon
Discord
Slack
TikTok
```

Do not add all of them at once. Each new automatic provider must pass provider contract tests and smoke checks.

## Channel Connection UI

Channel creation should be a guided flow:

```text
Choose platform
-> choose connection mode
   OAuth/API automatic
   manual publish package
-> connect account or enter metadata
-> configure publishing preferences
-> attach virtual team
-> finish
```

Each channel list row should show:

- Platform
- Account name
- Connection mode
- Auth status
- Publishing capability
- Virtual team
- Last publish
- Issues

## OAuth Separation Rules

Use separate redirect routes:

```text
/auth/callback/google
/channels/callback/youtube
/channels/callback/x
```

Use separate scopes:

- Google login: profile and email.
- YouTube channel: YouTube upload and channel scopes.

Use separate records:

- `UserIdentity` for login.
- `ChannelCredential` for channel publishing.

## Provider Credential Rules

Channel credentials must:

- Belong to a workspace.
- Be encrypted or protected at rest.
- Never be returned in plaintext.
- Track expiry and refresh status.
- Track reconnect-required status.
- Write audit events on connect, reconnect, disable, and delete.

## MVP Smoke Coverage

Auth smoke:

```text
Email registration
-> default workspace created
-> login succeeds
-> workspace opens
```

Google login smoke should be covered with a mocked provider in local CI:

```text
Click Google login
-> mocked callback
-> user identity created
-> workspace opens
```

Channel smoke:

```text
Create manual Xiaohongshu channel
-> attach virtual team
-> create topic/project
-> generate variant
-> create publish package
```

Automatic provider smoke:

```text
Create Telegram test channel
-> validate content
-> create publish job
-> run provider in test/mocked mode
-> store release result
```
