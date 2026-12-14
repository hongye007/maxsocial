# MaxSocial UI Implementation Plan

## Goal

MaxSocial UI must be implemented in a way that is consistent, maintainable, and easy to replace when a future Figma or OpenDesign system is introduced.

The rule is:

```text
Design tokens own visual decisions.
Shared primitives own interaction behavior.
Feature components own product composition.
Pages own routing and data orchestration.
```

Business pages should not hard-code colors, spacing, typography, shadows, radii, or one-off interaction patterns.

## Design Replacement Principle

The codebase should assume the visual design may change later.

Future design inputs may include:

- Figma variables.
- Figma component specs.
- OpenDesign generated tokens.
- Brand refresh tokens.
- New layout blueprints.
- New component states.

To make that replaceable, early implementation must keep these boundaries stable:

```text
tokens        visual values
primitives    reusable controls and accessibility behavior
patterns      reusable product layouts
features      MaxSocial business UI
routes         page assembly and data loading
```

When a new design arrives, most changes should happen in `tokens`, `primitives`, and selected `patterns`, not across every feature page.

## Recommended Frontend Structure

```text
apps/web
  app/
    (auth)/
    (workspace)/
    layout.tsx

  src/
    design/
      tokens/
        index.css
        light.css
        dark.css
        semantic.css
      themes/
        theme-provider.tsx
        theme-script.tsx
      icons/
        platform-icons.tsx

    ui/
      primitives/
        button.tsx
        input.tsx
        select.tsx
        dialog.tsx
        dropdown.tsx
        tabs.tsx
        table.tsx
        tooltip.tsx
        toast.tsx
        skeleton.tsx
      patterns/
        app-shell.tsx
        page-header.tsx
        entity-table.tsx
        settings-layout.tsx
        split-workbench.tsx
        right-panel.tsx
        empty-state.tsx
        status-timeline.tsx

    features/
      auth/
      workspace/
      channels/
      virtual-teams/
      trend-radar/
      topics/
      projects/
      publishing/
      notifications/
      ai-console/

    lib/
      api/
      i18n/
      permissions/
      validation/
```

## Token Contract

Use semantic tokens in UI code, not raw values.

Good:

```css
background: var(--color-surface);
color: var(--color-text);
border-color: var(--color-border);
border-radius: var(--radius-md);
padding: var(--space-4);
```

Avoid:

```css
background: #ffffff;
color: #111827;
border-radius: 12px;
padding: 17px;
```

Token groups:

```text
color
  bg
  surface
  surface-raised
  surface-muted
  border
  border-strong
  text
  text-muted
  text-disabled
  primary
  primary-hover
  primary-contrast
  info
  success
  warning
  danger

space
  1 2 3 4 5 6 8 10 12

radius
  sm
  md
  lg

shadow
  focus
  popover
  modal

type
  font-sans
  font-mono
  text-xs
  text-sm
  text-base
  text-md
  text-lg
  text-xl

layout
  topbar-height
  sidebar-width
  right-panel-width
  content-max-width
```

Do not expose brand-specific token names such as `coral-500` to feature code. Feature code should use semantic names such as `primary`, `warning`, or `surface`.

## Component Contract

Every shared primitive must define:

- Props API.
- Visual variants.
- Size variants.
- Loading state where relevant.
- Disabled state.
- Focus-visible behavior.
- Keyboard behavior.
- ARIA behavior where relevant.
- Error state where relevant.

Example button contract:

```text
variant: primary | secondary | ghost | danger
size: sm | md | lg | icon
state: default | hover | active | focus | disabled | loading
```

Feature components should not invent new button styles. If a new variant is required, update the primitive once and document the reason.

## Page Composition Rules

Pages should be thin.

Page files can:

- Load route data.
- Check permissions.
- Compose feature components.
- Set metadata.
- Handle route-level loading and error states.

Page files should not:

- Define visual primitives.
- Hard-code colors and spacing.
- Contain large business forms inline.
- Duplicate table, filter, modal, or empty-state patterns.

Feature components should be organized around product concepts:

```text
ChannelList
ChannelConnectDialog
VirtualTeamRoleEditor
TopicCandidateList
ProjectWorkbench
VariantEditor
PublishPackageDrawer
```

## Minimum-Fill Principle

Configuration flows should ask users for the smallest business input set that can complete the task.

- Default forms should show only required user-facing fields and clear confirmations.
- Internal rollout fields, environment variable names, adapter modes, credential labels, and dry-run switches belong in advanced drawers, dialogs, or collapsed sections.
- Defaults should be usable for MVP paths. For example, Telegram setup should default to the bot-command `/connect <word>` flow; manual Chat ID, token env name, credential posture, and rollout mode should stay advanced.
- Never ask users to paste plaintext secrets into the web UI unless a reviewed secret-storage flow exists.

## Layout Patterns

Use a small set of durable patterns.

```text
AppShell
  TopBar
  Sidebar
  Main
  RightPanel

ListPage
  PageHeader
  FilterBar
  EntityTable
  EmptyState

DetailPage
  PageHeader
  Tabs
  MainSection
  ActivityPanel

Workbench
  Left rail
  Center editor
  Right context panel

SettingsPage
  Settings sidebar
  Settings section
```

Avoid custom page layouts unless the product workflow genuinely needs one.

Current product panels should reuse the same composition contract:

- `PageHeader` for route-level status and primary actions.
- `ms-section` plus `ms-section__header` for feature slices.
- `ms-table-shell`, `ms-data-table`, `Badge`, `Button`, and `EmptyState` for operational lists such as channel health, adapter readiness, diagnostics, delivery queue, and cost ledger rows.
- New Figma/OpenDesign replacements should update these primitives or token-backed table layouts first, then adjust feature composition only where the workflow changes.

## Project Conversation Summaries

- Use the existing `@assistant-ui/react` thread and message timeline, and the shared `AssistantReply` / `MarkdownMessage` patterns. Core assistant responses must remain visible; do not hide a historical clarification or plan behind a disclosure-only row.
- Historical clarifications use their persisted structured statements as the visible summary, with the original reply available separately. They are read-only records; do not restore old confirmation actions. Plans show their title, summary and ordered step overview; only the current applicable plan exposes confirmation actions.
- Keep prose, lists and comparisons in their appropriate form. Markdown tables remain tables; do not truncate links, tables or code to fit a summary. Use only supported facts for visual summaries. Do not add decorative or invented charts.
- Full originals, production parameters and tool logs are secondary disclosures. They must not replace the visible answer or silently erase stored content. Reply presentation guidance affects conversational explanations, never the length or structure of the approved narration.

## Project Conversation Decisions

- Keep current confirmations, selections and progression actions above the composer using `ComposerDecisionProvider` and `ComposerDecisionActions`. Keep the underlying message component mounted so failed submissions preserve its selections.
- Resolve one current decision from persisted message/artifact chronology. New substantive user input invalidates previous controls, including when timestamps tie. Older content stays readable; playback and source links stay with its message.
- Successful commands persist user action receipts with their locked revision/version in the same transaction. Mark receipts as interactions so they do not invalidate the next phase. Do not create optimistic success messages for failed commands.
- Hide the dock immediately while submitting and prevent duplicate clicks. Restore it with the error on failure. Server authorization, version conflict checks and publishing approval remain authoritative.
- Keep the dock compact, wrap on narrow containers and bound its height with `--composer-decision-max-height`; scroll long choices inside it. Expanded editors remain optional.

## Operational Filter Bars

Use the token-backed `ms-filter-toolbar` pattern for dense list filters. The audit page is the first implementation (`features/logs/audit-filter-bar.tsx`).

- Keyword search and native selects share the medium button height; field labels use the small, muted utility scale. Use one quiet toolbar with a bottom divider rather than a large form card.
- Selects represent explicit action, actor, or object values. Load options across the authorized workspace, independently of result pagination and current filters. Retain server-side permission and scope checks for options as well as results.
- Selects apply immediately; keyword search is debounced. A visible reset clears every filter and returns to page one.
- Time presets cover any time, today, last seven days, last thirty days, and custom dates. Show date inputs only for custom dates, with a narrowly scoped apply action. Convert local date boundaries to explicit UTC timestamps; use an exclusive next-day end boundary to handle local midnight and daylight saving changes.
- Narrow containers move search to its own row and wrap selects. Overflow may be contained inside the results table, never on the whole page. Preserve native keyboard controls, visible focus, dark mode, and localized labels.

## Figma And OpenDesign Handoff

When Figma or OpenDesign assets arrive, import them through this mapping:

```text
Figma variables / OpenDesign tokens
-> src/design/tokens/*

Figma components
-> src/ui/primitives or src/ui/patterns

Figma page frames
-> feature composition references

Figma icons
-> icon registry or lucide replacement map

Figma copy
-> i18n message keys
```

Do not paste generated component code directly into feature pages without extracting primitives and patterns first.

Recommended review checklist for imported design:

- Are colors expressed as semantic tokens?
- Are spacing and typography expressed as tokens?
- Are button/input/select/dialog states complete?
- Are mobile and desktop layouts defined?
- Are dark and light modes covered?
- Are text strings mapped to i18n keys?
- Are icons from an approved library or registry?
- Does the design preserve MaxSocial's core workbench patterns?

## Marketing Home Prototype Alignment

The public `/` route is a decoupled marketing home page. Its first visual source is:

```text
prototypes/website-prototype-with-themes/
```

The homepage should move toward pixel-level alignment with that prototype instead of drifting into a generic SaaS landing page. Track alignment against the exported reference for:

- Desktop first viewport spacing, navigation height, and hero vertical rhythm.
- Dark purple brand palette, primary CTA treatment, and accent usage.
- Hero copy hierarchy and Chinese marketing copy.
- Product mockup geometry, tabs, status pills, side rail, and metric column.
- Mobile collapse and responsive breakpoints after desktop alignment is stable.

Production code should still keep the homepage separate from the app workspace. Do not import prototype code directly; extract tokens, layout constants, and durable marketing sections into `src/features/marketing` and shared styles.

## Styling Strategy

Preferred approach:

```text
CSS variables for tokens
Tailwind or utility classes for layout and common styling
Class variance helpers for component variants
CSS modules only for complex local component styling
```

Rules:

- Token CSS is global and stable.
- Primitive styles are centralized.
- Feature styles are minimal.
- Avoid page-specific CSS files unless the layout is genuinely unique.
- Avoid inline styles except for dynamic dimensions or CSS variable injection.

## Icons

Use a consistent icon source.

Recommended:

- Lucide for general UI icons.
- A small controlled registry for platform logos.
- Custom SVG only when a brand/platform requires it.

Rules:

- Icon buttons need accessible labels and tooltips where meaning is not obvious.
- Do not use emoji as product icons.
- Do not mix multiple icon styles in the same UI area.

## Copy And I18n

All user-facing text should be keyed for i18n from the beginning.

```text
features.channels.actions.connect
features.projects.status.reviewing
features.publishing.errors.reconnectRequired
```

Avoid embedding English or Chinese strings directly in shared components. Shared primitives should accept labels from callers.

## Theme Compatibility

Theme support must use the same semantic token names in light and dark mode.

```text
data-theme="light"
data-theme="dark"
data-theme="system"
```

Feature components must not branch on theme unless a real asset changes.

## Accessibility Floor

Every MVP UI screen should meet this floor:

- Keyboard reachable controls.
- Visible focus state.
- Labels for form fields.
- ARIA labels for icon-only controls.
- Dialog focus trap.
- Error text connected to fields.
- Color is not the only status signal.
- Motion respects reduced-motion preferences.

## Anti-Accumulation Rules

Do not:

- Create one-off buttons in feature files.
- Add new page layouts for minor differences.
- Nest cards inside cards.
- Put business logic inside visual primitives.
- Put direct API calls inside primitives.
- Duplicate table and filter implementations.
- Add decorative gradients, glass panels, or oversized hero blocks to product screens.
- Keep generated Figma/OpenDesign code as-is if it breaks the layer boundaries.

## MVP Implementation Order

Build UI infrastructure before feature screens expand.

1. Token files for light, dark, and semantic aliases.
2. Theme provider and persisted theme setting.
3. I18n provider with `zh-CN` and `en-US`.
4. Primitive components.
5. App shell and page patterns.
6. Auth pages.
7. Workspace dashboard.
8. Channel list and channel creation.
9. Virtual team setup.
10. Trend radar and inspiration library.
11. Topic and content project screens.
12. Project workbench.
13. Publish package and publish job screens.
14. Notifications and task status.

Current product settings slice:

- Workspace settings use shared primitives and semantic tokens.
- Member management lives in Settings as an MVP team-boundary surface.
- Role selection uses the shared Select primitive and can later move into a richer settings layout.
- Email delivery, pending invite tokens, seat limits, and billing enforcement remain later commercial slices.

Current channel management slice:

- Channel list keeps the table as the scanning surface.
- Channel detail management is an in-page panel, not a separate visual system.
- Editable fields cover account identity, operational status, redacted credential posture, and provider setup fields driven by the channel registry.
- Channel creation uses the selected provider schema to show destination/webhook/native handoff settings without introducing platform-specific one-off forms.
- Credential connection, OAuth refresh, and provider health checks remain publishing-reliability slices.

Current recommendation shortcut slice:

- Trend Radar remains the discovery surface.
- Candidate actions now support both create-topic and create-project entry points.
- Create-project keeps the existing Topic -> ContentProject API boundary under the hood.
- Draft generation, editor work, validation, and publishing stay in the downstream Projects and Publishing pages.

Current project workbench slice:

- The Projects page remains the editing/review workbench for content variants.
- Variant editor actions now support save version, send to review, and approve without adding a separate approval module.
- Review status uses existing badges and row actions so the workbench stays visually consistent with the rest of the console.
- Rich comments, multi-approver routing, and assignment queues remain later collaboration slices.

Current notification surface slice:

- AppShell exposes a notifications navigation item and a compact unread-count entry.
- The `/notifications` page is the first in-app notification center.
- MVP actions include refresh, mark one read, mark all read, preference toggles, and routing preview.
- The page now shows recent no-op delivery jobs and can process pending jobs through the no-op queue action.
- Email provider setup, real external delivery state, real digest worker status, and per-event routing remain later commercial slices.

Current AI console slice:

- `/ai-console` is a workspace admin surface, not part of the drafting workbench.
- The page uses existing PageHeader, metrics, list, badge, select, and button primitives.
- It exposes provider state, default model selection, deterministic health checks, provider usage limits, redacted secret posture, provider routes, cost ledger, model catalog, prompt versions, inline append-only prompt version editing, recent runs, task-run diagnostics, focused retry for failed runs, and cost summary.
- Real secret value entry/storage, remote credential checks, provider-specific routing policies, prompt diff/approval/rollback workflows, and vendor cost reconciliation remain later AI-control slices.

Current publishing reliability slice:

- Publishing remains the task-control surface for packages and jobs.
- Scheduled jobs expose reschedule and cancel actions in the existing jobs table.
- Failed jobs expose a focused retry action that creates a new job while preserving failure history.
- Published and failed jobs can track release URL and external platform ID from the same table surface.
- Scheduled jobs expose manual handoff assistance from the existing jobs table.
- Publishing page includes a lightweight 30-day calendar summary derived from jobs.
- Failed and terminal jobs can load a lightweight diagnostics panel with checks, recommended actions, and timeline counts.
- Publishing page includes a channel health panel that derives manual-ready, reconnect-required, disabled, and attention states from existing channel/job records.
- Real provider credential checks and external delivery integrations remain later reliability slices.

## Quality Gate

Before a UI feature is accepted:

- It uses shared primitives.
- It uses tokens, not hard-coded visual values.
- It supports light and dark mode.
- It has loading, empty, error, and disabled states where relevant.
- It has i18n keys for user-facing text.
- It works in the app shell without layout shift.
- It does not introduce a new visual style without updating the design system.
- It can be replaced by a future Figma/OpenDesign component with limited edits.

## Global assistant lifetime

Render the panel under the root WorkspaceAssistantProvider, alongside route children. Feature shells own only its toggle. Client navigation must preserve the panel instance, conversation, draft, selection and scroll. Use fixed viewport positioning below the shared header. Closing restores focus to the current shell toggle; login/register clears the assistant session and conversation.


## Asset-library filter bar

Use the shared AssetFilterBar composition and FilterSelect primitive across template, style, motion, narration and media categories. Keep category tabs first, then one compact toolbar, then results/empty feedback. Template purpose and narration phase use the same segmented control; source/project/sort selectors share their button, popup, search, scrolling, selected checkmark and keyboard behavior. Search flexes to fill remaining space; reset is a quiet action. On narrow widths wrap related controls together rather than leaving a label or selector isolated.

Source options come only from installed Skills with assets for the current category. Lemo's selectable catalog is the six-item shared selection, with readable Chinese names and use descriptions. Unselected source failures should not insert irrelevant error messages into an otherwise valid result set. Package reads use a suitable request timeout and show human-readable retry status instead of raw browser AbortError text.


## Conversation output review

作品对话默认内联呈现成品、配文、质检摘要与修改意见；当前确认/推进操作继续放在输入框上方。不增加跳离对话的“查看产物”中转卡或独立审阅弹窗。已有 ConversationVideo 时，不再重复展示 legacy 精确版本审阅入口。图文与旧产物使用 embedded CreatorFilesPanel，在对话中展开实际版本、图片和配文。精确版本校验与服务端审阅授权保持原有契约。

对话内的新展示需求优先使用消息摘要、卡片或内联展开；独立弹窗仅用于确有必要的阻断交互，不作为默认展示方式。工具导航与明确打开的项目文件/设置抽屉仍按其自身职责提供，不自动打断对话。

## Calendar, production queue and analytics — 2026-11-19

`CollectionToolbar` is the shared composition for keyword search, compact FilterSelect menus,
segmented views, result counts and reset. AssetFilterBar remains a compatibility export. Page-specific
labels must describe the page; reuse the same dropdown portal, focus/keyboard behavior and visual tokens.

- Calendar: title and connection status share a baseline; refresh is opposite. Four equal-width statistics
  occupy a separate row (two columns on narrow screens). Date navigation/view controls precede search
  and status filters. Default reset excludes cancelled jobs. Monthly cells show the day once; empty cells
  stay quiet. Table/list data is all-time and does not claim to follow month navigation.
- Production tasks: status group, task type, associated project, keyword and update-order filters compose.
  Keywords cover task ID, task name, project title, state and failure reason. Counts distinguish loaded
  records and matching records. Filtering never starts, retries, cancels or approves a task.
- Analytics starts with publication cohort filters (7/30/90 days or all time), platform, work/project
  grouping, keyword and sort. Default results are visible without checking an item first. Up to four
  checked items can be isolated for comparison; metric-source details expand inline.
- Analytics uses the latest non-future cumulative observation per successful publication. Publication-date
  filters define the cohort, not incremental metrics earned during the period. Coverage is explicit and
  missing data stays “—”; zero exposure has no computable engagement rate. Do not invent a trend line,
  platform connection, automatic collection or causal/AI recommendation from incomplete data.
- Follow-up analytics capabilities should connect authorized metric collection/manual capture, equal
  observation windows, and saved evidence-backed reviews before generating next-creation proposals.
  This surface is a read-only comparison baseline; it does not automatically create work or publish.
