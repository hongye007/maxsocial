# MaxSocial Documentation

This directory is the planning source of truth for MaxSocial.

Recommended reading order (current):

1. [创作系统总体设计与 P1 验收](00-product/creation-system.md) — current product and creation-system design
2. [Current State And Productivity Plan](00-product/current-state-and-productivity-plan.md) — what is implemented and verified
3. [MaxSocial 2.0 Product & System Blueprint](00-product/maxsocial-2.0-blueprint.md) — target IA and principles
4. [MaxSocial 2.0 Delivery Backlog](00-product/maxsocial-2.0-delivery-backlog.md)
5. [Architecture](01-architecture/architecture.md) and [Desktop App Architecture](01-architecture/desktop-app.md)
   - [MaxSocial 项目文件系统规范](01-architecture/project-file-system.md)
6. [Data Model](01-architecture/data-model.md)
7. [UI Implementation Plan](03-frontend/ui-implementation-plan.md)
8. [Testing And Smoke](04-quality/testing-smoke.md)

Precedence when documents disagree: code behavior > creation-system > current-state > blueprint >
everything else.

Superseded (kept as delivery history, marked with a banner): [Product Plan](00-product/product-plan.md),
[MVP Plan](00-product/mvp-plan.md), [MVP Backlog](00-product/mvp-backlog.md),
[Roadmap](00-product/roadmap.md), [Agent Runtime Plan](01-architecture/agent-runtime-plan.md).
Milestone evidence folders under `04-quality/` and `02-development/` are historical records.

## 00 Product

- [创作系统总体设计与 P1 验收](00-product/creation-system.md)

- [一期发布接入与外部导入方案](00-product/external-publishing-phase-one.md)
- [MaxSocial 2.0 Product & System Blueprint](00-product/maxsocial-2.0-blueprint.md)
- [MaxSocial 2.0 Delivery Backlog](00-product/maxsocial-2.0-delivery-backlog.md)
- [Current State And Productivity Plan](00-product/current-state-and-productivity-plan.md)
- [Creator Workflow Optimization](00-product/creator-workflow-optimization.md)
- [Product Plan](00-product/product-plan.md)
- [MVP Plan](00-product/mvp-plan.md)
- [MVP Backlog](00-product/mvp-backlog.md)
- [Roadmap](00-product/roadmap.md)

These documents define what MaxSocial is, what the MVP must prove, what to build first, and how post-MVP phases should unfold.

## 01 Architecture

- [Architecture](01-architecture/architecture.md)
- [Data Model](01-architecture/data-model.md)
- [Agent Runtime Plan](01-architecture/agent-runtime-plan.md)
- [Desktop App Architecture](01-architecture/desktop-app.md)
- [MaxSocial 项目文件系统规范](01-architecture/project-file-system.md)
- [Port Plan](01-architecture/ports.md)

These documents define the technical shape of the system. The core SaaS workflow remains usable
without a local CLI; the repository also includes an optional local Runtime and desktop shell that
were implemented ahead of the original roadmap phase.

## 02 Domain

- [Auth And Channel Plan](02-domain/auth-channel-plan.md)
- [Integration And Recommendation Plan](02-domain/integration-recommendation-plan.md)
- [Notification Plan](02-domain/notification-plan.md)
- [Publishing Real Delivery Rollout](02-domain/publishing-real-delivery-rollout.md)
- [Content Rhythm Operations](02-domain/content-rhythm-operations.md)
- [Production Recipes And Artifact Review](02-domain/production-recipes.md)
- [独立动效资产与分镜编排](02-domain/motion-assets.md)
- [参考视频拆解与视觉资产提取](02-domain/reference-video-extraction.md)
- [视频编导与稿件检查](02-domain/video-direction.md)
- [口播与分镜设计](02-domain/narration-design.md)（第一阶段已实现）
- [口播与分镜资产库：清单、管理与扩充](02-domain/narration-libraries.md)
- [观点类口播短视频（三模式架构与素材剪辑）](02-domain/opinion-short-video.md)
- [截图动效模板、声音包装、审片规则与操作录屏](02-domain/capture-template-and-sound.md)
- [自研制作 Skill（maxsocial-motion / maxsocial-html v2）](02-domain/maxsocial-motion-skill.md)（已切至纯 HTML5/Canvas2D/Three.js 引擎，旧 Remotion 引擎已移除）
- [审美库扩充与反馈飞轮](02-domain/aesthetic-library-and-feedback.md)
- [Database And Managed Artifact Backup](02-domain/backup-restore.md)
- [Offline Handoff Bundles](02-domain/offline-handoff.md)
- [Manual Publish Handoff](02-domain/manual-publish-handoff.md)
- [作品定稿与发布交接（创作 · 发布中心 · 工具库）](02-domain/work-release-handoff.md)（P0–P3 已实施）
- [Runtime Leases And Recovery](02-domain/runtime-recovery.md)
- [Batch Production And Queue](02-domain/batch-production-queue.md)
- [Performance Feedback Loop](02-domain/performance-feedback-loop.md)

These documents cover specific product domains and should be used when implementing related features.

## 03 Frontend

- [UI Interaction](03-frontend/ui-interaction.md)
- [UI Quality Guide](03-frontend/ui-quality-guide.md)
- [UI Implementation Plan](03-frontend/ui-implementation-plan.md)
- [I18n And Theme Plan](03-frontend/i18n-theme-plan.md)

Frontend work must follow these documents. UI should be implemented through tokens, primitives, patterns, and feature components so future Figma or OpenDesign work can replace the visual layer cleanly.

## 04 Quality

- [Real Work Operator Trial And Content Review](04-quality/operator-trial-acceptance.md)
- [Reproducible Local Candidate](04-quality/local-candidate.md)
- [Testing And Smoke](04-quality/testing-smoke.md)
- [P0 Full-Chain Acceptance](04-quality/p0-e2e-acceptance.md)
- [Independent Backup Restore Acceptance](04-quality/backup-restore-acceptance.md)
- [Offline Handoff And Persistence Acceptance](04-quality/offline-handoff-acceptance.md)
- [P1 Full-Chain Acceptance](04-quality/p1-full-chain-acceptance.md)
- [P1 Batch And Queue Acceptance](04-quality/p1-batch-acceptance.md)
- [P1 Feedback Acceptance](04-quality/p1-feedback-acceptance.md)
- [P1 Real Content Local Pilot](04-quality/p1-real-pilot.md)
- [Preparation Preflight Acceptance](04-quality/preparation-preflight-acceptance.md)
- [Queue Operations Acceptance](04-quality/queue-operations-acceptance.md)
- [Work Review And Package Acceptance](04-quality/work-review-acceptance.md)
- [MVP Release Checklist](04-quality/mvp-release-checklist.md)

Early tests should focus on the core product chain rather than a large test matrix.

## 05 References

- [Postiz Reference Strategy](05-references/postiz-reference.md)

References are used for ideas and architecture patterns only. Do not copy AGPL source code.

## Prototype Area

Use [../prototypes](../prototypes) for UI, interaction, and workflow experiments. Prototypes are exploration artifacts and should not be treated as production code unless they are explicitly promoted into `apps/` or `packages/`.

## MaxSocial 2.0 Engineering Audit

- [MS20-001–005 audit reports and source inventories](01-architecture/maxsocial-2.0-audit/README.md)
- [Unified implementation plan and first vertical slice](01-architecture/maxsocial-2.0-audit/06-unified-engineering-plan.md)
- [Updated delivery dependencies](01-architecture/maxsocial-2.0-audit/07-task-dependencies.md)

Documentation-only audit; later implementation awaits review.

## MaxSocial 2.0 P2 Domain Contracts (Draft)

- [Seven contracts and unified engineering design](01-architecture/maxsocial-2.0-contracts/README.md)
- [Unified ERD, API catalog, state machines and permissions](01-architecture/maxsocial-2.0-contracts/00-unified-domain-contract.md)
- [Migration mapping and isolated rehearsal design](01-architecture/maxsocial-2.0-contracts/MS20-012-migration-rehearsal.md)
- [Cross-contract review and acceptance dependencies](01-architecture/maxsocial-2.0-contracts/09-task-dependencies-and-acceptance.md)

Design only, pending product review; no implementation or database changes.

## UI / Business Integration Contract

- [Repository baseline, domain compatibility and Project Workspace API](01-architecture/maxsocial-integration-contract/README.md)
- [Interactive target-to-legacy domain map](01-architecture/maxsocial-integration-contract/domain-model-map.html)

This approved integration baseline keeps the existing UI, business models and Runtime, and defines
the incremental `Project -> Content -> ChannelPost -> Publication` contract before implementation.

## Website research Skill

- [Skill 管理、受控网页工具和证据交接](02-domain/skills-and-templates.md#网站调研-skill)
- [网站调研工程验证与 Omilic 原生实跑](04-quality/website-research-20261118.md)

- [Skill 安装、版本与关联资产](02-domain/skill-packages.md)
