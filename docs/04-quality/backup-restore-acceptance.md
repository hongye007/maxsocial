# 数据库与服务端产物独立恢复验收

日期：2026-11-04。复用工作区 `cmw1zintt00e6w55f8cke50ba` 中两期真实作品及原有审批、
生产/恢复任务、发布包和两平台任务，不重新制作、不模拟成功发布。

机器证据：[backup-restore-2026-11-04.json](acceptance/backup-restore-2026-11-04.json)。
操作协议：[数据库与产物备份恢复](../02-domain/backup-restore.md)。

## 实际备份与还原

备份目录：`/Users/admin/Documents/MaxSocialContent/backups/recovery-20261104`，约 3.4 GB。
清单可信 SHA-256：

```text
f5bfe6626e0923c592f9487a1cc7b35cce79defce3228ef0ae05cbe56b427b9a
```

受控数据库写锁和导出快照下，备份完整 public schema 的 55 张表、全部应用记录与迁移历史，
以及 241 份已上传产物和 8 份已保存离线包，共 249 个引用文件。不是只备份这两件作品的 JSON。
所有引用文件存在且大小/哈希有效；非引用文件和 partial 不冒充有效备份。

新建 `postgres:16-alpine` 容器 `maxsocial-recovery-20261104`，独立命名卷
`maxsocial-recovery-20261104-data`，全新数据库，随机密码通过私有 0600 文件配置，仅绑定本机
随机端口 50634。未复用原数据库端口/卷，没有覆盖原库。恢复文件位于
`/Users/admin/Documents/MaxSocialContent/acceptance/database-recovery-20261104/restored-artifacts`，
不是原服务端目录，也不是对它的软链接。

使用真实 `pg_restore` 严格导入，逐表核对行数、迁移名称/校验值，逐件核对全部文件后才标记
还原成功。`pnpm smoke:backup-recovery` 的五个连续阶段全部通过，退出码 0。

## 业务端到端核对

1. 两件作品、选题、平台文案及其历史版本、资产审批、生产任务/运行、产物、发布包/平台任务、
   系列配方默认值、批次与工作区审计，恢复库与原库完整结构化比较一致；记录整体校验值。
2. 独立 API 在 `127.0.0.1:51227`、PID 20112 启动，数据库和文件根均指向恢复目标。原 API
   4000、Web 3000 保持原进程，未停止其他项目。独立 API 禁止所有现有 real-send 开关，未启动
   发布/通知 Worker。
3. 两件队列仍为 publish_ready，completed=0，批次仍未完成；当前审阅 digest、平台文案版本、
   成品审批、阶段清单、任务 root/retry/sourceArtifactId 血缘及两平台独立状态与原 API 一致。
4. 暂时移开原工作区服务端文件目录，恢复环境仍能读取两件真实成片并校验生产 SHA-256；全部
   8 份原离线包下载校验一致，两件主交接包解压到独立目录运行 `verify.mjs` 均通过。
5. Chromium 复用原前端静态页面，但所有 API 请求均转发独立恢复 API；不会从原 API 读取业务
   数据。实际检查两件队列/交接界面并下载两份离线包，哈希一致，浏览器无错误、外部请求为零。
6. 恢复环境还能重新导出两件当前快照并下载；新的独立 Runtime 进程返回 idle，无新增 render、
   无执行器重跑。恢复库成功发布任务为零，等待/失败没有变成成功。
7. 原文件目录已恢复原位，原库两期完整结构与起始快照一致。隔离 API 已退出，隔离 PostgreSQL
   容器已停止；新卷、恢复目录、备份和私有配置保留用于复查，原服务继续运行。

## 保护与故障负例

- 恢复到原数据库：拒绝；恢复到已有非空库：拒绝；复用已有文件目录：拒绝。
- 可信清单值不符：拒绝；数据库 dump 同长度单字节损坏：拒绝，测试后恢复原字节。
- 上述失败前后原库和恢复库两期结构均不变，未创建伪成功或覆盖已有目标。
- 单元测试覆盖 dump/文件损坏、缺失/额外清单项、目录穿越、重复路径和 tar 符号链接。
  完整备份校验还检查归档内每件文件，而不只检查 tar 外层哈希。

## 发现与修复

第一次严格恢复遇到 PostgreSQL 新库默认存在 `public` schema，而 dump 会重建它，触发
`schema public already exists`。已增加目标对象空库检查，并只移除空 public（无 CASCADE），
再执行严格导入；修复后的实际新库还原及全链验证通过。导入提前退出导致的管道 EPIPE 也改为
明确的导入失败，不再把文件复制完成误当数据库恢复完成；失败目标不自动删库或覆盖。

API 类型检查、完整 API 测试（含新备份校验测试）、新增实现与工具 ESLint 零警告、修改
whitespace 检查通过。

## 复现与边界

先按协议创建新独立 PostgreSQL/目录，配置受保护的 `private-target.json`（url、container、
artifactRoot），完成 `backup:store restore`，再运行 `pnpm smoke:backup-recovery`。验收脚本的
`MAXSOCIAL_RECOVERY_ACCEPTANCE_ROOT`、`MAXSOCIAL_BACKUP_DIRECTORY`、
`MAXSOCIAL_BACKUP_MANIFEST_SHA256` 可指向另一次新恢复。业务测试会在恢复库创建两个新导出，
重跑完整比较需要再次从备份恢复到新目标。

本轮证明同机独立 PostgreSQL 实例与独立文件目录的逻辑灾难恢复，未宣称跨机器环境配置、
WAL/PITR、掉电一致性、自动异地备份或原 Runtime 未上传计算结果的恢复。备份包含敏感应用记录，
不进入 Git；仓库仅保存无凭证结构化验收记录。全程未实际对外发布。
