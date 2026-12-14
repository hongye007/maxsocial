# MS20-006至012 — 更新依赖和设计验收

本轮P2是领域设计交付，区别于审计方案中的后续生产切片。前置001–005已通过初步评审；本轮006–012文档完成并待评审，**不标记实现完成**。

| 任务 | 前置设计依赖 | 本轮交付/验收条件 | 进入实现前必须具备 |
| --- | --- | --- | --- |
| MS20-006 | 001–005 | lifecycle ERD/状态机、旧枚举适配、phase/health/release分离、guard、AC006-01至06 | partial/取消分母、归档恢复、冻结旧包兼容口径获审 |
| MS20-007 | 006 | 多源/Conversation/ProjectRevision、P02–P04/S01–S04、权限/CAS、AC007-01至06 | source snapshot与主会话绑定、Brief确认/AI建议应用规则获审 |
| MS20-010 | 003,006 | 复用Task/Run/Event，same-run finalization/后继重试，ReviewDecision、AC010-01至06 | legacy/v2协议与批准门禁、run fence/grant撤销无旁路 |
| MS20-008 | 004,007,010 | File/Version/Object/Ref/Folder ERD、F01–F13、GC/delete/retention、AC008-01至07 | 共享/删除闭包、精确版本审批和备份pin设计获审 |
| MS20-009 | 005,007,010 | manifest/Template pin/grant、K01–K06、trusted/untrusted边界、AC009-01至06 | 不靠宽权限CLI执行任意Skill；无团队前置；输入文件与版本类型一致 |
| MS20-011 | 003,004,008,009,037架构输入 | 双端共域、Storage/Local adapters、IPC威胁模型、AC011-01至09 | 037架构所需边界已纳入本文，未声称040公证或039后台完成；本地grant与服务端交集 |
| MS20-012 | 006–011 | 13拟增记录/旧字段映射、演练/对账/回滚、AC012-01至07 | 数据恢复覆盖与单写权威切换评审；只设计不运行 |

037在此只提供架构/威胁模型输入，源自003及本轮011；不把“037全部桌面工程验收完成”设为011设计前置，从而避免等待未来实现的伪依赖。008与009消费010的任务/审批规范后统一交叉校验；012仅在前六契约一致后闭合。

```mermaid
flowchart TD
 A[001-005 audited] --> B[006 lifecycle]
 B --> C[007 source conversation revision]
 B --> D[010 task run review]
 C --> E[008 file system]
 D --> E
 C --> F[009 skill template grant]
 D --> F
 G[003 desktop audit and 037 design inputs] --> H[011 cloud local Electron]
 E --> H
 F --> H
 H --> I[012 mapping rehearsal rollback]
 I --> J[cross-contract product review]
 J --> K[future VS01 implementation only after instruction]
```

## 设计文档准出（本轮检查）

1. 七契约具备实体图、状态机、请求/响应、权限、异常、兼容和可执行AC规格；同一个概念只有一个权威定义。
2. 统一API catalog中每个ID有owner/method/path/status/request/response/permission/errors；existing-extension与proposed明确区分；各文档引用可解析。
3. 27个跨域场景覆盖source→revision→grant→task→file→approval→release→archive/restore，关键并发无双重权威/删除悬空设计。
4. 记录全部待评审默认，不把设计静态校验说成动态业务测试通过；无业务代码/schema/配置diff。

## 实现与数据演练准出（本轮未执行）

- MS20-013及VS01必须先完成以上契约评审，不因设计提交自动开始实现。
- 按AC编号落实服务/API/数据库约束和故障测试；不能仅画图或stub API。
- 迁移只可先在隔离空库和独立字节根演练，校验源ID、引用闭包、hash和旧P0/P1/离线/恢复能力；源库保持不变。
- 全部external-send与付费生成门禁保持关闭；真实发布另需明确授权。

完成状态：P2文档已交付待评审，WP1设计实现未上线，后续任务未启动。
