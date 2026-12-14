# MaxSocial UI Interaction Plan

## UI Principle

MaxSocial is a professional operating workspace. The interface should feel dense, calm, and task-focused. It should not look like a marketing landing page or an AI demo.

The first screen after login should be the actual product workspace, not a hero page.

Implementation must follow the replaceable design-system structure in [UI Implementation Plan](ui-implementation-plan.md), so future Figma or OpenDesign work can update tokens, primitives, and patterns without rewriting product flows.

## Visual Direction

Users operate MaxSocial while planning, editing, reviewing, and publishing content. The UI should support repeated daily work.

Recommended design strategy:

- Restrained product UI.
- White or near-white working canvas.
- Quiet sidebar and toolbar layers.
- One warm amber/coral brand color for primary actions and selected states.
- Semantic colors for content status, warnings, publish errors, and success.
- No oversized decorative cards, gradient hero sections, or ornamental backgrounds.

## App Shell

Use a stable product shell:

```text
Top bar
  workspace switcher
  global search / command
  create button
  notifications / task status
  account menu

Left sidebar
  Dashboard
  Trend Radar
  Topics
  Projects
  Channels
  Virtual Teams
  Calendar
  Assets
  Analytics
  AI Console
  Settings

Main content
  route-specific workspace

Right panel
  contextual details, AI assistant, validation, logs, or activity
```

The right panel should be contextual and collapsible. It should not be a permanent chat-first interface in the MVP.

## Auth And Workspace Flow

### Registration

Minimum registration fields:

- Name
- Email
- Password
- Workspace or company name

After registration:

```text
Create user
-> create default workspace
-> create owner membership
-> route to onboarding checklist
```

### Login

Login should return the user to the original intended action when possible.

Minimum states:

- Loading
- Invalid credentials
- Disabled account
- Email not verified if verification is enabled
- Network failure

### Workspace / Company

Product language should use **Workspace** as the data boundary and **Company Profile** as optional business metadata.

Settings layout:

```text
Settings
  Personal
    Profile
    Security
    Notifications

  Workspace
    General
    Members
    Roles
    Billing later
    Audit logs

  Product
    AI Providers
    Platform Providers
    API Keys later
```

MVP member management:

- Invite member
- Copy invite link
- Member list
- Change role
- Disable/remove member
- Pending invitation state

## First-Run Onboarding

Do not create a long wizard that blocks the product. Use an activation checklist inside the dashboard.

Checklist:

```text
1. Create or confirm workspace
2. Add first channel
3. Configure virtual team
4. Add inspiration or discover a topic
5. Create first topic
6. Generate first content project
7. Export publish package or schedule publish job
```

Each checklist item should deep-link to the actual product screen.

## Core MVP Flow

The central user flow is:

```text
Dashboard
-> Add channel
-> Configure virtual team
-> Discover topic or import inspiration
-> Create topic
-> Create content project
-> Generate variants
-> Edit and review
-> Validate
-> Create publish package or publish job
```

This flow should be optimized before secondary features.

## Works And Content Rhythm

The Works route owns content inventory context. Do not add a separate primary navigation item for
strategy or inventory.

- Show compact inventory, coverage, next-seven-day schedule, and active-series stats.
- Keep search plus stage, release, content-goal, and series filters on the work list.
- Show goal, series, planned date, production state, and existing publish actions per work.
- Use drawers for content strategy, series creation, and two-week plan review.
- Require explicit plan confirmation before Topics and ContentProjects are created.
- Show compact weekly `test / amplify / stabilize` feedback when metrics exist.

An Agent can deep-link into planning and is recorded as the initiator. The shared Works drawer
remains the source of truth for preview and confirmation.

## Dashboard

Dashboard should be operational, not decorative.

Show:

- Active projects by status
- Scheduled publish jobs
- Recent generation tasks
- Provider errors
- Onboarding checklist when incomplete
- Quick create topic

Avoid:

- Vanity metrics before analytics exists
- Large hero banners
- Decorative empty summaries

## Channels

Channels are social accounts.

List view columns:

- Platform
- Account name
- Auth status
- Virtual team
- Publishing mode
- Last publish
- Issues
- Actions

Channel creation flow:

```text
Choose platform
-> choose connection mode
   automatic OAuth/API
   manual publish package
-> enter account metadata
-> configure platform preferences
-> connect or save
-> continue to virtual team setup
```

Channel details tabs:

- Overview
- Platform settings
- Virtual team
- Publishing rules
- Assets
- Activity

## Virtual Teams

Virtual Team is MaxSocial's differentiator and should be configured as a reusable operating profile, not hidden in prompt text.

Virtual team screen:

```text
Left: roles
Center: selected role configuration
Right: preview and generation test
```

Role fields:

- Role name
- Responsibility
- Tone and style
- Do rules
- Avoid rules
- Platform-specific notes
- Default model/capability later

MVP roles can start from templates:

- Chief editor
- Copywriter
- Visual planner
- Compliance reviewer
- Operations planner

## Topics

Topics are ideas before production.

Topic list should support:

- Status
- Category
- Target platforms
- Priority
- Owner
- Source
- Created time

Topic detail should include:

- Brief
- Audience
- Angle
- Source material
- Target channels
- Create content project action

## Trend Radar

Trend Radar helps users decide what to make before they write.

MVP layout:

```text
Left panel
  source filters
  platform filters
  category filters

Center
  theme candidates
  hot topic candidates
  popular post examples

Right panel
  selected inspiration
  extracted hooks
  recommended angles
  target platform suggestions
  Create Topic action
```

MVP inputs:

- Manual popular post entry
- Source URL or note
- Imported examples
- Search result summary when a search provider is configured

MVP outputs:

- Topic candidates
- Hot angles
- Hook examples
- Suggested target platforms
- Create Topic action

Trend Radar should not become an infinite social feed. It is a planning tool that feeds the Topic and Content Project workflow.

## Content Projects

Content Project is the main production workspace.

Recommended layout:

```text
Header
  project title
  status
  target platforms
  owner
  primary action

Left panel
  variants by platform
  generation status
  validation status

Center editor
  selected variant content
  title/hook/body/media/script sections
  version history

Right panel
  virtual team context
  platform rules
  AI generation log
  validation results
  activity
```

Variant tabs:

- Xiaohongshu
- Douyin
- WeChat
- YouTube
- Telegram
- X
- Bilibili

Each variant should show:

- Draft status
- Review status
- Validation status
- Publish readiness

## Generation Interaction

AI generation should feel controlled and inspectable.

Use explicit generation actions:

- Generate strategy
- Generate all variants
- Regenerate selected section
- Rewrite for platform
- Generate title options
- Generate publish checklist

Each generation should create visible task state:

```text
queued
running
succeeded
failed
cancelled
```

Generation result should show:

- Provider
- Model
- Prompt version
- Virtual team role
- Duration
- Estimated or actual cost

## Review And Validation

Validation should be a right-panel experience attached to the selected variant.

Show:

- Platform length limits
- Required media
- Risk words
- Missing title or description
- Hashtag suggestions
- Publishing mode compatibility

Validation severity:

- Error: blocks publish
- Warning: can publish but should review
- Info: suggestion

## Publish Package

For platforms that cannot be automated safely, create a publish package.

Publish package view:

- Final text
- Title
- Hashtags
- Media downloads
- Cover image
- Video or asset output
- Platform checklist
- Copy buttons
- Download package
- Mark as manually published

This keeps restricted platforms usable without brittle automation.

## Calendar

MVP calendar can start simple.

Views:

- List view first
- Week view later
- Month view later

Items:

- Scheduled publish jobs
- Drafts waiting for review
- Failed publish jobs
- Manual publish reminders

## AI Console

AI Console is an admin/workspace settings area, not the main user workflow.

MVP interactions:

- Provider list
- Add provider
- Test connection
- Enable/disable provider
- Select default model for text generation
- View recent task runs

Secrets must be redacted after save.

## Empty States

Empty states should create the next useful object.

Examples:

- No channels: add first channel.
- No virtual team: create from template.
- No topics: create first topic.
- No content projects: create from a topic.
- No AI provider: configure provider or use local test provider in development.

Avoid vague empty states like "Nothing here yet" without an action.

## Error States

Errors should be tied to recovery.

Examples:

- AI provider unavailable: test provider, change default model, retry task.
- Channel token expired: reconnect channel.
- Validation failed: jump to blocking field.
- Publish failed: show provider response, retry, or create manual package.

## Notifications

Top bar notifications should support:

- Unread count or dot.
- Recent notification dropdown.
- Severity icon or color.
- Link to the related project, channel, job, or settings page.
- Mark-as-read behavior.

MVP notification events:

- Channel reconnect required.
- Recommendation completed or failed.
- Generation completed or failed.
- Review requested.
- Publish job published or failed.
- Publish package created.
- Provider test failed.

Notification settings live under personal settings and should start with simple email toggles for critical events.

## MVP Interaction Scope

Implement in MVP:

- Auth and workspace entry
- Workspace/company settings
- Member management
- Channel list and creation
- Virtual team setup
- Topic list and detail
- Content project workbench
- Variant editor
- Generation task states
- Validation panel
- Publish package
- Basic publish job list
- Notification dropdown and preferences

Defer:

- Full analytics dashboard
- Advanced calendar drag-and-drop
- Chat-first autonomous agent UI
- Complex role permission editor
- Full billing portal
- Rich video timeline editor
- Browser automation control panel

## Smoke Path For UI

The MVP browser smoke path should test:

```text
Login
-> workspace opens
-> create channel
-> create virtual team from template
-> create topic
-> create content project
-> generate variants with test provider
-> edit one variant
-> validate
-> create publish package
-> confirm audit/activity entry exists
```

Only add broader UI tests after this path is reliable.

## P1 work queue

Works includes a token/primitives-based production queue with series/status filters, reusable defaults, explicit work selection and per-episode inputs. Default save and batch enrollment require writable workspace roles; read failures preserve last successful rows and form values. Each row opens the same work detail for review and handoff, and reuses task cancellation/checkpoint/restart controls with a reason. Batch completion requires every target handoff for every item. See [Batch Production](../02-domain/batch-production-queue.md).

## P1 performance feedback

Works exposes metrics, immutable reviews and follow-up proposals in a compact disclosure panel. Each human decision requires a rationale; saved observations remain visible independently of later corrections. Proposed topics/series must be selected and confirmed before appearing as works. Production and queue rows expose decision/source references and a source-work link. Read interruptions preserve metric form values and disable stale-evidence mutation until refresh. See [Performance Feedback Loop](../02-domain/performance-feedback-loop.md).
