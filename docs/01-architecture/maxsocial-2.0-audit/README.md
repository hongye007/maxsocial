# MaxSocial 2.0 — 第一阶段工程审计

审计输入 `codex/maxsocial-2.0-blueprint@b41a47cf`，日期2026-11-05（Asia/Shanghai）。本目录为文档审计成果，不是业务重构提交。

| 交付 | 文档 |
| --- | --- |
| MS20-001 源码/分支/RC基线 | [基线](MS20-001-baseline.md) |
| MS20-002 页面/API/模型与迁移矩阵 | [功能审计](MS20-002-feature-route-api-model-audit.md) |
| MS20-003 Runtime/Desktop | [运行执行与桌面审计](MS20-003-runtime-desktop-audit.md) |
| MS20-004 文件/存储/恢复 | [全文件生命周期](MS20-004-files-storage-audit.md) |
| MS20-005 Skill/模板/配方 | [能力与模板审计](MS20-005-skills-templates-audit.md) |
| 统一实施方案和首个纵切 | [实施方案](06-unified-engineering-plan.md) |
| 更新后的任务依赖 | [依赖表](07-task-dependencies.md) |
| 源码固定与审计边界 | [证据JSON](audit-evidence.json) |
| 19路由/182端点/54模型 | [机器清单](route-api-model-inventory.json) |

真实底座已有ContentProject、Runtime恢复、二进制产物/审批、发布交接、离线包和备份还原；不得再建同类执行系统。主要新增契约是多源来源、Brief版本、通用文件版本/引用、Skill/Template版本pin和安全授权。

历史真实验收与本轮只读核对分开。当前原型的会话、七平台分类、收藏集合和模板选择不等于真实服务已接通。没有运行数据库迁移、真实生成、生产部署或平台发布；没有进入MS20-006实现。下一步先评审契约，再实施MS20-VS01，不建设Virtual Teams或独立Agent Management。

文档/清单验证见[audit-validation.json](audit-validation.json)；本机既有Skill的两个脚本哈希只读匹配记录见[local-skill-integrity.json](local-skill-integrity.json)。未执行该Skill。
