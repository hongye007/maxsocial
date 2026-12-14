<div align="center">

# MaxSocial

**开源 AI 社媒内容操作系统**

打通 **热点雷达与灵感洞察** → **选题与口播策划** → **纯 MIT HTML5 / 3D 电影级视频渲染** → **多平台发布与数据复盘** 的完整内容生产闭环。

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-11%2B-f69220.svg)](https://pnpm.io/)

[English](./README.md) · 简体中文

</div>

---

## 为什么做 MaxSocial？

市面上绝大多数社媒工具只在你**做好视频之后**才帮你定时发帖。**MaxSocial** 是一套面向创作者、MCN 与增长团队的**全链路内容生产操作系统**：

- **热点雷达（Trend Radar）**：内置 **抖音热榜、GitHub Trending、X、Hacker News、YouTube** 五大平台源，支持定时自动扫描与一键实时扫描，由 AI 跨平台聚合爆款话题，直接给出 **爆点研判（Why Now）+ 2～3 条可直接开拍的创作方向与前 3 秒钩子**。
- **灵感洞察（Inspiration Insights）**：收藏链接、笔记与参考视频，自动归类并一键转入作品立项。
- **作品创作工作台（Creation Studio）**：只需一句模糊想法即可启动，AI 以可编辑假设的形式提出受众、画幅（`16:9` / `9:16`）、口播稿、配音与视觉方案，并内置自动审片与视觉修复闭环。
- **纯 MIT 自研视频引擎（`maxsocial-html`）**：彻底摆脱 Remotion / HyperFrames 商业授权限制。基于 HTML5 / Canvas2D / WebGL2 / 可选 Apple Metal，内置四层动效原语、程序化微缩 3D 电影底片（`-g 1` 全帧内编码）、`-14 LUFS` 声音母带与 `?clean_plate=1` 无字幕干净底片导出。
- **多平台发布中心（Publishing Center）**：统一管理 YouTube、TikTok、抖音、小红书、X、Telegram、Slack 等平台的封面、文案、发布校验与回执追踪。
- **可选本地 Runtime CLI 与桌面端**：支持把高负载渲染/本地 CLI 能力留在个人电脑上执行，同时核心 SaaS Web 流程不对其强依赖。

---

## 快速开始

### 方式一：Docker Compose 一键自托管（推荐，5 分钟跑通）

```bash
cp .env.example .env
# 生产环境请务必修改 .env 中的 POSTGRES_PASSWORD、MINIO_ROOT_PASSWORD 和 MAXSOCIAL_CREDENTIAL_ENCRYPTION_KEY
docker compose -f docker-compose.selfhost.yml up -d --build
```

启动完成后访问：
- **创作工作台**：`http://localhost:3000`
- **API 健康检查**：`http://localhost:4000/health`

### 方式二：本地源码开发

**环境要求**：Node.js `22+`、pnpm `11+`（`corepack enable`）、Docker。

```bash
cp .env.example .env
docker compose up -d postgres redis
pnpm install
pnpm --filter @maxsocial/db exec prisma migrate dev --schema prisma/schema.prisma
pnpm dev
```

---

## 目录结构

```text
apps/
  web/          Next.js 创作工作台前端（Design Token 驱动，支持暗色/亮色主题）
  api/          NestJS 后端 API（认证、工作区、热点雷达、作品生产、发布中心）
  worker/       后台任务与消息通知摘要
  runtime-cli/  可选本地媒体渲染与 CLI Agent 执行器
  desktop/      可选 Electron 桌面客户端
packages/
  shared/       共享 Schema、口播质检规则、Skill 摘要校验
  db/           Prisma 数据模型与 PostgreSQL 迁移
  config/       共享配置与环境变量校验
skills/
  maxsocial-motion/  纯 MIT HTML5/Canvas2D/3D 视频制作 Skill 与运行时
```

---

## 参与贡献与开源协议

- 提交 PR 前请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- 安全漏洞请通过 [SECURITY.md](./SECURITY.md) 私下报告。
- 本项目基于 **Apache License 2.0** 开源，详见 [LICENSE](./LICENSE) 与 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
