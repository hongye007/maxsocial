# macOS 桌面端 0.1.1 本机验收（2026-11-05）

状态：通过。实际测试对象为已安装的 `/Users/admin/Applications/MaxSocial.app`，Apple Silicon，Electron 39.8.10。不是浏览器模拟桌面。

- API 构建、桌面类型检查、ESLint、Runtime manager/profile 单元测试和 DMG/ZIP 打包通过。
- 冷启动实际拉起隔离数据库容器及 loopback API/Web；正常退出后确认本次服务和桌面 Runtime 进程退出，数据库保留。
- 真实表单登录，重启保留登录会话。
- 两期真实作品均打开审阅，载入 1440px 成片并播放，打开/取消文案修改，平台标题复制到系统剪贴板。
- 通过 Electron 原生下载处理器下载两份既有离线包，文件 SHA-256 与原审批包一致。Electron 不向 Playwright page 发 download 事件，测试改为校验原生落盘文件；不把这个自动化接口差异算作产品下载失败。
- sandbox、contextIsolation 开启，nodeIntegration 关闭，非信任页面调用 Runtime IPC 被拒绝。
- 通过打包 preload/IPC 注册并启动独立桌面 Runtime；真实工程准备检查任务完成，作品“启动生产”解锁。未新增渲染或重新审批作品。
- 外部网络请求拦截计数 0；未实际对外发布。原生平台入口不点击，避免打开第三方站点。

安装后可从应用窗口或 Runtime 菜单启动/停止本机 Runtime。初次配置已完成，私有登录信息位于应用数据目录 `local-login.txt`，不得提交或分享。

测试脚本：`scripts/smoke-desktop.mts`。机器可读结果及安装包校验：`acceptance/desktop-2026-11-05.json`。截图和私有测试资料在 `/Users/admin/Documents/MaxSocialContent/acceptance/desktop-20261105`。

本版是本机可用的未签名候选版本，依赖本机 checkout、Node、Docker、隔离数据和私有配置；不声称 DMG 在其他 Mac 上可独立安装后端。未完成 Developer ID 签名、公证及公共自动更新发布。
