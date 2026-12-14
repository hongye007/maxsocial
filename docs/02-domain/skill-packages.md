# 工作区 Skill 安装与关联资产

## 入口与职责

用户在全局助手输入「安装 Skill + 公开 GitHub 仓库地址」。全局助手提交有工作区权限的安装任务；Runtime 获取锁定提交，使用当前 CLI 的只读分析步骤识别用途、输入、输出和依赖。上游文档属于待分析数据，不能授予新权限。

Skill 一次安装到 MaxSocial 管理的 `skills/<workspace>/<package>/<commit>`，不复制到 Codex 或 Claude 的全局目录。角色任务携带服务端解析的版本清单，在当前 CLI 启动时加载锁定的 SKILL.md。制作任务也按 SkillVersion、提交、入口校验值和清单摘要校验，文件发生改变时拒绝执行。

上游的 Skill 和描述保持原样。中文用途摘要、能力目录、来源、依赖检查和资产关联放在 MaxSocial 安装清单，不回写上游文件。

## 三种状态必须区分

1. **已安装**：代码已获取，版本、入口与清单可校验。
2. **上游声明能力**：分析文档所得的能力，不代表已完成操作验证。
3. **已验证执行**：真实任务调用工具并产生产物；制作任务还需通过媒体检查和独立 Agent 验收。

普通 OCR Skill 可以进入同一注册和角色加载机制，但是否能识别图片必须检查其本机工具或 API 依赖，并用真实输入验证。不能根据 README 把它标成已验证 OCR。安装也不自动授权发布、增加凭据或执行上游任意安装脚本。

## 资产及执行适配

通用部分负责安装、分析、锁定、任务加载和关联清单。制作引擎需要明确的输入输出适配：

- Shotcraft：识别其镜头配方目录和 Ink Press 模板；通过自身锁定的 Remotion 依赖制作工程。
- Lemo：识别自身 STYLE.md 风格目录；通过自身 HTML render(t) 与视频渲染器制作。不能将 Lemo 风格标成现成的 Remotion Composition。
- 其他 Skill：先登记说明与依赖，按具体工具契约验证执行；不把未适配的渲染器伪装成可直接套用的内置模板。

模板和动效卡保存来源 Skill、提交、配方源码路径与上游参考样片。参考样片不表示已经为当前作品渲染，也不能把样片中的虚构产品当成真实产品素材。Lemo 的 `_template` 等开发骨架不进入可选目录。

资产库按全部来源、MaxSocial 内置、工作区自建和已安装 Skill 筛选，并叠加名称、用途、ID、仓库等关键词搜索。新增安装来源自动出现在筛选项；停用安装的关联资产不再进入新任务候选。

## 安装账本与卸载

安装清单和审计记录包含：来源仓库/提交、SkillVersion、入口 SHA-256、运行设备、分析出的能力、模板及动效绑定、专属安装目录、依赖检查、安装任务及实际进度。

卸载在工作区事务锁内处理：

- 安装、更新或使用中的任务会阻止卸载。
- 停用 Skill，撤销角色绑定与关联资产的新建候选入口。
- 仍被项目修订或历史任务引用的锁定文件保留，以便查证和重现。
- 无引用时由原 Runtime 将该 Skill 的专属目录移至 `.uninstalled`，不删除其他 Skill、系统 Node/FFmpeg 或共享依赖。
- Runtime 离线时先完成注册停用，不宣称本机文件已清理。

安装成功和卸载记录都写审计。作品的口播、样式确认以及发布权限保持由 MaxSocial 控制。

## Project library handoff

The project Copilot pins uploaded/shared PNG and JPEG FileVersions (32 MiB each; 30 files and 128 MiB total). The legacy graphic renderer limit remains a `graphicCompatible` flag rather than hiding large originals. Runtime downloads only exact task-scoped, workspace/project-authorized versions and verifies size and SHA-256. Long screenshots have readable vertical analysis windows; originals are unchanged.

The approved draft's image pins enter the production grant digest and retained input references. Lemo/Shotcraft authors receive originals and analysis views, select materials and timing themselves, and record user-provided provenance. Blank forms and reference boards do not establish completed operations or generated output. Changed narration requires the existing draft confirmation. Artifact collection compares the reported image pins with the approved list.

## Lemo 常用目录（2026-11-19）

当前资产库与新创作 Agent 的 Lemo 候选仅保留六项，顺序统一：dark-keynote（暗色科技发布）、living-screencast（像素小人录屏）、swiss-motion（瑞士动态排版）、iso-infographic（等距信息图）、dataviz（数据叙事）、news-package（电视新闻包装）。其他 Lemo 项不出现在新建选择和筛选结果中；不是另设“全部 Lemo”入口。

统一选择规则在 shared 的 usableSkillPackageAssets 中，API 候选、Web 关联资产与安装登记均使用它。原始 SkillVersion 安装清单、来源校验值和已有作品的锁定版本保留，更新或重装也遵循这组六项；不修改上游源码、不删除共享依赖。

资产筛选栏统一使用 AssetFilterBar 与 FilterSelect：模板用途分段选择、来源、关键词；风格/动效沿用来源与关键词；媒体提供项目、排序、关键词及结果数；口播阶段使用同一分段与搜索样式。筛选控件先于结果和空状态。下拉可搜索、滚动、键盘选择和 Escape 关闭，不在业务页面拼各自的原生 select 样式。
