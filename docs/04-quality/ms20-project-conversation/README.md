# 项目消息与 Brief 编辑契约切片

2026-11-06，基于 f175c88f。实现真实消息持久化与 Brief 字段，恢复原 MaxSocial 品牌图标。

- 复用 AgentConversation/AgentConversationMessage，增量增加 projectId、clientMessageId 与同域/不可换绑数据库守卫，不新建聊天模型或 Runtime。
- 第一次保存消息在项目锁内建立 primary conversation，受控指针写入 stageMetadata。用户角色固定 user；不可提交 assistant/system；消息绑定当前 baseRevisionId 与 actor。
- workspace/编辑角色校验、持久幂等收据、clientMessageId 唯一；重复并发一条消息，异内容冲突。旧消息接口和通用执行不能绕过项目契约。
- Web 工作区提供保存项目消息，刷新恢复、切换项目隔离。读取最近 100 条消息；分页、全局聊天导入、受控 AI 回复/结构化建议/应用与撤销尚未完成。不得把本切片称为 MS20-017 全部完成。
- 无默认可用模型时，沿用 AgentProfile 保存未配置的项目助手身份，不创建已配置的虚假执行器。现有受信配方生产入口仍使用既有授权与 Runtime。
- Brief 新增 successSignal、resourceNeeds，并开放 outline、constraints、openQuestions、format、language 编辑；保存为后继版本。完整 deadline/timezone/facts 及结构化建议应用仍待后续实施，不能宣称 MS20-015 全部完成。
- 左上角使用原 public/maxsocial-icon.png，移除替代字母 M，布局不变。

自动化 scripts/smoke-ms20-project-conversation.mts：消息重复请求、角色伪造、旧接口绕过、viewer/跨域、数据库不可换绑、浏览器保存刷新、Brief 字段版本化、375px 无溢出均通过。API build/lint/tests、Web build/typecheck/lint/tests 通过。截图与机器记录见 evidence/。

新增迁移只应用于当前独立验收库；用户原库、原工作树未修改。没有模型调用、部署或外部发布。当前本地 Web/API 已更新，55632 可访问。
