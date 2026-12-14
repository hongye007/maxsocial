# 12 — 整体产品重设计策略

日期：2026-11-05。基线：`8752e0c431ac44009b7f1583a5b86cac3553c95c`。状态：Phase 1.5 产品探索，待评审；非正式业务实现。以本轮统一任务书为准，旧00–11及历史原型只作证据，不覆盖。

## 审计结论：先事实，后设计

已读取00–11文档、原型README/ACCEPTANCE、状态/页面/演示脚本、已有截图与acceptance.json；复核Schema、recommendation controller/service、项目编辑/production入口、Runtime claim/lease/交付与review snapshot。原型既有文件的SHA-256在本轮开始建立清单，收尾逐项对照。审计时未改正式文件。随后用户追加Global Productization任务，明确授权必要的正式展示层和公共组件治理；最终仅四个已有Web文件涉及根Provider、开发入口可见性与文案，未改变业务执行。

| 类别 | 实际能力 | 证据与边界 |
| --- | --- | --- |
| A 真实实现并有测试 | ContentProject/Variant/Version、AgentTask/Run/Artifact、Asset、预检/真渲染/租约恢复/审批/包/手工交接/指标反馈 | `packages/db/prisma/schema.prisma`；`projects/project.service.ts`、`publishing/work-review.ts`、`runtime-runner.ts`；既有P0/P1/desktop acceptance。不是本轮重新实发验证 |
| B 有能力但未统一集成 | InspirationItem、TopicCandidate、ContentSourceMonitor手动执行、趋势导入、AiTaskRun、平台适配、独立编辑页/队列 | `recommendations/recommendation.controller.ts`/service 的manual_run_once；没有定时外部研究、自动热点触发的证明 |
| C 既有原型模拟 | 单页脚本自动保存、预设聊天、内存任务/审批/平台状态 | `prototypes/creator-studio/src/creator-studio.tsx`、原acceptance.json；只在页面内存，不具备正式版本/幂等协议 |
| D 产品规划 | 全局Discovery Center、灵感组合、Creation Session、统一Brief、多模式Studio、全局资产库 | 原设计不能作为实现证据；新原型全部标Demo |
| E 新技术能力 | 定时/事件研究编排、来源关系、session转换、结构化Brief确认/版本、受控结果应用契约、全局素材访问 | 见18的G登记；不因产品名就建立新表，不在本轮改生产Schema |

## 设计决策及原因

- 两大入口而非多个聊天产品：Discovery负责找机会，User-Initiated负责已有想法/资料；都进入同一Creation Session。研究聊天、自由聊天只是当前上下文中的交互方式。
- Trend Radar采集信号→Discovery解释/研究→Inbox管理线索→Session组合/形成Brief→用户确认→唯一ContentProject。这样既保留现有灵感/Topic链，也不把所有“收藏”立即变成生产项目。
- 保留完整历史Baseline，再做共享状态三方案：共同数据、相同按钮和门禁，变化的是空间与工作组织。旧Baseline不被重写成新实验。
- A强调画布与模式切换，Workflow轻量，素材与任务按需；B把阶段任务、交付物与待确认放在执行页主轴。B仍默认关闭右Copilot，不把AI-Native误解为聊天占满屏。
- 不做C：先用A/B真实路径检查融合价值，不用第四套皮肤增加比较噪声。最终建议可取B的任务交付机制而保留A画布，但不宣称第三原型已实现。
- 所有建议/自动检查/人工确认分层。任务完成、包就绪、交接中、平台发布是独立状态；无源数据的热度/匹配度显示“未提供”，不打虚构分数。

## 共享演示闭环

Demo Scheduled/On-demand/Trend三个发现模式→Opportunity→Inbox多选新闻/分析/视频/观点→Session混合输入/讨论/组合→14字段Brief编辑与版本/确认→同项目Studio五阶段与五种Canvas→Copilot建议比较/应用/撤销→多任务失败/取消/重试/恢复→Review三类检查→两平台交接。所有状态只写隔离Demo浏览器存储，生产请求为零。

核心参考项目统一为《给 Agent 补能力：记忆、桌面、工作区与本地推理》，使用2026-11-04归档资料。新闻线索是清晰标注的Demo编辑线索，不假称发生了未核实的产品发布。音频只复用已存档本地配音，不新合成。

## 视觉与范围

Refined Professional不变：暖白、浅灰、少量现有绿色、均衡密度、轻动效；不沿用固定三栏作为所有场景答案。暗色作为token层可切换演示，正式全组件暗色认证另验。参考Linear的信息层级、Notion的连续工作、Descript的镜头/脚本关联思想，不复制产品源码或品牌界面。

重设计仅在新隔离原型与12–19文档工作；追加的全站产品化范围另见docs/product/productization-audit.md及productization-acceptance.md，允许正式展示层接入统一环境与文案。不提交、不推送、不合并、不部署、无真实Agent/付费/生成/发布。先产品逻辑，再组件布局，再比较与验收。
