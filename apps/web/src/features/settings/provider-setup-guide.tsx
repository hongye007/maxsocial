'use client';

import { useI18n } from '../../lib/i18n/i18n-provider';

type Copy = [zh: string, en: string];
type Guide = { href: string; steps: Copy[]; apiUrl?: string; modelHint?: Copy };

export const providerGuides: Record<string, Guide> = {
  openai: { href: 'https://platform.openai.com/api-keys', apiUrl: 'https://api.openai.com/v1', steps: [['在 OpenAI API 平台选择项目，创建 API 密钥。', 'Choose a project on the OpenAI API platform and create an API key.'], ['复制密钥到下方。图片生成请选择支持出图的模型。', 'Paste the key below. For image generation, select an image model.']] },
  anthropic: { href: 'https://platform.claude.com/settings/keys', apiUrl: 'https://api.anthropic.com/v1', steps: [['在 Claude Console 创建 API 密钥，确认所属工作区。', 'Create an API key in Claude Console and check its workspace.']] },
  gemini: { href: 'https://ai.google.dev/gemini-api/docs/api-key', steps: [['打开 Google AI Studio 的 API Keys 页面，选择项目并创建密钥。', 'In Google AI Studio, choose a project and create an API key.'], ['复制密钥。图片生成请选择支持出图的模型。', 'Copy the key. For image generation, choose an image-capable model.']] },
  deepseek: { href: 'https://platform.deepseek.com/api_keys', apiUrl: 'https://api.deepseek.com', steps: [['在 DeepSeek 开放平台创建 API 密钥并复制。', 'Create and copy an API key from the DeepSeek platform.']] },
  elevenlabs: { href: 'https://elevenlabs.io/docs/help-center/technical/how-do-i-authorize-myself-using-an-api-key', apiUrl: 'https://api.elevenlabs.io/v1', steps: [['登录 ElevenLabs，进入 Developers → API Keys，创建并复制完整密钥。', 'Sign in to ElevenLabs, then create and copy a key under Developers → API Keys.'], ['开启配音或语音转写所需权限，然后粘贴密钥并同步模型。同步只读取模型目录，不验证生成权限。', 'Grant the permissions needed for speech or speech-to-text, then paste the key and sync models. Sync only reads the catalog; it does not verify generation permissions.']] },
  doubao: { href: 'https://console.volcengine.com/speech/new/setting/apikeys?projectName=default', steps: [['在豆包语音控制台开通语音合成，从 API Key 管理复制密钥。', 'Enable speech synthesis in the Doubao Voice console and copy a key from API Key Management.'], ['使用豆包语音的密钥；火山方舟密钥不能替代它。', 'Use a Doubao Voice key. A Volcengine Ark key is separate.']], modelHint: ['资源版本示例：seed-tts-2.0', 'Example resource version: seed-tts-2.0'] },
  seedance: { apiUrl: 'https://ark.cn-beijing.volces.com/api/v3', href: 'https://docs.volcengine.com/docs/ark/seedance-model-activation-usage-and-refund?lang=zh', steps: [['在火山方舟开通 Seedance，从 API Key 管理创建密钥。', 'Enable Seedance in Volcengine Ark and create an API key.']], modelHint: ['填方舟的模型 ID 或推理接入点 ID，例如 ep-…', 'Enter the Ark model ID or inference endpoint ID, such as ep-…'] },
  kling: { href: 'https://kling.ai/dev/api-key', apiUrl: 'https://api-singapore.klingai.com', steps: [['在可灵开发者控制台创建新版 API Key，创建时复制完整密钥。', 'Create a new API key in the Kling developer console and copy it when shown.']] },
  minimax: { href: 'https://platform.minimax.io/docs/guides/quickstart-preparation', steps: [['在 MiniMax API 平台创建 API 密钥。', 'Create an API key in the MiniMax API platform.'], ['使用当前能力对应的官方 API 地址和模型；海螺视频也在这个平台配置。', 'Use the official endpoint and model for this capability. Hailuo video uses the same platform.']] },
  gpu_worker: { href: 'https://github.com/infranic/common-workflow', steps: [['在 5090 / ComfyUI 算力节点启动 common-workflow 的 FastAPI GPU Worker（默认 8190 端口）。', 'Start the common-workflow FastAPI GPU Worker on your RTX 5090 / ComfyUI host (default port 8190).'], ['上方填写 Worker 服务地址（如 http://你的机器IP:8190），下方填写 WORKER_API_KEY 并点击测试连接。', 'Enter the Worker base URL above (e.g. http://<host>:8190), paste WORKER_API_KEY below, and click Test Connection.']] },
  mureka: { href: 'https://platform.mureka.ai/docs/en/quickstart.html', apiUrl: 'https://api.mureka.ai', steps: [['在 Mureka API 平台的 API Keys 页面创建并复制密钥。', 'Create and copy a key on the Mureka API platform’s API Keys page.']] },
  assemblyai: { href: 'https://support.assemblyai.com/articles/7562135267-how-to-get-your-api-key', apiUrl: 'https://api.assemblyai.com', steps: [['登录 AssemblyAI 控制台，复制用于音频转录的 API 密钥。', 'Sign in to the AssemblyAI dashboard and copy your transcription API key.']] },
  pexels: { href: 'https://www.pexels.com/api/', steps: [['登录 Pexels 后申请并复制 API 密钥。图片和视频使用同一类密钥。', 'Sign in to Pexels and request an API key. Photos and videos use the same kind of key.']] },
  pixabay: { href: 'https://pixabay.com/api/docs/', steps: [['登录 Pixabay 后，在 API 文档里查看并复制你的 API 密钥。', 'Sign in to Pixabay, then copy your API key from the API documentation.']] },
  unsplash: { href: 'https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines', steps: [['此来源由平台或部署管理员提供。已有配置可继续试搜。', 'This source is set up by the app or deployment administrator. Existing setups can still run a search.']] },
  freesound: { href: 'https://freesound.org/apiv2/apply', steps: [['登录后申请 API 凭证，复制「Client secret / API key」一栏。', 'Request an API credential after signing in and copy the Client secret / API key field.']] },
  r2: { href: 'https://developers.cloudflare.com/r2/api/tokens/', steps: [['在 Cloudflare R2 选择存储桶，复制桶名称和 S3 API 地址。', 'Select a bucket in Cloudflare R2 and copy its name and S3 API endpoint.'], ['创建仅限该桶的 R2 API Token；用于上传时选「对象读写」。复制两个密钥字段，Secret Access Key 只显示一次。', 'Create an R2 API token scoped to that bucket. For uploads, choose Object Read & Write. Copy both credentials; the secret is shown once.']] },
  drive: { href: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth', steps: [['在浏览器授权后，回到这里刷新状态，再创建 MaxSocial 文件夹或填入已授权的文件夹 ID。', 'Authorize in your browser, refresh the status here, then create a MaxSocial folder or enter the ID of a folder already shared with the app.']] }
};

export function useSetupCopy() {
  const { locale } = useI18n();
  return (zh: string, en: string) => locale === 'zh-CN' ? zh : en;
}

export function ProviderSetupGuide({ provider, note }: { provider: string; note?: Copy }) {
  const copy = useSetupCopy();
  const guide = providerGuides[provider];
  if (!guide) return null;
  return <aside className="ms-provider-setup-guide">
    <div className="ms-provider-setup-guide__header">
      <strong>{copy('配置指引', 'Setup guide')}</strong>
      <a href={guide.href} target="_blank" rel="noreferrer">{copy('打开官方入口 ↗', 'Open official guide ↗')}</a>
    </div>
    <ol>{[...guide.steps, ...(note ? [note] : [])].map(step => <li key={step[0]}>{copy(...step)}</li>)}</ol>
  </aside>;
}
