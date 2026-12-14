# MaxSocial UI Quality Guide

## Goal

MaxSocial's UI should be consistent, calm, attractive, and practical. It should feel like a serious operating tool for daily content work, not an AI-generated dashboard full of decorative cards.

This document defines how to implement that standard without piling up code.

For implementation boundaries and future Figma/OpenDesign replacement strategy, see [UI Implementation Plan](ui-implementation-plan.md).

## Design Direction

The product mood is:

```text
content operations desk: clear, quiet, alert to status, built for repeated work
```

Use a restrained product UI:

- Mostly neutral surfaces.
- One brand color for primary actions and selected states.
- Semantic colors for status only.
- Dense but readable layouts.
- Familiar components.
- No ornamental gradients, hero sections, floating blobs, glass panels, or decorative dashboards.

## Token-First Implementation

All visual decisions must come from design tokens. Do not hard-code ad hoc colors, spacing, shadows, or radii in page components.

Recommended token groups:

```text
color
  bg
  surface
  surface-muted
  border
  text
  text-muted
  primary
  primary-hover
  info
  success
  warning
  danger

space
  2 / 4 / 6 / 8 / 12 / 16 / 20 / 24 / 32 / 40

radius
  sm: 4
  md: 6
  lg: 8

shadow
  none
  focus
  popover

type
  xs / sm / base / md / lg / xl

z-index
  dropdown
  sticky
  modal-backdrop
  modal
  toast
  tooltip
```

Use OKLCH for colors when writing CSS variables.

Feature code should use semantic token names only. Future Figma or OpenDesign tokens should replace token files and primitive styling without forcing each product page to be rewritten.

## Component Layers

Avoid code accumulation by separating UI into layers.

```text
ui/primitives
  Button
  Input
  Select
  Textarea
  Checkbox
  Tabs
  Badge
  Tooltip
  Dialog
  Dropdown
  Table
  EmptyState
  Toast
  Skeleton

ui/layout
  AppShell
  TopBar
  Sidebar
  PageHeader
  SplitPane
  RightPanel
  SettingsLayout

features/*
  channels
  virtual-teams
  topics
  content-projects
  publishing
  ai-console
  workspace-settings
```

Rules:

- Page files compose feature components.
- Feature components use shared primitives.
- Primitives do not import business logic.
- Business logic does not live in visual primitives.
- Generated design code must be extracted into tokens, primitives, and patterns before it enters feature pages.
- New components are added only when reuse or complexity justifies them.

## Component Consistency Rules

Every interactive component must support:

- Default
- Hover
- Focus visible
- Active
- Disabled
- Loading
- Error when relevant

Buttons:

- Primary: one per main task area.
- Secondary: normal actions.
- Ghost/icon: toolbar actions.
- Danger: destructive actions only.

Badges:

- Use badges for status, platform, or capability.
- Do not use badges as decoration.

Cards:

- Use cards only for repeated items, modals, and genuinely framed tools.
- Do not put cards inside cards.
- Do not turn every page section into a floating card.

Tables:

- Use tables for entity management: channels, members, jobs, providers, task runs.
- Keep row actions consistent.
- Avoid inline editing in dense tables.

Forms:

- Labels are always visible.
- Validation appears near the field.
- Destructive actions require a custom confirmation dialog.
- Secret fields never display plaintext after save.

## Layout Rules

The app should use a consistent shell:

```text
Top bar: 56px
Sidebar: 240px desktop, collapsed on smaller screens
Main: flexible
Right panel: 360px when open
Page header: title, status, primary action
Content: table, editor, split view, or settings panel
```

Use these page patterns:

```text
List page
  PageHeader
  Filters / search
  Table or dense list
  EmptyState

Detail page
  PageHeader
  Tabs
  Main content
  Activity or context panel

Workbench page
  Left navigation panel
  Center editor
  Right context panel

Settings page
  Settings sidebar
  Form or table content
```

Avoid inventing a new layout for every page.

## MaxSocial Signature Element

Spend distinctiveness in one useful place: the **content operations workbench**.

The signature UI should be:

```text
Left: platform variants and readiness
Center: selected content editor
Right: rules, validation, generation log, activity
```

This is memorable because it matches the product's real job. Do not spend distinctiveness on decorative backgrounds or unusual controls.

## Anti-AI-Taste Rules

Reject these patterns:

- Oversized hero panels inside the app.
- Big metric cards as the default dashboard.
- Purple/blue gradients as brand identity.
- Cream paper backgrounds with generic editorial styling.
- Decorative icon card grids.
- Identical cards repeated across every screen.
- Tiny uppercase eyebrow labels everywhere.
- Gradient text.
- Glassmorphism as default.
- Floating decorative shapes.
- Chat box as the main product before the workflow exists.

Prefer:

- Clear hierarchy.
- Real product data.
- Tables where tables make sense.
- Status chips with consistent colors.
- Calm empty states with one clear action.
- Side panels for context.
- Direct labels and specific error messages.

## Copy Rules

Use plain operational language:

- `Create topic`
- `Generate variants`
- `Validate content`
- `Create publish package`
- `Schedule publish`
- `Reconnect channel`
- `Test provider`

Avoid vague or promotional language:

- `Unlock creativity`
- `Supercharge your workflow`
- `AI magic`
- `Next-gen content engine`

Button text should name the action that will happen.

## State Design

Core statuses should be standardized.

Content project:

```text
idea
planning
generating
editing
reviewing
approved
scheduled
publishing
published
analyzing
failed
archived
```

Task:

```text
queued
running
succeeded
failed
cancelled
```

Channel:

```text
connected
manual
needs_reconnect
disabled
error
```

Validation:

```text
ready
warning
blocked
```

Do not create one-off status names per page.

## Motion Rules

Motion should confirm state, not decorate.

Use motion for:

- Opening side panels.
- Saving feedback.
- Toasts.
- Dropdowns.
- Skeleton-to-content transition.
- Row expansion.

Avoid:

- Page-load choreography.
- Continuous decorative motion.
- Long transitions.

Most transitions should be 150-250ms and support reduced motion.

## Implementation Rules To Avoid Code Pile

### Start With A Vertical Slice

Build one complete path first:

```text
Workspace -> Channel -> Virtual Team -> Topic -> Content Project -> Variant -> Publish Package
```

Do not build every page skeleton before the core slice works.

### Use Feature Modules

Each feature should own:

```text
api.ts
types.ts
schema.ts
components/
routes/
hooks/
```

Keep shared UI in `ui/*`, not duplicated inside features.

### Prefer Data-Driven Components

For repeated platform/status behavior, use configuration:

```text
platformConfig
statusConfig
validationSeverityConfig
roleTemplateConfig
```

Do not copy similar JSX blocks for every platform.

### Keep Page Components Thin

Page components should:

- Load route data.
- Compose layout.
- Wire actions.

They should not contain large form logic, validation rules, or repeated UI markup.

### Use Form Schemas

Use shared schemas for:

- Runtime validation.
- API contracts.
- Form validation.

Avoid writing separate validation rules in frontend and backend.

## Quality Gate Before Shipping UI

Before a UI slice is considered done:

- It uses shared tokens.
- It uses shared primitives.
- It has loading, empty, error, and success states.
- It works at desktop and mobile breakpoints.
- Main text has readable contrast.
- Buttons and form controls have focus states.
- There are no nested cards.
- There are no decorative gradients or generic dashboard ornaments.
- The smoke path still works.

## MVP UI Build Order

1. Tokens and primitives.
2. App shell.
3. Auth and workspace onboarding.
4. Channel list and create flow.
5. Virtual team templates and editor.
6. Topic list and topic detail.
7. Content project workbench.
8. Generation and validation states.
9. Publish package screen.
10. Smoke path.

## Review Checklist

Ask these questions during implementation:

- Does this screen help the core content loop?
- Is this layout reused from an established pattern?
- Is this component already available?
- Is the visual emphasis on the user's current task?
- Is color being used for action or status, not decoration?
- Would this still feel trustworthy with real production data?
- Can this be tested through the core smoke path?
