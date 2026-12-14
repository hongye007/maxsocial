# MaxSocial Product Plan

> **Status: Superseded (2026-11-15).** Kept as delivery history. The current product and system
> design is [creation-system.md](creation-system.md) together with
> [current-state-and-productivity-plan.md](current-state-and-productivity-plan.md). Where this document conflicts with them or with the
> code, they win.

## Positioning

MaxSocial is a commercial social content operating system for creators, small content teams, and brand operators who need to run multiple accounts across multiple platforms.

The product is not a simple post scheduler and not an AI demo. Its core workflow is:

```text
Trend, inspiration, or agent conversation
-> Content project
-> Copy and media production
-> Review
-> Publish package and platform jobs
-> Release evidence and metrics
-> Iteration
```

`ContentProject` is the single production spine. Agent conversations, Runtime tasks, generated
assets, platform variants, publish packages, release evidence, and archive state attach to it rather
than forming separate product workflows.

The product name is **MaxSocial**. The publishing and scheduling capability can be named **MaxPost** as an internal module.

## Product Principles

- Build the commercial workflow first, not isolated AI features.
- Keep the first version focused on a complete core loop.
- Borrow mature engineering ideas from Postiz, but do not copy AGPL code.
- Borrow agent lifecycle ideas from Multica, but keep CLI-based runtimes optional and post-MVP.
- Treat AI as configurable infrastructure with observable cost, logs, and model choices.
- Treat publishing as a controlled workflow with validation, status, retry, and audit.
- Treat each social account as an operating asset with its own strategy and virtual team.

## Target Users

- Solo creators operating several social channels.
- Small content studios producing repeated content packages.
- Brand social teams that need review, publishing, and analytics discipline.
- Cross-border operators who need domestic and international channel variants.

## Core Concepts

### Workspace

A tenant boundary for users, members, roles, billing, channels, content, assets, and audit logs.

### Workspace Team

The real human team. It owns permissions, collaboration, review, billing, and administration.

### Channel

A connected or manually managed social account, inspired by Postiz integrations.

Examples:

- Xiaohongshu account
- Douyin account
- WeChat Official Account
- YouTube channel
- Telegram channel
- X account
- Bilibili account

### Virtual Team

The content operating team behind a channel. This is MaxSocial's differentiator.

Typical roles:

- Chief editor
- Copywriter
- Visual designer
- Video planner
- Compliance reviewer
- Operations planner
- Data analyst

### Topic

An idea, campaign, source material, or content direction that can become one or more content projects.

### Trend Radar

A discovery layer that helps users find themes, hot topics, popular posts, and reusable content angles before they create a topic.

### Inspiration Library

A structured library of popular posts, hooks, topics, sources, and performance examples. It is used by AI generation and by human planning.

### Content Project

A production unit created from a topic. One project can generate several platform variants.

### Content Variant

A platform-specific version, such as Xiaohongshu notes, Douyin video script, WeChat article, X thread, Telegram post, YouTube description, or Bilibili intro.

### Publish Job

A controlled publishing task with validation, schedule, status, errors, retries, release URL, and audit trail.

## MVP Boundary

The MVP must prove one complete business loop:

```text
Create workspace
-> Configure channel and virtual team
-> Discover themes, hot topics, or popular examples
-> Create topic
-> Generate multi-platform drafts
-> Review and edit variants
-> Generate publish package or scheduled job
-> Record audit and basic status
```

The MVP should not try to solve every platform's full automation. It should support manual publish packages for unstable platforms and automatic publishing only for a small set of stable platforms.

## Non-Goals For MVP

- No marketplace.
- No complex agency management.
- No full autonomous agent team.
- No required Codex, Claude Code, or local CLI agent runtime.
- No browser automation as the main publishing strategy.
- No full analytics warehouse.
- No advanced billing implementation beyond preparing the model.
- No expensive AI video generation as the main content path.
- No overbuilt test matrix.

## Commercial Direction

After the MVP, MaxSocial should grow in this order:

1. Make the core content loop reliable.
2. Expand platform providers and publishing reliability.
3. Add low-cost media rendering with HyperFrames, Remotion, and FFmpeg.
4. Add AI console, provider routing, cost logs, and generation history.
5. Add analytics feedback loops.
6. Add agent roles and runtime providers once the deterministic workflow is stable.
7. Add billing, quotas, teams, audit, and admin controls as commercial constraints become real.
