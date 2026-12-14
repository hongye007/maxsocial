# 13 — 全局信息架构与页面职责

日期：2026-11-05。基线：`8752e0c431ac44009b7f1583a5b86cac3553c95c`。状态：Phase 1.5 产品探索，待评审；非正式业务实现。以本轮统一任务书为准，旧00–11及历史原型只作证据，不覆盖。

## 全局导航

| 页面 | 原型slug | 职责与关键内容 | 下一步与既有复用 |
| --- | --- | --- | --- |
| Creator Home | home | 继续项目、待确认、AI任务、待审、计划、新发现、最近活动/表现 | nextAction进同项目；复用dashboard/inventory/jobs/notifications，不做统计大屏 |
| AI Discovery | discovery | 定时任务、主动研究、热点触发、机会、历史、关注、通知 | 机会详情→Inbox/Session；复用趋势/灵感/推荐但调度需新契约 |
| Inspiration Inbox | inbox | 单/多选、来源、分类标签、备注、归档删除、组合 | 多条进入同Session；复用InspirationItem，关联/生命周期欠缺 |
| Start Creating | start | 两入口解释，想法/已选线索/外链/文件混合 | 继续同Session，不把研究聊天单列入口 |
| Creation Session | session | 资料托盘、关系/冲突、对话、当前方向、Brief生成 | 尚未正式生产，允许增删替换，不自动建项目 |
| Content Brief | brief | 14字段、版本比较、未确认事项、确认 | 一个确认意图只创建/关联一个Project，返回不会重复创建 |
| My Projects | projects | 来源/时间、搜索分类、归档/恢复、下一步 | 同ID进入Studio；不由布局创建新项目体系 |
| Creator Studio | baseline / variant-a / variant-b | 同Project五阶段和按需Canvas | A/B不同布局，共同数据与操作；历史版另保留 |
| Asset Library | assets | Global/Project切换、来源/角色、预览、引用 | 引用保持原资产来源，不把文件复制当血缘 |
| AI Team | team | Profile、工具能力、Runtime、历史任务/会话 | 管理入口，不要求日常创作离开Studio |
| Publishing Calendar | calendar | 同job/platform时间/状态、失败与项目 | 内容plannedFor与发布scheduledFor分开 |
| Publishing & Analytics | publishing | 任务记录、缺失指标、复盘与下一轮建议 | 展示模拟交接与真实发布分离；复用metric/feedback链 |
| Workspace & Settings | settings | 成员、频道、权限、安全、偏好、系统 | 原型不录凭证；正式管理能力保留 |

原型导航与Studio选项共享一个状态容器。额外模块以可读真实结构+必要Demo交互呈现；不是所有管理后台都本轮重做。

## 身份与返回

所有路由在独立原型工程下：`/prototypes/creator-studio/{slug}`。Studio query为`project=demo-agent-workflow`或隔离测试project，stage取discover/plan/create/review/publish-learn。来源、Session、Brief和Project均持有明确ID，不能依赖“第一个条目”。在比较条切方案只切layout，不换project、脚本版本或会话。

从Discovery/Inbox进入Start/Session可继续补充混合资料；既有Session继续而非重建。Project创建后Session显示已关联项目，可回到原材料；Brief再修改后必须重新确认，已执行任务持有旧快照不被篡改。

## 页面职责边界

Trend Radar不做创作决策；Discovery不自动投产；Inbox不自动生成正式Project；Session不冒充ContentProject；Brief确认不是内容审阅；Review批准不是发布成功；任务中心只管理执行，不替代项目工作空间。Copilot在每个上下文可用，AI Team仅管理能力。

## 布局实验

Baseline比较版：左Workflow+Assets、中央Canvas、右折叠Copilot、底部任务条。A：上方阶段带、最大化Canvas，素材drawer与任务drawer分别请求才打开。B：阶段执行列+交付物工作区，当前工具与确认上下文直接关联，Copilot仍为按需面板。Session采用资料托盘+Brief/主题工作区+底部讨论，不机械三栏。

## 状态策略

同tab跨页、方案切换与刷新保留版本化Demo sessionStorage；“重置Demo”明确清空。上传只保留本机元信息与本tab blob预览，刷新后如bytes不可恢复标“需重新选择文件”，不假称持久存储。项目隔离、工作区边界是原型模拟，不等同后端RBAC验收。
