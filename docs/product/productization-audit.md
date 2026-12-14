# MaxSocial 全站产品化审计

日期：2026-11-05。基线8752e0c4；先扫描正式路由、组件、i18n与两个原型，再做展示治理。实际环境和预览外观必须分离。旧00–11与原型保留不变。

## 分类与处理

| 类别 | 例子 | 处理 |
| --- | --- | --- |
| A 开发过程 | Phase、Build Passed、接口将来可替换、验收说明 | 产品外观隐藏，开发区保留 |
| B 环境 | Demo、原型重置、预发布说明 | 根环境统一控制，正式部署无切换器 |
| C 模拟来源 | Mock recommendation、受控dry-run | 不伪装真实调用，模拟事实仍在来源/内部环境上下文可查 |
| D 产品 | 草稿、保存、版本、平台名、用户内容中的Demo | 保留，不能机械删除英文或改用户资料 |
| E 运行事实 | 中断、门禁、部分平台失败、仅检查未发送 | 保留并用明确产品语言表达，不隐藏风险 |
| F 技术异常 | 超时、409、上传失败、无权限 | 业务区简洁错误，技术详情可展开，不吞掉错误 |

## 主要发现及文案对照

| 页面/组件 | 当前文案/问题 | 建议 | 优先级 |
| --- | --- | --- | --- |
| 全局Layout | 无统一环境意识，各页自己解释 | Server实际环境 + Client视觉模式；不重挂载子页 | P0 |
| Home/作品库/策略/两周计划 | 任务完成可能被看作作品发布完成 | 分域状态词典，nextAction与成功语义不改 | P0 |
| Creator Studio/Copilot/任务中心 | Demo提示、技术实现信息散布 | 顶部环境区集中说明，产品外观不显示重置和开发工具 | P0 |
| Channels | Mock ready / MaxSocial Demo占位 | 离线验证就绪 / 团队频道；真实演练边界仍显示仅检查不发送 | P0 |
| 热点/Discovery/Inbox | Mock推荐、未来接口说明 | 研究/来源/无数据可见，开发过程隐藏，不虚构数值 | P1 |
| Topics/Projects旧页 | Buttons are placeholders等过时文案 | 解释用户当前动作，不能将已有API说成未来才有 | P1 |
| AI Team/Runtime高级设置 | 工具配置与内部阶段说明混杂 | 正常能力配置保留，诊断进高级详情 | P1 |
| Calendar/Publishing/Analytics | 包、交接、平台发布状态易混淆 | 独立发布域状态；部分成功始终未完成 | P0 |
| Notifications/Toast | 本地模拟完成/未知结果误报成功 | 保存失败/结果待核实保留；只有确认成功才展示成功 | P0 |
| Settings账号/频道/团队/系统/邮箱/日志 | 门禁与dry-run是运维事实 | 不当开发垃圾删除，安全状态保留为可读业务语言 | P0 |
| Button/Badge/Tooltip/Drawer/Empty/Loading | 无全局模式或copy分类 | 根Context+显式标注界面copy，禁止DOM全局字符串替换 | P1 |

## 路由覆盖和边界

正式19路由：/、dashboard、works、publishing、projects、calendar、trend-radar、agents、topics、channels、virtual-teams、squads、ai-console、settings、messages、notifications、logs、login、register。Root Provider覆盖所有，包括策略/计划抽屉和settings各hash；不增加API请求。

新共享原型：home/discovery/inbox/start/session/brief/projects/baseline/variant-a/variant-b/assets/team/calendar/publishing/queue/settings，加Copilot/任务/素材/确认面板。旧55616历史原型保留原样，不通过删除其Demo标识伪装生产。

下一节为实际扫描命中候选；实现类型、测试数据、用户内容和真实演练状态不等于应删除的产品文案。每项按A–F处理，成功/发布/保存相关提升P0。

## Static scan candidates

| Source | Current fragment | Handling |
| --- | --- | --- |
| `apps/web/src/features/settings/settings-page.tsx:97` | const readinessKeys = ['auth', 'workspace', 'manualPublishing', 'mockProvider'] as const; | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/settings/settings-page.tsx:1312` | <option value="mock_success">{t('channels.settings.adapterMode.mockSuccess')}</option> | C+E / P0：展示为离线彩排，不改枚举/执行 |
| `apps/web/src/features/settings/settings-page.tsx:3165` | return [field, value === 'mock_success' ? 'mock_success' : 'real_send']; | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/auth/auth-form.tsx:23` | name: 'MaxSocial Demo', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/auth/auth-form.tsx:62` | async function handleGoogleMock() { | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/features/auth/auth-form.tsx:70` | const auth = await apiRequest<AuthResponse>('/auth/providers/google/mock-callback', { | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/features/auth/auth-form.tsx:157` | onClick={handleGoogleMock} | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/features/auth/auth-form.tsx:161` | {t('auth.googleMock.submit')} | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/features/virtual-teams/virtual-team-config-page.tsx:118` | accountName: 'MaxSocial Demo', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/virtual-teams/virtual-team-config-page.tsx:298` | kind: 'mock_media_render', | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/virtual-teams/virtual-team-config-page.tsx:303` | expectedOutput: 'mock-report.json', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/virtual-teams/virtual-team-config-page.tsx:743` | <dd>mock_media_render · media_pipeline</dd> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:17` | const mockupRows = ['campaign', 'story', 'guide', 'launch'] as const; | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:18` | const mockupMetrics = ['generated', 'review', 'published'] as const; | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:216` | <figure className="ms-marketing-mockup"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:224` | <div className="ms-marketing-mockup__tabs"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:225` | <strong>{mt('marketing.mockup.tab.projects')}</strong> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:226` | <span>{mt('marketing.mockup.tab.analytics')}</span> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:228` | <div className="ms-marketing-mockup__body"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:229` | <div className="ms-marketing-mockup__rail" aria-hidden="true"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:236` | <div className="ms-marketing-mockup__list"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:237` | <h3>{mt('marketing.mockup.recent')}</h3> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:238` | {mockupRows.map((key) => ( | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:239` | <div className="ms-marketing-mockup__row" key={key}> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:242` | <strong>{mt(`marketing.mockup.row.${key}.title` as MessageKey)}</strong> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:243` | <p>{mt(`marketing.mockup.row.${key}.platforms` as MessageKey)}</p> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:245` | <em>{mt(`marketing.mockup.row.${key}.status` as MessageKey)}</em> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:249` | <div className="ms-marketing-mockup__metrics"> | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:250` | <span>{mt('marketing.mockup.week')}</span> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:251` | {mockupMetrics.map((key) => ( | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/marketing/home-page.tsx:253` | <strong>{mt(`marketing.mockup.metric.${key}.value` as MessageKey)}</strong> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/marketing/home-page.tsx:254` | <p>{mt(`marketing.mockup.metric.${key}.label` as MessageKey)}</p> | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/features/notifications/notifications-page.tsx:978` | if (status === 'blocked' \|\| status === 'dry_run') { | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/notifications/notifications-page.tsx:994` | if (status === 'dry_run') { | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:26` | type ChannelTypeFilter = 'all' \| 'manual' \| 'oauth' \| 'api_key' \| 'automatic' \| 'dry_run'; | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:389` | <option value="dry_run">{t('channels.providers.stage.dryRun')}</option> | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/features/channels/channel-list-page.tsx:887` | placeholder="MaxSocial Demo" | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/features/channels/channel-list-page.tsx:945` | const dryRunAdapterCount = providers.filter((provider) => provider.catalog.rolloutStage === 'dry_run_adapter').length; | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:1008` | <Badge tone={provider.catalog.rolloutStage === 'dry_run_adapter' ? 'success' : 'warning'}> | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:1141` | if (filter === 'dry_run') { | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:1271` | return stage === 'dry_run_adapter' | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/features/channels/channel-list-page.tsx:1281` | if (status === 'controlled_dry_run') { | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/features/channels/channel-list-page.tsx:1305` | if (status === 'controlled_dry_run') { | E / P0：协议/判断值非可见文案，保留原状态与执行门禁 |
| `apps/web/src/lib/environment/environment-provider.tsx:13` | export function EnvironmentSwitcher(){const{mode,setMode,previewAllowed,environment}=useEnvironment();if(!previewAllowed)return null;return <label className="ms | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:10` | 'Demo 工作空间':'创作工作空间','DEMO WORKSPACE':'创作工作空间', | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:11` | '演示原生入口':'打开平台入口','原生入口仅作Demo提示，未打开外站或发送内容。':'当前未连接发布账号，请先配置账号。', | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:13` | 'Demo 保存失败：仅保留当前内存，请勿刷新。':'保存失败，修改已保留，请重试。', | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:14` | 'Demo 存储不可读，已使用初始示例。':'无法恢复工作空间，请重试。', | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:16` | 'Demo预设 · 无模型调用':'创作助手','实际发布0条':'暂无发布记录', | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:19` | return text.replace(/DEMO WORKSPACE/g,'创作工作空间').replace(/Demo预设研究：?/g,'研究建议：').replace(/Demo预设/g,'参考建议').replace(/Demo\s*·\s*/g,'').replace(/\s*·\s*Demo/g,'').r | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:23` | export function StatusBadge({domain,state,provenance='real'}:{domain:StatusDomain;state:string;provenance?:'real'\|'demo'}){const{mode}=useEnvironment();const[la | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/environment/environment-copy.tsx:24` | export function SaveIndicator({state,scope='server'}:{state:string;scope?:'server'\|'memory'}){const{mode}=useEnvironment();const[label,tone]=getStatus('save',st | B / P0：显式环境组件，按真实环境与外观控制；非业务内容替换 |
| `apps/web/src/lib/i18n/messages.ts:336` | 'production.modeHint': 'Runtime availability does not guarantee real output. Rendering may run in dry-run mode; the media pipeline currently produces rehearsal  | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:822` | 'auth.googleMock.submit': 'Continue with Google mock', | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/lib/i18n/messages.ts:838` | 'Static mock data shaped for the upcoming Channel API and provider registry.', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:893` | 'channels.status.mockReady': 'Mock ready', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:921` | 'channels.providers.implementation.dryRun': 'Controlled dry-run', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:988` | 'channels.settings.adapterMode.mockSuccess': 'Mock success (rehearsal without network)', | C+E / P0：展示为离线彩排，不改枚举/执行 |
| `apps/web/src/lib/i18n/messages.ts:1145` | 'Bind skills to each role and create a mock local runtime task with the selected employee context.', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1366` | 'trendRadar.run.modelValue': 'Mock recommendation model', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1419` | 'trendRadar.source.socialListening': 'Social listening mock', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1461` | 'trendRadar.inspiration.item.workflowDemo': 'Workflow demo breakdown', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1512` | 'This page uses mock data only. Real API integration can replace the arrays while preserving workspace scoping, audit status, and review entry points.', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1666` | 'Buttons are placeholders. The backend Topic and ContentProject APIs can replace the mock arrays while preserving this screen shape.', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1861` | 'publishing.jobs.action.schedule': 'Run mock job', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:1883` | 'publishing.jobs.platforms.youtube': 'YouTube controlled mock provider', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:2166` | 'publishing.adapterChecks.action.run': 'Run dry-run', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2185` | 'Run a dry-run to record the current provider adapter posture for this workspace.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2219` | 'publishing.providerPreflights.executionPlan.dryRun': 'Controlled dry-run', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2262` | 'publishing.error.externalDeliveryFailed': 'External delivery dry-run could not be completed.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2329` | 'Configure redacted SMTP posture and dry-run delivery before real external email is enabled.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2343` | 'Live email sending stays gated until dry-run, provider posture, and runtime env checks are ready.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2819` | 'settings.email.smtp.detail': 'Configure host, port, username, password, sender, reply-to, dry-run, and real-send rollout gate.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2864` | 'settings.channels.adapters.description': 'Provider gates and dry-run checks collected from publishing.', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:2915` | 'settings.release.mockProvider.title': 'Controlled mock provider', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:2916` | 'settings.release.mockProvider.detail': | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:2933` | 'settings.panel.readiness.mockProvider': 'Controlled mock publish provider', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:2963` | 'marketing.mockup.tab.projects': 'Content projects', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2964` | 'marketing.mockup.tab.analytics': 'Analytics', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2965` | 'marketing.mockup.recent': 'Recent projects', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2966` | 'marketing.mockup.week': 'This week', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2967` | 'marketing.mockup.row.campaign.title': '618 campaign package', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2968` | 'marketing.mockup.row.campaign.platforms': 'Xiaohongshu, Douyin, WeChat', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2969` | 'marketing.mockup.row.campaign.status': 'Review', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2970` | 'marketing.mockup.row.story.title': 'Brand story Vol.3', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2971` | 'marketing.mockup.row.story.platforms': 'Bilibili, YouTube', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2972` | 'marketing.mockup.row.story.status': 'Published', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2973` | 'marketing.mockup.row.guide.title': 'Summer skincare guide', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2974` | 'marketing.mockup.row.guide.platforms': 'Xiaohongshu, Weibo', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2975` | 'marketing.mockup.row.guide.status': 'Draft', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2976` | 'marketing.mockup.row.launch.title': 'New product teaser', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2977` | 'marketing.mockup.row.launch.platforms': 'All channels', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2978` | 'marketing.mockup.row.launch.status': 'Generating', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2979` | 'marketing.mockup.metric.generated.value': '24', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2980` | 'marketing.mockup.metric.generated.label': 'generated', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2981` | 'marketing.mockup.metric.review.value': '6', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2982` | 'marketing.mockup.metric.review.label': 'in review', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2983` | 'marketing.mockup.metric.published.value': '18', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:2984` | 'marketing.mockup.metric.published.label': 'published', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:3397` | 'production.modeHint': 'Runtime 可用不代表一定生成真实媒体。渲染可能处于 dry-run 模式；媒体流水线目前仅输出演练报告。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:3881` | 'auth.googleMock.submit': '使用 Google Mock 继续', | A+C / P0：仅开发外观显示入口，认证API与权限不改 |
| `apps/web/src/lib/i18n/messages.ts:3896` | 'channels.table.description': '使用静态 mock 数据，结构对齐即将接入的 Channel API 和平台注册表。', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:3950` | 'channels.status.mockReady': 'Mock 就绪', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4035` | 'channels.settings.adapterMode.mockSuccess': 'Mock 成功（彩排，无网络调用）', | C+E / P0：展示为离线彩排，不改枚举/执行 |
| `apps/web/src/lib/i18n/messages.ts:4178` | 'virtualTeams.roleSkills.description': '为每个角色绑定技能，并创建带虚拟员工上下文的本地 runtime mock 任务。', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4388` | 'trendRadar.run.modelValue': 'Mock 推荐模型', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4439` | 'trendRadar.source.socialListening': '社媒监听 mock', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4476` | 'trendRadar.inspiration.item.workflowDemo': '工作流演示拆解', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4521` | '当前页面只使用 mock 数据。后续真实 API 可以替换静态数组，同时保留工作区边界、审计状态和审核入口。', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4664` | '按钮目前只是占位。后端 Topic 和 ContentProject API 后续可以替换 mock 数组，同时保留这个页面结构。', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4843` | 'publishing.jobs.action.schedule': '运行 mock 任务', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:4865` | 'publishing.jobs.platforms.youtube': 'YouTube 受控 mock 提供方', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:5130` | 'publishing.adapterChecks.description': '在启用外部投递或 token 刷新前，先对提供方适配器做 dry-run 检查。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5131` | 'publishing.adapterChecks.action.run': '运行 dry-run', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5149` | 'publishing.adapterChecks.emptyDescription': '运行一次 dry-run，记录当前工作区的提供方适配器状态。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5221` | 'publishing.error.externalDeliveryFailed': '外部投递 dry-run 失败。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5281` | 'notifications.provider.smtp.description': '先配置脱敏 SMTP 姿态和 dry-run 投递，再进入真实外部邮件发送。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5283` | 'notifications.provider.smtp.dryRun': '仅 dry-run', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5294` | 'notifications.readiness.description': '真实邮件发送保持 gate 保护，直到 dry-run、提供方姿态和运行时 env 检查都就绪。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5751` | 'settings.email.smtp.detail': '配置 host、端口、用户名、密码、发件人、回复地址、dry-run 和真实发送闸门。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5794` | 'settings.channels.adapters.description': '来自发布模块的提供方闸门和 dry-run 检查。', | E / P0：真实离线执行边界，保留；不改成真实发布成功 |
| `apps/web/src/lib/i18n/messages.ts:5844` | 'settings.release.mockProvider.title': '受控 mock 提供方', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:5845` | 'settings.release.mockProvider.detail': '发布任务可先验证状态、审计和通知，不冒险外发真实内容。', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:5859` | 'settings.panel.readiness.mockProvider': '受控 mock 发布提供方', | C / P1：核对为种子/预设或内部标识；界面描述产品动作，来源与离线事实保留 |
| `apps/web/src/lib/i18n/messages.ts:5889` | 'marketing.mockup.tab.projects': '内容项目', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5890` | 'marketing.mockup.tab.analytics': '数据概览', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5891` | 'marketing.mockup.recent': '最近项目', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5892` | 'marketing.mockup.week': '本周', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5893` | 'marketing.mockup.row.campaign.title': '618 大促内容包', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5894` | 'marketing.mockup.row.campaign.platforms': '小红书 抖音 微信', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5895` | 'marketing.mockup.row.campaign.status': '审核中', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5896` | 'marketing.mockup.row.story.title': '品牌故事系列 Vol.3', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5897` | 'marketing.mockup.row.story.platforms': 'B站 YouTube', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5898` | 'marketing.mockup.row.story.status': '已发布', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5899` | 'marketing.mockup.row.guide.title': '夏日护肤指南', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5900` | 'marketing.mockup.row.guide.platforms': '小红书 微博', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5901` | 'marketing.mockup.row.guide.status': '草稿', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5902` | 'marketing.mockup.row.launch.title': '新品首发预告', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5903` | 'marketing.mockup.row.launch.platforms': '全平台', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5904` | 'marketing.mockup.row.launch.status': '生成中', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5905` | 'marketing.mockup.metric.generated.value': '24', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5906` | 'marketing.mockup.metric.generated.label': '已生成', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5907` | 'marketing.mockup.metric.review.value': '6', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5908` | 'marketing.mockup.metric.review.label': '待审核', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5909` | 'marketing.mockup.metric.published.value': '18', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
| `apps/web/src/lib/i18n/messages.ts:5910` | 'marketing.mockup.metric.published.label': '已发布', | C / P2：营销示意内容，非业务回执；保留示意边界，不作真实指标 |
