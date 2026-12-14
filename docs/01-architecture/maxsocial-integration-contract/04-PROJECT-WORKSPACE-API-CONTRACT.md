# Project Workspace API 契约

契约名：`maxsocial.project-workspace.v1`

目标：一次读取足够渲染一个 Project 及其多个 Content 的工作区，不要求 Web 客户端自行连接领域对象。

## Endpoint

```http
GET /workspaces/{workspaceId}/projects/{projectId}/workspace
Accept: application/json
If-None-Match: "optional-view-digest"
```

成功：`200` + `ETag`；未变化：`304`。未授权或跨 workspace 的对象统一按既有权限策略返回 404/403，不泄露其他 workspace 身份。

兼容期：`projectId` 可接受旧 `ContentProject.id`，响应标记 `legacy_1to1`。以后引入原生 Project 身份时，旧 ID 保持 alias，不让已有深链失效。

## 顶层响应

```ts
type ProjectWorkspaceResponse = {
  schemaVersion: 'maxsocial.project-workspace.v1';
  workspaceId: string;
  project: ProjectSummary;
  contents: ContentWorkspace[];
  compatibility: CompatibilityInfo;
  generation: number;
  viewDigest: string;
  generatedAt: string;
  links: WorkspaceLinks;
};
```

`generation` 用于 Project 聚合级 CAS；每个 Content 仍保留自己的 generation。`viewDigest` 覆盖所有首屏业务状态，不包含临时下载 URL、长事件文本和完整指标历史。

## Project

```ts
type ProjectSummary = {
  id: string;
  name: string;
  status: 'active' | 'publishing' | 'published' | 'archived';
  contentCount: number;
  createdAt: string;
  updatedAt: string;
  permissions: {
    read: boolean;
    edit: boolean;
    execute: boolean;
    approve: boolean;
    publish: boolean;
    archive: boolean;
  };
};
```

Project 状态是服务端派生摘要，不是可任意写入的 workflow stage。

## Content Workspace

```ts
type ContentWorkspace = {
  id: string;
  projectId: string;
  name: string;
  contentType: 'video' | 'image_post' | 'article' | 'audio' | 'mixed' | 'unknown';
  language: string;
  phase:
    | 'brief_pending'
    | 'planning'
    | 'producing'
    | 'reviewing'
    | 'release_preparation'
    | 'publishing'
    | 'published'
    | 'archived';
  generation: number;
  headRevision: ContentRevision;
  confirmedRevision: ContentRevision | null;
  brief: BriefView;
  productionSelection: ProductionSelection | null;
  sources: SourceSnapshot[];
  files: FileReferenceView[];
  execution: ExecutionSummary;
  approval: ApprovalSummary;
  channelPosts: ChannelPostView[];
  blockers: Blocker[];
  nextActions: NextAction[];
  createdAt: string;
  updatedAt: string;
};
```

### Revision、Brief、Skill / Template

```ts
type ContentRevision = {
  id: string;
  ordinal: number;
  parentRevisionId: string | null;
  contentDigest: string;
  productionDigest: string;
  sourceIds: string[];
  confirmedAt: string | null;
  createdAt: string;
};

type BriefView = {
  topic: string;
  objective: string;
  audience: string;
  coreArgument: string;
  angle: string;
  platforms: string[];
  language: string;
  creationPreset: string | null;
};

type ProductionSelection = {
  skill: { id: string; versionId: string; version: string; manifestDigest: string };
  template: { id: string; versionId: string; version: string; digest: string };
  recipe: { id: string; version: string } | null;
};
```

未选择 Skill/Template 时 `productionSelection=null`，不得由 UI 根据名称猜测默认版本。

### 文件和素材

```ts
type FileReferenceView = {
  referenceId: string;
  role: string;
  ownerKind: string;
  ownerKey: string;
  file: {
    id: string;
    name: string;
    kind: string;
    headVersionId: string | null;
  };
  version: {
    id: string;
    ordinal: number;
    filename: string;
    contentType: string;
    byteSize: number;
    sha256: string;
    productionDigest: string;
    taskId: string | null;
    runId: string | null;
    projectRevisionId: string;
  };
  isHead: boolean;
  download: { href: string; expiresAt: string | null } | null;
};
```

响应必须返回引用的精确 version，不能只给 `fileId` 后让客户端再取 head。

### Task / Run / Event / Artifact

```ts
type ExecutionSummary = {
  activeTaskId: string | null;
  tasks: Array<{
    id: string;
    kind: string;
    status: string;
    projectRevisionId: string | null;
    inputDigest: string | null;
    rootTaskId: string | null;
    retryOfTaskId: string | null;
    latestRun: { id: string; status: string; startedAt: string; completedAt: string | null } | null;
    latestEvents: Array<{ id: string; level: string; message: string; createdAt: string }>;
    artifacts: Array<{
      id: string;
      kind: string;
      filename: string;
      fileVersionId: string | null;
      runId: string | null;
    }>;
  }>;
  historyHref: string;
};
```

首屏最多返回每个 Content 20 个 task、每个 task 10 个最近 event 和必要 artifact 摘要。完整事件流走 `historyHref` 分页。

### Approval

```ts
type ApprovalSummary = {
  overall: 'not_ready' | 'pending' | 'approved' | 'rejected' | 'stale';
  subjects: Array<{
    decisionId: string;
    subjectType: 'file_version' | 'content_version';
    subjectId: string;
    action: 'approve' | 'reject' | 'revoke';
    contentDigest: string;
    dependencyDigest: string;
    purpose: string;
    actorUserId: string;
    createdAt: string;
    current: boolean;
  }>;
};
```

`current` 必须由服务端将 decision digest 与当前依赖重新比较后计算。

## ChannelPost / PublishAttempt / Publication

```ts
type ChannelPostView = {
  id: string;
  contentId: string;
  channel: {
    id: string | null;
    platform: string;
    accountName: string | null;
    accountHandle: string | null;
  };
  contentType: string;
  state:
    | 'draft'
    | 'needs_input'
    | 'validating'
    | 'ready'
    | 'publishing'
    | 'published'
    | 'failed'
    | 'archived';
  selected: {
    contentRevisionId: string;
    contentVariantId: string | null;
    contentVersionId: string | null;
    fileVersionIds: string[];
  };
  validation: {
    status: 'not_run' | 'blocked' | 'passed' | 'stale';
    issues: Array<{ field: string; code: string; message: string }>;
    validatedAt: string | null;
  };
  latestAttempt: PublishAttemptView | null;
  publication: PublicationView | null;
  attemptCount: number;
  historyHref: string;
  compatibility: CompatibilityInfo;
};

type PublishAttemptView = {
  id: string;
  rootAttemptId: string;
  retryOfAttemptId: string | null;
  provider: string;
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  progress: Array<{ step: string; status: string; at: string; detail?: string }>;
  failure: { code: string; message: string } | null;
  startedAt: string | null;
  completedAt: string | null;
};

type PublicationView = {
  id: string;
  sourceAttemptId: string;
  receiptSource: 'adapter' | 'operator_reported';
  releaseUrl: string | null;
  externalId: string | null;
  publishedAt: string;
  versionPins: {
    contentRevisionId: string;
    contentVersionId: string | null;
    fileVersionIds: string[];
    releaseSnapshotId: string;
  };
  metrics: {
    latestSnapshotId: string | null;
    latestSnapshotAt: string | null;
    snapshotCount: number;
    href: string;
  };
};
```

一个 Content 的两个 ChannelPost 必须独立计算状态。一个平台取得 Publication 不得把另一个平台推进到 published。

## Compatibility

```ts
type CompatibilityInfo = {
  mode: 'native' | 'legacy_1to1' | 'derived' | 'ambiguous' | 'orphaned';
  sourceEntityType: string;
  sourceEntityIds: string[];
  warnings: Array<{ code: string; message: string }>;
};
```

`ambiguous/orphaned` 默认只读；命令接口必须拒绝并给出稳定 reason code。

## Links 与分页

聚合首屏不包含：完整对话消息、文件 bytes、全部 Run/Event、所有历史 PublishAttempt、全量 Metrics。响应必须返回：

```ts
type WorkspaceLinks = {
  self: string;
  messages: string;
  taskHistory: string;
  fileHistory: string;
  publicationHistory: string;
  metrics: string;
};
```

所有历史接口使用 opaque cursor 和固定排序 `(createdAt desc, id desc)`。

## 缓存与一致性

- `ETag` 使用 `viewDigest`，服务端从 committed data 计算。
- 写命令成功后返回新 `generation/viewDigest` 或该聚合的 `self` 链接。
- UI 使用条件 GET，不把本地 optimistic 状态当成最终发布回执。
- 临时 URL、Runtime 心跳时间和轮询进度不得导致无意义的整个 Project ETag 抖动；它们可使用子资源 digest。

## 错误

```json
{
  "error": {
    "code": "CONTEXT_CONFLICT",
    "message": "Project workspace changed. Reload before retrying.",
    "retryable": true,
    "requestId": "...",
    "issues": [{ "field": "contents[0].channelPosts[1].selected", "code": "VERSION_STALE" }],
    "current": { "generation": 9, "viewDigest": "..." }
  }
}
```

核心 codes：`CONTEXT_CONFLICT`、`VERSION_STALE`、`APPROVAL_STALE`、`CHANNEL_POST_AMBIGUOUS`、`RECEIPT_REQUIRED`、`PUBLISH_ATTEMPT_ACTIVE`、`SOURCE_UNAVAILABLE`、`WORKSPACE_SCOPE_VIOLATION`。

## 现有 API 的适配来源

首版聚合器复用：

- Creator context：`GET /workspaces/:w/content-projects/:p/context`
- Project files：现有 creator file service
- Publishing review/package/job/metrics service
- Channel service 和 workspace membership

聚合必须在 API 服务端完成，并遵守有界查询；禁止 Web 并发调用这些接口后自行拼业务主键关系。
