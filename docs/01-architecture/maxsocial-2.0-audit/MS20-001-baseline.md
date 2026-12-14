# MS20-001 — 源码与证据基线

审计日期：2026-11-05（Asia/Shanghai）。审计输入提交 `b41a47cf8f3f3ee6db8e740c7ba05b3175f889a6`。

## 结论与选定集成基线

使用 `origin/codex/maxsocial-2.0-blueprint@b41a47cf` 作为2.0集成基线。它完整继承 `codex/local-runtime-foundation@991468bb`，只多出3个蓝图文档提交。无需重新拣选Runtime、生产闭环或最近原型；不得从陈旧的origin/main重新实现。

| 引用 | 本次实际SHA | 关系与处理 |
| --- | --- | --- |
| 原工作区分支 | codex/local-runtime-foundation | 初始与审计期间均保留 |
| 原HEAD / origin同名分支 | 991468bb0ca3e4a357fd7bae5381e7b9374330c3 | 已推送，初始工作区干净 |
| 本地main | 54653da2dd0d793194fd009eeb901a26351d81f3 | origin/main之后2提交，已是目标分支祖先 |
| origin/main（fetch后） | a32697cb6271755a22547b84ac8494e03497858c | 相比foundation落后138提交；不能视为当前实现全集 |
| origin/codex/maxsocial-2.0-blueprint | b41a47cf8f3f3ee6db8e740c7ba05b3175f889a6 | foundation之后3文档提交 |

本地main的 `73e340b3 docs: add local runtime media execution plan`、`54653da2 chore: checkpoint local MaxSocial changes` 虽未在origin/main，均已包含在foundation和目标分支。`git log HEAD..main`为空，不存在目标分支遗漏的main独有提交；main与目标的merge-base就是54653da2。

## 操作与保护

执行只读 `git status --short`、`git branch -avv`、`git log`、`git rev-list --left-right --count`、`git merge-base` 和 `git diff`，随后 `git fetch origin` 更新引用。fetch将目标引用355f3275更新至b41a47cf，没有改原工作树。

创建独立worktree：`/Users/admin/Documents/SourceHub/CommonHub/MaxSocial-ms20-audit`，本地分支 `codex/maxsocial-2.0-blueprint` 跟踪同名远端。原路径 `/Users/admin/Documents/SourceHub/CommonHub/MaxSocial` 保留在991468bb。没有reset、clean、cherry-pick、业务合并、迁移或部署，也未重启55618预览。

初始tracked/untracked非忽略改动均为空。源码“本地独有”和私有运行数据必须分开：本机依赖/构建目录、`.env`、Runtime配置/令牌、准备工程、数据库、已安装.app和候选压缩包不属于Git源码交付；本轮没有输出私有配置内容，也不把它们添加到Git。

## 候选版和历史验收可信度

- `docs/04-quality/local-candidate.md` 与 `acceptance/local-candidate-2026-11-05.json` 记录 `maxsocial-local-rc.20261105.1`，基础commit为e8dc06b1且 `workingTreeSnapshot=true`。本机对应候选目录存在；不能把它等同于当前b41a47cf源码或称本轮重新复现。
- 历史候选证据记录冻结依赖、44迁移、空库与恢复库、静态门禁及两工程真实回归；本轮只读记录，没有运行数据库命令。
- `acceptance/desktop-2026-11-05.json` 记录0.1.1打包应用、两作品播放/复制/导出、preload和不可信IPC拒绝；本机 `/Users/admin/Applications/MaxSocial.app` 存在。存在不代表当前安装包与2.0目标提交完全一致，更不证明签名、公证或干净机器安装。
- P0/P1真实渲染和恢复证据与最近原型交互证据分别保留：前者在 `docs/04-quality/acceptance/`，后者在 `prototypes/creator-workspace-exploration/evidence/`。Demo通过不能替代真实业务验收。

## 复核材料

[audit-evidence.json](audit-evidence.json)保存源SHA、引用、统计及源码SHA-256；[清单](route-api-model-inventory.json)保存路由、控制器端点和模型。读取哈希用于固定审计对象，不等于对每个实现分支做动态验证。本阶段只执行只读源码核对与文档验证，不启动服务、Agent或发布。
