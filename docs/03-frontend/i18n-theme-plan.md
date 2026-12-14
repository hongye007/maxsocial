# MaxSocial I18n And Theme Plan

## Goal

MaxSocial should support multiple languages and light/dark modes without making the MVP heavy. The design goal is to prepare the architecture early, then expand coverage by phase.

## Product Decision

MVP should implement:

- Language architecture.
- English and Simplified Chinese message files.
- Light mode as default.
- Dark mode token support.
- User preference storage.
- System preference detection.

MVP should not overbuild:

- Full translation management platform.
- Per-workspace translation approval workflow.
- Runtime translation editing.
- Dozens of languages.
- Complex custom themes.

## Language Strategy

Start with:

```text
zh-CN
en-US
```

Recommended default:

- Browser language on first visit.
- User preference after login.
- Workspace-level default later for teams.

Language priority:

```text
user preference
-> workspace preference
-> browser language
-> application default
```

Application default can be `zh-CN` during early development if the first users are Chinese-speaking, but all code-facing message keys should remain language-neutral.

## I18n Implementation Rules

Never hard-code user-facing strings inside feature components.

Use stable message keys:

```text
auth.login.title
auth.login.submit
workspace.members.invite
channels.create.title
projects.status.generating
publishing.package.copyText
ai.providers.testConnection
```

Avoid keys based on current English copy:

```text
bad: auth.login.welcomeBackToYourDashboard
good: auth.login.title
```

Recommended file structure:

```text
packages/i18n
  locales/
    zh-CN.json
    en-US.json
  keys.ts
  format.ts
```

Feature modules can own local namespaces only if they are merged into the same runtime message system.

## Copy Design

Interface copy should be operational and direct.

Chinese:

- Use concise product language.
- Avoid overly promotional AI wording.
- Prefer clear verbs: 创建、生成、校验、发布、重连、保存。

English:

- Use direct SaaS/product wording.
- Avoid vague marketing language.
- Prefer action verbs: Create, Generate, Validate, Publish, Reconnect, Save.

Do not translate internal model names literally if the product term should stay stable.

Recommended terms:

```text
Workspace         工作空间
Channel           频道 / 平台账号
Virtual Team      虚拟团队
Topic             选题
Content Project   内容项目
Variant           平台版本
Publish Package   发布包
Publish Job       发布任务
AI Console        AI 控制台
```

## Layout And Text Expansion

Design all UI for text expansion.

Rules:

- Buttons should tolerate 30-50% longer labels.
- Tables should support truncation with tooltip for long names.
- Sidebar labels should have stable widths and collapse gracefully.
- Status labels should use fixed semantic badges.
- Avoid layout depending on exact Chinese text length.
- Do not put long copy inside narrow fixed-width controls.

Use icons plus accessible labels for repeated toolbar actions where labels would crowd the UI.

## Date, Time, Number, Currency

All date and number formatting should be locale-aware.

Use:

- Localized date format.
- 24-hour time by default for zh-CN.
- User timezone for scheduling.
- Workspace timezone as a later team default.
- Currency formatting when billing is introduced.

Publishing workflows must show timezone explicitly near scheduled times.

Example:

```text
2026-07-04 21:30 Asia/Shanghai
Jul 4, 2026, 9:30 PM America/Los_Angeles
```

## Theme Strategy

Support three theme preferences:

```text
light
dark
system
```

Default:

```text
system for anonymous users
user preference after login
```

Light mode should be the primary design target for MVP because MaxSocial is an operational workbench with lots of text, tables, editors, and forms.

Dark mode should be fully usable, but it does not need a separate visual identity.

## Token-Based Theme Implementation

Themes must be token-based. Components should never branch on `isDark` for ordinary styling.

Recommended CSS variable shape:

```text
--color-bg
--color-surface
--color-surface-muted
--color-border
--color-text
--color-text-muted
--color-primary
--color-primary-hover
--color-info
--color-success
--color-warning
--color-danger
--color-focus
```

Use semantic tokens in components:

```text
background: var(--color-surface)
color: var(--color-text)
border-color: var(--color-border)
```

Do not use raw color values in feature components.

## Light Mode Direction

Light mode:

- Pure or near-white background.
- Slightly tinted neutral sidebar.
- Clear borders.
- Strong readable text.
- Warm amber/coral primary action.
- Semantic colors reserved for status.

Avoid:

- Cream paper look.
- Excessive shadows.
- Decorative gradients.

## Dark Mode Direction

Dark mode:

- Near-black or deep neutral background.
- Raised surfaces with subtle contrast, not heavy outlines everywhere.
- Primary color slightly adjusted for contrast.
- Avoid pure white body text; use readable near-white.
- Status colors should be less saturated than light mode where needed.

Dark mode must preserve hierarchy:

```text
bg < sidebar/surface < active row < popover/modal
```

Do not simply invert the light palette.

## Theme Persistence

Before login:

- Store preference in local storage or cookie.
- Respect system preference.

After login:

- Store user preference in profile settings.
- Apply preference immediately.
- Sync across devices after refresh/login.

Later:

- Workspace default can be added for managed teams, but user preference should usually win for personal viewing comfort.

## Settings UI

Place language and theme in:

```text
Settings
  Personal
    Preferences
      Language
      Theme
      Timezone
```

Controls:

- Language: select menu.
- Theme: segmented control with Light / Dark / System.
- Timezone: searchable select.

Changes should preview immediately and persist after save.

## Testing Scope

MVP smoke should include:

- App loads in light mode.
- App loads in dark mode.
- User can switch language.
- Core smoke path still works in `zh-CN`.
- Core smoke path has no layout-breaking text in `en-US`.

Do not over-test every translation string early.

Add broader i18n/theme tests when:

- More languages are added.
- Billing/currency launches.
- Public marketing pages launch.
- Team-level preferences launch.

## Common Failure Modes

Avoid:

- Hard-coded strings in components.
- Concatenated translated strings.
- Theme-specific CSS scattered across feature files.
- Dark mode with unreadable muted text.
- Badges that only work in light mode.
- Buttons that break with longer English labels.
- Date/time without timezone in publishing flows.

## Phase Plan

### MVP

- Add i18n message system.
- Add `zh-CN` and `en-US`.
- Add light/dark/system preference.
- Add token-based theme variables.
- Add preference settings screen.
- Smoke core flow in one language and quick-check the other.

### Post-MVP

- Improve translation completeness.
- Add workspace default language.
- Add locale-aware billing/currency.
- Add translation linting for missing keys.
- Add UI review for long text and mobile layout.

### Commercial Scale

- Add translation management workflow if needed.
- Add more languages based on customer demand.
- Add enterprise policy for workspace defaults if needed.

