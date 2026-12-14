# 19 — Phase2实施建议（未启动）

前提：产品负责人评审A默认+B按需任务信息，确认环境与产品化治理。当前不实施以下后端变更，不提交/推送/部署。

| 顺序 | 切片 | 依赖/复用 | 完成门禁 |
| --- | --- | --- | --- |
| 0 | 冻结产品契约与回归基线 | 旧P0/P1真实两期作品、离线包、备份恢复和候选版本记录 | 保存原始产物hash、任务/审批/平台状态；可独立还原 |
| 1 | G-01项目内容保存与A只读骨架 | 现有ContentProject/work-detail/ContentVersion | workspace隔离、并发冲突、失败保留、重载恢复、旧审批失效 |
| 2 | G-06结构化Brief修订/确认 | Project.brief与现有版本/metadata ADR | 来源digest、baseRevision、actor/time；旧项目兼容；不建重复模型 |
| 3 | G-04/05 Inbox多源整理→Session→唯一项目 | InspirationItem/TopicCandidate/Topic→Project | 来源快照、上传权限、重复确认幂等、半失败不丢资料 |
| 4 | G-02项目主对话与上下文 | AgentConversation、AgentTask.projectId | 禁跨项目上下文、历史分页、决策快照；不按Agent猜项目 |
| 5 | G-03受控工具与产物应用 | AgentTask/Run/Artifact、既有Runtime | allowlist、权限、成本/执行确认、baseVersion检查、撤销新版本 |
| 6 | 统一任务中心与媒体适配 | 队列/租约/心跳/中断/重试/root血缘 | 断线超时重复请求不重复执行、不丢产物，保留分域状态 |
| 7 | Review与两平台交接进入Studio | 既有readiness/review/PublishPackage/manual handoff | 成品/预览区分，批准匹配当前版本，1/2不算整体成功 |
| 8 | Discovery定时/雷达研究 | SourceMonitor只有manual_run_once；需新受控编排 | 来源规则、预算、频率、幂等、通知、安全抓取与停用；默认不自动建项目 |
| 9 | Learn回流与全局导航迁移 | 现有指标快照/FeedbackDecision、保留旧深链 | 原始指标/决策血缘，确认后进下一轮，不虚构数值 |

## 第一条真实链路

选择一条已有InspirationItem并补用户观点→确认14字段Brief→幂等关联既有ContentProject→读取已有脚本/成品→明确授权后使用原有生产入口→审批→导出包与逐平台手工交接。先验证这条小切片，而非同时做所有Studio工具、平台自动发布和自主编排。上线与真实调用需另行授权，本轮无外发。

## 不退化门禁

每个切片跑原有两期真实工程：准备清单/资源/字幕锚点预检、批量通过项执行、结构化预览/成品、版本修改失效与重新审批、平台独立任务/证据、租约中断/取消幂等重试、离线包校验、重启恢复、独立环境数据库+产物恢复。禁止仅新UI测试通过就宣称生产链通过。

## 兼容与回退

增量适配旧API，不全量换模型。旧route/deep link先保留或可逆redirect；正式功能按workspace灰度（方案而非本轮改配置）。所有新字段先定义读取兼容和回填策略；有迁移才单独评审。发生数据不一致立即回旧入口，保留任务与产物，不回滚删除用户数据。

## 产品化治理后续

本轮EnvironmentProvider与公共文案只影响展示。生产环境锁定测试必须成为CI门禁；未来新增页面显式标记开发提示，状态走领域词典，不做DOM字符串清洗。正式真实数据完整回归需要受控测试workspace，不能用本轮未登录截图代替。
