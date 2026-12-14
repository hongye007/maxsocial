# VS02 首次生产：配方范围与授权冲突

状态：需要产品范围决策。VS02 开发授权有效；不要求再次批准整个阶段。

## 真实代码证据

1. `packages/shared/src/index.ts` 的 `productionRecipes`、`creatorSelectionSchema`、`productionArtifactSchema` 只允许 `github-trending-video@1.0.0` / `v2`；required input 是 `preparedProjectDirectory`，不是 Brief。
2. `apps/runtime-cli/src/prepared-project-check.ts` 强制 5–7 个 GitHub 项目、每个 1–3 份官方媒体、3–5 个高亮、最终配音、SRT、逐镜头时间轴和精确字幕锚点。
3. `apps/runtime-cli/src/github-trending-recipe.ts` 校验预置工程 fingerprint，复制该工程执行固定 builder/validator；不从新 Brief 生成脚本、研究资料或配音。
4. `apps/api/src/creator-projects/creator-execution.service.ts` 的 plan 要求已经完成的准备检查；launch 使用该检查的工程目录，脚本字段是固定渲染说明。
5. `apps/api/src/creator-projects/creator-skill.ts` 的可信 manifest 只授权 `recipe.render`，`paidCalls:false`、`externalSend:false`；旧版本内容不能原位改变。
6. `apps/runtime-cli/src/prepared-project-path.ts` 依赖 Runtime 上预先设置的授权根。`apps/desktop/src/main/runtime-manager.ts` 已有 Runtime setup/start/status；它不是通用工程生成器。
7. 契约 MS20-009 要求新能力新 manifest、新授权、固定版本，且本机任意执行能力不等于隔离；MS20-011 要求新 Web 流程 opaque handle，不能扩大旧 raw path 入口。

## 冲突及影响

“任意两条灵感 + 新 Brief → 首次成品”不是当前固定配方的可用输入集合。仅补目录选择、预检按钮或复制验收工程，无法消除工程依赖；也可能产出与确认 Brief 无关的旧内容。P0-02 若只改数据库配置而不重生成脚本/配音/字幕，会留下更隐蔽的内容错配。

需要决定新准备配方首先承诺什么成品。不同答案影响实际输入 UI、研究/TTS 的授权和成本、模板兼容、质量验收，不能用静音字幕卡片或旧片代替用户未指定的完整视频。

## 两个可实施范围

### A（推荐）：先支持现有 GitHub 榜单视频的自主准备

保留旧 `1.0.0` 渲染，新增独立固定版本的准备 adapter：工作台收集/研究 5–7 个项目，用户审阅事实与脚本；素材导入或明确授权获取；配音上传或明确授权已配置 TTS；自动生成时间轴/锚点/工程，经过既有检查后渲染。新用户无须准备工程目录或终端，但作品类型限定 GitHub 榜单；只有两条来源时先明确补足所需项目，不编造五条来源。

优点：复用现有可信生产质量和模板，边界清楚。代价：首版不是任意主题视频，研究与 TTS 需要真实 provider/授权；缺 provider 要在产品内配置或提供合法上传途径，不能用占位音频。

### B：新增适合任意 Brief 的通用视频准备/生产配方

另外定义视频表现形式、配音方式、镜头/素材最低要求和质量规则，再发布新的固定 Skill/Template 版本。继续使用同一 AgentTask/Runtime/FileVersion/Review 链路；旧配方不改。两条灵感可作为来源，但成品验收不能沿用 GitHub 5–7 项目规则。

优点：更符合通用首次创作目标。代价：新增生产配方及内容验收标准，不能悄悄降低到无配音标题卡视频，不能继续标成 GitHub V2。

## 不采用的捷径

不复制历史验收工程充当新作品；不修改旧 manifest/hash；不把旧渲染说明作为新脚本；不自动扩大网络/付费/磁盘权限；不绕开 Runtime；不把“已有本机工程选择成功”作为 P0-01 完成。

决策只需明确首版选 A 还是 B；选 B 时还需明确首版成品是口播/配音解说还是无配音图文视频。其余实现、测试和依赖可以继续由工程自主推进。
