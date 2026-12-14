# MS20-005 — Skill、模板与生产工作流审计

基线b41a47cf。区分“有Skill文字”“本机安装”“有执行适配”“有可验证版本”和“正式生产可选”。本轮未执行Skill、生成或联网研究。

## 五类不能混淆的对象

| 类别 | 真实实现 | 已验证边界 | 2.0处理 |
| --- | --- | --- | --- |
| DB Workspace Skill | Skill(id/workspaceId/slug/content/tags/metadata)，create/list/get/update | workspace role校验、审计；内容可变，没有SkillVersion/执行manifest | 作为prompt资料复用；需版本发布和trust/permission契约，不能直接执行content |
| 角色绑定 | VirtualTeamRoleSkill；SkillService.setVirtualTeamRoleSkills | 任务skillIds必须属于同workspace且绑定所选virtualTeamRoleId | 旧数据保留；新选择不能强制先建VirtualTeam；做兼容resolver，不新建团队UI |
| 本机文件Skill | `~/.codex/skills/kvs-videocontent-maker`等宿主安装目录 | 本机目标目录存在；不是Git依赖或云安装证明 | 安装发现与manifest验证分开，不枚举用户全部私有Skill内容，不自动安装/升级 |
| 版本化生产配方 | packages/shared productionRecipes的 github-trending-video@1.0.0 | 固定builder/validator hash、templateVersion=v2、输出角色、1800秒、automaticRetry=false；真实渲染历史证据 | 优先包裹为Skill工作流，保留原recipe ID/version与run input；不重写执行器 |
| PromptTemplate | Prisma PromptTemplate及AI Console版本API | 提示词按workspace/key/version保存，并由AiTaskRun引用；不是图文视频视觉模板 | 保留prompt版本，在Skill中引用，不拿它替代Template资产槽 |
| 原型资源/视觉模板 | workspace-resources.ts的Skill元数据、图文/视频/口播/热榜/观点模板 | 演示JSON和标签、无执行；对话为preset | 只复用分类/选择交互，正式Template registry需新契约 |

## 实际绑定与执行流

`SkillService`是文本CRUD，`LocalRuntimeService.buildTaskInputWithSkillBundle`校验role和selected Skill归属，把content、metadata、updatedAt等快照写AgentTask.input；`runtime-artifact-store.ts`在task workspace落Skill资料，CLI执行器把它作为上下文。该链不是“动态安装任意可执行Skill引擎”，而且新任务选择Skill受旧Role绑定约束。

另一路真实生产不依赖通用Skill CRUD：`createProjectMediaTask`选择typed recipe→preflight检查本Runtime capability+provider+prepared-project授权目录→preparation检查锁定文档、资源、字幕锚点和fingerprint→github-trending-recipe.ts校验本机Skill两个脚本哈希→复制准备工程→HyperFrames check/render→FFmpeg预览/QA→产物上传→审批。输入仍需准备脚本、事实、配音和完整工程；不能称从热点到成片全自动。

`ProductionDefault`保存workspace/series级revision、recipeId/version和targetPlatforms；`ProductionBatchItem`保留不可变输入快照，重试继续原根任务血缘。它们是可复用生产默认值与批次，不是通用Template配置/版本注册表。

## 已实现 / 只有接口 / 原型 / 未实现

- 有实现+历史验收：固定GitHub V2配方、准备预检、真实final/preview、结构化script/sources/QA产物、审批后交接；见production-recipes.md、P0/P1两工程证据。
- 有实现但不等于通用生产能力：workspace Skill CRUD/role绑定/快照；CLI provider适配；PromptTemplate版本。不能把API存在推断为安全自由创作引擎完成。
- 只有原型：命名模板选择、标签筛选和“选用”素材关联；不触发脚本、模型或渲染。
- 尚未实现：统一Skill manifest输入/输出/权限/trust兼容校验、不可变SkillVersion、用户Template复制与版本pin、模板插槽和目录初始化、Free Creation生成可编辑计划并受控执行、Skill-defined UI的安全扩展协议。

## 推荐最小manifest（MS20-009交付，不在本轮建新库）

```text
identity: skillId + exactVersion + manifestDigest + trust/source
compatibility: runtime/provider/capabilities + minimum protocol
inputs: schema + required project/brief/source/file references
configuration: templateId/exactVersion + overrides + resolved input digest
permissions: tools/network/file grants + allowed outputs + paid/external action gates
steps: bounded plan + explicit approval checkpoints + timeout/retry policy
outputs: existing artifact role/MIME/media/hash manifest + quality checks
```

映射优先：productionRecipes→执行manifest实例；Skill.content→prompt resource；PromptTemplate→prompt revision引用；ProductionDefault→项目配置默认值；新TemplateVersion仅承载可复用创作方法/槽位，不创建新视频项目或第二Task/Run引擎。精确pin应进入Task.input与产物metadata，更新默认值不回写历史任务。

## 风险与兼容门槛

1. 旧role强绑定与新版“无需团队”冲突：MS20-009先定义独立resolver，读取旧role bundle作兼容上下文；不要删除旧角色或修改历史input。
2. Skill内容可变，updatedAt不是不可变版本；必须冻结content/hash/manifest/template/user overrides后才创建任务。
3. CLI具有宽权限，导入Skill不自动取得trusted执行权；执行权、读取文件、联网、付费和发布分别授权，不把“可收藏Skill”当“可运行”。
4. 本地安装路径不属于server可读目录；云端不得验证用户本机路径。Runtime handshake报告能力和版本，任务执行期再验证哈希。
5. 预览是preview，成品是final_video；未来图文/音频角色需扩展而非把所有文件伪装成final_video。
6. HyperFrames固定版本通过npx执行与FFmpeg/Python外部依赖需纳入可复现工具清单；没有全部依赖时预检阻塞，不静默降级dry-run。

## 下一步可验证样例

MS20-009设计一份“既有GitHub V2”manifest与一份“Free Creation”草案；后者只生成待确认计划，不执行未声明工具。MS20-022/023完成版本pin与权限验证后，MS20-025复用原配方做真实本地切片。验收包括未知/升级不匹配manifest拒绝、历史版本仍可追溯、选模板不启动任务、任务显式确认、失败重试不重渲染已提交成果，始终无真实外发。

## 本机安装完整性只读核对

读取本机kvs-videocontent-maker的SKILL.md和两个配方脚本；builder与validator的SHA-256均匹配当前productionRecipes固定值。见[只读完整性记录](local-skill-integrity.json)。没有执行脚本，也没有验证FFmpeg/HyperFrames、工程输入或在线provider，因此只证明这两个本机文件与配方pin一致，不宣称生产就绪。
