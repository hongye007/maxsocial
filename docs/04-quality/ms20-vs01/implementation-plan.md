# MS20-VS01 实施计划

授权日期2026-11-05。基线377deab7，独立分支codex/ms20-vs01，独立worktree MaxSocial-ms20-vs01。原工作区/规划分支均保留、初始干净。

## 交付阶段与提交

1. 本计划：核对现有实现、契约和隔离环境，记录范围、风险和验证门槛。
2. Project/Source/Brief：增量ProjectSource、ProjectRevision、CommandReceipt及项目generation/指针；同域多源事务建一项目、不可变快照、并发保存与显式确认。真实API/DB和Web输入持久化、权限/并发负例及截图后独立提交。
3. Skill/Template/Runtime：固定既有github-trending-video@1.0.0及v2模板；可信版本快照、计划摘要、限Runtime/项目授权；从既有生产预检/工程检查/AgentTask启动链接入，保留claim/lease/journal/retry，禁止另写执行器。自动测试和截图后提交。
4. Artifact/FileVersion/Review：完成事务把现有已上传Artifact/Asset映射成稳定File、不可变FileVersion、StorageObject及项目引用；精确版本/依赖审阅与权限下载。保留旧模型/API的legacy行为，managed-v2不得绕过新门禁。测试和截图后提交。
5. 真实端到端验收：使用两条真实归档来源/已保存灵感和既有可信准备工程，浏览器创建/确认/生产、Runtime真实渲染、文件预览和确切版本批准；故障/权限/替代版本负例、旧回归、构建类型lint、验收记录与截图后提交。展示真实运行入口。

## 现有代码与接口

- Prisma：packages/db/prisma/schema.prisma及44个既有migration，新增迁移不编辑旧SQL。新记录遵循P2，VS01仅实现所需行为，不宣称GC/云同步/发布已完成。
- API：apps/api/src/projects/project.service.ts/project.controller.ts、local-runtime/local-runtime.service.ts、task-leases.ts、publishing/work-review.ts、managed-artifacts.ts、app.module.ts；新增project-centered服务/控制器作为薄编排，复用原生产/Runtime，非新任务系统。
- DTO：packages/shared/src/index.ts扩展受控版本化输入；旧接口未切v2对象保持兼容。
- Web：apps/web/src/lib/api/client.ts、features/projects、features/publishing既有生产/产物面板；新增真实项目工作区，不复用原型sessionStorage或预设回复冒充业务。
- Runtime：runtime-runner.ts/runtime-client.ts/github-trending-recipe.ts/prepared-project-check.ts已有执行与恢复；只扩展握手/输入/授权校验，不新建daemon。
- Electron：复用同一Web/API模型，现有Runtime桥保持；VS01不宣称新native picker、云同步、公证打包已完成。

## 数据与运行隔离

独立依赖/生成Prisma client、独立PostgreSQL数据库与产物根、独立API/Web端口；启动前检查IPv4/IPv6冲突，不中止其他进程。原库/服务/55618原型不改。只在新空库migrate deploy；旧迁移增量验证用独立基线库演练，不在用户原库迁移。私有.env不提交，外发/模型付费开关关闭；仅真实本地受信渲染开关按验收配置启用。

## 风险与决策账本

- 宽权限CLI：VS01只执行固定可信recipe，不接入任意用户Skill/自由代码；未授权不执行。
- 版本/源关系：不另建ContentBrief/CreationSession/Task/Runtime，ProjectRevision冻结Brief/Source/Skill绑定；旧ContentVersion仍为平台文案。
- 文件与数据库不是同一物理事务：复用已验证托管字节后登记FileVersion；输入未知或未上传不标verified，失败保留文件不自动GC。
- 旧API旁路：managed-v2编辑/审批/派任务使用同一守卫；暂未实现的新发布/归档路径明确阻止，不允许退回旧可变审批。
- 计划裁剪：Folder/删除GC/云适配/真正发布均非VS01准出，不伪称完整P2所有实现完成。发现与契约冲突先写decision-log，不擅自改契约。

## 验证门槛

自动：双源原子/幂等、跨workspace/viewer拒绝、Brief CAS/确认、Skill/Template pin、未确认/过期grant/版本漂移拒绝、Task/Run/Artifact lineage、exact-version review、下载SHA、重复完成/恢复不重渲染、legacy基础链回归。

浏览器：每阶段实际API持久化与刷新/项目隔离、阶段状态、生产进度、文件预览/下载/审批，1440和窄屏截图。最终真实本地render不能以Mock/dry-run代替；人工回执/平台发送总数为0。
