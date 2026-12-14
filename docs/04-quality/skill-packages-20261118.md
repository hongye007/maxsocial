# Skill 安装、来源筛选与制作选路验收（2026-11-18）

## Web 实测

本机 Web `127.0.0.1:55677`，API `55676`；保持原端口，没有部署 Mac 客户端，没有发布。

- 在全局助手输入 `安装 Skill https://github.com/Vincentwei1021/video-shotcraft`。
  - 实际安装任务 `cmwm2xchk0001w5lcs60wdzab` 完成。
  - 来源提交 `87107512ba09df1555a92ffa76495f115675d62f`。
  - 1 套模板、124 条动效配方；入口与源码校验；Agent 使用当前 Codex 完成只读用途分析。
- 同一入口输入 `安装 Skill https://github.com/lemomo-ai/lemo-opuscar`。
  - 实际安装任务 `cmwm30dd00017w5lc180ti94d` 完成。
  - 来源提交 `00a7f9ec99c8686265a8ca4ed9a3fdaaf27ea6f4`。
  - 99 套可选风格；开发用 `_template` 不展示。不将 Lemo 内部动画写法冒充已独立注册的动效卡。
- 动效页选择来源 Shotcraft，搜索 `camera`，得到 3 条结果，内置动效被正确排除。
- 模板页选择来源 Lemo，搜索 `dark-keynote`，得到 1 条结果；上游样片实际播放至 42.005 秒，浏览器 `readyState=4`，无媒体错误。
- 来源选项随当前工作区的安装记录生成，支持全部、内置、工作区自建与具体 Skill。关键词可与来源、模板用途叠加，卡片保留来源与提交。

初次安装接收失败暴露旧心跳能力上限 20；扩展为有界 64，并确保安装能力在 Runtime 与 provider 均有上报。前端安装请求等待外部版本解析使用独立超时，显示服务端具体错误；成功轮询会清除断线时的旧错误。

## 原生选路

项目 `cmwltexp20005w5bhxgj9kgel` 使用已有中文口播与中文界面证据。

首次请求只返回旧 KVS 计划。检查发现已安装制作目录仅传给写稿步骤，没有传给更早的意图判断。修复为意图判断和写稿均获得真实安装目录，区分已安装资产与外部参考。

重试任务 `cmwm3xw2a0013w5z65m9cj07w` 由 Agent 选择 Shotcraft `87107512` 与 Ink Press，返回真实的 SkillVersion、选择理由和确认卡。用户随后拒绝纸墨风格，已通过作品对话转交 MaxSocial 重新选择；这版没有确认或进入制作。

另加改稿范围 `style / narration / both`，样式修改在 Runtime 保存结果时保留原口播，防止模型顺手改写。测试故意让模型返回被改过的口播，确认最终仍保留范围外原文。

此验收不声称新引擎已经为 Omilic 完成成片；须等用户确认新口播和样式后继续验证真实制作、产物回收和自动验收。

## 自动验证

- API、Runtime、Web 的完整单元测试通过；新增安装与来源筛选测试已接入现有 test 命令。
- shared/API/Runtime/Web 类型检查、API/Web 构建及 lint 通过。
- 新测试使用临时 Git fixture 和 fake transaction，无真实媒体、凭据或网络依赖。
- 验证 GitHub 来源边界、跨工作区拒绝、修改文件拒绝、版本不匹配、来源与关键词叠加、同一安装在 Codex/Claude 任务配置下加载、独占目录撤销不误删共享依赖。
- API 验证安装绑定、停用后不再选入候选、执行中拒绝卸载、历史引用保留、无引用可排队清理。Codex/Claude 的加载检查是契约测试，不等于两个 CLI 均已完成真实影片制作。

截图在 `tmp/skill-packages-proof/`。

## 用户拒绝纸墨后的原生续接

用户在作品对话明确「不要纸墨风格，口播保留」。任务 `cmwm4ahce0025w5z67cyfo87r` 由 MaxSocial 自主重新选择 Lemo `00a7f9ec` 的 `living-screencast`，提出真实中文界面漫游、平滑视窗移动和钴蓝交互强调。服务端记录已核对 `result.videoDraft.narration === input.context.currentVideoDraft.narration`（JSON 原文比较为 true）。新确认卡展示实际 Skill 和来源提交，旧 Ink Press 草稿仅留历史，没有被确认制作。

当前验收到新版口播/样式待确认。未开始这版配音、渲染或发布，不能将其当作已经完成的新影片。
