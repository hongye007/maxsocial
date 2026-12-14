# 全局状态词典

运行态与展示态分离；本轮不改变任何数据库枚举或业务状态转换。映射源码 `apps/web/src/lib/environment/environment-model.ts`。未知状态显示原值、中性视觉，禁止猜测成功。

| 领域 | 原始状态 | 展示 | 视觉 |
| --- | --- | --- | --- |
| 内容 | draft / editing | 草稿 / 编辑中 | 中性 / 信息 |
| 内容 | ready_for_review / reviewing | 待审核 / 审核中 | 注意 / 信息 |
| 内容 | approved / rejected / archived | 已通过 / 已退回 / 已归档 | 成功 / 注意 / 中性 |
| 保存 | dirty / saving / saved / failed | 未保存 / 保存中 / 已保存 / 保存失败 | 注意 / 信息 / 成功 / 危险 |
| AI任务 | pending / queued | 等待执行 / 排队中 | 中性 |
| AI任务 | claimed / running / waiting_approval | 执行中 / 执行中 / 等待确认 | 信息 / 信息 / 注意 |
| AI任务 | completed / failed / cancelled | 已完成 / 执行失败 / 已取消 | 成功 / 危险 / 中性 |
| AI任务 | cancel_requested / interrupted | 取消中 / 已中断 | 注意；不能显示成已取消/已完成 |
| 生产 | pending / running / completed | 待制作 / 制作中 / 制作完成 | 中性 / 信息 / 成功 |
| 生产 | review_ready / approved / rejected | 待审核 / 审核通过 / 审核未通过 | 注意 / 成功 / 危险 |
| 发布 | pending / preparing / ready | 待准备 / 发布包准备中 / 发布包已准备 | 中性 / 信息 / 成功 |
| 发布 | waiting_approval / waiting / scheduled | 等待用户确认 / 等待平台交接 / 已排期 | 注意 / 中性 / 中性 |
| 发布 | handed_off / publishing / published | 已交接平台 / 平台发布中 / 已发布 | 信息 / 信息 / 成功 |
| 发布 | failed / cancelled | 发布失败 / 已取消 | 危险 / 中性 |

`published_demo` 仅是原型演示结果，来源固定 demo；不写进真实发布记录。正式外观只省略可视 Demo 后缀，不改变 provenance、计数或数据。Demo 外观徽标带 Demo；真实发布数原型始终0。

## 组件

StatusBadge 复用现有 Badge 原语及 neutral/info/success/warning/danger tone，不新增颜色系统。TaskStatus 是任务领域适配。SaveIndicator 显示保存范围；memory 永远附“草稿”，不能当作服务端成功。现有正式业务页保持已验证的状态转换与国际化键；新词典统一定义新增展示，既有同义状态通过文案目录对齐，不批量重写业务枚举。

PageHeader、EmptyState、Skeleton、Drawer、Toast、Button 继续来自现有 ui/primitives 与 ui/patterns。确认弹窗与通知优先使用现有模式；原型 Panel 只用于隔离实验，未提升为正式替代组件。图标配文字，不以颜色单独表达。错误危险红，待确认橙，成功绿，不把普通标签染成多色。

## 不可折叠的语义

AI检查结果≠人工审核通过；completed task≠final media获批；包ready≠平台published；单平台published≠两平台整体成功。运行中取消必须先 cancel_requested，服务端确认才 cancelled。原型前端取消只演示其自己的本地状态机，不声称复现真实租约协议。
