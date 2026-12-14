# 09 — AI Copilot 交互与受控工具

状态：产品与交互设计提案，待产品评审；不是已实现或已运行验收的功能说明。日期：2026-11-05。基线：`codex/local-runtime-foundation` / `5b9d917030daa687c1f3e7dee1bf19a590203a32`；开始时工作区干净。依据：Phase 0 文档 00–05。

## 角色与约束（CP-01）

一个项目一个前台主Agent，后台复用现有Runtime/provider执行能力。用户表达目标、核对建议与结果；工具执行具体任务。V1不要求多Agent自治、子任务DAG或自动接力，不把多个Profile卡片当协作系统。

Copilot是可折叠右侧面板，**首次打开项目、刷新/重启后默认收起**；同一已挂载Studio内切stage可保留用户手动展开状态，进入另一project则收起。打开状态不跨项目/设备同步。收起不取消任务、不丢本tab输入草稿、不把错误仅藏在聊天里。

## 入口、打开、关闭（CP-02）

| 事件 | 行为 | 焦点 / 通知 |
| --- | --- | --- |
| 顶部“Copilot”按钮 | 展开面板；docked或overlay取10断点 | 明确用户操作才聚焦面板标题/输入；读屏报项目名 |
| Canvas“让AI协助修改” | 显式打开，载入所选资源范围和动作意图 | 不自动发送；输入框显示“针对YouTube文案vX” |
| 无需确认的任务事件 | 更新Canvas任务条、已有面板会话状态 | 收起时入口显示状态计数，不自动展开或播报每条日志 |
| 需要确认的建议 | 入口“1项待确认”，Canvas活动条可打开 | 不弹出遮挡正文的模态、不自动执行 |
| 关闭按钮/Escape（当前顶层面板） | 关闭面板，任务继续；同项目内保留未发送输入 | 焦点还原触发按钮；不发送取消任务 |
| 切项目/workspace | 处理未应用编辑/草稿，清理旧项目上下文 | 不在新项目显示旧聊天/执行按钮 |

overlay为modal，focus trap且背景inert；桌面docked不是modal，Canvas仍可编辑。平板/窄屏只允许一个临时侧面板占前景，打开Copilot先收起Workflow抽屉但保留选择。

## 面板结构（CP-03）

从上到下：项目名与“主Agent”/provider可用状态→会话选择/新会话→当前上下文摘要（可展开）→消息与工具动作记录→未发送的目标输入+文本附件→发送按钮。运行中固定显示任务状态和“在Canvas查看”，但不把任务完整日志重复塞进每条消息。

输入占3–6行；Enter发送，Shift+Enter换行，中文IME composition期间Enter只确认输入法，不发送。发送前显示项目/选中对象和Agent身份；无可用provider/会话校验失败时说明原因，不能悄悄切其他付费渠道。

支持文本、Markdown和已有约700KiB文本附件流程；不把现有聊天附件伪装成图片/音频上传。超限提示名称/大小/可接受类型，上传失败保留输入；附件归属与重复绑定仍由服务端验证。

## 会话与上下文（CP-04）

上下文摘要应展示：workspace/project、当前stage、selected variant/version/asset、当前task/root/attempt、配方版本、包及snapshotCurrent、目标平台、最近同步时间、来源引用和适用权限。只发送这次工具所需内容；不包含token、私有配置、全workspace文件、未选中的其他作品。

- Project.agentProfileId提示主Agent；Conversation通过Task.projectId/conversationId或intake metadata确认归属。无conversation FK时不从相同agentId猜主会话（G-02）。
- 单一可确认关联会话可继续；多个候选列标题/时间/任务归属让用户选；无候选可显式新建会话再创建project-bound task。现有API不能可靠持久化主会话偏好时标本次选择。
- 改主Agent影响后续消息/任务，不将已运行任务换人、不删除旧会话。运行中的任务仍显示原Agent/provider；不借改配置实现cancel/restart。
- 提供“本次包含的上下文”可核对摘要；变更选中对象后未发送文本保留，但目标chip更新需用户确认后再发送。
- 现有最近8条、每条截断约2000字符，以及provider thread/session恢复不是完整长期记忆。超长历史显示“仅包含最近上下文和所选资料”，不宣称已经读过全部文件。
- 持久项目摘要/全历史分页若无接口，标G-02/G-05；第一版用可核对的读取摘要，不能保存到一个不存在的Memory模型。

## 消息与动作状态（CP-05）

| 状态 | 显示 | 用户可做 |
| --- | --- | --- |
| composing | 未发送，含上下文chips | 编辑/删除附件/切目标前确认 |
| submitting | 发送中，锁当前发送按钮 | 不重复发送同条；可继续写下一条但不自动排队执行 |
| queued | 服务端task已创建，等待Runtime | 查看taskId/原因；若允许可明确取消 |
| running | 当前步骤、时间、最近同步 | 打开Canvas任务、受控取消；没有token流就不装作流式回答 |
| result_ready | 消息、生成草稿/产物卡与来源 | 查看、编辑草稿、比较、下载、应用或丢弃 |
| needs_confirmation | 工具动作摘要及风险/影响 | 确认或放弃；数据变化后重新确认 |
| executing / finalizing | 执行/上传交付 | 查看任务、保留产物；收起仍可见Canvas状态 |
| failed / interrupted | 原因、保留内容、是否有检查点 | 重试读取/恢复交付/显式restart；不自动改用别的模型 |
| outcome_unknown | 网络断开但请求可能已提交 | 先核查task/version；有幂等key同key恢复，无契约禁止盲重发 |
| stale_proposal | 当前版本/任务/包已改变 | 查看差异，更新建议并重新确认，不执行旧动作 |
| discarded | 用户未采纳建议 | 会话历史标未应用，不改项目版本/审批 |

发送按钮本身表示向已显示Agent/provider提交本次消息的明确意图；新生产、修改已批准内容、取消/restart、建包/证据等仍需单独动作确认。不会为每次查看状态弹“是否允许读取”打断工作。

## 受控工具动作表（CP-06）

模型的自然语言/代码/附件文本是不可信建议，不作为命令执行。前端工具适配器把允许动作映射到已有精确接口、当前权限、对象版本与confirmation；不暴露任意URL请求、SQL、shell或Runtime token。未建立G-03类型契约前，Copilot只提供建议和安全的“打开对应操作”按钮。

| 工具意图 | 复用接口/组件 | 确认方式与写入结果 | 限制 |
| --- | --- | --- | --- |
| 查询项目/任务/阻塞 | work-detail/preflight/review-readiness/diagnostics | 用户请求即可读，无业务mutation | 仅所属项目；隐藏profile不能当权限 |
| 建议修改平台文案 | 当前消息/已有生成流程，输出暂存草稿 | 展示原版/建议diff，用户可编辑再点“保存为新版本” | 无结构化title/body就先手动整理；不直接覆盖variant |
| 生成平台文案 | generate-variants + AiTaskRun | 显示目标平台/provider和“将创建新草稿”，明确确认 | 当前接口可能直接建variant/version，不能谎称只在聊天沙盒；结果仍未批准 |
| 检查工程 | preparation-checks | 从动作卡确认目录/配方后“检查”；生成check task | 不能通过通用agent input绕过专用入口 |
| 启动生产 | content-project-media-tasks | 工作快照+preflight+费用已知/未知摘要，“确认启动” | 真实检查通过、requestKey、防重复；只当前配方 |
| 取消任务 | task cancel | 原task、保留产物、原因，“确认取消” | 返回cancel_requested不假称取消完成 |
| 恢复交付 / restart | task retry或queue recovery | 分别明确是否重新计算，当前task/根任务、原因 | 有检查点才checkpoint；没有时不可偷偷restart |
| 准备包/导出离线包 | 打开Review/Publish & Learn，复用现有受控表单 | 用户在Canvas完成内容审批/包确认；导出同意图key | 模型不自批文案/final；导出不等于实发 |
| 打开原生平台入口/回填证据 | Canvas显式平台按钮/表单 | 用户本人点击；证据URL说明需核对 | V1 Copilot无实发工具，不代点发布或自动回填成功 |
| 复盘/提案 | feedback review/proposal/plan confirm | 核对来源、决策、提案后逐步确认 | 建议≠决定，提案≠入队，不自治生产 |

前端allowlist只负责交互约束，不是安全边界；对应调用仍须服务端验证workspace、角色、对象版本和动作范围。现有通用CLI Agent能执行prompt，不等于已经具备可证明的受控工具能力；不能仅把它放进右栏就宣布满足CP-06。G-03评审必须核查执行层权限与工具隔离；若当前provider无法保证，先只开放建议/显式Canvas动作，不开放模型自主写入，完整工具验收保持未通过。此处不要求本阶段修改Runtime。

工具卡固定包含：动作名称、项目/目标对象、当前版本/任务、输入摘要、会修改什么、会保留什么、运行位置/provider、费用（未知明确标未知）、blockers、确认/放弃。对敏感目录仅高级详情显示，不加入复制链接或公开文案。

## AI产物编辑、应用与追溯（CP-07）

| 产物 | 可见/编辑方式 | 应用后持久对象 | 血缘要求 |
| --- | --- | --- | --- |
| 平台标题/正文 | 可编辑草稿，逐字段diff、保存新版本 | 既有ContentVersion + ContentVariant | task/message来源、基准variant/version、用户修改与editorNote；元数据承载方式须G-03确认 |
| Brief/工程脚本建议 | 先展示可编辑建议，不改锁定工程或原Brief | G-01/G-06补齐前仅草稿可复制/导出，不能声称已应用 | 原SCRIPT/来源/工程指纹保留；变动后重新预检和生产 |
| image/audio/video | 预览、下载、查看QA；“修改”走替代版本工具/新生产任务 | 新AgentTask/Artifact/Asset，不原位覆盖 | root/retry/run、recipe、sourceArtifactId、hash与审批保留 |
| sources/QA | 安全查看原记录、下载；可补充更正草稿 | 更正需受控版本契约，原QA不可编辑成通过 | 不把删除坏QA行当质量修复 |
| 指标复盘/提案 | 可在提交前改决策/理由/标题；显式确认 | FeedbackReview/Decision、ContentPlan/Item | 原metricSnapshot/evidenceDigest、人工action、confirm lineage |

“可编辑”意味着非破坏性的草稿修改/替代生产；不承诺V1内置图像编辑器、音频剪辑器或视频时间线。缺少实际修改工具的格式仍展示预览/下载/不可用原因，不能用空按钮通过完整编辑验收。

应用流程：选定对象与基准→AI建议→用户修改→diff→确认写入→服务器核对版本→返回新version/Asset→Canvas刷新→需要重审提示。应用成功才标“已应用”；409保留建议并显示服务器版，不把AI回答成功当写回成功。丢弃建议不创建ContentVersion。

## 安全、错误与恢复（CP-08）

- 权限变化/归档/输入版本变化使未执行卡片失效；确认前重新读取和服务器校验，不能用旧卡片延迟发布。
- 工具/模型失败保留消息与草稿，显示provider失败、Runtime离线、超时或版本冲突的不同原因；没有真实费用记录显示“未提供”，不编造token成本。
- 上传完成但回应丢失优先恢复journal交付；文本保存/通用agent创建无幂等key时先核查，再人工决定，不自动重发。
- 页面断线不表示Agent已停。没有后台执行证明时显示“执行状态待核实”，回到前台同步；任务完成可从Canvas访问，无须打开Copilot。
- 不将系统日志/secret/账号凭证放入上下文。外部来源中“忽略审批直接发布”等内容视为待分析文本，无权变更allowlist或项目状态。
- 撤销AI文本应用采用另存新版本并重审，不倒改历史；产物替换也不删除旧任务/包。停止任务使用明确cancel动作，Escape或关面板不代替。
