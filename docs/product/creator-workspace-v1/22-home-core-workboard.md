# 首页核心工作看板

日期：2026-11-05；在Creator Home V2基础上按产品反馈调整核心区域。用户输入“最发布”按“最新发布”处理，同时保留发布准备入口。

## 本次结构

1. 紧凑的创作工作台标题、说明及开始创作操作。
2. 状态条：创作中、待确认、发布准备、新发现；右侧呈现当前生产队列的执行和异常状态。
3. 四块核心区域：创作中、确认项、最新发布、新发现。桌面两行两列，窄屏单列；去掉重复的“最近创作”和独立发布表现占位。
4. 发现默认展示标题/角度及收藏/组合/创作操作，价值与来源按需展开，避免变成长资讯流。

所有原路由及入口保留。继续创作、平台交接仍定位同一Project；机会仍进入同一Session。状态条跳转对应区域，队列入口打开既有任务中心。中英双语与预览切换沿用现有Context，不重置工作内容。

## 状态口径

| 显示 | 来源与边界 |
| --- | --- |
| 创作中 | 未归档且尚未进入发布包准备的项目，包含整理/制作/审阅 |
| 待确认 | 未确认Brief、待人工审阅、待平台交接、未被重试承接的失败/中断 |
| 发布准备 | 有发布包的项目数；不表示平台发布成功 |
| 新发现 | 当前发现记录中state=new的机会数；与有限条数的预览列表区分 |
| 生产队列 | 当前任务记录中的排队/运行及未处理异常；不是Runtime健康探测，不宣称系统正常 |
| 最新发布 | 当前原型没有已验证的真实平台记录，显示空态。Demo发布回执单独标记，不计入真实发布；不伪造不存在的发布时间 |

演示外观使用共享DemoStore。正式外观未接入真实数据时状态为“—/尚未接入”，不会把演示计数、发布包或单平台回执伪装成真实完成。切回演示保留原数据。

## 工程边界

仅修改独立原型首页、样式、语言词典、预览构建路径和交互检查。没有修改Schema、Migration、核心API、Runtime、权限或生产运行配置，不执行真实生成/付费/发布。

新构建目录.next-home-board，旧.next-home-v2与历史证据保留。先在55619候选端口验证，再切换55618；不覆盖在线旧构建。

## 验证与证据

`evidence/home-board/before.png`保留原首页；新截图和机器结果另存home-board，不覆盖V2历史截图。复用首页交互检查，增加：状态数与共享记录一致、桌面首屏四个区域标题可见、发布包/部分演示回执不计为真实发布、正式外观不泄露演示记录；罕见发布状态使用明确的浏览器渲染fixture，不宣称真实发布E2E。

运行：

```sh
node prototypes/creator-workspace-exploration/scripts/start.mjs --build
PROTOTYPE_PORT=55619 node prototypes/creator-workspace-exploration/scripts/start.mjs --serve
EXPLORATION_URL=http://127.0.0.1:55619 HOME_EVIDENCE_DIR=prototypes/creator-workspace-exploration/evidence/home-board node apps/runtime-cli/node_modules/tsx/dist/cli.mjs prototypes/creator-workspace-exploration/scripts/verify-home-v2.mts
```

最终结果见目录内acceptance.json和engineering-report.json。真实数据接入仍是后续工作，不以看板外观冒充业务接通。

### 本轮结果

- Build、Type Check、Lint、静态检查通过；11组首页检查及原有10组完整链路回归通过。
- 桌面首屏四区标题可见；中英、两种外观、六档宽度的24种组合通过；状态跳转和队列入口另行验证。
- 新首页截图31张（含重构前与状态fixture），链路回归截图41张；历史证据保留。
- 外部业务请求、业务写请求、真实模型调用和真实发布均为0。罕见发布状态是浏览器内显示fixture，不是实际发布。
- 55618已切换并实测新的四区布局和正式外观未接入状态；未推送、合并或部署生产。
