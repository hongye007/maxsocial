# MS20-009 — Skill/Template与执行授权契约

**状态：设计完成、待评审，未实现。** 依赖005/007/010。当前Skill是可变prompt记录，角色绑定存在；typed `github-trending-video@1.0.0` recipe可真实执行；通用manifest/Template版本及grant尚未实现。不得把本设计描述成通用Skill引擎已上线。

## 实体关系与版本pin

```mermaid
erDiagram
 Workspace ||--o{ Skill : existing_identity
 Skill ||--o{ SkillVersion : published_manifest
 Skill ||--o{ Template : creative_approach
 Template ||--o{ TemplateVersion : immutable_version
 SkillVersion ||--o{ TemplateVersion : exact_compatibility
 ProjectRevision }o--o| SkillVersion : selected
 ProjectRevision }o--o| TemplateVersion : selected
 AgentTask }o--|| ProjectRevision : frozen_input
 CapabilityGrant }o--|| AgentRuntime : bounds_executor
 CapabilityGrant }o--|| ContentProject : bounds_project
 AgentTask }o--o| CapabilityGrant : execution_authority
```

- Skill E保留workspace/slug/content，不重命名旧表；SkillVersion N包含id/workspaceId/skillId/version/manifest/promptSnapshot/manifestDigest/status/trust/author/createdAt/publishedAt/revokedAt?，唯一(skillId,version)，发布后内容不可变。revocation只撤执行资格，不删除旧版本。
- Template N为workspace/skillId/name/owner/sourceTemplateVersionId?身份；TemplateVersion N为id/templateId/version/skillVersionId/configSchema/defaults/slots/qualityRules/digest/publishedAt/createdBy，唯一(templateId,version)。第一版只兼容一个确切SkillVersion，避免运行时自动解析semver导致漂移。
- ProjectRevision保存已选skillVersionId/templateVersionId、显式overrides和fileBindings；Task.input冻结resolved结果和digest。更新ProductionDefault只影响新draft，不回写旧ProjectRevision、任务或文件。
- CapabilityGrant N：id/workspaceId/projectId/subjectUserId/runtimeId/planDigest/operations/resources/limits/issuedBy/expiresAt/revision/status/revokedAt/reason；operations来自闭集，不存任意命令字符串或全磁盘path。本机handle必须device-bound且已由用户授予。执行ticket只是这个记录的短时验证形式，不另建执行引擎。

## manifest契约

```json
{
  "schemaVersion":"ms20.skill.v1",
  "skillId":"builtin.github-trending-video",
  "version":"1.0.0",
  "trust":"approved_builtin",
  "executor":{"adapter":"existing_recipe","recipeId":"github-trending-video","recipeVersion":"1.0.0"},
  "inputs":{"required":["confirmedBrief","preparedProjectHandle"],"fileRoles":["script","sources","voiceover"]},
  "capabilities":["render"],
  "permissions":{"tools":["recipe.render"],"files":["read_bound_inputs","write_task_outputs"],"network":[],"paidCalls":false,"externalSend":false},
  "checkpoints":["plan_confirm","final_review"],
  "outputs":{"requiredRoles":["preview","final_video"],"additionalRoles":["script","sources","qa_report"]},
  "retry":{"automatic":false,"timeoutSeconds":1800},
  "implementationPin":{"builderSha256":"from-existing-registry","validatorSha256":"from-existing-registry","templateVersion":"v2"}
}
```

示例说明结构，不是可导入的真实manifest：hash字段占位必须由registry取实际64位hash后校验，客户不能通过指定trust提升自己。现有固定脚本hash及HyperFrames版本不改变。输入中的voiceover等为准备工程已含资源要求，不暗示当前Skill自动生成这些资源。

Template配置示例：`{skillVersionId,durationPolicy:"from_locked_audio",ratio:"3:4",language:"zh-CN",style:"v2",slots:{script:versionId,sources:versionId,voice:versionId},platforms:["youtube","tiktok"]}`；真正模板支持范围必须通过Skill schema，不能选平台名称就自动满足平台比例/时长规则。官方版本不可改，用户复制到新的Template身份；模板只能缩减Skill权限和required schema，不得注入shell、JS、远程插件或任意iframe绕过公共审核。

Free Creation设计实例：`executor.adapter=bounded_plan`，输入自然语言、已授权源/文件；输出`proposed_plan`、required inputs/tool permissions/questions；默认network/paid/send均false。规划任务本身如需模型必须另有明确模型调用授权；“生成计划”不自动授权计划执行。计划转换Task前必须再次resolve、确认和grant；不能把任意模型建议tool names直接执行。

## 状态机

```mermaid
stateDiagram-v2
 state SkillPublication {
  draft --> published: manifest validation and admin trust review
  published --> deprecated: stop default selection
  published --> revoked: unsafe version
 }
 state ExecutionPermission {
  proposed_plan --> awaiting_confirmation: valid schema and inputs
  awaiting_confirmation --> authorized: human confirm and policy intersection
  authorized --> running: existing task claim
  authorized --> expired
  authorized --> revoked
  running --> revoked: request cancel, fence effects
 }
```

已published的manifest内容不修改；deprecated不影响已pin且仍安全的任务，revoked阻止新claim并取消活动授权。revoked后的既有成品和发布证据保留，不自动“删掉危险Skill所有产物”；未发送包标blocker，是否已发布通知人工核对。

## 接口契约

**K01–K06、T01/T11**及共用F01/F08、P03/P04。K06先建用户Template身份（可显式复制有权版本），K02发布精确新版本；POST /skills既有CRUD继续可用，但不是可信发布操作。K01只有O/A发布执行版本；用户prompt仍按旧权限保存为资料，不因source字段变builtin就可执行。

K03 resolve返回无副作用`ExecutionPlan={projectId,confirmedRevisionId,productionDigest,skillVersionId,templateVersionId,manifestDigest,resolvedConfig,fileVersionIds,runtimeId,requiredPermissions,blockers,planDigest,expiresAt}`；没有新Task、grant或付费调用。校验文件可读/媒体类型/许可、recipe兼容、准备工程fingerprint、provider与Runtime能力；缺失逐项返回，不创建伪完成。

K04 grant输入planDigest、操作/资源上限、runtime/项目/handle及明确用户确认。服务端重读plan与policy，授予集合为请求∩Skill声明∩workspace policy∩用户角色∩本机授权，任何必需权限缺失则拒绝，不静默以更弱plan执行。最大时效默认24小时，可小于；启动授权票据5分钟内绑定task/claimed run；每次lease/受控工具/上传/完成在线验证记录，不能靠到期前签出的票据永久绕过撤销。

K05撤销：本人可撤销自己的grant，O/A可撤销本workspace任意grant；事务内改status/revision、记录audit，对活动任务发cancel_requested。网络断开无法即时杀远端进程时lease/watchdog到期停止；保留明确“撤销请求已生效，停止待确认”而不是声称瞬时停止。过期后不得续租，允许保留本地computed字节但新授权前不导入成有效交付。

## Skill执行安全边界

基线CLI有danger-full-access/bypassPermissions。**V1只允许固定已批准内置recipe进入可信本地执行域**，本机用户对其授予专用准备工程目录和task输出目录；这些工具仍不是内核隔离沙箱，UI和设计必须说清可用边界。现有recipe的npx依赖拉取不等于任意内容network权限：实现阶段须预装锁定工具，或单独展示tool_bootstrap网络授权；未满足就RuntimeNotReady，不临时放开所有网络。

用户导入Skill默认untrusted/data_only：可预览/收藏/配置，不获得执行。没有能强制实施所声明工具/文件/network权限的executor时，拒绝执行UNSUPPORTED_ISOLATION。不能把prompt写“不要联网”或grant白名单当OS层隔离证明；受限执行器/云沙箱是未来能力，不能借此次契约重建Runtime。

Runtime bearer不是workspace admin；Skill不能调用review.approve/publish.send/delete永久/credential.set。本地文件handle需要设备用户手势授予，server admin不替代；native pick不是把renderer传入path送shell。退出/撤销/超时行为与010/011一致。

## 兼容与异常

旧VirtualTeamRoleSkill只作为legacy resolver上下文读取：既有任务input.skillBundle保留；新项目可直接选SkillVersion，不需role。旧mutable Skill更新不影响已发布版本；新执行pin由immutable manifest派生，不信任updatedAt。

MANIFEST_INVALID422、VERSION_EXISTS409、GRANT_DENIED403、GRANT_REVOKED403、UNSUPPORTED_ISOLATION422、RUNTIME_NOT_READY503或resolve blockers；plan过期/配置变化409需重新resolve。Template改file slot/资源/ratio等改变productionDigest，旧grant不适用；纯默认名称不改变已pin版本。重试checkpoint不允许借用新Skill版本偷换输入。

## 验收标准（待实现）

- **AC009-01**：导入Skill/复制Template/resolve均不触发执行或收费；Free Creation输出计划不自动派生产。
- **AC009-02**：版本pin后升级Skill/defaults不改变旧task/hash；权限增加必须新manifest+新用户确认。
- **AC009-03**：untrusted脚本、任意shell/network、路径越界和无隔离执行器全部阻止，不以prompt自律替代。
- **AC009-04**：双层用户/设备授权及workspace policy取交集；撤销后旧ticket/续租/产物完成被拒绝或安全停止。
- **AC009-05**：existing GitHub recipe经adapter使用相同ID/hash/Runtime与产物契约，无第二任务系统。
- **AC009-06**：新选择不要求VirtualTeam；旧role和Skill bundle历史可追溯，模板不能覆盖官方版。

与007共用revision，008共用精确file bindings与rights，010共用task input和grant fencing，011定义真实可实施的本机边界，012保留legacy Skill数据并分级回填。

resolvedConfiguration只允许非秘密参数和credential reference IDs；manifest/schema必须将secret字段标为引用，不接收API key明文进ProjectRevision/Task/Audit/File。provider真正凭据沿用现有服务/Runtime受保护配置解析，grant仅限声明的provider用途，不返回secret。
