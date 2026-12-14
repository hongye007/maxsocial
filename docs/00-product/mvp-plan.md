# MaxSocial MVP Plan

> **Status: Superseded (2026-11-15).** Kept as delivery history. The current product and system
> design is [creation-system.md](creation-system.md) together with
> [current-state-and-productivity-plan.md](current-state-and-productivity-plan.md). Where this document conflicts with them or with the
> code, they win.

## MVP Goal

The MVP is complete when a real user can use MaxSocial to turn one topic into multiple platform-ready content variants and produce a controlled publish package or scheduled publish job.

## MVP Scope

### Must Have

- Login/session foundation
- Email/password registration and login
- Google login via auth provider architecture
- Workspace
- Workspace member roles
- Channel management
- Virtual team setup per channel
- Trend Radar lite
- Inspiration Library
- Topic recommendation from popular examples
- Topic creation
- Content project creation
- Platform variant generation
- Basic editor
- Version save
- Publish package generation
- Publish job model
- One stable automatic publishing provider if feasible
- AI provider abstraction
- Basic audit events
- In-app notifications for core workflow events
- Core smoke test

### Should Have

- Prompt template versions
- Basic media asset library
- Calendar list or simple schedule view
- Provider connection test
- Content validation per platform
- Generation cost estimate or usage record

### Not In MVP

- Full billing
- Full analytics
- Full autonomous agents
- Codex/Claude CLI runtime dependency
- Local agent daemon
- Full video studio
- Browser automation publishing
- Complex marketplace or agency workflow
- Large test matrix
- Multi-region deployment

## MVP User Flow

```text
1. User logs in.
2. User creates or enters a workspace.
3. User creates a channel.
4. User configures the channel's virtual team.
5. User discovers themes, hot topics, or popular post examples.
6. User creates a topic from a recommendation or manually.
7. User creates a content project from the topic.
8. User generates variants for selected platforms.
9. User edits and saves a variant version.
10. User validates selected variants.
11. User creates a publish package or scheduled publish job.
12. System records status and audit events.
```

## MVP Recommendation Strategy

Recommendation should be part of MVP because it feeds the content loop before production starts.

Borrow Postiz's `PopularPosts + AgentGraph` idea:

```text
source material / keyword / popular post
-> classify category
-> classify topic
-> retrieve popular examples
-> extract hooks and angles
-> suggest topic candidates
-> create Topic
```

MVP recommendation should support:

- Manually curated popular posts.
- Imported source URL or notes.
- Category and topic classification.
- Hot angle suggestions.
- Hook examples.
- Topic candidates.
- Create Topic action.

MVP should not depend on full platform scraping or every platform's trending API. Start with curated/imported sources and optional search-provider integration.

## MVP Agent Strategy

Implementation status correction: the original MVP acceptance boundary did not require a local
Runtime. An optional local Runtime, CLI providers, and a desktop shell now exist ahead of the
original roadmap. They may accelerate agent and media work, but the API remains the control plane
and the core content/review/publishing records must not depend on a specific local CLI.

MVP virtual team roles should behave like controlled workflow assistants, not fully autonomous agents.

Use API-based AI providers for:

- Trend Scout.
- Topic Planner.
- Draft Writer.
- Platform Adapter.
- Review Assistant.
- Publish Assistant.

Each action should create an `AITaskRun` with provider, model, prompt version, cost, duration, status, and failure reason.

Do not require:

- Local daemon.
- Codex CLI.
- Claude Code CLI.
- Shell execution.
- Browser automation.

These can be added later through an optional agent runtime layer inspired by Multica.

## MVP Auth Strategy

MVP auth should support:

```text
email/password
Google login
```

Google login should reference Postiz's auth provider pattern, but MaxSocial must keep login OAuth separate from channel OAuth.

Registration creates:

```text
User
Workspace
WorkspaceMember as owner
Session
```

## MVP Platform Strategy

Start with a split model:

- Automatic providers: Telegram and YouTube first if credentials/API setup are available.
- Manual publish package providers: Xiaohongshu, Douyin, WeChat Official Account, Bilibili, and X.
- Post-MVP providers can be selected from Postiz's provider set based on demand and API feasibility.

This keeps the business workflow real without blocking the MVP on platform automation risk.

## MVP Data Strategy

Build the schema around these records first:

```text
User
Workspace
WorkspaceMember
Channel
VirtualTeam
VirtualTeamRole
InspirationItem
TopicCategory
TopicCluster
TrendSignal
TopicCandidate
RecommendationRun
Topic
ContentProject
ContentVariant
ContentVersion
AIProvider
PromptTemplate
AITaskRun
Asset
PublishJob
PublishPackage
AuditEvent
```

## MVP Implementation Order

1. Project skeleton and local development ports.
2. Database schema and migrations.
3. Auth/session and workspace boundary.
4. Channels and virtual teams.
5. Inspiration library and recommendation run.
6. Topics and content projects.
7. AI provider abstraction with one provider.
8. Variant generation and editor save.
9. Publish package and publish job model.
10. One automatic provider or controlled mock provider.
11. Core smoke path.

## MVP Acceptance

MVP is not accepted just because screens exist. It is accepted when:

- The core flow works end to end.
- Records are persisted.
- Workspace isolation is enforced.
- AI generation creates traceable task records.
- Publish package or publish job is created from approved content.
- Core errors are visible and actionable.
- Core workflow events create notifications.
- The smoke test can run repeatedly.
