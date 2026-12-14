# VS01 阶段四：真实产物、文件版本与精确审批

2026-11-06，独立本地验收库，47 项增量迁移在空库完整重建。未修改历史迁移。

现有 Runtime 执行固定 github-trending-video@1.0.0 / v2 HyperFrames 真实渲染，非 dry-run。同一任务产生 script、sources、qa_report、preview、final_video 五份结构化产物；成片 19,954,292 bytes、约 66 秒。输入为 2026-11-04 的真实归档来源和已准备工程，不冒充即时热榜。

原 AgentArtifact 上传校验与完成事务复用：完成时原子建立 File、不可变 FileVersion、StorageObject 和项目范围 FileReference。来源、固定配方、Task、Run 和 ProjectRevision 均保留。FileVersion 不可原位修改。没有重新建设存储引擎或 Runtime。

真实浏览器完成视频播放、版本预览和精确版本审批；API 下载 SHA-256 与入库值一致，Range 返回 206；viewer、错误哈希、将预览当成成品审批均被拒绝。ReviewDecision 指向确切 FileVersion，并校验当前上下文和依赖摘要。旧批量派发和旧运营字段修改不能绕过新版契约。430px 表单溢出已修复。

验收脚本首次在渲染成功后的测试账号字段处失败；修复后复用同一已完成任务继续验证，没有重新渲染。机器记录中的 verificationDurationSeconds 仅为复核时长。截图和记录见 evidence/stage4-*；自动化 scripts/smoke-ms20-files.mts。

API 单测、API build/lint、Web typecheck/lint 通过。生产目录和密钥不进入文档或响应。发布、付费模型和外部发送均为零。

本阶段仅交付项目产物版本及项目内授权访问；完整文件夹、跨项目共享、删除/垃圾回收、云同步仍按后续任务实现，不描述为已实现。阶段五继续验证新版本审批失效和故障恢复闭环。
