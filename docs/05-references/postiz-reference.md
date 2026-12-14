# Postiz Reference Strategy

## Decision

MaxSocial should systematically borrow Postiz's mature engineering ideas, but should not copy source code.

Postiz is a strong reference for a social publishing system. MaxSocial uses it as a reference while changing the product center from `Post` to `ContentProject + VirtualTeam`.

## Borrow Heavily

### Platform Provider Model

Postiz's integration/provider shape is one of the most valuable references. MaxSocial should adopt the same idea:

- One adapter per platform
- Capability declaration
- Authentication and token refresh
- Server-side validation
- Publish operation
- Analytics or metrics operation when available

MaxSocial's first provider batches should also reference Postiz:

```text
MVP automatic candidates: Telegram, YouTube, Slack, Discord
MVP manual publish package candidates: Xiaohongshu, Douyin, WeChat Official Account, Bilibili, X
Post-MVP candidates from Postiz: X, LinkedIn, Instagram, Facebook, Threads, Reddit, Pinterest, Medium, WordPress, Bluesky, Mastodon, Discord, Slack, TikTok
```

Do not add every Postiz provider at once. Each automatic provider must justify itself through user demand, API feasibility, credential complexity, and maintenance cost.

Current MaxSocial dry-run adapter promotion:

```text
X, LinkedIn, LinkedIn Page, Facebook Page, Instagram, Threads, Reddit, Mastodon, Bluesky, Pinterest, TikTok, Google Business Profile, Dribbble, VK, WordPress, Medium, DEV.to, Hashnode, Listmonk
```

These are functional provider boundaries for preflight and controlled dry-run delivery. They are not copied Postiz source and they do not imply live external publishing until a provider-specific rollout is reviewed.

Current MaxSocial delivery previews also expose a Postiz-style payload plan per provider family:

```text
Social status/post       -> text/thread payloads for X, Threads, Mastodon, Bluesky, Farcaster, Nostr
Professional/community   -> LinkedIn, Facebook Page, Reddit/Lemmy, VK, Skool/Moltbook-style community posts
Content/article          -> Medium, WordPress, DEV.to, Hashnode
Webhook message          -> Slack, Discord
Short/video handoff      -> YouTube, TikTok, Douyin, Bilibili, Twitch/Kick
Campaign/local/visual    -> Listmonk, Google Business Profile, Pinterest, Dribbble
```

The payload plan is a MaxSocial-native request preview: payload kind, endpoint hint, required fields, optional fields, media policy, preview byte sizes, and rollout notes. It is not a real provider call and it must not contain plaintext credentials.

Current MaxSocial channel providers also expose a Postiz-style setup schema:

```text
credentialFields -> env-reference-only credential posture, never plaintext secrets
accountFields    -> account/destination data needed to create a workspace channel
settingFields    -> provider-specific settings such as chat IDs, webhook env refs, site URLs, or native handoff URLs
publishActions   -> allowed service actions such as validation, package generation, preflight, dry-run delivery, token refresh, and metric snapshots
safetyNotes      -> rollout and credential safety posture for the provider
```

This lets MaxSocial bring a broad provider batch into the product without committing to every provider's live API at once. The UI and API can understand the provider boundary first; real provider implementations replace dry-run/manual behavior one platform at a time.

MaxSocial also accepts a small Postiz-style provider identifier compatibility layer at the channel API boundary:

```text
gmb / google_my_business       -> google_business
twitter / twitter_x            -> x
facebook_pages / facebook-pages / fb_page
                                -> facebook_page
linkedin_company(_page) / linkedin-page
                                -> linkedin_page
instagram_standalone / instagram-standalone
                                -> instagram
dev.to                         -> devto
```

Postiz's public API currently treats connected social accounts as integrations/channels and exposes provider identifiers such as `x`, `linkedin`, `linkedin-page`, `facebook`, `instagram`, `instagram-standalone`, `threads`, `bluesky`, `mastodon`, `warpcast`, `nostr`, `vk`, `youtube`, `tiktok`, `reddit`, `lemmy`, `discord`, `slack`, `telegram`, `kick`, `twitch`, `pinterest`, `dribbble`, `medium`, `devto`, `hashnode`, `wordpress`, `gmb`, `listmonk`, `moltbook`, `skool`, and `whop`.

Reference source checked on 2026-07-06: https://docs.postiz.com/public-api/integrations/list

MaxSocial should keep using this as a provider coverage reference only. The implementation remains MaxSocial-native:

- canonical platform IDs use underscores where that fits the codebase (`linkedin_page`, `google_business`, `wechat_official`)
- aliases support Postiz-style identifiers at the API boundary
- registry metadata, validation, preflight, payload-plan, and dry-run delivery logic are authored in MaxSocial services
- real provider calls stay behind provider-specific rollout gates and redacted env-reference posture

### Integration Layers

Postiz has several integration-like systems:

```text
Integration   -> connected social account
ThirdParty    -> external media/service provider
Plugs         -> provider-specific automation actions
AutoPost      -> recurring source/feed-to-post workflow
PopularPosts  -> inspiration data used by Agent generation
```

MaxSocial should borrow these ideas with clearer names:

```text
Channel
CapabilityProvider / MediaProvider
Channel Automation
Content Source Monitor
Inspiration Library
```

MVP should focus on `Channel` and a lightweight `Inspiration Library`. Third-party media providers, plugs, and AutoPost should wait until the core content loop is stable.

### Notification Module

Postiz's notification module is worth borrowing:

```text
Notifications table
User.lastReadNotifications
Bell unread count
Recent notification dropdown
Email preference toggles
Workflow-triggered success/failure/info messages
Digest email workflow
```

MaxSocial should adapt it to content operations:

```text
Recommendation completed/failed
Generation completed/failed
Review requested
Channel reconnect required
Publish job published/failed
Provider test failed
```

MVP should keep notifications simple: in-app list, unread count, critical email preferences, and workflow-created events.

### Authentication Provider Model

Postiz's auth provider architecture is also worth borrowing.

Borrow:

- Local email/password auth.
- Google OAuth login.
- Provider interface with auth URL, token exchange, and profile fetch.
- Provider manager for resolving auth providers.
- Registration creates user and organization/workspace together.
- Auth middleware resolves current user and active organization/workspace.

Change for MaxSocial:

- Use product language `Workspace`.
- Keep optional `CompanyProfile` separate from the workspace boundary.
- Use `UserIdentity` for login providers.
- Keep channel credentials separate from login identities.
- Separate Google login OAuth from YouTube channel OAuth.

### Server-Side Validation

All entry points must reuse the same validation:

- Manual editor
- AI generation
- API import
- Agent tools
- Scheduled publish

Validation should not live only in the frontend.

### Workflow Execution

Postiz's Temporal-based publishing flow is a strong reference:

```text
Create post
-> schedule workflow
-> wait until publish time
-> validate account status
-> refresh token if needed
-> call provider
-> write release ID / URL
-> write error and retry state on failure
```

MaxSocial should extend this pattern to:

- Content generation
- Media rendering
- Publishing
- Metrics sync
- Review workflows

### Agent Tool Boundaries

Postiz exposes useful actions through tools and MCP while keeping business rules in services. MaxSocial should follow that boundary.

Agents should call tools such as:

- listChannels
- getPlatformRules
- generateVariantDraft
- validateContent
- generateCover
- renderVideo
- createPublishJob
- fetchMetrics

Agents should not directly write arbitrary database records.

### Media Storage Abstraction

Borrow the storage abstraction idea:

- local
- S3
- R2
- OSS

### Professional Workbench Shape

Borrow the product information architecture:

- Channel assets
- Calendar
- Editor
- Media library
- Analytics
- Agent assistant

MaxSocial should adapt the navigation around content production:

- Topics
- Projects
- Teams
- Channels
- Calendar
- Assets
- Analytics
- AI Console

## Do Not Copy

- Do not fork or copy AGPL source.
- Do not center the product on a single `Post`.
- Do not copy marketplace, agency, or unrelated modules into MVP.
- Do not make chat Agent the main product surface in the first version.
- Do not overfit to Postiz's UI visuals.
- Do not force all platforms into full automation when publish packages are safer.

## Mapping

```text
Postiz Organization       -> MaxSocial Workspace
Postiz UserOrganization   -> MaxSocial WorkspaceMember
Postiz Auth Provider      -> MaxSocial AuthProvider
Postiz Integration        -> MaxSocial Channel
Postiz Provider           -> MaxSocial PlatformProvider
Postiz Post               -> MaxSocial ContentVariant + PublishJob
Postiz Media              -> MaxSocial Asset
Postiz Agent Tools        -> MaxSocial Controlled Tools
Postiz Temporal Workflow  -> MaxSocial Workflow System
```

## MaxSocial Extensions

MaxSocial adds:

- VirtualTeam per channel
- Multi-platform content project model
- AI provider console
- Prompt and generation observability
- HyperFrames/Remotion/FFmpeg rendering
- Domestic platform support
- Review and compliance workflow
- Analytics feedback loop
