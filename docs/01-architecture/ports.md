# MaxSocial Port Plan

Local development should avoid common default infrastructure ports where practical.

| Service | Default local port | Notes |
| --- | ---: | --- |
| Web app | 3000 | Next.js development server |
| API | 4000 | NestJS HTTP API |
| Worker health | 4100 | Reserved for worker health/status when needed |
| PostgreSQL | 55432 | Host port mapped to container `5432` |
| Redis | 56379 | Host port mapped to container `6379` |

Before starting services, run:

```bash
pnpm ports
```

If a port is occupied, change the matching variable in `.env`:

```text
WEB_PORT
API_PORT
WORKER_HEALTH_PORT
POSTGRES_PORT
REDIS_PORT
```

Image-channel connection tests and model sync use `MAXSOCIAL_OUTBOUND_PROXY` (or
`HTTPS_PROXY`) when configured. On macOS, they otherwise use the system HTTPS proxy.
Set `MAXSOCIAL_OUTBOUND_PROXY` to an empty string to explicitly use a direct connection.
Proxy configuration belongs to the server environment, never to channel form data.
Fake-IP DNS addresses in `198.18.0.0/15` are accepted only for hostnames routed through
the configured proxy; direct requests and literal private/reserved IPs remain blocked.

## 本地进程守护（macOS）

开发机上的长任务依赖本地 API 与 Runtime 一直在线。两者都由 launchd 托管，终端关闭或进程崩溃后会自行拉起：

| 服务 | LaunchAgent | 日志 | 说明 |
| --- | --- | --- | --- |
| API | `com.maxsocial.api` | `~/.maxsocial/api.log` | `tsx watch src/main.ts`，工作目录 `apps/api`，KeepAlive |
| Runtime | `com.maxsocial.runtime` | `~/.maxsocial/runtime.log` | 配置文件 `~/.maxsocial/runtime.json`，KeepAlive |

```bash
launchctl list | grep maxsocial                                  # 运行状态与 PID
launchctl bootout gui/$(id -u)/com.maxsocial.api                 # 临时停止 API
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.maxsocial.api.plist   # 重新加载
```

LaunchAgent 里必须写绝对路径的 node 与 tsx（LaunchAgent 没有交互式 shell 的 PATH，`node_modules/.bin/tsx` 会被系统拒绝执行，退出码 126）。

API 的 `EnvironmentVariables.PATH` 必须包含 `/opt/homebrew/bin`：上传视频产物时 API 用 `ffprobe` 校验尺寸和时长，找不到 ffprobe 会对每个视频返回 400（"Uploaded bytes are not readable media"），文本类产物不受影响，容易误判为偶发故障。

API 不可达期间，Runtime 不再立即判定租约丢失：`MAXSOCIAL_LEASE_GRACE_MS`（默认 600000，即 10 分钟）内继续等待，API 恢复后续租；收到 4xx 拒绝才立即停止。这覆盖了"本机 API 在长任务中途重启"的情况。
