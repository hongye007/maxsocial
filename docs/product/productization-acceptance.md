# 产品化治理验收

日期：2026-11-05。分支codex/local-runtime-foundation，基线8752e0c4。本轮完成展示层、环境预览层和公共文案/状态组件；没有改变业务API/数据库/Runtime/生产运行配置/权限。待产品负责人验收，不提交、推送、合并或部署。

## 审计与实现

先扫描19条正式路由、公共组件、i18n与旧原型，A–F分类见productization-audit.md，再实现根环境Provider。共享新比较原型覆盖Creator Home、Discovery、Inbox、Session、Brief和Studio全链路。旧55616原型完整保留为历史证据，未为文案治理修改它；评审使用新55618环境感知Baseline/A/B。

实际环境由服务器MAXSOCIAL_DISPLAY_ENV/NODE_ENV解析。开发/原型环境提供Demo Preview和Production Preview；切换只更新展示Context与偏好，不刷新或重挂载页面，不进入生产。Staging/Production没有切换器，Production没有开发工具栏、重置或Mock登录入口。

正式i18n采用中英文对照修订：页面scaffold/未来API说明改为用户工作说明；Mock ready改离线验证就绪；Mock成功改离线彩排成功（不连接平台）；runtime mock任务改离线验证任务。真实dry-run、无权限、失败、中断和发布门禁保留。完整前后对照见审计与product-copy-guidelines.md。

StatusBadge复用原Badge色彩角色，TaskStatus和SaveIndicator共享词典；新队列、发布状态与保存指示实际使用。现有PageHeader/Button/Drawer/EmptyState/Skeleton/Toast保持，未另起正式UI系统。实验Panel和布局不推广到正式业务。

## 已执行检查与证据

| 检查 | 结果与边界 |
| --- | --- |
| 正式Web构建 | 隔离临时目录，生产构建通过；见prototype evidence/formal/build.log |
| 独立原型构建 | .next-build生产预览，通过；不覆盖正式.next |
| Type Check | 正式Web及独立原型通过 |
| Lint | 正式app/src、独立原型src/scripts零warning |
| 既有回归 | pasted-text-attachment、agent-task-progress、markdown-message、queue-operation-results四组通过 |
| 环境单测 | 四环境、非法配置、Production锁定、用户内容保留、保存草稿范围、取消中/发布包/发布成功区别通过 |
| 原型端到端 | 10组场景、16路由双外观、五阶段文案及6屏宽实际交互；evidence/acceptance.json |
| 正式路由 | 18非根路由×实际Production/Development；根为redirect；未登录、外部API拦截，evidence/formal/environment-smoke.json |
| 静态边界 | 历史42文件hash、6素材hash、无新业务网络集成、修改范围与文档完整性；evidence/static-check.json |

已保留57张截图。截图和复现命令见prototypes/creator-workspace-exploration/ACCEPTANCE.md。两模式主模块截图与正式站截图分开，后者的未登录状态不冒充真实业务数据。

## 状态与安全结论

预览模式不进入任何API参数，不更改权限/任务/审批。原型端到端记录外部请求0、业务写请求0、浏览器异常0；所有任务、交接与回执均为Demo数据。正式站测试会产生既有认证查询尝试，全部由测试拦截，真实API转发0，新增环境机制没有请求。没有真实模型、图片/视频生成、付费或平台发布，真实发布计数保持0。

保存失败注入QuotaExceededError后不显示已保存；恢复存储并显式重试只保留一次新版本。未保存正文在切换外观时保留。用户含Demo的标题、标签、文件名、消息及证据URL保持；系统copy与用户内容分开。1/2平台成功不算整体完成；内容版本变化使旧批准/包失效，历史Artifact不删除。

## 修改清单

正式4个既有文件：apps/web/app/layout.tsx（安装Provider/CSS）、features/auth/auth-form.tsx（仅开发Mock入口可见性）、features/channels/channel-list-page.tsx（占位文案）、lib/i18n/messages.ts（中英文产品文案与同义状态）。新增apps/web/src/lib/environment/五文件。没有修改认证处理器、API客户端、Schema、迁移、Runtime或配置文件。

新增隔离prototypes/creator-workspace-exploration/（源码、脚本、现有参考媒体、说明及证据）；新增设计文档12–19和本次五份治理文档。逐文件清单在原型evidence/changed-files.txt。之前的prototypes/creator-studio仍为原有未跟踪成果，不计本轮重写。

## 遗留问题与验收限制

1. 正式workspace真实数据、设置深层表单、真实通知/邮件、上传、Runtime和平台连接未在本轮重做实际业务E2E；后端无改动且已有四组前端测试通过，不能据此声称全业务能力重新验收。
2. 上游完整Discovery/Session/Brief与多媒体生产仍是隔离Demo；真实合同缺口见18-technical-integration-impact.md，不能把外观预览当成接入完成。
3. 暗色策略有token演示，尚未完成全部正式组件/媒体对比认证。正式组件视觉不做破坏性重构。
4. 历史原型保留Demo文案；它是不可变对照，不纳入新环境切换。新增业务页必须显式采用环境/状态组件并进入巡检。
5. 预览偏好与Demo数据为同tab浏览器存储，非服务器持久化、跨设备恢复或生产权限隔离。

下一步只进行产品评审。获准进入Phase2后，先做保存/版本/Brief契约和真实数据回归，不直接批量替换正式页面或开放自动发布。
