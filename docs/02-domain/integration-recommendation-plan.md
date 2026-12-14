# MaxSocial Integration And Recommendation Plan

## Purpose

This document explains what Postiz means by integrations and recommendation-like modules, and how MaxSocial should borrow the useful parts without copying code or overbuilding the MVP.

## Postiz Integration Layers

Postiz uses the word integration for several different concepts. MaxSocial should separate them clearly.

## 1. Social Integrations

Postiz `Integration` is mainly a connected social account.

Important records and files:

```text
schema.prisma: Integration
integrations/integration.manager.ts
integrations/social/social.integrations.interface.ts
database/prisma/integrations/integration.service.ts
apps/backend/src/api/routes/integrations.controller.ts
```

Postiz stores:

```text
organizationId
internalId
providerIdentifier
type
token
refreshToken
tokenExpiration
refreshNeeded
disabled
postingTimes
additionalSettings
customer/group
profile
picture
```

What to borrow:

- Provider registry.
- One provider per platform.
- Channel credential lifecycle.
- Token refresh and reconnect state.
- Server-side capability and validation.
- Posting time preferences.
- Provider-specific settings.
- Workspace-scoped channel list.

MaxSocial mapping:

```text
Postiz Integration -> MaxSocial Channel
Postiz SocialProvider -> MaxSocial ChannelProvider
Postiz IntegrationManager -> MaxSocial ChannelProviderRegistry
```

## 2. Third-Party Integrations

Postiz also has a `ThirdParty` system for external media or service providers such as HeyGen and Reelfarm.

Important files:

```text
3rdparties/thirdparty.interface.ts
3rdparties/thirdparty.manager.ts
apps/backend/src/api/routes/third-party.controller.ts
apps/frontend/src/components/third-parties/*
```

This is separate from social channels. It stores API keys and lets the media UI call provider-specific functions.

What to borrow:

- Generic provider interface.
- Provider metadata for UI fields.
- Test connection before saving.
- Redacted/protected API keys.
- Media generation and media import hooks.

MaxSocial mapping:

```text
Postiz ThirdParty -> MaxSocial CapabilityProvider / MediaProvider
```

MVP should not clone the full third-party system. Instead, use the AI Console and Render Provider design already planned. Later, HeyGen-like avatar/video providers can plug into Media Studio.

## 3. Plugs

Postiz `Plugs` are provider-specific automation actions attached to an integration. Some are internal options during post creation; some are global automations after publish.

Important records and files:

```text
schema.prisma: Plugs, ExisingPlugData
integration.manager.ts: getAllPlugs, getInternalPlugs
post.workflow.*.ts: internalPlugs, globalPlugs, processPlug
apps/frontend/src/components/plugs/*
apps/frontend/src/components/launches/internal.channels.tsx
```

Examples of the pattern:

- Add extra provider-specific post behavior.
- Repost or cross-post after publishing.
- Run post-publish actions based on platform/provider features.

What to borrow:

- Treat platform-specific automations as opt-in capabilities.
- Keep them attached to channels/providers.
- Execute them through the workflow after validation and publish.

What not to do in MVP:

- Do not build a full plugs marketplace.
- Do not expose complex automation rules before the core publish loop is stable.

MaxSocial later name:

```text
Channel Automation
Post-Publish Action
Provider Action
```

## 4. AutoPost

Postiz `AutoPost` reads external feeds/URLs and automatically creates social posts on a schedule.

Important files:

```text
schema.prisma: AutoPost
database/prisma/autopost/autopost.service.ts
apps/backend/src/api/routes/autopost.controller.ts
```

What it does:

```text
RSS/feed URL
-> load newest item
-> optionally generate content
-> optionally generate picture
-> create/publish posts to selected integrations
-> Temporal workflow keeps it running
```

What to borrow:

- RSS/source ingestion idea.
- Workflow-driven recurring publishing.
- Source-to-post pipeline.

MaxSocial should delay this until after MVP. It fits later as:

```text
Content Source Monitor
Recurring Content Workflow
```

## Postiz Recommendation-Like Modules

Postiz does not appear to have a full recommendation engine in the product sense. It has a lightweight inspiration/recommendation loop used by its Agent generator.

## 1. PopularPosts

Important records and files:

```text
schema.prisma: PopularPosts
posts.repository.ts: findAllExistingCategories, findAllExistingTopicsOfCategory, findPopularPosts
agent/agent.graph.service.ts
agent/agent.graph.insert.service.ts
```

The idea:

```text
Store examples of popular posts
-> classify request into category
-> classify request into topic
-> retrieve matching popular posts
-> use their hooks as inspiration
-> generate new hook/content
```

What to borrow:

- Inspiration library.
- Category/topic classification.
- Retrieval of examples before generation.
- Hook/style inspiration.
- Streamed generation steps in the UI.

Important caution:

Postiz's current `createPopularPosts` implementation appears to write constant placeholder strings instead of the function input. Treat that as a code issue and do not copy it directly.

## 2. Agent Generation Flow

Postiz AgentGraph flow:

```text
research
-> find category
-> find topic
-> find popular posts
-> generate hook
-> generate content
-> generate picture
-> find post time
```

MaxSocial should borrow this workflow shape but expand it:

```text
source/topic
-> classify intent
-> retrieve inspiration/memory
-> inject channel virtual team
-> generate platform strategy
-> generate platform variants
-> validate
-> create review tasks
```

## MaxSocial Recommendation Design

MaxSocial should treat recommendation as a core content planning capability. It should not build a generic entertainment feed in MVP, but it should help users find themes, popular posts, hot topics, and usable angles.

MVP recommendation records:

```text
InspirationItem
InspirationSource
TopicCategory
TopicCluster
TrendSignal
TopicCandidate
ContentMemory
RecommendationRun
```

MVP recommendation uses:

- Suggest topic categories.
- Find hot topics from imported or searched sources.
- Retrieve popular posts as examples.
- Extract reusable hooks.
- Suggest platform angles.
- Suggest hooks from inspiration examples.
- Suggest best variant format per channel.
- Suggest publish package checklist.

MVP recommendation flow:

```text
source material / keyword / manual popular post
-> classify category
-> classify topic
-> retrieve popular examples
-> extract hooks and angles
-> suggest topic candidates
-> create Topic
```

Post-MVP recommendation uses:

- Recommend next topics from analytics.
- Recommend rewrite directions from performance.
- Recommend posting times from channel data.
- Recommend channel-specific style changes.
- Recommend reuse/remix opportunities.

Current analytics-feedback slice:

- Manual publish metric snapshots roll up from publish job to content project to topic.
- Trend Radar can display topic performance and a recommendation seed without real platform analytics APIs.
- Trend Radar can also show a 7-day weekly review summary with recommended next actions.
- Recommendation runs can accept the weekly review as a feedback seed so the next candidate batch is tied to observed performance.
- Trend Radar can compare platform and channel performance from manual metric snapshots before real provider analytics integrations exist.
- Trend Radar can derive lightweight channel-specific style and posting-time experiments from distribution performance, then pass those actions back into recommendation runs.
- This remains a lightweight feedback loop, not a crawler-based recommendation engine or analytics warehouse.

Current source-monitor boundary:

- Workspaces can define `keyword`, `url`, or `rss` source monitors.
- A monitor can be run manually once from Trend Radar or API to create one reviewable `InspirationItem`.
- The monitor stores last-run status, last-run message, run count, and the last created inspiration item id.
- Running a monitor writes audit metadata and returns guardrails that confirm recommendations, validation, publishing, and audit gates are unchanged.
- This intentionally stops before Postiz-style AutoPost: no scheduler, no crawling worker, no browser automation, no provider credentials, and no automatic publish job creation.

## MaxSocial Implementation Phases

### MVP

Borrow:

- ChannelProvider registry from Postiz integrations.
- Channel credential lifecycle.
- Manual publish package providers.
- Inspiration library and recommendation run.
- Generation steps that expose progress.

Do not build:

- Plugs marketplace.
- Full AutoPost.
- Third-party media marketplace.
- Full crawler-based recommendation engine.

### Post-MVP

Add:

- Channel automations.
- Source monitors, starting with manual run-once inspiration creation and later graduating to scheduled source workflows only after the core publish loop is reliable.
- Media provider integrations.
- Analytics-driven recommendations.

### Commercial Scale

Add:

- Provider marketplace only if there is real demand.
- Advanced recommendation memory per workspace/channel.
- A/B learning from published performance.
- Enterprise governance for connected providers.
