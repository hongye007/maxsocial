# 自动化契约测试方案

## 原则

测试只使用本地/CI 测试数据库、静态 fixture 和受控 provider。禁止真实模型付费调用、真实发布、生产数据写入和不可逆迁移。

## 测试层次

| 层 | 目的 | 建议位置 |
| --- | --- | --- |
| Schema | DTO 接受/拒绝边界、版本化 | `packages/shared` |
| Projector unit | 新旧实体确定性映射 | `apps/api/src/project-workspace/*.test.ts` |
| Service integration | workspace scope、查询、ETag、CAS | API integration tests |
| HTTP contract | status/header/error/body snapshot | `scripts/smoke-project-workspace-contract.mts` |
| Web decoder | UI 只依赖聚合契约，不自行 join | `apps/web/.../project-workspace-contract.test.ts` |
| Inventory | 只读分类和计数守恒 | `scripts/...inventory.test.mts` |

## 固定 fixture corpus

### F1 Legacy single content

一个 `ContentProject`，一条 ProjectRevision，无发布。期望一个 `legacy_1to1` Project、一个 Content。

### F2 Multi-content project

一个逻辑 Project 下两个 Content：A 有两个渠道，B 仍在 Brief。验证 files/tasks/publications 不串作品。

### F3 Two channels diverge

Content A 的 Douyin attempt 已获得有效链接，Xiaohongshu attempt 仍 publishing。期望 Douyin ChannelPost=published，Xiaohongshu=publishing，Content 聚合不伪装全部 published。

### F4 Republish

同一 ChannelPost 的旧 Publication P1 已有 Metrics；编辑后产生新 revision/version/package/attempt 和 P2。期望 P1 URL/metrics 保留，P2 绑定新版本。

### F5 Mock published without receipt

`controlled_mock_provider` job 状态为 published，但 URL/externalId 为空。期望 attempt 存在、Publication=null、warning=`RECEIPT_REQUIRED`。

### F6 Ambiguous legacy packages

五个同名 package，部分 version pin 或 channel 缺失。期望仅稳定关系闭合的记录归组，其余 `ambiguous`；标题不影响结果。

### F7 Retry lineage

failed job → retry job → published receipt。期望两个 attempts，root 相同，Publication 指向成功 retry，失败 attempt 不消失。

### F8 Stale approval

批准后改变 FileVersion 或 dependencyDigest。期望旧 Approval 保留但 `current=false`，ChannelPost validation/approval 阻塞。

### F9 Orphaned reference

package item 指向不存在的 version。期望 `orphaned`、只读、无发布操作。

## 必测契约

### Identity and isolation

1. Legacy ContentProject 确定性映射为一个 Project + 一个 Content。
2. 同一 fixture 重复投影得到相同有序 JSON 和 viewDigest。
3. workspace A 用户无法读取 workspace B 的 project/content/version。
4. viewer 可读但不能使用 edit/approve/publish 命令。

### Revision and pins

5. ContentRevision 保留 `parentRevisionId/contentDigest/productionDigest`。
6. SkillVersion/TemplateVersion 精确 pin 不被当前最新版替换。
7. FileReference 始终解析指定 FileVersion，不隐式使用 head。
8. generation/baseRevision CAS 冲突返回 409 和 current generation。

### Task lineage

9. Task → retry root → Run → Event → Artifact → FileVersion 血缘完整。
10. active task 选择按服务端规则确定，不由数组顺序偶然决定。
11. 过长事件历史被截断且给出 pagination link。

### Approval

12. ReviewDecision 只接受一个有效 subject：FileVersion 或 ContentVersion。
13. 文件、文案或 dependencyDigest 改变后批准变 stale。
14. 新批准不删除旧批准，历史顺序稳定。

### Publishing

15. 两个 ChannelPost 独立推进。
16. Publication 只由成功 attempt + 有效 receipt 派生。
17. Mock published 无 receipt 不生成 Publication。
18. 手动发布必须记录 `operator_reported` 审计证据。
19. 重试保留 root/retry lineage。
20. 重发保留旧 Publication URL 和 Metrics。
21. Metrics 不能跨 PublishJob/Publication 汇入。
22. package title 相同不会触发归并。

### Aggregate API

23. 一次响应包含 Project、Contents、Brief、pins、files、execution、approval、channelPosts。
24. `If-None-Match` 命中返回 304。
25. 业务状态改变时 viewDigest 改变；临时下载 URL 刷新不改变业务 digest。
26. collections 遵守 take 上限并返回历史链接。
27. `ambiguous/orphaned` 项目拒绝写命令并返回稳定 code。
28. API response 通过 shared schema，Web decoder 对未知 schemaVersion fail closed。

### Idempotency

29. 同 key + 同 payload 重放返回原资源身份。
30. 同 key + 不同 payload 返回 409。
31. 重放前重新检查当前权限；撤权后不能因旧 receipt 绕过权限。

## 数据库断言

每个 integration test 结束后断言：

- 原有 ProjectRevision、FileVersion、ReviewDecision、PublishPackage、PublishJob、Metrics 行未被覆盖；
- 失败事务不留下部分 ChannelPost/receipt 投影状态；
- workspaceId 在所有关联记录上一致；
- 没有通过 title/time 生成持久关系；
- 只读聚合与 inventory 不产生 SQL write。

## CI 门禁

```text
shared schema tests
→ projector unit tests
→ API integration tests
→ HTTP contract smoke
→ Web decoder tests
→ read-only inventory test
```

任一层失败均阻止进入数据库迁移评审。测试输出保存 schema snapshot、fixture version、query count 和失败 reason code；不得保存密钥、绝对本机路径或真实平台凭据。

## 性能预算

在 F2 fixture（10 Contents、每个 5 ChannelPosts）上：

- 不出现按 Content/ChannelPost 线性增长的 N+1 查询；
- 聚合查询数量有固定上限并在测试中记录；
- JSON 首屏不含 bytes/完整事件/完整 metrics history；
- 响应体大小设预算并在超过时失败，而不是静默截断核心关系。

具体毫秒阈值在实现环境基准后确定，本轮不编造性能数字。
