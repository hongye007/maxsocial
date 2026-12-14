# VS01阶段三：固定Skill/Template与现有Runtime

日期2026-11-06，隔离环境。新增增量版本/授权模型，不更改旧迁移或重建Runtime。

- 用户选用固定github-trending-video@1.0.0、template v2后创建新ProjectRevision，再显式确认；保存真实SkillVersion/TemplateVersion及manifest/配置hash，数据库拒绝原位改版本。
- 既有Runtime实际执行工程准备检查，以成功任务ID作opaque handle；生产计划核对同项目、同Runtime、指纹、TTL、能力/provider。Web新入口不提供任意本机路径。
- 明确内部渲染授权后通过原content-project-media-tasks创建真实AgentTask，Task绑定revision/grant/input digest；重复请求返回同任务。撤销授权取消排队任务，后续启动被fence。
- 旧媒体派发和通用AgentTask不能绕过managed-v2确认/授权；原legacy项目逻辑保留。Runtime握手增加creator_contract_v1，旧Runtime不能领取新协议任务。
- API原单测、新digest测试、Runtime全部单测、类型和lint通过；浏览器实际计划检查与固定版本截图见[evidence/stage3-skill-runtime.png](evidence/stage3-skill-runtime.png)，机器记录[evidence/stage3-acceptance.json](evidence/stage3-acceptance.json)。

自动化：scripts/smoke-ms20-execution.mts。准备阶段确有本机代码/资源检查，但本阶段排队生产被主动撤销，未渲染；最终真实成片验收仍待阶段五。所有对外发布和付费模型调用为零。
