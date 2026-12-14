# 七契约交叉校验与实施验收包

状态：设计静态校验，非业务验收通过。版本ms20-domain.v1，设计输入ac6a122d。统一权威为[总纲](00-unified-domain-contract.md)与[API总表JSON](api-contracts.json)；局部契约引用相同ID/摘要/状态/权限，不各自定义不同接口。

## 交叉场景（均为待实现的测试规格）

| 场景ID | 跨契约输入/竞态 | 必须一致的结果 | 对应AC/不变量 |
| --- | --- | --- | --- |
| X01 | 两灵感并发创建，HTTP响应丢失，再同key提交 | 一个Project、两个Source快照、一个draft；无Task | AC007-01 / INV-01,11 |
| X02 | 全局对话同时用于A/B项目，随后继续聊天 | 显式消息snapshot导入、各自新primary thread；不共享provider session | AC007-03, AC011-07 / INV-01,03 |
| X03 | AI建议基于rev1，用户已保存rev2再应用 | 409 stale，保留草稿/建议；不覆盖confirmed或伪造确认 | AC007-04, AC006-05 / INV-02,03 |
| X04 | 用户确认rev2，同时另人替换来源/文件 | generation或contextDigest冲突，task不能冻结混合输入 | AC007-05, AC010-01 / INV-04 |
| X05 | File被A/B共享，A点击删除 | 只能detach A ref；B/hash不变，release/archive pin仍在 | AC008-01 / INV-08 |
| X06 | 新FileVersion与GC/新增ref并发 | 对象同锁、deleting fence后拒绝新ref，已commit ref阻止delete | AC008-04 / INV-08,10 |
| X07 | Range下载/短期URL未过期时GC | accessLeaseUntil保护；不删正在读取对象 | AC011-09, AC008-06 / INV-08 |
| X08 | Asset旧批准，文件v2新头，旧发布包仍pin v1 | 历史批准和v1包不漂移，新候选需确切审阅；旧包发送是否允许按当前策略显式处理 | AC008-02, AC010-05 / INV-06,07 |
| X09 | 相同字节不同sources或生产输入 | 可共享StorageObject但保留不同provenance/版本，批准不能跨project/context自动复用 | AC008-07, AC010-05 / INV-02,06 |
| X10 | 收藏用户Skill后立即运行未授权工具 | 不执行，untrusted/data_only或UNSUPPORTED_ISOLATION | AC009-01,03 / INV-09 |
| X11 | Template升级/改slot，同时旧Task排队 | 旧Task仍固定版本；新配置需新revision/plan/grant | AC009-02, AC010-03 / INV-04 |
| X12 | admin允许render但本机用户未授权工程目录 | readiness blocked，无任意path读取；两层授权取交集 | AC009-04, AC011-03 / INV-09 |
| X13 | Runtime旧协议不识别v2 manifest | 不领取v2；legacy任务仍按可信旧协议可运行 | AC010-06 / INV-05,12 |
| X14 | render完成upload提交但响应丢失 | computed checkpoint重交付原Artifact/Version，render次数1 | AC010-02 / INV-05,10,11 |
| X15 | lease到期且checkpoint=executing/结果未知 | interrupted+人工确认restart，不自动重新生成 | AC010-03, AC011-08 / INV-05 |
| X16 | 同run finalization恢复与显式successor竞争 | 同task锁唯一获胜，successor存在fence旧run；不两条链都改当前资格 | AC010-01,02 / INV-05 |
| X17 | Grant撤销/Runtime禁用发生在计算与upload之间 | 控制请求被拒/取消，字节留本地历史，不completed/不自动批准 | AC009-04, AC010-04 / INV-03,05,09 |
| X18 | 用户approve时输入/输出在另一标签页已改变 | expectedContextDigest或exact version冲突，旧审批保留新资格unreviewed | AC010-05, AC006-05 / INV-06 |
| X19 | review revoke与freeze/send并发 | project/subject/package锁决胜，撤销后禁止新send；已发未知保留人工核对 | AC006-02, AC010-05 / INV-06,07 |
| X20 | YouTube成功、TikTok失败/取消、有人想减少requiredTargets | partial不改成published；改目标需新确认/新frozen包 | AC006-02 / INV-07 |
| X21 | archive/GC/备份pin和restore并发 | Archive revision pin精确版本；GC不删恢复所需字节；缺件blocked | AC008-04,05, AC012-02 / INV-08,10 |
| X22 | 本地编辑v1，server已v2，桌面恢复上传 | CAS conflict，保存双方，新版或fork显式选择，批准不继承 | AC011-06, AC008-03 / INV-02,06 |
| X23 | iframe/renderer诱导runtime:setup向恶意API提交session | origin/main-frame/schema拒绝；token不传恶意origin/日志 | AC011-01,02 / INV-09 |
| X24 | source file://或旧input字节未包含备份 | 标unmanaged/local_only/backup_incomplete，不谎报可发布或完整恢复 | AC012-03,07 / INV-10 |
| X25 | 原API approve/variant编辑/delete命中managed-v2 | 同命令服务校验或UPGRADE_REQUIRED，不能绕过version/grant/pin | AC012-05 / INV-12 |
| X26 | backfill/切换后崩溃重跑 | oldID映射幂等，新记录保留；回退兼容读不删新写，不重放外发 | AC012-01,04,06 / INV-05,11,12 |
| X27 | 无权限用户复用他人receipt key或下载URL | 重验当前权限/subject/method/ref；不返回曾可见但现被撤销对象 | AC008-06, AC011-04 / INV-01,11 |

## 已统一处理的设计冲突

| 冲突 | 统一决策 |
| --- | --- |
| 旧ContentVersion只有平台文案，蓝图要求Brief版本 | 一种ProjectRevision承载Brief/决策/来源/Skill；不误用文案版本也不增ContentBrief平行真相 |
| 旧Asset单projectId，蓝图要求跨项目共享 | FileReference桥接，Asset保持素材语义；存储dedup不提供访问权限 |
| 审批不可改与“新版本失效”容易冲突 | 旧决定不可变，当前eligibility按版本+依赖重算；revoke追加，不篡改旧记录 |
| 已冻结包需历史可下载，当前内容又可继续编辑 | 包pin固定版本，当前发送门禁重验；新稿不改历史发布结果，也不自动允许旧包发送 |
| Artifact完成需要导入文件，lease事务可能锁序倒置 | T09先非锁读取task归属，再按project→file/object→task锁序短事务提交；lease/event保持task-only，不持task锁再反向拿project |
| JSON来源选择无法直接FK约束 | ProjectRevision.sourceIds是不可变快照，服务同事务验证并规划deferred约束触发器校验project/workspace；ProjectSource本身不做常规hard-delete |
| 新任务跨域输入不能只靠JSON字符串引用 | AgentTask增量nullable projectRevisionId/capabilityGrantId FK与inputDigest，和input.contractV2双向校验；不是新Task实体 |
| 任意Skill声明权限与宽权限CLI不等价 | V1可信固定recipe可用，用户Skill仅资料；无强制隔离executor时拒绝受限任意代码，不能靠prompt当沙箱 |
| Cloud同步可能复制一套本地项目DB | server metadata唯一；Desktop cache/journal只传输，冲突通过版本CAS，不最后写入覆盖 |
| 泛化文件owner指针易产生悬空引用 | 闭集owner、exactly-one FK、same-workspace约束；release/archive refs由系统产生，不接受用户造pin |
| partial published与取消目标分母 | 固定requiredTargets，取消不是成功；目标变更是新确认/新freeze |
| 历史批准证据不完整 | 保留legacy状态，v2以pending_reconfirmation隔离；不默认新增approve |

## 首个实施切片绑定

MS20-VS01沿用审计方案：双真实InspirationItem→一个Project和confirmed ProjectRevision→固定GitHub V2 SkillVersion/Template pin→显式plan/grant→既有Runtime真实一次生产→AgentArtifact/托管FileVersion→精确人工审批。涉及007/008/009/010/011共同字段，不要求先完成七平台采集或Free Creation引擎。

VS01测试必须至少X01/X03/X04/X08/X10–X18/X25；文件共享/GC/独立还原的X05–X07/X21–X24是File System扩展和012演练准出门槛，不能因VS01尚不启用GC而宣称它们通过。MS20-029以后再启用新发布切片，X19/X20属于该切片必验，**本轮不执行任何这些业务测试**。

## 本阶段交付检查与实现边界

- 七文档均有ERD、状态机、API ID、权限/异常、兼容、AC；API IDs归入统一catalog。
- 13种拟增记录、现有字段增量、JSON快照与FK边界在总纲/012一致；不产Prisma或SQL。
- 状态枚举、role集合、digest算法、generation/confirmed revision含义、retry/finalization与grant撤销口径共用一份规范。
- 本轮验证文档链接、所有API ID/AC引用、依赖无环、源码SHA不变和docs-only diff，结果另存design-validation.json。
- 尚未实施：任何新实体/约束/API/IPC/权限变化/同步/GC/迁移，以及对应AC。现有历史P0/P1/desktop通过不代表新契约已通过实现验收。

## 评审待决策与推荐默认

1. 新增13记录及nullable FK预算：推荐采用以上最小职责分离，不删旧表；如合并表须保持pin/版本不可变和唯一约束。
2. 默认trash30天、staging24小时、已发布/归档/审计不自动清理：推荐先保守，实际配额和法务保留规则另行配置，不写生产参数。
3. Editor可审阅/准备，但v2实际发送和published证据仅O/A/P：推荐收紧，legacy兼容边界须产品确认。
4. V1只执行可信固定recipe；任意导入Skill默认data_only：推荐作为安全准入，而非为按期交付开放宽权限。
5. Cloud/Local首版managed-local，统一adapter；签名公证/后台常驻/云同步后续分步实现，不影响Web相同领域ID。

这些是显式产品/工程评审点，不是“默认已获上线批准”。本轮提交设计后停止。
