# 14 — AI Discovery 与灵感收件箱

日期：2026-11-05。基线：`8752e0c431ac44009b7f1583a5b86cac3553c95c`。状态：Phase 1.5 产品探索，待评审；非正式业务实现。以本轮统一任务书为准，旧00–11及历史原型只作证据，不覆盖。

## 三类触发，共同机会结构

Scheduled配置领域/关键词/人物/产品/行业、范围/平台、频率/时区、推荐数量、通知方式与enabled。编辑/暂停/恢复/删除均保留运行历史；原型通过“演示周期触发”推进，不启动真实cron。默认autoCreateProject=false；自主创建策略只作未来需显式授权的契约，不在本轮执行。

On-demand在Discovery内通过同一研究对话发起，可追加问题、补资料与调整方向，不另起自由聊天业务入口。Trend记录必须展示signal与研究的区别：信号本身没有新数据支撑时标未提供；“演示雷达触发”产生关联research run/opportunity，不直接生成项目。

机会字段：id、title/topic、discoveredAt、trigger/runId、sourceIds/原URL、domain、signal/trend/evidence、accountFit解释、reason、angles、platforms/formats、references、analysis、processingState。数值没有数据源则null并显示“未提供”；“匹配开发者受众”是定性理由不是伪造百分比。

## 用户流程

配置任务→演示一次触发→查看机会→展开来源/分析/边界→加入Inbox（同机会去重）或继续研究/进入Session。每次点击会反馈run与结果；暂停任务不能触发，但历史可读。删除采用Demo归档并可恢复，不破坏下游来源。

机会详情同时展示“为什么值得做”“可用事实”“不能推断的结论”“仍缺什么”。例如工具能力与权限边界：文档能证明接口设计，不能证明用户环境中的隐私/性能。未联网研究的Demo内容明确是预设，不伪称已搜索网页。

## Inbox数据与状态

线索支持news/article/video/image/document/idea/research，统一id/sourceUrl/opportunityId/sourceType/title/content/tags/note/capturedAt/status；只有用户明确加入才进入Inbox。原型可搜索分类、多选、编辑备注标签、归档/恢复/删除（Demo回收）与单条来源查看。

组合流程：多选→同Session资料托盘→关系分析→共同主题/互补证据/冲突/缺失→用户调整观点→统一Brief。分析不只是链接摘要：需指明哪条提供事实、哪条提供解释/案例、哪些来源相互冲突、哪些结论仍缺测试。

删除Session中的引用仅移除选中关系，不删Inbox原记录；删除Inbox已引用条目保留source tombstone与元信息，项目的确认快照仍可追溯。修改原备注不追溯改写已确认Brief。

## 技术复用与缺口

InspirationItem已有category/tags/sourceUrl/metricsSnapshot，但没有完整Opportunity/多来源关系/Inbox生命周期；TopicCandidate有推荐输出但不等于可追踪Scheduled research run。SourceMonitor service明确manual_run_once且不自动推荐。正式接入先增量定义research run与来源关系，评估现有实体/metadata，不直接复制一套推荐模型。见18本轮G-04。

## 原型验收

三触发类型各有记录；配置启停生效；未运行不生成机会；加入Inbox幂等；多源选择与原URL保留；组合后显示关系/冲突/缺口；默认绝不创建Project。测试不请求外部链接，来源以原文URL显示供查看而非自动抓取。
