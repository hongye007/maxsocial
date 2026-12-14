# 一期发布接入与外部导入方案

状态：开发中，2026-11-12。「一期」指 MVP 之后的发布接入试点。

「新增发布」已实现导入预览、平台账号选择和内容检查。每位用户可在每个工作区保存一份草稿，文案和素材均可跨设备恢复。当前支持单个 MP4 或最多 10 张 PNG、JPEG 图片，单文件上限 64 MiB。视频可另选封面。旧版设备草稿的素材可在原设备保存时上传。

确认后在一个事务内冻结文案与素材、生成发布包及各平台任务，并写入审计。重复确认同一草稿版本返回同一个包。「外部导入发布记录」提供复制正文、下载素材和打开对应平台。YouTube 已通过真实频道的官方授权、私密视频上传和结果回查验收。Facebook Page 已完成隔离联调，尚待真实主页授权和 Reels 结果验收。Mac 端独立浏览器人工交接已实现，自动填传仍待平台许可与单独验收。

## 我的发布 → 新增发布

在「我的发布」列表头部加入「新增发布」，打开独立编辑页。外部导入与项目发布共用任务列表、详情、审核和历史。

    我的发布 / 新增发布                              保存草稿
    左栏 · 导入内容                  右栏 · 发布目标
    拖入文件 / 选择文件              添加平台 → 选择账号
    视频预览或有序图片               YouTube · 频道 A · 已连接
    标题、正文、话题、封面           Facebook · 主页 B · 待授权
                                     当前目标的专属字段和检查结果
                                                   检查发布内容

左侧接受本地文件和粘贴文案。上传完成后显示预览、尺寸、时长和替换操作。右侧每个平台一期选择一个账号，默认继承左侧内容，可单独覆盖文案、封面或素材。账号未连接时提供「连接账号」，授权后返回原草稿。修改共享字段时重新检查继承它的目标。

确认页显示实际将使用的账号、文案、媒体、可见范围及时间。API 目标提供「确认发布」和支持时的「确认排期」。浏览器目标提供「打开发布窗口」，允许自动填传时提供「准备平台预览」。可先提交检查通过的目标，其他目标留在草稿中。

沿用 AppShell、表单、按钮、状态标签、任务表格和语义 token。宽屏双栏，窄屏依次显示导入、目标和确认。错误贴近字段，状态有文字，连接窗口关闭后恢复键盘焦点。验收明暗主题、中英语言和 390 px 布局。

## 发布界面的能力边界

- 草稿页用规则检查素材形态、必填文案、账号和平台字段。共享正文可按平台覆盖，预览使用与服务端发布包相同的正文和话题拼接规则。任务生成和真实发布各有确认入口。
- 任务页按平台提供下一步。官方 API 任务显示上传、处理、回查和结果。浏览器任务打开对应账号的专用窗口，人工发布后记录作品链接。
- 后续优先补素材时长、比例和文案长度的发布前检查，给出具体修改方式。AI 文案改写和话题建议按需生成候选，由用户采纳后再进入发布包。平台适配、账号权限和真实结果继续由规则及平台回执判断。

## 内容协议 v1

共用输入包含 schemaVersion、来源、基础内容和目标列表。基础内容包含标题、正文、话题、有序素材和可选封面。素材引用工作区内的不可变外部发布素材记录，记录文件的 SHA-256。现有项目素材继续使用 FileVersion。目标包含平台、账号、内容覆盖、平台选项和可选 UTC 排期时间。文本、单视频和有序图片是三种明确的输入形态。

以下必填项为一期产品协议。每个平台另有版本化校验规则，定义允许的 MIME、编码、大小、时长、尺寸、文案长度和账号权限。服务端校验实际文件及解析后的最终文案，逐字段返回问题，确认页显示平台会忽略的字段。

| 平台 | 一期输入 | 执行方式 |
| --- | --- | --- |
| YouTube | 单视频、标题、可见范围、儿童内容声明。可选正文、标签、封面及适用的 AI 内容声明 | 官方 API，授权频道，断点续传，回查处理和发布结果 |
| Facebook Page | 单视频 Reel，可选标题和描述 | 官方 API，授权后选 Page，创建上传会话并回查发布结果 |
| X | 文案、单视频或图片至少一项。话题随正文 | 独立浏览器人工交接。X 禁止网站脚本自动化，后续可选付费 API |
| TikTok | 单视频，可选文案和话题。可见范围等设置在平台确认 | 独立浏览器交接。自动填传待核实许可，官方 Upload API 可交接视频 |
| 抖音 | 单视频，可选文案、话题和封面 | 独立浏览器交接。自动填传待平台许可，代发可另行申请官方权限 |
| 小红书 | 标题、正文及有序图片或单视频。可选话题和封面 | 独立浏览器交接。自动填传待核实许可，官方分享 SDK 可交接媒体到手机 App |

## 账号连接与浏览器交接

复用「发布账号」设置。YouTube 和 Facebook Page 用系统浏览器 OAuth，回调后核对频道或主页。刷新令牌放在服务端凭据存储。

网页账号的「首次登录」打开桌面端独立浏览器配置。按设备、工作区和账号隔离会话，同一平台的两个账号分别登录。用户完成验证并确认绑定账号。会话仅保存在本机，过期时复用原配置重新登录。重登仍使用原配置，并重新要求本机登录确认。未安装桌面端或设备离线时，保留发布包下载和复制文案入口。

对允许自动填传的平台，桌面端通过自己的浏览器控制接口准备内容，用户可以同时操作日常浏览器。执行前核对账号、页面和已确认的素材，同一账号一次准备一项任务。上传完成后停在平台预览或提交前编辑页，用户接管发布。出现验证码、账号不匹配或页面变化时停止并转人工交接。X 的交接仅提供独立窗口、复制文案和下载素材。

## 记录、任务与验收

现有 PublishPackage 要求 projectId。实现时给发布包增加显式来源与外部草稿关联，并用数据库约束保证来源和关联一致。外部导入在用户确认后冻结文案、目标、素材版本和校验规则版本，再生成发布包。项目来源继续检查原审批。两条路径复用发布任务、权限、审计和通知。

API 任务区分已排期、上传中、平台处理中、已发布和结果待确认。提交超时先查平台结果，避免重复发帖。网页任务在准备完成后进入待用户确认，提交作品链接或平台 ID 后记录人工凭证。一个目标失败不影响其他目标的任务或结果。

1. 先实现新增发布、草稿、六平台协议与发布包，验收共享素材、平台覆盖、草稿恢复、跨工作区拒绝、部分提交和重复请求。
2. 再接 YouTube 和 Facebook Page。验收 OAuth、上传、回查、失效授权和未知结果。真实发布使用明确授权的测试账号与内容。
3. 最后交付四个平台独立登录和发布交接。用本地测试页验收自动填传、预览接管和中断恢复。用两个同平台账号验收会话隔离。真实平台按已核实的权限启用能力。

## 发布前诊断

外部导入发布的「生成任务前预览」按平台显示视频时长、显示比例、文件大小和最终文案长度。视频上传时保存元数据，重开草稿会重新使用这份数据。校验文案采用平台覆盖后的最终正文，并计入随正文提交的话题。超出工作区导入限制或 YouTube API 文案限制时阻止生成任务。账号权限可能影响实际范围的项目显示参考提醒。

| 平台 | 视频时长参考 | 比例参考 | 文案检查 |
| --- | --- | --- | --- |
| YouTube | 常规未验证账号 15 分钟 | 显示实测比例 | 标题 100 字符，说明 5,000 UTF-8 字节 |
| X | 0.5 秒至 20 分钟 | 1:3 至 3:1 | 标准帖 280 加权字符 |
| TikTok | 3 分钟 | 推荐 9:16 | 2,200 UTF-16 代码单元 |
| 抖音 | 15 分钟 | 推荐 9:16 | 正文 1,000 字符 |
| 小红书 | 5 分钟 | 推荐 9:16 或 3:4 | 标题 20 字符，正文 1,000 字符参考 |

每个目标均显示 MaxSocial 当前 64 MiB 单素材导入限制。视频导入最长 60 分钟。Facebook Page 暂无此诊断。

- [YouTube 视频字段限制](https://developers.google.com/youtube/data/reference/rest/v3/videos) · [YouTube 长视频权限](https://support.google.com/youtube/answer/71673)
- [X 媒体规格](https://docs.x.com/x-api/media/quickstart/best-practices) · [X 文案计数](https://docs.x.com/fundamentals/counting-characters)
- [TikTok 视频规格](https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide) · [TikTok Direct Post 文案限制](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post)
- [抖音创建视频接口](https://developer.open-douyin.com/docs/resource/zh-CN/dop/develop/openapi/video-management/douyin/create-video/video-create)
- [小红书视频发布说明](https://school.xiaohongshu.com/helper/detail/803?jumpFrom=customer)

## 官方依据

- [YouTube 上传接口](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [Meta 官方 Reel 接口](https://www.postman.com/meta/facebook/request/juhnm3q/4-publish-reel)
- [X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation) · [X API 定价](https://docs.x.com/x-api/getting-started/pricing)
- [TikTok Upload API](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video)
- [抖音平台规则](https://www.douyin.com/rule/policy) · [抖音创建视频接口](https://developer.open-douyin.com/docs/resource/zh-CN/dop/develop/openapi/video-management/douyin/create-video/video-create)
- [小红书官方分享 SDK](https://agora.xiaohongshu.com/doc/js)

## YouTube 联调

在 Google Cloud 启用 YouTube Data API v3，创建 Web 应用类型的 OAuth 客户端。工作区所有者或管理员可在「设置 → 发布账号 → YouTube」复制回调地址，登记到该客户端，在 MaxSocial 填写并保存客户端 ID 和密钥。配置立即生效，密钥加密保存。已有频道连接绑定原客户端 ID，更新密钥时沿用该 ID。

部署可以通过 `MAXSOCIAL_YOUTUBE_CLIENT_ID`、`MAXSOCIAL_YOUTUBE_CLIENT_SECRET` 和 `MAXSOCIAL_YOUTUBE_REDIRECT_URI` 提供默认配置。工作区回调基于明确设置的回调地址或 `API_URL`，需要与 Google Cloud 登记值一致。多实例部署使用相同的 `MAXSOCIAL_CREDENTIAL_ENCRYPTION_KEY`。

在「设置 → 发布账号」配置一个 YouTube 账号，点「连接 YouTube」打开 Google 授权。完成后刷新发布账号，核对频道名称与频道 ID。回到「外部导入发布记录」，确认上传目标及可见范围。连接需要频道读取和视频上传权限，MaxSocial 只保存加密后的刷新令牌。

可续传会话在传输素材前保存。上传中断后，回查确认已上传的字节，继续时复用原会话。会话失效且结果不明时，任务保留待确认状态，用户可到 YouTube Studio 核对。获得视频 ID 后，通过 YouTube API 回查处理状态和实际可见范围，两项均匹配才记录成功。私密和不公开列出会在结果中明确显示。

当前 YouTube 路径上传外部发布包中的 MP4，视频类别使用 People & Blogs。自定义封面与定时发布属于后续接入。独立测试库已用真实 MP4 和模拟 Google 响应验证授权回调、断点续传及状态回查。2026-11-12 已在独立工作区完成真实频道验收。上传中断后复用原会话，YouTube 返回唯一视频 ID，回查确认处理完成且可见范围为私密。

- [Google Web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
- [YouTube 可续传上传](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol)
- [YouTube 结果回查](https://developers.google.com/youtube/data/reference/rest/v3/videos/list)


## Facebook Page 联调

为 Meta 应用配置 Facebook Login，开通并请求 `pages_show_list`、`pages_read_engagement`、`pages_manage_posts`。服务端配置 `MAXSOCIAL_FACEBOOK_APP_ID`、`MAXSOCIAL_FACEBOOK_APP_SECRET`、`MAXSOCIAL_FACEBOOK_GRAPH_VERSION` 和 `MAXSOCIAL_FACEBOOK_REDIRECT_URI`。回调地址指向 API 服务的 `/publishing/facebook/oauth/callback`，与 Meta 应用登记值完全一致。使用 Meta 控制台为当前应用允许的回调地址和 API 版本。应用测试时使用有应用角色及主页内容发布权限的账号，面向外部用户时按 Meta 的权限审核要求开通。数据库迁移需先于 API 部署。

在「设置 → 发布账号」添加 Facebook Page，打开 Facebook 授权。授权后返回「加载已授权主页」，核对主页名称和 ID 后绑定。MaxSocial 加密保存选中主页的访问令牌。重新授权须连接原主页，使用另一主页时添加独立发布账号。

在外部导入发布记录中点「发布 Facebook Reel」并确认。当前接受单个 9:16 MP4，分辨率至少 540 × 960，时长 4–60 秒，单文件不超过 64 MiB。系统核对冻结素材的哈希，保存 Meta 返回的视频 ID，再上传本地视频并请求发布。响应不明时只回查原视频 ID。确认 Reel 已发布后才显示成功与链接。

独立测试库使用真实 MP4、浏览器和模拟 Meta 响应覆盖授权回放拒绝、主页选择、跨工作区拒绝、上传、发布响应丢失后回查和防重复发布。真实主页联调需要配置 Meta 应用，并对测试主页的实际公开发布单独确认。

- [Meta 官方主页令牌接口](https://www.postman.com/meta/facebook/request/bqfxwbp/get-access-tokens-of-pages-you-manage)
- [Meta 官方本地 Reel 上传](https://www.postman.com/meta/facebook/request/ps1ahe4/2-a-upload-local-reel)
- [Meta 官方 Reel 发布](https://www.postman.com/meta/facebook/request/juhnm3q/4-publish-reel)
- [Meta 官方 Reel 状态](https://www.postman.com/meta/facebook/request/dtugkus/3-optional-get-upload-session-status)

## Mac 专用浏览器交接

桌面端使用本机 Google Chrome。每个工作区、平台和发布账号分别使用独立浏览器数据目录。打开专用窗口需要安装位于系统「应用程序」目录的 Google Chrome。

在「设置 → 发布账号」添加 X、TikTok、抖音或小红书账号，点「打开专用登录窗口」，在平台完成登录，再回到 MaxSocial 点「我已登录」。这是操作者在本机的登录确认。平台会话到期时可用原配置重新登录。

发布记录可复制文案、下载素材，再打开同一账号的专用窗口。窗口打开后任务进入等待人工发布。用户在平台完成发布，回填该平台作品链接后，系统记录人工凭证。Web 端仍可通过平台链接手动交接。桌面端没有向网页注入脚本、自动填表、上传或提交。
