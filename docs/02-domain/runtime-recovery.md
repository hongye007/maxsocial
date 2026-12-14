# Runtime 长任务可靠性（P0.5）

已实现并完成本机端到端故障注入验收；所有测试均未对外发布。

## 租约和运行权

Runtime 健康心跳与任务租约独立。任务绑定 activeRunId，默认租约 90 秒，执行及交付期间每 10 秒续约。API 每 15 秒清理过期任务，任务读取也触发清理。服务端使用事务行锁校验 run、租约和状态；旧 run 的事件、产物与完成回调不能跨越终态或替代任务边界。

生产 Runtime 必须声明 `task_lease_v1`；旧客户端需升级后才能领取作品生产。`MAXSOCIAL_TASK_LEASE_MS` 可调整 API 租约（至少 5 秒），`MAXSOCIAL_TASK_TIMEOUT_MS` 调整 Runtime 执行超时（默认 31 分钟）。客户端按剩余租约和请求耗时保守停止工作。

租约失效转为 interrupted，绝不自动重领并重跑未知进度的命令。Runtime 本地单实例锁阻止同一身份的两个 daemon 同时执行。

## 本机 Fresh 自启动与重连

Web-only Fresh 可独立用 macOS 用户级 LaunchAgent 管理 Runtime，使用 Fresh 原有配置和独立服务名 `com.maxsocial.fresh.runtime`。登录时启动，进程退出由 launchd 拉起。API 暂时不可达或请求超时时，Runtime 保留当前身份并继续重试心跳。Web 的「CLI 执行」页可见时每 5 秒更新状态，并在网络重新联通或切回页面时立即检查。

## 取消、超时与中断

待执行或已中断任务可直接取消；执行中先进入 cancel_requested，客户端停止所拥有进程树，再确认 cancelled。断线未确认时由租约到期收敛，界面不会提前宣称命令已经停止。超时亦终止子孙进程，保留已有文件和已上传产物。

macOS/Linux 执行器使用独立进程组及父进程存活守护，处理 Runtime 被 SIGKILL 的情况；还扫描拥有的后代，覆盖脱离进程组的子进程。本轮在 macOS 实测取消、超时与 daemon 崩溃后的子孙进程终止；Windows taskkill 分支未做跨平台崩溃验收。

## 交付恢复与显式重试

Runtime 在网络交付前把计算结果、文件路径、SHA 和上传映射写入权限 0600 的原子日志 `recovery.json`，不写 Runtime token。进程重启后只恢复 computed 阶段的上传及完成请求；不会执行原命令。SHA 不符时停止交付，保留文件供检查。产物元数据创建成功后、二进制上传前即保存源产物 ID，即使上传已提交但响应丢失，checkpoint 重试仍保留 sourceArtifactId。该映射仅表示血缘，不代替上传确认；恢复仍需重传及校验。

原任务没有替代任务且未取消时，可以恢复原 run 的 finalizing 租约。已有替代任务时，旧 run 被拒绝。用户也可选择：

- checkpoint：新建有血缘的任务，复用本机已完成计算结果，只重新交付；缺少日志或文件时失败关闭。
- restart：明确创建新尝试并重新执行。原任务、原 run、原产物仍可查看。

任务保存 retryOfTaskId、rootTaskId、attempt、retryMode；同一原任务只允许一个直接替代任务，同模式重复请求返回已有任务，换模式冲突。后续再次重试须基于最新失败尝试。产物与导入 Asset 保留原任务/run 和源产物映射；工作区成员可下载失败、取消任务中已上传但尚未导入的文件。

## 幂等边界

作品启动按工作区 requestKey 和规范化请求摘要去重；同键改变输入返回冲突。领取按 Runtime 和 requestKey 去重。产物按 task/run/clientKey 去重并检查内容一致性，上传和 completionKey 支持丢失已提交响应后的重传。完成副作用（导入资产、审计和通知）只发生一次。

发布重试保存 retryOfJobId/rootJobId，保留失败原任务。整体发布成功只采用同平台、同发布包的有效替代尝试，仍要求所有目标平台成功及人工证据完整。外部适配器在发送前原子占用 scheduled → publishing；相同任务不能重复发送。没有收到供应商响应的未知结果停留 publishing 并记录审计，不自动重试。供应商侧不提供幂等协议时，不能承诺跨系统 exactly-once；必须先核对原请求结果。

## 验收

`pnpm smoke:runtime-recovery` 使用真实 FFmpeg 文件处理、独立 Runtime 进程、浏览器及本地故障代理，注入已提交领取/产物/上传/完成响应丢失、断线后交付恢复、租约超时、旧回调、并发重复请求、取消、执行超时、daemon SIGKILL、checkpoint 缺失与显式 restart。验证唯一执行次数、保留的 MP4、下载、任务和产物血缘及发布目标聚合。测试代理使用系统分配端口，不接管现有服务。

与 P0.2 作品启动、P0.3 真实 GitHub 视频渲染审批、P0.4 两平台人工交接 smoke 联合回归。验收文件默认 `/tmp/maxsocial-p05-acceptance.json`，浏览器截图 `/tmp/maxsocial-p05-recovery.png`；不包含凭据，不进行任何实际平台发送。

P0 单作品完整链路（真实配方渲染、丢失已提交上传响应、checkpoint 新任务、审批、两平台人工交接）使用 `pnpm smoke:p0-e2e` 验证，记录见 [P0 Full-Chain Acceptance](../04-quality/p0-e2e-acceptance.md)。
