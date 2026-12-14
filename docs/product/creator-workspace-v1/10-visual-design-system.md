# 10 — Refined Professional 视觉与组件规范

状态：产品与交互设计提案，待产品评审；不是已实现或已运行验收的功能说明。日期：2026-11-05。基线：`codex/local-runtime-foundation` / `5b9d917030daa687c1f3e7dee1bf19a590203a32`；开始时工作区干净。依据：Phase 0 文档 00–05。

## 视觉方向（VD-01，已确认）

精致、克制、专业；均衡信息密度。使用场景：创作者在桌面工作时核对长文案、视频与来源，需要清楚地看见当前目标、版本和下一步。以中性表面、稳定排版、细分隔、单一绿色主动作传达信任，不增加装饰性渐变、玻璃面板、炫光Agent头像或仪表盘式大数字。

继承 `apps/web/src/design/tokens/{semantic,light,dark}.css` 现有绿色品牌和light/dark/system机制，不重选品牌方向；默认主题沿用用户/系统偏好，不由Studio强制切暗色。本文的数值是**待实施设计token规范**，不是已经修改的CSS，也不表示现有token已全部达到新规范。

已有UI以13px正文、32px按钮为主。本版均衡密度建议创作正文16px、常规UI14px、数据/元信息12–13px，主要表单36px；调整通过semantic token与公共primitive，不能在业务页散写新值。

## 版式与响应式（VD-02）

全部宽度以CSS px定义；DPI不改变断点逻辑。Studio标题栏56px；桌面原生拖拽区域与traffic lights保留安全区，按钮/输入标no-drag。普通页面全局导航216px；Studio全局导航固定收为52px，项目栏才是左创作栏。

| 可用视口宽度 | Studio项目栏 | Copilot手动打开 | Canvas与导航 |
| --- | --- | --- | --- |
| ≥1360 | 240px，左栏可收为44px项目入口 | docked 360px；默认0px，无永久空白预留 | Canvas伸展；1440px时52+240+2条1px分隔+360，余约786px（含内padding） |
| 1024–1359 | 220px，可收起 | 360px overlay modal，不挤正文 | 全局52px；Canvas保留至少约750px于1024时的默认双栏；内padding24px |
| 768–1023 | 入口按钮打开280px overlay | 360px overlay modal | 全局导航drawer；Canvas全宽，内padding24px；同时只开一个临时侧栏 |
| 320–767 | 全宽modal sheet | 全宽modal sheet | Canvas单主列，padding16px；长表转列表，平台项纵向；不横向挤三栏 |

panel宽度取min(规范宽度,可用宽度)，支持软键盘/安全区。1360附近切断点只改变呈现不清草稿，不自动打开Copilot；dock→overlay由同一用户open态转换，只有已打开时才管理焦点。Studio在1440/1280/1024/768/390/320宽度、200%缩放均需验证。现有Electron窗口minWidth=1080是当前限制：窄屏设计先在Web验证，不能把它当已修改的桌面窗口能力。

Canvas内容内边距24px（窄屏16px），区块间距24px；编辑正文最大72ch、左对齐；媒体预览保持真实比例、object-fit contain，1440×1920竖片不裁剪。视频下有完整尺寸/时长与历史标识；黑色letterbox仅用于媒体画布，不改变整个工作台主题。

主列/Project栏/打开的Copilot可独立纵向滚动，避免三层嵌套滚动；标题/阶段工具条sticky，底部编辑动作不遮输入/字幕。表格必要时仅表格容器滚动，页面本身无水平溢出。V1不加入拖拽调整栏宽，固定token和折叠足以满足首片。

## Token角色与建议值（VD-03）

| Token组 | 建议规范 | 现有映射 / 规则 |
| --- | --- | --- |
| surface | light bg #f5f5f5、surface #ffffff、muted #f0f0f0；dark bg #0c0c0c、surface #141414、raised #1e1e1e | 继承color-bg/surface/raised/muted，项目栏轻区分，无嵌套卡片 |
| text | light正文#18181b、辅助#52525b；dark正文#fafafa、辅助#a1a1aa | color-text/text-muted；辅助文字亦需可读，不使用disabled颜色作正常label |
| primary | light背景#15803d/白字、hover#166534；dark背景#22c55e/深绿字#052e16、hover#4ade80 | 绿色色相保留，明暗primary-contrast分别定义以满足对比；不可沿用暗绿底白小字而不测 |
| semantic | info、success、warning、danger继承已有语义角色，按实际底色检验 | 状态总有图标/文字，不用绿色同时表示所有选中/成功/运行 |
| border | 常规细分隔1px；interactive边界与focus用更强语义色 | color-border与border-strong分开，浅装饰分隔线不当唯一可操作边界 |
| focus | light #15803d；dark #4ade80，2px outline+2px offset | 焦点必须可见；不只靠现有24%透明ring |
| spacing | 4/8/12/16/20/24/32/40/48px | space-1/2/3/4/5/6/8/10/12；同一表单采用同一节奏 |
| radius | small3 / control4 / panel6 / overlay8px | 对应现有radius-sm/md/lg/xl；pill仅状态chip，不把所有按钮做胶囊 |
| shadow | 主布局无投影；popover轻投影；modal一层分离 | 复用shadow-popover，禁卡片层层阴影 |
| z-index | dropdown20/sticky30/backdrop40/modal50/toast60/tooltip70 | 继承现有层级；不在业务页使用9999 |
| motion | hover120ms、panel180ms、状态160ms；ease-out | 仅opacity/transform；减少动态→即时切换，无弹跳、逐字表演或加载入场编舞 |

下列对比值为本次用sRGB相对亮度公式计算的**设计色对**，不是已渲染全组件认证：light正文/白17.72:1、辅助/白7.73:1、白字/#15803d为5.02:1；dark正文/#141414为17.65:1、辅助7.19:1、#052e16字/#22c55e为6.54:1。实现后还需核对hover、selected、error、disabled以外的真实文本和背景，不能只测这六组。

## 字体与密度（VD-04）

沿用Inter/system-ui，中文回退PingFang SC/Noto Sans CJK SC/Microsoft YaHei；无新增远程字体依赖。等宽仅用于ID/hash/时间码，不用于长中文。

| 内容 | 字号/行高/字重 | 规则 |
| --- | --- | --- |
| 页面标题 | 24/32px，600 | 一页一主标题；长作品名可两行，不覆盖右侧动作 |
| Canvas阶段标题 | 20/28px，600 | 阶段名与当前对象信息分层 |
| 区块标题 | 16/24px，600 | 不用全大写细眉题标每段 |
| 常规UI/按钮 | 14/20px，400/500 | 主操作36px高，紧凑32px；触屏交互目标至少44px |
| 创作正文/编辑器 | 16/26px，400 | 可连续阅读；编辑器最小可见8行（窄屏不溢出） |
| 数据表/元信息 | 13/20px，400 | ID/hash可截断+复制/展开；重要错误不缩成11px灰字 |
| 状态chip | 12/16px，500 | 文字+图标；不靠背景色解码 |

项目行默认56px，标题+一行摘要+下一步；长表格基本行48px。Studio阶段只呈现一主工作区，不把所有阶段表单一次铺满。主动作每阶段工具条最多一个primary，其他secondary/ghost；破坏性确认用danger，不与“保存”同权重。

## 组件契约（VD-05）

每个控件需覆盖default/hover/focus-visible/pressed或selected/disabled/loading/error；状态由真实业务驱动。表中“新增”为组合设计，非新增业务模型。

| 组件 | 内容/行为规范 | 复用与补齐 |
| --- | --- | --- |
| Button/IconButton | primary/secondary/ghost/danger、sm/md/icon；loading保持宽度、禁重复、aria-busy | 复用Button/isLoading；icon需可读label与tooltip，不只绿色点 |
| Field/Input/Select/Textarea | label常驻、说明与错误关联、必填明确；长度用API真实限制 | 复用Input/Select；不把placeholder当label；禁用理由放相邻文本 |
| ProjectHeader | 标题、项目业务状态、保存状态、活动和Copilot入口 | 新组合，状态与保存不共用一个绿勾 |
| WorkflowRail | 五阶段、当前view、blockers count；可点未来阶段查看 | 新组合；aria-current=step，导航不用checkbox假装进度已完成 |
| AssetRow | role图标、文件名、当前/历史、reviewStatus、task lineage入口 | 复用WorkArtifactsPanel逻辑；新row组合，不嵌三层卡片 |
| CanvasToolbar | 选中对象/平台/版本与一primary；sticky但不覆盖正文 | 抽取现有版本编辑；保存/批准/生产不是同一按钮随文案偷换 |
| TaskStatus | 步骤/时间/最近同步、保留产物、恢复入口 | 复用events/diagnostics，无准确百分比用不定进度+说明 |
| BlockerList | 分组、路径、原因、下一步；可展开长内容 | error/warning区别；不是只靠Toast，问题解决后刷新再解除 |
| VersionDiff | 原版/建议或我的草稿/服务器版，逐字段、长文换行 | 新组合，窄屏上下对照；历史只读，不自动覆盖 |
| ReviewItem | 平台/version/task、核对勾选、说明、明确批准动作 | 复用CopyReview/final门禁；平台完整性始终可见 |
| PlatformHandoff | 账号、文案、下载、原生入口、独立job、证据 | 复用WorkHandoffPanel；失败一项不染绿整包 |
| CopilotPanel/ToolAction | 折叠态0宽+明确入口；上下文chip、消息、可确认工具卡 | 从AgentChat提取；默认关闭，无装饰性发光/虚假流式 |
| Drawer/Modal | modal有标题、关闭、focus trap/恢复、background inert | 现有Drawer缺focus行为，必须补后验收；docked面板非modal |
| Toast/InlineNotice | Toast只用于可撤销/短反馈，重要错误/冲突在原位保留 | copy成功再报；自动消失提示不承担唯一失败记录 |
| Table/List | 可访问表头、排序状态、可清过滤、选择计数、逐项结果 | 表格→窄屏行列表；批量提交后展示included/excluded/outcomes |
| Empty/Skeleton | 首次加载骨架；空状态说明原因+下一步 | 不以无限spinner隐藏接口缺失；不把空数据等同网络错误 |

状态文案示例：等待执行、正在渲染、正在交付产物、待审阅、包已过时、交接失败、部分完成1/2、尚无真实指标。ID/provider/recipe技术信息放可展开详情，关键版本/来源摘要保留在主界面。

## 图标、素材与可访问性（VD-06）

统一使用现有AppShellIcon/平台图标语言，16px列表、20px主要控件；不混入emoji担当产品图标。新图标纳入公共registry；不为本设计生成封面或装饰位图。作品预览必须使用真实产物，不用营销mockup替代。

正文/辅助/placeholder等正常文字对比≥4.5:1，大字≥3:1；关键可操作边界与焦点相邻色≥3:1。保留系统高对比能力，选中和错误有文字/形状。键盘全路径可达；modal困焦点、Esc/还焦点遵07/09；docked不困焦点。live-region只播报重要任务阶段/完成，不每3秒重报整页。

dark/light/system、中文/英文、200%缩放、减少动态、触屏、长标题/长文件名/大数字均列入11验收。颜色、尺寸和排版变更仅未来落在tokens/primitives/patterns，业务页不能重新硬编码。
