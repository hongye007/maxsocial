<div align="center">

# MaxSocial

**Open-Source AI Social Content Operating System**

From **Trend Radar & Inspiration** → **Script & Visual Direction** → **Pure-MIT HTML5 / 3D Video Rendering** → **Multi-Platform Publishing & Analytics**.

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-11%2B-f69220.svg)](https://pnpm.io/)

English · [简体中文](./README.zh-CN.md)

</div>

---

## Why MaxSocial?

Most social tools only schedule posts *after* you've already made the video. **MaxSocial** is an end-to-end **content production operating system** built for creators, studios, and growth teams:

- **Trend Radar（热点雷达）**: Scheduled & on-demand scanning across **Douyin, GitHub Trending, X, Hacker News, and YouTube**, with AI cross-platform trend clustering, *Why Now* analysis, and ready-to-shoot creative angles + opening hooks.
- **Inspiration Inbox（灵感洞察）**: Capture links, notes, and references with automatic categorization, media caching, and one-click project kickoff.
- **Guided Creation Studio（作品创作）**: Start with a rough idea; MaxSocial proposes audience, format (`16:9` / `9:16`), script, voiceover, and visual direction as editable assumptions, backed by built-in editorial & visual QA.
- **Pure-MIT Video Engine (`maxsocial-html`)**: Zero Remotion or HyperFrames dependency. Deterministic HTML5 / Canvas2D / WebGL2 / optional Apple Metal rendering with 4-layer kinetic editorial primitives, procedural 3D miniature B-roll (`-g 1` all-intraframe), `-14 LUFS` audio mastering, and `?clean_plate=1` subtitle-free clean-plate export.
- **Multi-Platform Publishing Center（发布中心）**: Manage per-platform covers, copy, metadata validation, publish packages, and release tracking across YouTube, TikTok, Douyin, Xiaohongshu, X, Telegram, Slack, and more.
- **Optional Local Runtime CLI & Desktop App**: Keep heavy GPU/FFmpeg/local CLI rendering on your own machine while keeping the core SaaS web workflow 100% independent.

---

## Architecture

```text
apps/
  web/          Next.js creator workspace UI (design-token driven, dark & light)
  api/          NestJS API (auth, workspaces, trend radar, projects, publishing)
  worker/       Background jobs & notification digests
  runtime-cli/  Optional local media/video rendering & CLI agent runtime
  desktop/      Optional Electron desktop shell
packages/
  shared/       Shared schemas, video-direction QA, motion-skill digests
  db/           Prisma schema & PostgreSQL migrations
  config/       Environment & shared runtime configuration
skills/
  maxsocial-motion/  Pure-MIT HTML5/Canvas2D/3D video skill & kit runtime
```

---

## Quick Start

### Option 1: Self-Host with Docker Compose (5 Minutes)

```bash
cp .env.example .env
# Edit .env to set strong POSTGRES_PASSWORD, MINIO_ROOT_PASSWORD, and MAXSOCIAL_CREDENTIAL_ENCRYPTION_KEY
docker compose -f docker-compose.selfhost.yml up -d --build
```

- **Web Studio**: `http://localhost:3000`
- **API Health**: `http://localhost:4000/health`

### Option 2: Local Development

**Prerequisites**: Node.js `22+`, pnpm `11+` (`corepack enable`), Docker.

```bash
cp .env.example .env
docker compose up -d postgres redis
pnpm install
pnpm --filter @maxsocial/db exec prisma migrate dev --schema prisma/schema.prisma
pnpm dev
```

---

## Optional AI & Media Integrations

MaxSocial boots and runs cleanly with **zero external API keys**. Add keys in `.env` only for features you want:

| Feature | Environment Variables |
|---|---|
| Trend Radar AI clustering & Script Copilot | `OPENAI_API_KEY` (and optional `OPENAI_BASE_URL`, `TREND_RADAR_MODEL`) |
| Voiceover synthesis | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` |
| YouTube / Facebook / Slack publishing | `MAXSOCIAL_YOUTUBE_*`, `MAXSOCIAL_FACEBOOK_*`, `SLACK_*` |
| Clean-plate subtitle-free video export | `MAXSOCIAL_EXPORT_CLEAN_PLATE=on` |

---

## Contributing & License

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.
- Report security issues privately via [SECURITY.md](./SECURITY.md).
- Licensed under the **Apache License 2.0** — see [LICENSE](./LICENSE) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
