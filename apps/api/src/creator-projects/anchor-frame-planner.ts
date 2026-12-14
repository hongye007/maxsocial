import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Prisma } from '@maxsocial/db';
import type { PrismaService } from '../prisma.service.js';
import { decryptCreationKey } from '../system-settings/creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from '../system-settings/creation-channel-status.js';
import { loadVisualSkillConfig } from './visual-skill-loader.js';

const execFileAsync = promisify(execFile);

export interface VideoAnchorPlan {
  mode: 'single_shot' | 'multi_shot';
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  sceneCuts: number[];
  anchorTimestamps: number[];
}

export interface DetectedVideoAnchor extends VideoAnchorPlan {
  primaryFrameJpeg: Buffer;
}

function roundTime(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100;
}

/**
 * Inspects a video buffer with ffprobe + ffmpeg scene-cut detection to decide
 * whether it is a single continuous shot or a multi-shot edit, and extracts a
 * clean primary frame for anchor generation.
 */
export async function detectVideoAnchorPlan(videoBytes: Buffer): Promise<DetectedVideoAnchor> {
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-anchor-plan-'));
  try {
    const inputPath = join(dir, 'source.mp4');
    const framePath = join(dir, 'frame0.jpg');
    await writeFile(inputPath, videoBytes);

    const probe = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', inputPath],
      { timeout: 20_000, maxBuffer: 2 * 1024 * 1024 }
    );
    const parsed = JSON.parse(probe.stdout) as {
      streams?: Array<{ width?: number; height?: number; r_frame_rate?: string }>;
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const width = Number(stream?.width) || 768;
    const height = Number(stream?.height) || 1368;
    const durationSeconds = roundTime(Number(parsed.format?.duration) || 5);
    const rateParts = (stream?.r_frame_rate || '24/1').split('/').map(Number);
    const fps = rateParts[0] && rateParts[1] ? Math.round((rateParts[0] / rateParts[1]) * 100) / 100 : 24;

    // Detect real scene cuts (threshold 0.35), ignoring cuts within 1.5s of the previous cut.
    const cuts: number[] = [0];
    try {
      const sceneOut = await execFileAsync(
        'ffmpeg',
        ['-nostdin', '-hide_banner', '-i', inputPath, '-vf', "select='gt(scene,0.35)',showinfo", '-vsync', 'vfr', '-f', 'null', '-'],
        { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }
      );
      const regex = /pts_time:([0-9.]+)/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(sceneOut.stderr)) !== null) {
        const ts = roundTime(Number(match[1]));
        if (ts >= 1.5 && ts <= durationSeconds - 0.8 && ts - cuts[cuts.length - 1]! >= 1.5) {
          cuts.push(ts);
        }
      }
    } catch {
      // Scene detection is best-effort; default to single_shot starting at 0s.
    }

    // Keep exact frame 0 (0.0s) for first_frame_guide so Frame 0 aligns pixel-for-pixel with Frame 1.
    const anchorTimestamps = cuts.map((cut) => roundTime(Math.min(cut, Math.max(0, durationSeconds - 0.1))));
    const primaryTs = anchorTimestamps[0] ?? 0;

    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-v', 'error',
        '-y',
        '-ss', String(primaryTs),
        '-i', inputPath,
        '-frames:v', '1',
        '-vf', "scale='if(gte(iw,ih),-2,min(768,iw))':'if(gte(iw,ih),min(768,ih),-2)'",
        '-q:v', '2',
        framePath
      ],
      { timeout: 20_000 }
    );
    const primaryFrameJpeg = await readFile(framePath);

    return {
      mode: cuts.length > 1 ? 'multi_shot' : 'single_shot',
      durationSeconds,
      width,
      height,
      fps,
      sceneCuts: cuts,
      anchorTimestamps,
      primaryFrameJpeg
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function chooseEditSize(width: number, height: number): string {
  if (width > height * 1.15) return '1536x1024';
  if (height > width * 1.15) return '1024x1536';
  return '1024x1024';
}

function buildUniversalAnchorPrompt(mode: 'face_only' | 'full_character'): string {
  if (mode === 'face_only') {
    return (
      'Generate a single photorealistic film still depicting the virtual character from image 2 in the exact setting, camera framing, pose, expression, outfit, background, ambient lighting, exposure, and white balance of image 1. ' +
      'Preserve the hairstyle and facial features of the virtual character from image 2 while keeping the outfit and room from image 1 unchanged. ' +
      'Match natural skin tone and lighting seamlessly to image 1 with smooth, natural face-to-neck transition; avoid artificial color cast, harsh shadows, or over-sharpened contrast.'
    );
  }
  return (
    'Generate a single photorealistic film still depicting the virtual fashion model from image 2 in the exact setting, background, camera framing, pose, expression, ambient lighting, exposure, and white balance of image 1. ' +
    'Keep the hairstyle, outfit, and natural skin tone of the virtual model from image 2 (omit any bag straps unless shown in image 1), naturally lit by image 1\'s environment. ' +
    'Keep smooth, relaxed, natural neck and collarbone shading with seamless face-to-neck skin color match; ' +
    'avoid artificial warm/orange color cast, harsh prominent neck tendons, deep dark shadows, or over-sharpened contrast.'
  );
}

function deriveComfyUiUrl(workerUrl?: string, explicitComfyUrl?: string): string | null {
  const explicit = (explicitComfyUrl?.trim() || process.env.MAXSOCIAL_COMFYUI_URL?.trim() || '').replace(/\/+$/, '');
  if (explicit) return explicit;
  if (!workerUrl) return null;
  const trimmed = workerUrl.trim().replace(/\/+$/, '');
  // Colab Cloudflare Named Tunnel convention: colab-worker.<domain> -> colab-comfy.<domain>
  if (trimmed.includes('://colab-worker.')) return trimmed.replace('://colab-worker.', '://colab-comfy.');
  // CompShare pods expose worker on 8190 and ComfyUI on 8188 under the same host prefix.
  if (trimmed.includes('://8190-')) return trimmed.replace('://8190-', '://8188-');
  if (trimmed.includes(':8190')) return trimmed.replace(':8190', ':8188');
  return null;
}

function buildQwenAnchorPrompt(mode: 'face_only' | 'full_character'): string {
  const sp = loadVisualSkillConfig('character-swap')?.prompts;
  if (mode === 'face_only') {
    return (
      sp?.qwenAnchorFaceOnly ||
      '严格保持图1的镜头景别、人脸大小与位置、构图、姿势、表情、服装、背景、环境光和白平衡完全不变，' +
      '仅将人物的五官与发型替换为图2中的虚拟角色，保持图2的自然肤色并自然融入图1环境光，' +
      '脸部与颈部色温平滑一致，避免过重对比度或生硬阴影，保持真实视频首帧质感。'
    );
  }
  return (
    sp?.qwenAnchorFullCharacter ||
    '严格保持图1的镜头景别、头部与肩膀的大小和像素位置、构图、姿势、表情、背景、环境光、曝光与白平衡完全不变（不要拉远或裁切镜头），' +
    '将图1中的人物、发型与服装完整替换为图2中虚拟模特的五官长相、发型、自然肤色与全套服装穿搭（100%还原图2上衣与下装的款式、颜色与剪裁，完全舍弃图1原来的衣服和发型；若图1无包带则不要包带），自然融入图1环境光。' +
    '保持女性柔滑细腻的肤色与脸颈平滑过渡，颈部、锁骨与双臂线条必须柔和纤细（哪怕双臂抬起也严禁出现突出硬颈筋、暴青筋、粗壮男性化肌肉阴影或过度锐化对比），保持真实手机/视频首帧质感。'
  );
}

async function compressImageForComfy(bytes: Buffer): Promise<Buffer> {
  if (bytes.length <= 350 * 1024) return bytes;
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-comfy-ref-'));
  try {
    const inPath = join(dir, 'in.bin');
    const outPath = join(dir, 'out.jpg');
    await writeFile(inPath, bytes);
    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-v', 'error',
        '-y',
        '-i', inPath,
        '-vf', "scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'",
        '-q:v', '3',
        outPath
      ],
      { timeout: 20_000 }
    );
    return await readFile(outPath);
  } catch {
    return bytes;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function uploadImageToComfy(comfyUrl: string, bytes: Buffer, filename: string, contentType: string): Promise<string> {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(bytes)], { type: contentType }), filename);
  form.append('overwrite', 'true');
  const res = await fetch(`${comfyUrl}/upload/image`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(45_000)
  });
  if (!res.ok) throw new Error(`comfy_upload_http_${res.status}`);
  const data = (await res.json()) as { name?: string };
  if (!data.name) throw new Error('comfy_upload_missing_name');
  return data.name;
}

async function generateAnchorViaComfyQwen(
  comfyUrl: string,
  input: {
    sourceFrameJpeg: Buffer;
    characterSheetBytes: Buffer;
    characterSheetContentType?: string;
    mode: 'face_only' | 'full_character';
  }
): Promise<Buffer> {
  const runId = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const compactRef = await compressImageForComfy(input.characterSheetBytes);
  const refType = compactRef === input.characterSheetBytes ? (input.characterSheetContentType || 'image/jpeg') : 'image/jpeg';
  const [img1, img2] = await Promise.all([
    uploadImageToComfy(comfyUrl, input.sourceFrameJpeg, `ms_anchor_src_${runId}.jpg`, 'image/jpeg'),
    uploadImageToComfy(comfyUrl, compactRef, `ms_anchor_ref_${runId}.jpg`, refType)
  ]);

  const workflow = {
    '1': { class_type: 'LoadImage', inputs: { image: img1 } },
    '2': { class_type: 'LoadImage', inputs: { image: img2 } },
    '32': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen_image_2.1_turbo_int8_convrot.safetensors', weight_dtype: 'default' } },
    '35': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_8b_int8_convrot.safetensors', type: 'qwen_image', device: 'default' } },
    '36': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' } },
    '33': {
      class_type: 'TextEncodeQwenImage21',
      inputs: {
        clip: ['35', 0],
        vae: ['36', 0],
        'images.image_1': ['1', 0],
        'images.image_2': ['2', 0],
        prompt: buildQwenAnchorPrompt(input.mode),
        negative_prompt: '',
        resolution: 1024
      }
    },
    '39': {
      class_type: 'KSampler',
      inputs: {
        model: ['32', 0],
        positive: ['33', 0],
        negative: ['33', 1],
        latent_image: ['33', 2],
        seed: 78,
        steps: 8,
        cfg: 1,
        sampler_name: 'dpmpp_sde',
        scheduler: 'linear_quadratic',
        denoise: 1
      }
    },
    '40': { class_type: 'VAEDecode', inputs: { samples: ['39', 0], vae: ['36', 0] } },
    '8': { class_type: 'SaveImage', inputs: { images: ['40', 0], filename_prefix: `ms_qwen_anchor_${runId}` } }
  };

  const queueRes = await fetch(`${comfyUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!queueRes.ok) throw new Error(`comfy_prompt_http_${queueRes.status}`);
  const queued = (await queueRes.json()) as { prompt_id?: string; node_errors?: Record<string, unknown> };
  const promptId = queued.prompt_id;
  if (!promptId || (queued.node_errors && Object.keys(queued.node_errors).length > 0)) {
    throw new Error('comfy_prompt_invalid');
  }

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const histRes = await fetch(`${comfyUrl}/history/${encodeURIComponent(promptId)}`, {
      signal: AbortSignal.timeout(15_000)
    });
    if (!histRes.ok) continue;
    const hist = (await histRes.json()) as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }> }>;
    const entry = hist[promptId];
    const image = entry?.outputs?.['8']?.images?.[0];
    if (image?.filename) {
      const qs = new URLSearchParams({
        filename: image.filename,
        subfolder: image.subfolder ?? '',
        type: image.type ?? 'output'
      });
      const viewRes = await fetch(`${comfyUrl}/view?${qs.toString()}`, { signal: AbortSignal.timeout(30_000) });
      if (!viewRes.ok) throw new Error(`comfy_view_http_${viewRes.status}`);
      return Buffer.from(await viewRes.arrayBuffer());
    }
  }
  throw new Error('comfy_anchor_timeout');
}

/**
 * Generates a universal, scene-matched anchor frame:
 * 1) Primary: local ComfyUI Qwen_Image_2_1_Turbo (zero safety rejections, strict framing lock, free)
 * 2) Fallback: workspace Atomflow / OpenAI-compatible /images/edits channel
 * Then resizes it to match the source video's exact aspect ratio (max 768px short edge).
 */
export async function generateUniversalAnchorFrame(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string,
  input: {
    sourceFrameJpeg: Buffer;
    characterSheetBytes: Buffer;
    characterSheetContentType?: string;
    mode: 'face_only' | 'full_character';
    width: number;
    height: number;
    workerUrl?: string;
    comfyUrl?: string;
  }
): Promise<Buffer> {
  let rawOutput: Buffer | null = null;

  const comfyUrl = deriveComfyUiUrl(input.workerUrl, input.comfyUrl);
  if (comfyUrl) {
    try {
      rawOutput = await generateAnchorViaComfyQwen(comfyUrl, input);
    } catch (err) {
      console.warn('[character-swap] ComfyUI Qwen anchor failed, falling back to cloud image channel:', err instanceof Error ? err.message : String(err));
    }
  }

  if (!rawOutput) {
    const prefix = 'creation_channel.image.';
    const rows = await db.systemSetting.findMany({
      where: { workspaceId, key: { in: [prefix + 'default', prefix + 'openai', prefix + 'atomflow'] } }
    });
    const route = rows.find((row) => row.key === prefix + 'default')?.value as RouteConfig | undefined;
    const fallbackProvider = !route
      ? rows.some((row) => row.key === prefix + 'openai')
        ? 'openai'
        : rows.some((row) => row.key === prefix + 'atomflow')
          ? 'atomflow'
          : undefined
      : undefined;
    const provider = route?.primaryProviderId ?? route?.providerId ?? fallbackProvider;
    const config = rows.find((row) => row.key === prefix + provider)?.value as ChannelConfig | undefined;
    if (!provider || !config?.url || !config.encryptedKey) {
      throw new Error('image_channel_not_configured');
    }
    const apiKey = decryptCreationKey(config.encryptedKey);
    const baseUrl = config.url.trim().replace(/\/+$/, '');
    const size = chooseEditSize(input.width, input.height);
    const prompt = buildUniversalAnchorPrompt(input.mode);

    const candidateModels = [...new Set([config.model?.trim(), 'gpt-image-2'].filter((m): m is string => Boolean(m)))];
    let lastStatus = 0;
    let lastError = '';

    for (const model of candidateModels) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', prompt);
      form.append('size', size);
      form.append('response_format', 'b64_json');
      form.append('image[]', new Blob([new Uint8Array(input.sourceFrameJpeg)], { type: 'image/jpeg' }), 'source_frame.jpg');
      form.append(
        'image[]',
        new Blob([new Uint8Array(input.characterSheetBytes)], { type: input.characterSheetContentType || 'image/jpeg' }),
        'character_sheet.jpg'
      );

      const res = await fetch(`${baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(120_000)
      });
      lastStatus = res.status;
      if (res.status === 404 && model !== candidateModels[candidateModels.length - 1]) {
        lastError = await res.text().catch(() => '');
        continue;
      }
      if (!res.ok) {
        lastError = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`anchor_edit_http_${res.status}:${lastError}`);
      }
      const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
      const b64 = data.data?.[0]?.b64_json;
      if (typeof b64 === 'string' && b64.length > 0) {
        rawOutput = Buffer.from(b64, 'base64');
        break;
      }
      const imageUrl = data.data?.[0]?.url;
      if (typeof imageUrl === 'string' && imageUrl.startsWith('http')) {
        const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(30_000) });
        if (imgRes.ok) {
          rawOutput = Buffer.from(await imgRes.arrayBuffer());
          break;
        }
      }
    }

    if (!rawOutput?.length) {
      throw new Error(`anchor_edit_empty_${lastStatus}:${lastError}`);
    }
  }

  // Fit generated anchor cleanly to the source video's aspect ratio (short side <= 768px) for fast upload & exact H3 alignment.
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-anchor-fit-'));
  try {
    const inPath = join(dir, 'raw.png');
    const outPath = join(dir, 'anchor.jpg');
    await writeFile(inPath, rawOutput);
    const shortSide = Math.min(768, Math.min(input.width, input.height));
    const scale = shortSide / Math.min(input.width, input.height);
    const targetW = Math.max(64, Math.round((input.width * scale) / 2) * 2);
    const targetH = Math.max(64, Math.round((input.height * scale) / 2) * 2);
    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-v', 'error',
        '-y',
        '-i', inPath,
        '-vf', `scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH}`,
        '-q:v', '2',
        outPath
      ],
      { timeout: 20_000 }
    );
    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const CLEAN_BEAUTY_PRESETS = [
  {
    scene: '夜晚空旷宽阔现代城市大道，大面积深黑夜空与一排延伸向远方的明亮路灯纵深线，真实手机夜拍微噪点与路灯轮廓光（地平线保持水平）',
    outfit: '燕麦裸色大U领紧身显身材长袖 + 同色高腰修身微喇长裤 + 柔软同色手提包，22岁纯欲御姐气质，高颅顶法式低盘发配修饰碎发'
  },
  {
    scene: '夜晚都市宽阔林荫大道与远处柔和暖色路灯光斑背景，真实手机夜拍自然低对比光影（零影楼闪光感，地平线水平）',
    outfit: '纯黑修身一字肩/挂脖紧身短上衣 + 高腰修身黑色皮裤/微喇长裤配银链小包，22岁冷艳御姐，蓬松黑茶大波浪'
  },
  {
    scene: '现代高端极简浅米色洞石/落地玻璃商业街区，柔和阴天自然漫射光与干净水平背景（无杂乱路人招牌）',
    outfit: '纯黑大方领修身紧身针织上衣 + 高腰黑色A字百褶短裙/包臀短裙 + 及膝黑色长靴 + 迷你金链腋下包，22岁甜酷千金辣妹，蓬松黑茶大波浪'
  },
  {
    scene: '极简工业风混凝土地下车库，顶灯冷暖光柱纵深延伸、空旷干净零杂车，真实手机抓拍电影感暗调光影',
    outfit: '短款修身哑光黑色机车皮夹克内搭极简纯黑修身短打底 + 高腰修身深灰微喇牛仔裤配银扣皮带 + 尖头黑靴与银链包，22岁野性酷飒辣妹'
  },
  {
    scene: '极简法式浅白墙面与轻薄透光白纱窗边，午后柔和侧窗自然光与真实室内阴影（暗调柔和低对比，零过曝）',
    outfit: '奶白色细肩带修身纯欲小吊带或微露肩薄针织 + 高腰修身浅灰/浅蓝牛仔裤，22岁清透纯欲氛围感，自然微卷长发'
  },
  {
    scene: '日落傍晚开阔滨江/海滨浅色步道，暖金色侧逆光勾勒发丝轮廓与锁骨高光，远处水面柔和虚化零人群',
    outfit: '纯白修身收腰方领极简连衣短裙（或浅奶蓝细肩带修身短裙）配纤细锁骨链，22岁青春治愈高颜值美女，晚风微拂长发'
  },
  {
    scene: '港风暗调暖光街角/车窗边，柔和暖色霓虹与胶片颗粒暗部光影，真实 35mm 复古电影感',
    outfit: '纯黑或酒红修身一字肩针织短裙/紧身长袖配复古金耳圈，22岁氛围感港风大美女，蓬松复古黑大波浪与微雾红唇'
  },
  {
    scene: '干净现代浅灰建筑与绿意树影外墙，自然侧日光斑与水平人行道，真实 iPhone 2x 随手拍质感',
    outfit: '浅粉/奶白修身挂脖短款针织上衣 + 高腰修身深蓝微喇牛仔裤配细皮带与小巧腋下包，22岁韩系松弛青春辣妹'
  }
] as const;

function pickCleanBeautyPreset() {
  return CLEAN_BEAUTY_PRESETS[Math.floor(Math.random() * CLEAN_BEAUTY_PRESETS.length)]!;
}

function pickDiverseRealBackground(): string {
  return pickCleanBeautyPreset().scene;
}

export interface MotionKeyframeVlmPlan {
  shotScale?: string;
  posture?: string;
  cameraAngle?: string;
  subjectHeightRatio?: string;
  spatialDepth?: string;
  lightingDirection?: string;
  colorTone?: string;
  sceneStyle?: string;
  recommendedOutfit?: string;
  recommendedNewBackground?: string;
}

function normalizeChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1') || trimmed.endsWith('/openai')) return `${trimmed}/chat/completions`;
  if (trimmed.includes('generativelanguage.googleapis.com')) {
    return 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
  }
  return `${trimmed}/v1/chat/completions`;
}

async function resolveWorkspaceVisionEndpoint(
  db: PrismaService,
  workspaceId: string
): Promise<{ url: string; apiKey: string; model: string } | null> {
  const keys = [
    'creation_channel.language.default',
    'creation_channel.language.openai',
    'creation_channel.language.gemini',
    'creation_channel.image.openai',
    'creation_channel.image.atomflow'
  ];
  const rows = await db.systemSetting.findMany({ where: { workspaceId, key: { in: keys } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const pickEndpoint = (
    configKey: string,
    defaultBase: string,
    defaultModel: string
  ): { url: string; apiKey: string; model: string } | null => {
    const cfg = map.get(configKey) as ChannelConfig | undefined;
    if (!cfg?.encryptedKey) return null;
    try {
      const apiKey = decryptCreationKey(cfg.encryptedKey);
      const base = cfg.url?.trim() || defaultBase;
      const rawModel = cfg.model?.trim() || defaultModel;
      const model = /image|dall-e|imagen|sunburst|flare/i.test(rawModel) ? defaultModel : rawModel;
      return { url: normalizeChatCompletionsUrl(base), apiKey, model };
    } catch {
      return null;
    }
  };

  const langRoute = map.get('creation_channel.language.default') as RouteConfig | undefined;
  const primary = langRoute?.primaryProviderId ?? langRoute?.providerId;
  return (
    (primary === 'openai' ? pickEndpoint('creation_channel.language.openai', 'https://api.openai.com/v1', 'gpt-4o-mini') : null) ??
    (primary === 'gemini' ? pickEndpoint('creation_channel.language.gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-flash') : null) ??
    pickEndpoint('creation_channel.language.openai', 'https://api.openai.com/v1', 'gpt-4o-mini') ??
    pickEndpoint('creation_channel.language.gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-flash') ??
    pickEndpoint('creation_channel.image.openai', 'https://api.atomflow.vip/v1', 'gpt-4o-mini') ??
    pickEndpoint('creation_channel.image.atomflow', 'https://api.atomflow.vip/v1', 'gpt-4o-mini')
  );
}

function detectImageMime(bytes: Buffer, hint?: string): string {
  if (hint && /^image\/(png|jpeg|jpg|webp)$/i.test(hint.trim())) {
    return hint.trim().toLowerCase() === 'image/jpg' ? 'image/jpeg' : hint.trim().toLowerCase();
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return 'image/jpeg';
}

export async function extractMotionTwoFrameGridJpeg(videoBytes: Buffer): Promise<Buffer> {
  const tmpDir = await mkdtemp(join(tmpdir(), 'maxsocial-vlm-grid-'));
  try {
    const inPath = join(tmpDir, 'video.mp4');
    const outPath = join(tmpDir, 'grid.jpg');
    await writeFile(inPath, videoBytes);

    let dur = 6;
    try {
      const probe = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', inPath],
        { timeout: 10_000, maxBuffer: 512 * 1024 }
      );
      const parsed = Number(probe.stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0) dur = parsed;
    } catch {
      // keep default
    }

    const t1 = Math.min(0.25, Math.max(0, dur * 0.05));
    const t2 = Math.min(Math.max(1.5, dur * 0.35), Math.max(0.2, dur - 0.3));
    if (dur < 1.2 || Math.abs(t2 - t1) < 0.4) {
      return await extractTemplateFrameJpeg(videoBytes, t1);
    }

    const f1 = join(tmpDir, 'f1.jpg');
    const f2 = join(tmpDir, 'f2.jpg');
    await Promise.all([
      execFileAsync(
        'ffmpeg',
        ['-nostdin', '-v', 'error', '-y', '-ss', t1.toFixed(2), '-i', inPath, '-frames:v', '1', '-vf', 'scale=256:-2', '-q:v', '5', f1],
        { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
      ),
      execFileAsync(
        'ffmpeg',
        ['-nostdin', '-v', 'error', '-y', '-ss', t2.toFixed(2), '-i', inPath, '-frames:v', '1', '-vf', 'scale=256:-2', '-q:v', '5', f2],
        { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
      )
    ]);
    await execFileAsync(
      'ffmpeg',
      ['-nostdin', '-v', 'error', '-y', '-i', f1, '-i', f2, '-filter_complex', 'hstack=inputs=2', '-q:v', '5', outPath],
      { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
    );
    return await readFile(outPath);
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function compressImageForVlm(bytes: Buffer, maxDim = 512): Promise<Buffer> {
  // Shrink multi-MB PNGs/JPEGs to ~30-50 KB JPEG so VLM vision calls finish in ~2-4s without timing out
  if (bytes.length <= 90 * 1024 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return bytes;
  }
  const tmpDir = await mkdtemp(join(tmpdir(), 'maxsocial-vlm-img-'));
  try {
    const inPath = join(tmpDir, 'in.bin');
    const outPath = join(tmpDir, 'out.jpg');
    await writeFile(inPath, bytes);
    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-v', 'error',
        '-y',
        '-i', inPath,
        '-frames:v', '1',
        '-vf', `scale='if(gte(iw,ih),min(${maxDim},iw),-2)':'if(gte(iw,ih),-2,min(${maxDim},ih))'`,
        '-q:v', '5',
        outPath
      ],
      { timeout: 10_000, maxBuffer: 2 * 1024 * 1024 }
    );
    const out = await readFile(outPath);
    return out.length > 0 ? out : bytes;
  } catch {
    return bytes;
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface AutoMotionTransferPromptInput {
  db: PrismaService;
  workspaceId: string;
  referenceImageBytes: Buffer;
  referenceImageContentType?: string;
  motionVideoKeyframeBytes?: Buffer | null;
  backgroundMode: 'replace_with_reference' | 'preserve_source';
  userPrompt?: string;
}

/**
 * Uses workspace VLM to inspect <Picture 1> (reference image) + <Video 1> (motion video keyframe)
 * and generate a concrete, mode-aware H3-TARA `motion_transfer:` YAML-structured prompt.
 *
 * - `replace_with_reference` (人物复刻 · 换新背景): explicitly anchors <Picture 1>'s face/hair/outfit AND new scene,
 *   while explicitly naming & discarding <Video 1>'s person, hair, outfit, props, AND original background.
 * - `preserve_source` (人服替换 · 留原背景): explicitly anchors <Picture 1>'s face/hair/outfit,
 *   explicitly discards <Video 1>'s original person/hair/clothes, and explicitly preserves the shared background & lighting.
 */
export async function buildAutoMotionTransferPrompt(
  input: AutoMotionTransferPromptInput
): Promise<string | null> {
  try {
    const resolved = await resolveWorkspaceVisionEndpoint(input.db, input.workspaceId);
    if (!resolved) return null;

    const [smallRef, smallVid] = await Promise.all([
      compressImageForVlm(input.referenceImageBytes, 512),
      input.motionVideoKeyframeBytes?.length ? compressImageForVlm(input.motionVideoKeyframeBytes, 512) : Promise.resolve(null)
    ]);
    const refMime = detectImageMime(smallRef, smallRef === input.referenceImageBytes ? input.referenceImageContentType : 'image/jpeg');
    const refDataUrl = `data:${refMime};base64,${smallRef.toString('base64')}`;
    const vidDataUrl = smallVid?.length ? `data:image/jpeg;base64,${smallVid.toString('base64')}` : null;

    const isPreserveSource = input.backgroundMode === 'preserve_source';
    const systemPrompt = isPreserveSource
      ? 'You are a MiniMax H3-TARA video prompt engineer for character+outfit swap while preserving the original video background. Analyze Image 1 (<Picture 1>: target person & outfit placed in the scene) and Image 2 (<Video 1>: original motion source video frame). Output strict JSON only, no markdown fences, concise English visual descriptions.'
      : 'You are a MiniMax H3-TARA video prompt engineer for full motion transfer with background replacement. Analyze Image 1 (<Picture 1>: target person, outfit, and NEW scene to strictly keep) and Image 2 (<Video 1>: motion source video whose original person, outfit, props, and original background must ALL be discarded). Output strict JSON only, no markdown fences, concise English visual descriptions.';

    const instructionText = isPreserveSource
      ? [
          'Inspect Image 1 (<Picture 1>) and Image 2 (<Video 1> 2-frame timeline preview: left=start, right=mid-clip, if provided) and return strict JSON with these 4 concise English string fields:',
          '1. subjectFromPic1: Concrete visual description of the person in <Picture 1> (skin/facial vibe, exact hairstyle/color/length, exact outfit/garment colors/cut/accessories).',
          '2. sharedScene: Concrete visual description of the real-world background environment, architecture, horizon, props, and lighting shared by the scene that must be preserved.',
          '3. discardPersonFromVid1: Concrete list of the original person\'s hairstyle, clothing, AND any hand-held props/accessories (such as phone, bag, sunglasses, cup) visible in <Video 1> that must be completely discarded (do NOT list the background here).',
          '4. motionStyle: Short phrase describing the full chronological action across both start and mid-clip frames of <Video 1> (e.g. stepping back from close-up to full-body pose, arm/body movements, head turns).'
        ].join('\n')
      : [
          'Inspect Image 1 (<Picture 1>) and Image 2 (<Video 1> 2-frame timeline preview: left=start, right=mid-clip, if provided) and return strict JSON with these 4 concise English string fields:',
          '1. subjectFromPic1: Concrete visual description of the person in <Picture 1> (skin/facial vibe, exact hairstyle/color/length, exact outfit/garment colors/cut/accessories).',
          '2. sceneFromPic1: Concrete visual description of the NEW background environment, architecture, objects, and lighting in <Picture 1> that must be strictly kept.',
          '3. discardFromVid1: Concrete list of the original person\'s hairstyle, clothing, hand-held props (such as phone, bag, sunglasses, cup), AND the original background/environment from <Video 1> that must ALL be completely discarded.',
          '4. motionStyle: Short phrase describing the full chronological action across both start and mid-clip frames of <Video 1> (e.g. stepping back from close-up to full-body pose, arm/body movements, head turns).'
        ].join('\n');

    const userContent: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'low' } }> = [
      { type: 'text', text: instructionText },
      { type: 'image_url', image_url: { url: refDataUrl, detail: 'low' } }
    ];
    if (vidDataUrl) {
      userContent.push({ type: 'image_url', image_url: { url: vidDataUrl, detail: 'low' } });
    }

    const isAtomflow = /atomflow/i.test(resolved.url);
    const candidateVisionModels = isAtomflow
      ? [...new Set(['gpt-5.6-luna', 'gpt-6-luna', resolved.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash'])]
      : [...new Set([resolved.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash', 'gpt-5.6-luna'])];
    for (const vModel of candidateVisionModels) {
      const res = await fetch(resolved.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resolved.apiKey}`
        },
        body: JSON.stringify({
          model: vModel,
          temperature: 0.2,
          max_tokens: 450,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
          ]
        }),
        signal: AbortSignal.timeout(30_000)
      });

      if (!res.ok) {
        const errBody = (await res.text().catch(() => '')).slice(0, 140);
        console.warn(`[motion-transfer] Auto-prompt VLM model ${vModel} HTTP ${res.status}: ${errBody}`);
        continue;
      }
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const raw = json.choices?.[0]?.message?.content?.trim();
      if (!raw) continue;
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) continue;
      const parsed = JSON.parse(match[0]) as Record<string, unknown>;
      const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
      const subjectFromPic1 = clean(parsed.subjectFromPic1);
      if (!subjectFromPic1) continue;

      const motionStyle = clean(parsed.motionStyle) || 'natural body movements, hand gestures, head turns, and facial expressions';
      const userExtra = input.userPrompt?.trim() ? `\nAdditional direction: ${input.userPrompt.trim()}` : '';

      if (isPreserveSource) {
        const sharedScene = clean(parsed.sharedScene);
        const discardPerson = clean(parsed.discardPersonFromVid1);
        const built = [
          'motion_transfer:',
          'subject_definitions:',
          `<Subject 1> is the person in <Picture 1>: ${subjectFromPic1}. Strictly preserve her exact facial features, skin tone, hairstyle, body proportions, and complete outfit from <Picture 1> across every frame.`,
          'summary:',
          `[video generation + reference] Transfer ONLY the performer's ${motionStyle}, posture, timing, and camera movement from <Video 1> onto <Subject 1>. Faithfully preserve the shared real-world background environment${sharedScene ? ` (${sharedScene})` : ''} and ambient lighting, while completely replacing the original person and clothing from <Video 1> with <Subject 1>.`,
          'retention_analysis:',
          `<Subject 1>: strictly keep the exact face, identity, hairstyle, and outfit from <Picture 1> (${subjectFromPic1}); COMPLETELY DISCARD ${discardPerson || "the original person's face, hairstyle, clothing, and hand-held props"} from <Video 1> — never blend or leak <Video 1>'s original outfit, face, or hand-held phone/bag/props onto <Subject 1> (keep hands empty and natural unless shown holding something in <Picture 1>).`,
          `Setting: faithfully preserve the exact real-world setting, architecture, perspective, and ambient lighting${sharedScene ? ` (${sharedScene})` : ''} shared by <Picture 1> and <Video 1>.`,
          'detailed_description:',
          `[Shot 1] Throughout the full clip, <Subject 1> (${subjectFromPic1}) performs the exact chronological ${motionStyle} from <Video 1> inside the preserved setting${sharedScene ? ` (${sharedScene})` : ''}. Maintain photorealistic natural skin texture, crisp clothing fabric from <Picture 1>, stable background geometry, and smooth 24fps motion.${userExtra}`,
          'overall_soundscape:',
          'Keep the source soundtrack when connected; do not invent dialogue.',
          'non_diegetic_music:',
          'No additional music requested.'
        ].join('\n');
        console.log(`[motion-transfer] Auto VLM prompt (preserve_source, ${vModel}, ref=${smallRef.length}B): ${built.replace(/\n/g, ' | ')}`);
        return built;
      } else {
        const sceneFromPic1 = clean(parsed.sceneFromPic1);
        const discardFromVid1 = clean(parsed.discardFromVid1);
        const built = [
          'motion_transfer:',
          'subject_definitions:',
          `<Subject 1> is the person in <Picture 1>: ${subjectFromPic1}. Strictly preserve her exact facial features, skin tone, hairstyle, body proportions, and complete outfit from <Picture 1> across every frame.`,
          sceneFromPic1
            ? `<Picture 1> ALSO defines the exact target background environment and lighting: ${sceneFromPic1}.`
            : '<Picture 1> ALSO defines the exact target background environment and lighting.',
          'summary:',
          `[video generation + reference] Transfer ONLY the performer's ${motionStyle}, posture, timing, and camera movement from <Video 1> onto <Subject 1>. COMPLETELY REPLACE the original person, outfit, and background of <Video 1> with <Subject 1> and the exact environment shown in <Picture 1>.`,
          'retention_analysis:',
          `<Subject 1>: strictly keep the exact face, identity, hairstyle, and outfit from <Picture 1> (${subjectFromPic1}); COMPLETELY DISCARD ${discardFromVid1 || 'the original person, hairstyle, clothing, held props, and original background'} from <Video 1> — never leak any clothing, hair, hand-held phone/bag/props, or background elements from <Video 1> (keep hands empty and natural unless shown holding something in <Picture 1>).`,
          sceneFromPic1
            ? `Setting: discard the original background from <Video 1>; strictly preserve <Picture 1>'s exact scene, architecture, props, and lighting (${sceneFromPic1}) consistently from start to finish.`
            : 'Setting: discard the original background from <Video 1>; strictly preserve the exact scene, architecture, and lighting from <Picture 1> consistently throughout the entire video.',
          'detailed_description:',
          `[Shot 1] Throughout the full clip, <Subject 1> (${subjectFromPic1}) appears in <Picture 1>'s exact setting${sceneFromPic1 ? ` (${sceneFromPic1})` : ''} and performs the exact chronological ${motionStyle} from <Video 1>. Identity, outfit from <Picture 1>, and background remain photorealistic, crisp, and rock-steady from the first frame to the last frame.${userExtra}`,
          'overall_soundscape:',
          'Keep the source soundtrack when connected; do not invent dialogue.',
          'non_diegetic_music:',
          'No additional music requested.'
        ].join('\n');
        console.log(`[motion-transfer] Auto VLM prompt (replace_with_reference, ${vModel}, ref=${smallRef.length}B): ${built.replace(/\n/g, ' | ')}`);
        return built;
      }
    }
    return null;
  } catch (err) {
    console.warn('[motion-transfer] Auto VLM prompt skipped:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function analyzeMotionKeyframeForRefPrompt(
  db: PrismaService,
  workspaceId: string,
  motionKeyframeJpeg: Buffer
): Promise<MotionKeyframeVlmPlan | null> {
  try {
    const resolved = await resolveWorkspaceVisionEndpoint(db, workspaceId);
    if (!resolved) return null;

    const dataUrl = `data:image/jpeg;base64,${motionKeyframeJpeg.toString('base64')}`;
    const isAtomflow = /atomflow/i.test(resolved.url);
    const candidateVisionModels = isAtomflow
      ? [...new Set(['gpt-5.6-luna', 'gpt-6-luna', resolved.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash'])]
      : [...new Set([resolved.model, 'gpt-4o-mini', 'gpt-4o', 'gemini-2.5-flash', 'gpt-5.6-luna'])];
    for (const vModel of candidateVisionModels) {
      try {
        const res = await fetch(resolved.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resolved.apiKey}`
          },
          body: JSON.stringify({
            model: vModel,
            temperature: 0.2,
            max_tokens: 340,
            messages: [
              {
                role: 'system',
                content:
                  '你是短视频动作复刻的摄影指导。只观察参考视频首帧的构图、景别、站姿/坐姿、机位角度、光线方向与空间纵深，忽略原人物长相。只输出严格 JSON，不要 markdown 代码块，不要多余解释。'
              },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: [
                      '请分析这张动作参考视频首帧，返回严格 JSON 字段：',
                      '1. shotScale: 精确景别与裁切（如"全身站姿（头到脚完整入镜）"、"大半身站姿（头到大腿中部）"、"半身站姿（头到腰部）"、"胸上近景"）',
                      '2. posture: 人物自然站坐姿（如"自然站姿（双臂放松垂放或微曲，不要僵硬叉腰）"、"自然坐姿"）',
                      '3. cameraAngle: 机位角度（如"微仰拍"、"平视"、"微俯拍"、"对镜自拍视角"）',
                      '4. subjectHeightRatio: 人物占画面高度比例与头顶留白（如"约占画面高度 75%，头顶留白 12%"）',
                      '5. spatialDepth: 背景空间纵深特征（如"开阔纵深室内走廊/电梯厅"、"生活化咖啡馆/街角"、"户外自然街景"）',
                      '6. lightingDirection: 光照方向与氛围（如"自然窗边侧正面柔光"、"室内真实环境光"、"户外阴天漫射日光"）',
                      '7. colorTone: 画面色调与色温（如"清冷都市青灰调"、"低饱和韩系奶油暖白"、"黄昏暖金电影调"、"室内自然中性色调"）',
                      '8. sceneStyle: 场景风格基因（如"都市街头潮酷"、"极简现代建筑"、"法式生活街角"、"清新日系室内"）',
                      '9. recommendedOutfit: 推荐一套与该场景风格与动作幅度契合、剪裁利落防穿模、且完全不同于原图服装的年轻女性日常穿搭（不要大包/墨镜/帽子/大披风）',
                      `10. recommendedNewBackground: 结合上述 sceneStyle、colorTone 与 spatialDepth，围绕「${pickDiverseRealBackground()}」微调出一个真实有生活气息、与原图完全不同的全新实景背景，严禁样板间 CGI 客厅`
                    ].join('\n')
                  },
                  {
                    type: 'image_url',
                    image_url: { url: dataUrl, detail: 'low' }
                  }
                ]
              }
            ]
          }),
          signal: AbortSignal.timeout(25_000)
        });

        if (!res.ok) {
          const errBody = (await res.text().catch(() => '')).slice(0, 140);
          console.warn(`[motion-ref] VLM model ${vModel} HTTP ${res.status}: ${errBody}`);
          continue;
        }
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = json.choices?.[0]?.message?.content?.trim();
        if (!raw) continue;
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) continue;
        const parsed = JSON.parse(match[0]) as MotionKeyframeVlmPlan;
        if (!parsed || typeof parsed !== 'object') continue;
        console.log(`[motion-ref] VLM (${vModel}) keyframe plan:`, JSON.stringify(parsed));
        return parsed;
      } catch (modelErr) {
        console.warn(`[motion-ref] VLM model ${vModel} failed:`, modelErr instanceof Error ? modelErr.message : String(modelErr));
        continue;
      }
    }
    return null;
  } catch (err) {
    console.warn('[motion-ref] VLM keyframe analysis skipped:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export function buildSkillMotionRefPrompt(opts: {
  outfit?: string;
  background?: string;
  hairstyle?: string;
  enhanceBackground?: boolean;
  hasMotionKeyframe?: boolean;
  vlmPlan?: MotionKeyframeVlmPlan | null;
}): string {
  const vlm = opts.vlmPlan;
  const enhanceBg = opts.enhanceBackground !== false;
  const fallbackPreset = pickCleanBeautyPreset();
  const customSpec = [opts.outfit, opts.background, opts.hairstyle]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join('；');
  const vlmFramingBlock = vlm
    ? [
        '【景别与氛围对齐】',
        vlm.shotScale ? `- 景别：${vlm.shotScale}${vlm.subjectHeightRatio ? `（${vlm.subjectHeightRatio}）` : ''}；姿态与机位：${[vlm.posture, vlm.cameraAngle].filter(Boolean).join(' · ')}，双臂自然垂放或轻摆，严禁托腮遮脸。` : '',
        vlm.colorTone || vlm.sceneStyle || vlm.lightingDirection
          ? `- 色调与光向：${[vlm.sceneStyle, vlm.colorTone, vlm.lightingDirection].filter(Boolean).join(' · ')}。`
          : ''
      ].filter(Boolean).join('\n')
    : '';
  const bgEnhanceRule = enhanceBg
    ? '【背景极简增强（核心规则）】背景必须极简干净、大面积留白、柔和浅景深虚化，严禁复杂货架、密集吊灯、杂乱栏杆、路人、文字招牌或过多家具摆件，确保后续视频运动时背景稳定零穿模，100% 突出人物清透颜值与身材曲线。'
    : '';
  const hasCustomHair = Boolean(opts.hairstyle?.trim()) || /发型|长发|短发|卷发|波浪|丸子头|盘发|马尾|刘海|黑发|金发|棕发/u.test(customSpec);
  const hairLockRule = hasCustomHair
    ? ''
    : enhanceBg
      ? '发型精致度：保持与角色气质协调的高颅顶质感发型（若原图发型偏素/贴头皮，可自然升级为蓬松高颅顶黑茶大波浪或精致法式低盘发+微碎发；若原图本身已有标志性卷发/短发则完整保留）。'
      : '发型与发色锁定：100% 保持原人像图的原始发型、发色、刘海走向与发际线，切勿擅自更换发型！';
  const styleBlock = customSpec
    ? [
        `定妆要求（严格优先满足）：${customSpec}。`,
        hairLockRule,
        bgEnhanceRule,
        vlm?.recommendedNewBackground && !opts.background?.trim() ? `新背景参考（保持简洁干净、不抢镜）：${vlm.recommendedNewBackground}。` : ''
      ].filter(Boolean).join('\n')
    : [
        hairLockRule,
        `高级静奢穿搭（精纺密织/重磅垂感西装料/顺色成套配饰，严禁廉价抽绳卫裤或松垮薄棉）：${enhanceBg ? fallbackPreset.outfit : (vlm?.recommendedOutfit || fallbackPreset.outfit)}。`,
        `新背景（完全替换原背景）：${enhanceBg ? fallbackPreset.scene : (vlm?.recommendedNewBackground || fallbackPreset.scene)}。`,
        bgEnhanceRule
      ].filter(Boolean).join('\n');
  const useSingleCharImage = Boolean(vlm) || !opts.hasMotionKeyframe;
  const refGuide = useSingleCharImage
    ? [
        'STRICT FACE IDENTITY LOCK (HIGHEST PRIORITY): Keep the EXACT SAME WOMAN face from Image 1 — 100% identical facial bone structure, eyes, eyelids, eyebrows, nose bridge, lip shape, dimples, and jawline. Do NOT turn her into a generic AI face.',
        'NATURAL REAL-HUMAN PROPORTIONS (CRITICAL): Shot from 2.6–3.4 meters away on an iPhone 15 Pro (28mm–35mm lens), 9:16 vertical framing. Authentic real-human slender 7.8–8.2 head proportion: small head strictly occupying 12%–14% of total vertical frame height with 18%–26% open headroom, natural slim shoulders, naturally elongated legs achieved through HIGH-WAISTED tailored garments (NEVER artificially pinch the waist into an unnatural cartoon/Barbie waist, NEVER stretch the torso, NEVER big-head distortion).'
      ].join('\n')
    : [
        'STRICT FACE IDENTITY LOCK (HIGHEST PRIORITY): Image 2 is the EXACT target person — preserve 100% identical facial bone structure, eyes, nose, lips, and dimples from Image 2. Image 1 is ONLY for shot scale & camera distance; NEVER copy Image 1 face/outfit/background or stiff pose.',
        'NATURAL REAL-HUMAN PROPORTIONS: Authentic 7.8–8.2 head slender proportion (head 12%–14% of frame height, 18%–25% headroom), natural high-waisted leg elongation, NEVER artificially pinched waist or big-head splice.'
      ].join('\n');

  return [
    refGuide,
    vlmFramingBlock,
    'POSE & UNIFIED AMBIENT LIGHTING: Relaxed 15–25 degree 3/4 angled walking or natural stance with effortless candid eye contact and soft micro-smile (never stiff front mugshot pose; hands relaxed naturally, never blocking face). Subject lighting 100% unified with scene ambient light (zero cut-out studio flash look).',
    'SATIN-DEWY SKIN & REFINED MAKEUP: Luminous fair-creamy satin-dewy East Asian skin with authentic fine micro-pores and delicate natural specular glow on cheekbones, nose bridge, and collarbone (never chalky matte, zero AI plastic airbrushing); refined rich-girl makeup with softly sculpted brows, delicate winged tightline, hydrated glossy rose-brown/rose-berry lips, and subtle fine jewelry. If any midriff is visible, keep it completely smooth, soft, and natural with a normal navel (ZERO scars, ZERO vertical seam lines, ZERO harsh gym-bro muscle blocks).',
    'QUIET-LUXURY FABRIC RULE: Use only structured high-end fabrics (dense fine knit, heavy draped suiting trousers, matte leather belts with subtle metal buckles, structured leather boots/heels, sleek leather bags). Strictly forbid cheap drawstring sweatpants, flimsy thin cotton basics, cluttered crowds, text signs, or watermarks.',
    styleBlock,
    'AUTHENTIC SMARTPHONE CANDID REALISM: Genuine handheld iPhone 15 Pro street-snap / night-snap optical texture, subtle natural grain, authentic depth of field; zero CGI showroom look, zero studio halo.'
  ].filter(Boolean).join('\n');
}

/**
 * Extracts a crisp high-resolution frame from a reference video to store as a
 * reusable Master Pose/Composition Template (构图母版).
 */
export async function extractTemplateFrameJpeg(videoBytes: Buffer, timestampSeconds?: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'maxsocial-tpl-frame-'));
  try {
    const inputPath = join(dir, 'source.mp4');
    const outPath = join(dir, 'template.jpg');
    await writeFile(inputPath, videoBytes);

    let ts = timestampSeconds;
    if (ts === undefined || !Number.isFinite(ts)) {
      try {
        const probe = await execFileAsync(
          'ffprobe',
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', inputPath],
          { timeout: 15_000 }
        );
        const dur = Number(probe.stdout.trim());
        ts = Number.isFinite(dur) && dur > 1.5 ? Math.min(2.0, Math.max(0.8, dur * 0.25)) : 0.4;
      } catch {
        ts = 1.0;
      }
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-nostdin',
        '-v', 'error',
        '-y',
        '-ss', String(Math.max(0, roundTime(ts))),
        '-i', inputPath,
        '-frames:v', '1',
        '-vf', "scale='if(gte(iw,ih),min(1440,iw),-2)':'if(gte(iw,ih),-2,min(1440,ih))'",
        '-q:v', '2',
        outPath
      ],
      { timeout: 25_000 }
    );
    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function buildPreserveVideoBgFusionPrompt(opts: {
  outfit?: string;
  background?: string;
  hairstyle?: string;
}): string {
  const customTweaks = [opts.outfit, opts.background, opts.hairstyle]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join('；');
  return [
    'TWO-IMAGE REAL-VIDEO BACKGROUND PRESERVATION + CHARACTER & OUTFIT SWAP (HIGHEST PRIORITY):',
    '- IMAGE 1 is the EXACT REFERENCE VIDEO SCENE. Strictly preserve 100% of Image 1\'s exact background environment, room/street architecture, objects, camera angle, framing, distance, pose orientation, ambient lighting, real shadows, and natural handheld smartphone grain.',
    '- IMAGE 2 is the TARGET CHARACTER & OUTFIT (it may be a single styling photo OR a multi-view white-background character turnaround sheet). Extract the EXACT SAME WOMAN from Image 2 (100% identical facial features, eyes, nose, lips, subtle dimples, and hairstyle) wearing her EXACT COMPLETE OUTFIT from Image 2 (100% faithful top, bottom/skirt/dress, socks/shoes, colors, neckline, cut, fabric texture, and silhouette — completely discard Image 1\'s original clothes and face). CRITICAL: If Image 2 is a 3-view/4-view character turnaround sheet on a white background, render ONLY ONE single natural woman placed inside Image 1\'s real scene — NEVER render multiple views, split panels, or a white studio background.',
    '- NATURAL REAL-HUMAN ANATOMY & ZERO AI FEEL (CRITICAL): Keep graceful, natural female proportions matching Image 1\'s scale; smooth delicate feminine neck, soft slender arms, and if any midriff is visible, keep the stomach completely smooth, soft, and natural with a normal navel (ZERO harsh neck tendons, ZERO masculine muscular arms, ZERO hard abdominal muscle blocks or scars).',
    '- SEAMLESS LIGHTING INTEGRATION: Her skin, hair, and Image 2\'s outfit must naturally absorb Image 1\'s exact ambient color temperature, dim/bright room exposure, and realistic soft shadows — zero cut-out studio flash look, zero CGI repainting, no text or watermarks.',
    customTweaks ? `- OPTIONAL USER NOTE: ${customTweaks}.` : ''
  ].filter(Boolean).join('\n');
}

export function buildTemplateSwapMotionRefPrompt(opts: {
  outfit?: string;
  background?: string;
  hairstyle?: string;
  enhanceBackground?: boolean;
}): string {
  const customTweaks = [opts.outfit, opts.background, opts.hairstyle]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join('；');
  return [
    'TWO-IMAGE REAL-PHOTO TEMPLATE-LOCKED IDENTITY SWAP (HIGHEST PRIORITY):',
    '- IMAGE 1 is the MASTER REAL-PHOTO TEMPLATE for exact camera distance, level horizon, framing, head-to-body proportion, body silhouette, pose, outfit, ambient lighting, real shadows, and natural camera grain.',
    '- IMAGE 2 is the TARGET IDENTITY. Replace ONLY the woman\'s face in Image 1 with the EXACT SAME WOMAN face from Image 2 (100% identical eyes, nose, lips, subtle dimples, and jawline).',
    '- ZERO AI FEEL (CRITICAL): Keep Image 1\'s exact unretouched real-photo exposure, genuine deep shadows, environmental color spill on skin/hair, natural fabric creases, and authentic handheld smartphone grain. Do NOT repaint the background into a glossy CGI/stock scene, do NOT over-brighten her face with artificial studio flash, and do NOT distort Image 1\'s body proportions or camera angle.',
    opts.enhanceBackground !== false
      ? '- LIGHT CLEANUP ONLY: Only remove distracting watermarks, text overlays, or messy foreground passersby if present in Image 1, while preserving the authentic real-world lighting and camera texture.'
      : '',
    customTweaks ? `- OPTIONAL USER TWEAK (apply subtly without breaking Image 1's real-photo framing & lighting): ${customTweaks}.` : ''
  ].filter(Boolean).join('\n');
}

export async function generateSkillMotionRefImage(input: {
  db?: PrismaService;
  workspaceId?: string;
  characterSheetBytes: Buffer;
  characterSheetContentType?: string;
  templateImageBytes?: Buffer;
  templateImageContentType?: string;
  motionKeyframeJpeg?: Buffer;
  preserveVideoBackground?: boolean;
  outfit?: string;
  background?: string;
  hairstyle?: string;
  enhanceBackground?: boolean;
  workerUrl?: string;
  comfyUrl?: string;
}): Promise<{ bytes: Buffer; engine: 'cloud' | 'comfyui' }> {
  const preserveVideoBg = Boolean(input.preserveVideoBackground && input.motionKeyframeJpeg);
  const hasTemplate = Boolean(input.templateImageBytes) && !preserveVideoBg;
  const hasKeyframe = Boolean(input.motionKeyframeJpeg) && !hasTemplate && !preserveVideoBg;
  const vlmPlan =
    hasKeyframe && input.motionKeyframeJpeg && input.db && input.workspaceId
      ? await analyzeMotionKeyframeForRefPrompt(input.db, input.workspaceId, input.motionKeyframeJpeg)
      : null;
  const promptText = preserveVideoBg
    ? buildPreserveVideoBgFusionPrompt({
        outfit: input.outfit,
        background: input.background,
        hairstyle: input.hairstyle
      })
    : hasTemplate
      ? buildTemplateSwapMotionRefPrompt({
          outfit: input.outfit,
          background: input.background,
          hairstyle: input.hairstyle,
          enhanceBackground: input.enhanceBackground
        })
      : buildSkillMotionRefPrompt({
          outfit: input.outfit,
          background: input.background,
          hairstyle: input.hairstyle,
          enhanceBackground: input.enhanceBackground,
          hasMotionKeyframe: hasKeyframe,
          vlmPlan
        });

  // 1. Prefer cloud image-edit API (0 GPU cost, works even when GPU is powered off!)
  let cloudReason = '';
  if (input.db && input.workspaceId) {
    try {
      const prefix = 'creation_channel.image.';
      const rows = await input.db.systemSetting.findMany({
        where: { workspaceId: input.workspaceId, key: { in: [prefix + 'default', prefix + 'openai', prefix + 'atomflow'] } }
      });
      const route = rows.find((row) => row.key === prefix + 'default')?.value as RouteConfig | undefined;
      const fallbackProvider = !route
        ? rows.some((row) => row.key === prefix + 'openai')
          ? 'openai'
          : rows.some((row) => row.key === prefix + 'atomflow')
            ? 'atomflow'
            : undefined
        : undefined;
      const provider = route?.primaryProviderId ?? route?.providerId ?? fallbackProvider;
      const config = rows.find((row) => row.key === prefix + provider)?.value as ChannelConfig | undefined;
      if (!provider || !config?.url || !config.encryptedKey) {
        cloudReason = '未配置云端生图通道（设置 → 模型通道 → 图片生成）';
      } else {
        const apiKey = decryptCreationKey(config.encryptedKey);
        const baseUrl = config.url.trim().replace(/\/+$/, '');
        const candidateModels = [...new Set([config.model?.trim(), 'gpt-image-2'].filter((m): m is string => Boolean(m)))];
        for (const model of candidateModels) {
          const form = new FormData();
          form.append('model', model);
          form.append('prompt', promptText);
          form.append('size', '1024x1536');
          form.append('response_format', 'b64_json');
          if (preserveVideoBg && input.motionKeyframeJpeg) {
            form.append('image[]', new Blob([new Uint8Array(input.motionKeyframeJpeg)], { type: 'image/jpeg' }), 'video_scene_frame0.jpg');
          } else if (input.templateImageBytes) {
            form.append(
              'image[]',
              new Blob([new Uint8Array(input.templateImageBytes)], { type: input.templateImageContentType || 'image/jpeg' }),
              'pose_template.jpg'
            );
          } else if (input.motionKeyframeJpeg && !vlmPlan) {
            form.append('image[]', new Blob([new Uint8Array(input.motionKeyframeJpeg)], { type: 'image/jpeg' }), 'motion_keyframe.jpg');
          }
          form.append(
            'image[]',
            new Blob([new Uint8Array(input.characterSheetBytes)], { type: input.characterSheetContentType || 'image/jpeg' }),
            'character_ref.jpg'
          );
          const res = await fetch(`${baseUrl}/images/edits`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: form,
            signal: AbortSignal.timeout(180_000)
          });
          if (res.status === 404 && model !== candidateModels[candidateModels.length - 1]) {
            continue;
          }
          if (!res.ok) {
            const detail = (await res.text().catch(() => '')).slice(0, 200);
            throw new Error(`云端生图接口返回 HTTP ${res.status}: ${detail}`);
          }
          const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
          const b64 = data.data?.[0]?.b64_json;
          if (typeof b64 === 'string' && b64.length > 0) {
            return { bytes: Buffer.from(b64, 'base64'), engine: 'cloud' };
          }
          const imageUrl = data.data?.[0]?.url;
          if (typeof imageUrl === 'string' && imageUrl.startsWith('http')) {
            const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(30_000) });
            if (imgRes.ok) {
              return { bytes: Buffer.from(await imgRes.arrayBuffer()), engine: 'cloud' };
            }
          }
        }
        cloudReason = '云端生图未返回有效图片数据';
      }
    } catch (err) {
      cloudReason = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. Fallback to ComfyUI Qwen Image Edit only when GPU ComfyUI is actually online
  const comfyUrl = deriveComfyUiUrl(input.workerUrl, input.comfyUrl);
  if (!comfyUrl) {
    throw new Error(`无法生成 9:16 定妆图：${cloudReason || '未配置云端生图通道'}，且未配置 GPU 节点。`);
  }
  const comfyAlive = await fetch(`${comfyUrl}/system_stats`, {
    headers: { 'User-Agent': 'MaxSocial-API/1.0' },
    signal: AbortSignal.timeout(4_000)
  }).then((r) => r.ok).catch(() => false);
  if (!comfyAlive) {
    throw new Error(`无法生成 9:16 定妆图：${cloudReason || '云端生图不可用'}，且当前 GPU 节点离线（请先配置云端图片生成模型或启动 GPU）。`);
  }
  const runId = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const compactRef = await compressImageForComfy(input.characterSheetBytes);
  const refType = compactRef === input.characterSheetBytes ? (input.characterSheetContentType || 'image/jpeg') : 'image/jpeg';

  const workflow: Record<string, unknown> = {
    '32': { class_type: 'UNETLoader', inputs: { unet_name: 'qwen_image_2.1_turbo_int8_convrot.safetensors', weight_dtype: 'default' } },
    '35': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_8b_int8_convrot.safetensors', type: 'qwen_image', device: 'default' } },
    '36': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' } },
    '39': {
      class_type: 'KSampler',
      inputs: {
        model: ['32', 0],
        positive: ['33', 0],
        negative: ['33', 1],
        latent_image: ['33', 2],
        seed: Math.floor(Math.random() * 900000) + 100,
        steps: 8,
        cfg: 1,
        sampler_name: 'dpmpp_sde',
        scheduler: 'linear_quadratic',
        denoise: 1
      }
    },
    '40': { class_type: 'VAEDecode', inputs: { samples: ['39', 0], vae: ['36', 0] } },
    '8': { class_type: 'SaveImage', inputs: { images: ['40', 0], filename_prefix: `ms_skill_ref_${runId}` } }
  };

  if (hasKeyframe && input.motionKeyframeJpeg) {
    const [img1, img2] = await Promise.all([
      uploadImageToComfy(comfyUrl, input.motionKeyframeJpeg, `ms_mref_kf_${runId}.jpg`, 'image/jpeg'),
      uploadImageToComfy(comfyUrl, compactRef, `ms_mref_char_${runId}.jpg`, refType)
    ]);
    workflow['1'] = { class_type: 'LoadImage', inputs: { image: img1 } };
    workflow['2'] = { class_type: 'LoadImage', inputs: { image: img2 } };
    workflow['33'] = {
      class_type: 'TextEncodeQwenImage21',
      inputs: {
        clip: ['35', 0],
        vae: ['36', 0],
        'images.image_1': ['1', 0],
        'images.image_2': ['2', 0],
        prompt: promptText,
        negative_prompt: '',
        resolution: 1024
      }
    };
  } else {
    const img1 = await uploadImageToComfy(comfyUrl, compactRef, `ms_mref_char_${runId}.jpg`, refType);
    workflow['1'] = { class_type: 'LoadImage', inputs: { image: img1 } };
    workflow['33'] = {
      class_type: 'TextEncodeQwenImage21',
      inputs: {
        clip: ['35', 0],
        vae: ['36', 0],
        'images.image_1': ['1', 0],
        prompt: promptText,
        negative_prompt: '',
        resolution: 1024
      }
    };
  }

  const queueRes = await fetch(`${comfyUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'MaxSocial-API/1.0' },
    body: JSON.stringify({ prompt: workflow }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!queueRes.ok) throw new Error(`comfy_prompt_http_${queueRes.status}`);
  const queued = (await queueRes.json()) as { prompt_id?: string; node_errors?: Record<string, unknown> };
  const promptId = queued.prompt_id;
  if (!promptId || (queued.node_errors && Object.keys(queued.node_errors).length > 0)) {
    throw new Error('comfy_prompt_invalid');
  }

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const histRes = await fetch(`${comfyUrl}/history/${encodeURIComponent(promptId)}`, {
      headers: { 'User-Agent': 'MaxSocial-API/1.0' },
      signal: AbortSignal.timeout(15_000)
    });
    if (!histRes.ok) continue;
    const hist = (await histRes.json()) as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }> }>;
    const image = hist[promptId]?.outputs?.['8']?.images?.[0];
    if (image?.filename) {
      const qs = new URLSearchParams({
        filename: image.filename,
        subfolder: image.subfolder ?? '',
        type: image.type ?? 'output'
      });
      const viewRes = await fetch(`${comfyUrl}/view?${qs.toString()}`, {
        headers: { 'User-Agent': 'MaxSocial-API/1.0' },
        signal: AbortSignal.timeout(30_000)
      });
      if (!viewRes.ok) throw new Error(`comfy_view_http_${viewRes.status}`);
      return { bytes: Buffer.from(await viewRes.arrayBuffer()), engine: 'comfyui' };
    }
  }
  throw new Error('comfy_motion_ref_timeout');
}
