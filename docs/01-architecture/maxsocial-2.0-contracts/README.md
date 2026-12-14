# MaxSocial 2.0 P2 — 核心领域契约设计

版本 `ms20-domain.v1`（draft），2026-11-05。输入分支最新提交 `ac6a122d`。**仅设计，未实现；本阶段不修改业务代码/Prisma/API/Runtime/Electron，不执行迁移、生成、部署或发布。**

| 交付 | 文档 |
| --- | --- |
| 统一ERD、实体预算、摘要、API总表、状态总图、权限矩阵 | [00总纲](00-unified-domain-contract.md) |
| MS20-006 Project生命周期 | [生命周期](MS20-006-project-lifecycle.md) |
| MS20-007 来源/会话/Brief版本 | [来源与版本](MS20-007-sources-conversations-revisions.md) |
| MS20-010 Task/Run/Event/恢复/审批（依赖先行） | [任务与审批](MS20-010-tasks-runs-events-approvals.md) |
| MS20-008 File System | [文件版本与删除安全](MS20-008-file-system.md) |
| MS20-009 Skill/Template/grant | [版本与执行授权](MS20-009-skills-templates-authorization.md) |
| MS20-011 Cloud/Local/Electron | [双端总体架构](MS20-011-cloud-local-electron.md) |
| MS20-012 统一迁移映射与演练 | [迁移方案](MS20-012-migration-rehearsal.md) |
| 七契约交叉场景、冲突解决、实施门槛 | [交叉校验](08-cross-contract-validation.md) |
| 更新006–012依赖与验收条件 | [交付门槛](09-task-dependencies-and-acceptance.md) |
| 机器可读接口契约 | [api-contracts.json](api-contracts.json) |
| 只读源码基线与文档验证 | [design-validation.json](design-validation.json) |

阅读顺序：总纲→006→007/010→008/009→011→012→交叉校验。实现阶段仍需评审批准；新增字段与表是待实施建议，图中的关系不意味着已存在数据库能力。
