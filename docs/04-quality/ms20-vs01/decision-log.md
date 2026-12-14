# VS01实现决策与范围

## 2026-11-06：已授权工程句柄

复用现有Runtime完成的prepared_project_check任务ID作为preparedProjectHandle：同workspace/project/runtime、成功、fingerprint有效且15分钟内才可计划；Web新工作区不提交任意绝对路径。Task内部仍保留原执行器必须的路径输入，Runtime继续按配置授权根、realpath/symlink和指纹复查。没有创建第二Runtime或伪造native picker。

现有legacy诊断/任务接口仍按原权限返回其历史协议字段；新context与启动响应采用安全投影，不宣称全库历史日志路径已被全量重写。

## 2026-11-06：本切片边界

只开放固定内置GitHub配方及V2模板，manifest/版本为持久不可变记录，用户导入Skill不获得执行权。生产走既有media-task、Runtime tick、租约与journal。managed-v2暂不进入发布包或旧可变审批/编辑/归档；旧legacy作品保持原功能，未新建Virtual Teams/Agent Management UI。

阶段三准备检查是真实Runtime执行；生产启动/撤销测试在任务领取前取消，不能称已经完成真实渲染。最终阶段另做真实生产与文件审批验收。

## 阶段四

- File 身份按 workspace/project/outputRole 稳定，版本绑定原 AgentArtifact，避免复制存储系统；当前只提供项目范围精确版本引用。
- 增加 local-runtime provider 值以如实标识本机生产守护进程，保留全部旧 provider 枚举。
- legacy 批量入口和运营决策更新暂拒绝 versioned project，防止绕过授权和修订确认；legacy 项目行为保留。
- 原型 Demo 环境外观不代表新真实工作区的数据为模拟；最终演示需明确切换真实本地环境标识。

## 阶段五

- 内部真实 render 两次；第二次在已提交上传响应丢失处中断，再从 computed journal 恢复且禁止执行器重入，验证原 Runtime 恢复而非另建执行路径。
- 当前 exact final 审批成功派生 release_preparation；没有发布包/平台结果时不伪称 ready_to_publish 或 published。
- 修复新工作区取消按钮补齐旧 API 显式 confirmation；多 workspace 按用户当前选择读取，异步刷新须匹配当前项目 ID。
- 新 DTO 并入既有 shared/index.ts 以兼容当前 TypeScript 源码路径与 Turbopack，不修改对外接口或引入解析依赖。
- Brief 记录生产目标/决策，而固定 recipe 读取已准备工程的锁定脚本；不声称自然语言任意改稿可自动改变工程。后续自动改稿必须先有 Artifact 应用与工程写入授权方案。
