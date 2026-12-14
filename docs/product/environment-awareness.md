# Environment Awareness 与视觉预览

日期：2026-11-05。范围：展示层，不是发布环境切换系统。

## 两个独立维度

| 实际环境 | 配置 | 外观切换器 | 开发入口 |
| --- | --- | --- | --- |
| Development | `MAXSOCIAL_DISPLAY_ENV=development` | Demo / Production Preview | 仅 Demo 外观 |
| Prototype | `prototype` | Demo / Production Preview | 仅 Demo 外观 |
| Staging | `staging` | 无 | 无；保留预发布提示 |
| Production | `production` | 无 | 无 |

服务端 `resolveEnvironment` 读取部署配置，未配置时由 NODE_ENV 推导：production→production，否则development。非法配置直接失败，不回退成开发环境。原型独立服务在自己的根 layout 明确选择 prototype。**没有修改任何已有部署配置文件**；正式部署是否设置该变量由部署负责人决定。

外观 `demo/product` 仅在客户端 Context 和 sessionStorage 保存。生产与预发布忽略保存过的预览偏好，强制 product。URL 参数、按钮、localStorage 不能修改服务端实际环境。生产服务渲染不包含环境工具栏、切换器和重置按钮。预览器字符串仍可存在于开发共享 bundle；验收目标是生产界面无入口，不宣称构建产物完全无此字符串。

## 组件与边界

`apps/web/src/lib/environment/`：environment-model 为纯解析/状态映射；environment-provider 为 Provider、Banner、Switcher、DeveloperOnly；environment-copy 为明确标注的产品文案、StatusBadge、TaskStatus、SaveIndicator；CSS 只负责展示。正式 app 根 layout 安装一次，路由切换与抽屉共用上下文。新比较原型共用同一实现，不另建一套环境语义。

切换仅更新 mode，不 remount children、不导航、不刷新、不操作业务 store、不传入 API 参数。原型当前项目、未提交输入、Copilot/任务面板和运行中的本地任务都保持。开发外观恢复后，开发信息重新可见。顶部环境区始终说明真实环境；“正式外观”不代表真实生产。

`DeveloperOnly` 控制开发专用入口；生产登录页隐藏已有 Google mock 按钮，未改认证处理器。业务 dry-run、离线彩排、失败、部分成功、无权限不归类为可删除的开发信息。Product Preview 也不能创建授权、连接模型或跳过审批。

## 文案与内容隔离

只允许框架文案和明确标注的系统文本进入 PresentationText。用户标题、消息、脚本、Brief 输入、上传文件名、接口原始错误不做 DOM 全局替换。状态来自原值，原始状态与来源属性保留。用户写的“DEMO 是用户产品名”必须原样保留。历史原型在55616作为不可变对照，不回写新治理；新 Baseline 对照位于55618。

## 验证入口

`environment.test.tsx` 验证四环境、生产锁定、非法配置、来源/状态语义和用户内容保留。独立原型 scripts/verify.mts 验证即时切换、页面联动、项目与对话保持、双外观路由巡检。具体结果见 productization-acceptance.md。本模块不宣称提供服务端业务隔离、鉴权或 Demo API；这些仍由现有后端负责。
