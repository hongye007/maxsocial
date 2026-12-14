# 热榜、素材库与项目会话工作区

状态：隔离原型已实现并完成本地交互验收，待评审；真实业务接入未完成。

## 设计决定

项目列表作为高频入口：左侧搜索、分类与进行中/发布中/已归档分组；中央使用同一Project ID的会话、任务和产物；右上角按需展开操作、进度、结果。减少阶段切换带来的上下文重复，完整Studio仍可直接进入，不替换历史Baseline。归档项目只读，可恢复；搜索分组不自动改变当前项目。输入草稿按项目持久保存在同一浏览器标签页，切换与刷新不串项目。会话是明确的演示回复，不调用Agent。

AI发现将七平台浏览与收藏、挖掘分开：收藏选择已有命名灵感或新建，去重成员但保留来源；挖掘只整理目标、角度和待核实问题，不伪称联网研究。命名灵感可将多来源送入现有Creation Session。快照保留采集时间、来源和有依据的排名，原始数据可追溯。

素材库分Skill、模板、图片、音乐、视频、配音；支持搜索、作用域、收藏与多标签筛选、标签编辑。模板涵盖图文/视频/口播/热榜/观点。Skill和模板是结构与元数据预览，选用不执行脚本。音乐无示例时显示空态，不将配音误列为音乐。新增本地文件只持久化元数据，二进制仅当前页面预览，离开或刷新需重选。

## 实际能力核对

- `apps/web/src/features/trend-radar/github-trending-panel.tsx` 已接GitHub Trending；`apps/web/src/features/trend-radar/social-trending-panel.tsx` 接X/TL1并轮询。
- `apps/web/src/lib/api/client.ts` 定义workspace scoped github-trending/social-trending请求；`apps/api/src/recommendations/social-trending.service.ts` 有真实来源、权限和导入逻辑。其余五个平台不能因为存在发布渠道就当作热榜采集器存在。
- 现有InspirationItem保存来源、平台、内容、标签和指标快照；命名多线索集合目前是原型状态，不新增数据库模型。
- `apps/desktop/src/main/index.ts` 外链走系统浏览器，未接原生内嵌浏览器。本轮仅原型iframe；HTTPS域名白名单、拒绝凭据和非HTTPS链接，保留平台嵌入限制，不绕过CSP/登录。空白不宣称成功，可复制链接。

## 组件与状态

新增 `src/project-hub.tsx`、`trend-discovery.tsx`、`asset-library.tsx`、`source-browser.tsx`，复用现有Panel、语言Context、Demo store、任务和Studio导航。`workspace-resources.ts`承载来源、命名灵感、研究提纲、素材元数据和项目草稿。老schema-2草稿回填新增字段，不清除原项目与对话；不新增依赖、API、Migration或Runtime改动。界面中英切换不翻译用户输入和素材名称。

## 验收与边界

`prototypes/creator-workspace-exploration/evidence/workspace-upstream/acceptance.json`：7组新增场景通过，包含命名/去重、来源到会话、模板标签、音乐空态和文件元数据、项目隔离草稿/刷新/归档恢复/任务事件。三模块两种语言在1440/1024/768/430/375宽度验证无横向溢出。`regression/`保留原10组创作链回归，`home-regression/`保留首页11组回归。

浏览器原文测试拦截并返回测试页面，证明用户点击后frame导航和关闭行为；不证明七个平台允许嵌入。转发外部请求0、业务写入0、真实模型与发布0。截图含platform-trends、research-draft、source-browser、asset-library-skills、project-workspace及中英文窄屏。

## 后续接入

先约定项目会话、编辑保存和产物应用契约，再复用现有GitHub/X只读API和权限；评估命名灵感集合是否可复用现有分类关联，避免重复建模。其余平台需合法采集能力与失败/过期状态；挖掘需受控研究任务与来源核验；桌面内嵌浏览器需独立安全设计。文件正式入库需上传、存储和下载契约。发布中分组当前依据演示交接包，不等于平台实际发布成功。当前不进入正式业务改造。
