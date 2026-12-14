# 发布云端同步恢复与自定义发布渠道规范

版本 1.0。本文定义 MaxSocial 的两项核心发布扩展能力：

1. **发布云端同步与本地清除后恢复**（基于 S3 / Cloudflare R2 / MinIO 对象存储与 SHA-256 校验快照）
2. **自定义发布渠道与格式规范**（支持个人静态博客、凯文说及任意自建内容站）

## 1. 发布云端同步与恢复

### 存储后端
- 复用并扩展 `StorageSettingsController` 与 `s3-storage.ts`，支持工作区级配置 **Cloudflare R2** 或 **S3 兼容 / MinIO**，同时支持服务端环境变量默认兜底（`MAXSOCIAL_S3_ENDPOINT`、`MAXSOCIAL_S3_BUCKET`、`MAXSOCIAL_S3_ACCESS_KEY_ID`、`MAXSOCIAL_S3_SECRET_ACCESS_KEY`、`MAXSOCIAL_S3_REGION`）。

### 同步内容与对象布局
- 媒体二进制对象：`workspaces/<workspaceId>/objects/<sha256前2位>/<assetId>`（上传前校验本地 `sha256`）
- 版本化快照：`workspaces/<workspaceId>/publish-sync/snapshots/<timestamp>--<snapshotId>.json`
- 最新指针：`workspaces/<workspaceId>/publish-sync/latest.json`
- 快照结构（`schemaVersion: maxsocial.publish-sync.v1`）：覆盖 `customChannelDefinitions`、`channels`（不含明文凭据与本地浏览器 Cookie）、`externalPublishAssets`、`externalPublishDrafts`、`publishPackages`、`publishJobs`，并携带 `manifestSha256`。

### 接口与安全边界
- `GET /workspaces/:workspaceId/publishing/cloud-sync/status`：查询云端状态、素材已上云/仅本机/已释放本地统计及快照列表。
- `POST /workspaces/:workspaceId/publishing/cloud-sync/push`：增量上传未同步素材并生成校验快照。
- `POST /workspaces/:workspaceId/publishing/cloud-sync/clear-local`（需显式确认 `CONFIRM_CLEAR_LOCAL_CACHE`）：仅删除已记录上云且经 `HEAD` 验证存在的本地文件，未同步文件受保护不删除。
- `POST /workspaces/:workspaceId/publishing/cloud-sync/restore`（需显式确认 `CONFIRM_CLOUD_RESTORE`）：校验 `manifestSha256` 与每个资产的 `sha256`，幂等恢复数据库记录与缺失的本地二进制文件。
- 按需透明回拉：`openExternalAsset` 读取本地文件缺失时，自动从云端对象存储拉回并校验 `sha256`。

## 2. 自定义发布渠道与格式规范

### 数据模型与协议
- `ChannelPlatform` 新增 `custom`；新增工作区表 `CustomChannelDefinition`（版本化 `version`，归档软删不破坏历史发布包血缘），创建时自动关联一个 `Channel`。
- 支持三种标准投递协议：
  1. `webhook_v1`：向目标站点发送 `maxsocial.publish-webhook.v1` JSON，携带 `X-MaxSocial-Idempotency-Key`、`Authorization` 与 `X-MaxSocial-Signature-256`（HMAC-SHA256），解析返回的 `{ externalId, url }` 作为发布回执。
  2. `git_markdown`：按路径模板（如 `content/posts/{{yyyy}}-{{mm}}-{{slug}}.md`）渲染带 YAML Frontmatter 的 Markdown 文件，通过 GitHub Contents API 提交到目标仓库并返回链接。
  3. `manual_handoff`：按规范校验并渲染成标准 Markdown/HTML，生成人工交接任务并指引前往后台发布。

### 格式规范（Format Spec）
- 每个渠道定义正文格式（`markdown` / `mdx` / `html` / `plain_text`）、媒体模式、标题/正文/封面/标签约束、可扩展自定义字段（`text` / `textarea` / `select` / `boolean` / `number` / `url` / `tags`，支持必填与正则）以及输出模板（`outputTemplate`）。
- 内置三大预设蓝图：「凯文说 / 自建内容站（Webhook v1）」「个人静态博客（Git + Markdown）」「自定义专栏（规范化人工交接）」。
