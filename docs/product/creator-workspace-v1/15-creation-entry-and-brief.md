# 15 — 统一创作入口、Session 与 Brief

日期：2026-11-05。基线：`8752e0c431ac44009b7f1583a5b86cac3553c95c`。状态：Phase 1.5 产品探索，待评审；非正式业务实现。以本轮统一任务书为准，旧00–11及历史原型只作证据，不覆盖。

## 两大入口与混合输入

AI Discovery负责不知道做什么；User-Initiated负责已有想法/资料。两者均可进入同一session并随时加上另一方资料，不设互斥的入口向导。讨论是交互方式，不第三个产品入口。

Start显示当前想法输入、已选线索、URL输入、文件补充、进入整理按钮。Session以资料托盘+主题/关系分析+底部连续对话为核心，Copilot按需展开；不强制三栏。资料可增、移除、替换，用户观点可修改。文件只本地读取元信息/预览，不上传；明确允许格式/大小限制与刷新后的重选说明。

## Demo Session契约（不是数据库定义）

id/workspaceId、originMode、opportunityIds、clueIds、externalRefs、uploads metadata、userIdeas、messages、analysis（主题/事实/冲突/缺失）、direction、briefVersions/currentBriefId、confirmedRevision、projectId。每个引用有sourceId而非仅拼进长文本。

“重新分析”基于当前资料revision产生新analysis，原分析仍可在活动中追溯；删除资料使原Brief确认失效，不能继续用原确认创建Project。多轮问答不清空资料/草稿。演示只本地存储，预设分析明确Demo。

## 统一14字段Brief

主题、目标、受众、核心观点、参考线索、原始来源、事实依据、内容角度、结构、推荐平台、表现形式、资源、用户确认决策、待确认事项。参考/原始来源来自选中资料ID+URL快照，不让AI自行捏造引用。

生成→可编辑字段→保存为新Brief版本→比较旧/新→明确勾选核对及确认→创建/关联Project。AI建议的重要决策默认“待确认”；用户确认记录保存revision、sourceRevision、时间和Demo操作者。编辑后必须重新确认；旧版本只读。比较显示字段差异，不只是v1/v2标签。

Brief生成不等于确认，确认不等于生产批准。资源估计用文字“需要已有配音、字幕、截图和字体”，没有报价不伪造成本数字。

## 转成唯一项目

创建按钮要求当前Brief已确认、sourceRevision一致，使用同一request intent；Demo中多次点击返回同一projectId，不重建第二个体系。Project保存sourceIds/opportunityIds/sessionId、briefVersion及确认记录引用，后续Task/Artifact继承版本关联。回Session继续编辑不会篡改已生产任务的input snapshot。

现有createWorkFromInspiration只处理单inspiration，from-agent只带有限上下文；不能把它们直接当完整多源转换接口。正式方案优先扩展现有Topic→ContentProject事务，补多源快照、幂等与确认校验。是否落独立Session/Brief修订表需ADR；本轮只Demo类型，见18的G-05/G-06。

## 连续上下文

确认项目后仍可回看输入资料、研究与讨论；Studio中的Plan展示相同Brief版本，Discover展示相同来源，Create任务关联同一Project与输入快照，Review按当前产物/脚本审阅。项目切换不允许消息、任务、草稿串线。

## 异常

无输入阻止分析；无已生成Brief阻止确认；改资料/Brief使确认过时；文件超限/无效URL就地报错；重复创建不增项目；存储失败给警告且不显示已持久；已归档项目只读。原型不将sessionStorage持久性当生产数据库保障。
