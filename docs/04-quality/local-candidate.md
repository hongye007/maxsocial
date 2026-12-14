# 本地候选版本：maxsocial-local-rc.20261105.1

候选日期：2026-11-05。范围为当前工作树的本地源码候选版，不是已发布版本。源码压缩包与逐文件
SHA-256 清单位于 `~/Documents/MaxSocialCandidates/maxsocial-local-rc.20261105.1/`。
清单保留基础 Git commit 和 workingTreeSnapshot 标识；没有把既有大量未提交改动混成一次提交。

## 环境和配置

- Node.js **22.22.2**（`.node-version`），pnpm **11.7.0**（packageManager），PostgreSQL 16，Redis 7。
- Python 3 用于源码固化工具；核心 API/Web 不要求本机视频工具。真实视频配方另需完整工程、
  Python 3、FFmpeg/ffprobe、HyperFrames 和已固定的本机 Skill；详见生产配方文档。
- 默认端口：Web 3000、API 4000、PostgreSQL 55432、Redis 56379。启动前检查现有监听；
  已有本项目基础设施可复用，不要杀掉其他项目的服务。改端口需同步连接 URL。
- 复制 `.env.example` 为本机 `.env`；配置 `DATABASE_URL`、`REDIS_URL`、`API_PORT`、`WEB_PORT`、
  `API_URL`、`WEB_URL`、`NEXT_PUBLIC_API_URL`。私有配置和实际数据不进入候选源码。
- `MAXSOCIAL_SERVER_ARTIFACT_DIR` 指向持久目录，默认 `~/.maxsocial/server-artifacts`；与数据库
  配套保留，不放临时目录。需要旧作品时，按备份恢复协议同时还原数据库与文件根。
- Web 的公共 API 地址在构建时固定。修改 `NEXT_PUBLIC_API_URL` 后重新构建 Web；运行时只改
  API 地址不能替换已经写入浏览器包的旧地址。
- 保持 Telegram、Slack、Discord、SMTP 的 real-send 开关为 false；本地启动器拒绝这些开关
  为 true。AI/TTS 外部调用开关也保持 false；实际 Runtime 视频渲染需单独受控配置。

## 新目录复现

先核对候选压缩包 SHA-256，再解压到新目录。压缩包本身不包含依赖、构建缓存、`.git`、`.env`、
数据库、服务端产物或 Runtime 私有配置。使用外部 `source-manifest.json` 逐件核对源码文件。

```bash
cp .env.example .env
# 编辑本机 .env；先检查端口，然后启动或复用本项目 PostgreSQL/Redis。
pnpm ports
docker compose up -d postgres redis
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:deploy
pnpm db:status
pnpm db:check-schema
pnpm check:static
pnpm start:local
```

`pnpm check:static` 依次执行完整 build、typecheck、lint、test，包括 Desktop/Runtime 代码检查。
API/Worker build 会实际生成 `dist/main.js`；Web build 生成生产 `.next`。`start:local` 仅启动
编译后的 API 和生产 Web，启动前检查 IPv4/IPv6 端口；任一子服务退出时停止另一个。Ctrl-C
停止二者。不自动启动 Worker、Runtime daemon、发布任务或通知调度器。

前端入口为配置的 WEB_URL，登录后从 `/works` 继续操作。可分别用 `pnpm start:api` 与
`pnpm start:web` 启动；分别启动时需自行将本机配置导入进程环境，尤其 WEB_PORT。
`pnpm check:core` 自动加载根目录 `.env` 后运行核心 API 基线。原有 `pnpm smoke:*` 原始脚本
仍可独立使用，但执行它们时需正确传入 API_URL/WEB_URL。

## 已有数据库升级

先完成数据库和产物备份，再在独立恢复副本验证，停止目标写入后执行：

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:deploy
pnpm db:status
pnpm db:check-schema
pnpm check:static
pnpm start:local
```

固定版本使用 `migrate deploy`，不使用 `migrate dev`、`db push` 或 `migrate reset`。
本候选含 44 个迁移：空库实际全部应用成功；昨日独立恢复的已有库执行 deploy 无待执行项，
status 正常且 diff 无差异。未编辑既有迁移 SQL，也不以“schema.prisma 可生成”代替迁移验证。
失败时停止启动；保留错误和目标库，按已验证备份恢复流程还原到新目标，不直接覆盖原库。

## 核心端到端回归

先运行 `pnpm check:core`。默认关闭的 Google 登录应拒绝 mock 回调；不为通过测试而打开
OAuth。配置了 OAuth 的环境可设 `MAXSOCIAL_GOOGLE_MOCK_EXPECT_ENABLED=true` 强制检查身份
复用。默认环境只记“关闭边界通过”，不宣称已验证真实 Google 登录。

再以两期完整真实工程运行：

```bash
MAXSOCIAL_P1_EPISODE_A=/absolute/agent-workflow \
MAXSOCIAL_P1_EPISODE_B=/absolute/tools-boundaries pnpm smoke:p1-chain
pnpm smoke:candidate
```

同一隔离工作区贯穿混合预检、只生产通过项、取消/restart/checkpoint、上传响应丢失恢复、逐版
文案与成品审批、旧包失效、四个原生交接检查。两期各渲染一次；不实际上传平台，不写成功发布
回执。candidate 补充编译版 Worker health、端口冲突/发送开关拒绝及两份离线包实际导出下载和
独立校验。基础 API smoke 的模拟任务在另外的测试工作区，不能冒充这两件作品的发布结果。

## 固化和验证记录

在原 Git 工作区使用以下工具打包：

```bash
python3 scripts/candidate-source.py /absolute/new-candidate-directory --id maxsocial-local-rc.20261105.1
```

工具收集 tracked 与非忽略源码（包含未提交改动），规范 tar 时间/权限并记录逐文件哈希；拒绝
私有配置、密钥文件、符号链接及已识别的真实密钥格式。它不是通用凭证审计系统；本轮包还额外
核对没有私有会话、数据库 dump、作品视频/音频产物、依赖和构建输出。

本轮证据见 [local-candidate-2026-11-05.json](acceptance/local-candidate-2026-11-05.json)。
浏览器/实际媒体验收使用独立安装目录的生产 build/start；最终源码包与受测应用代码逐件对齐。
本轮不包含 DMG 安装/签名/公证、远端部署、真实 OAuth 或平台发布验收。

## 本轮通过结果与修复

独立空目录 frozen install、Prisma generate、完整 build/typecheck/lint/test 及核心基线通过。
生产 build/start 下，两期实际渲染共两次，完整 P1 链路、断线恢复、逐件审批、四目标交接与独立
离线校验通过；两件均为 publish_ready、completed=0，没有成功发布回执。默认关闭的 Google
边界按关闭状态验收，没有冒充已完成配置后的登录测试。

修复 API/Worker build 不产出启动文件、Web 根目录公共 API 配置未进入生产包、端口冲突探测
漏判；补齐 Runtime/Desktop lint 和端口负例。旧 health 文案断言、带视频目标却未提供成片的
核心 fixture，以及 fresh DB 默认 Google 关闭的测试假设均已按现有合同修正，没有降低审批门槛。

源码包校验命令（校验值来自外部 source-manifest.json 的交付记录）：

```bash
python3 scripts/verify-candidate.py /absolute/candidate-directory --sha256 TRUSTED_ARCHIVE_SHA256
```
