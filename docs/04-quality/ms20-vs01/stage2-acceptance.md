# VS01阶段二：Project/Source/Brief持久化

日期2026-11-06。代码基线377deab7，独立分支codex/ms20-vs01。仅内部隔离环境，无外部发布。

- 独立PostgreSQL容器maxsocial-ms20-vs01，55630；正式验证数据库maxsocial_vs01_v2。45个迁移从空库成功应用。原maxsocial与候选库不变。
- API 55631、Web 55632，独立依赖/Prisma client/配置/产物根。原55618原型不替换。
- 两条灵感取自2026-11-04真实试制工程的官方仓库归档说明，使用真实API保存为InspirationItem；未声称实时热点。多源事务建立唯一ContentProject、两个不可变ProjectSource、版本化ProjectRevision和持久CommandReceipt。
- API测试：并发同key去重、同key异payload冲突、viewer禁写、跨workspace来源拒绝、Brief CAS冲突/显式确认；SQL触发器拒绝源快照和Brief内容原位更新。
- Chromium实际API链：打开项目、改Brief为新版本、刷新保持、确认；桌面/430宽截图。不是sessionStorage模拟数据。
- 已通过API原有单元测试与新增canonical digest测试，API build/typecheck/lint、Web typecheck/lint。

自动化：`scripts/smoke-ms20-projects.mts`。机器记录与截图见[evidence/stage2-acceptance.json](evidence/stage2-acceptance.json)、[项目Brief](evidence/stage2-project-brief.png)、[窄屏](evidence/stage2-project-narrow.png)。私有会话留验收根0600文件，不入仓库。

## 发现并修复

- 约束触发器跨表复用NEW记录时需先分支再读特定列；初次空库暴露问题，新迁移未提交前修正，并改用另一全新空库重验。未编辑任何既有44份迁移，原初失败测试库保留。
- 浏览器加载项目完成前不开放Brief编辑，避免请求返回覆盖用户刚输入的内容。

## 当前边界

本提交尚未接通Skill/Template、生产或FileVersion/Review，完整VS01未完成。生命周期当前只展示brief_pending/planning，不冒充已生产。后续将加入managed-v2旧API守卫、固定可信配方/权限及完整产物审批；不宣称通用文件GC、云同步或发布完成。
