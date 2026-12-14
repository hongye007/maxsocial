import { request } from 'node:https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { z } from 'zod';
import { decryptCreationKey, elevenLabsErrorReason, isElevenLabsModelEndpoint, outboundProxy } from './creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from './creation-channel-status.js';
import type { PrismaService } from '../prisma.service.js';

const prefix = 'creation_channel.voice.';
const voiceModel = /^[a-zA-Z0-9_-]{1,100}$/;
export const elevenLabsVoiceId = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const outputFormat = 'mp3_44100_128';

/** Expressive broadcast voice settings tuned per ElevenLabs model family. */
export function buildElevenLabsVoiceSettings(model: string) {
  return {
    stability: model.startsWith('eleven_v3') || model.startsWith('eleven_v4') ? 0.5 : 0.38,
    similarity_boost: 0.8,
    style: 0.35,
    use_speaker_boost: true
  };
}

export async function resolveElevenLabsVoice(db: Pick<PrismaService, 'systemSetting'>, workspaceId: string) {
  const rows = await db.systemSetting.findMany({ where: { workspaceId, key: { in: [prefix + 'default', prefix + 'elevenlabs'] } } });
  const route = rows.find(row => row.key === prefix + 'default')?.value as RouteConfig | undefined;
  const config = rows.find(row => row.key === prefix + 'elevenlabs')?.value as ChannelConfig | undefined;
  const model = config?.model;
  if ((route?.primaryProviderId ?? route?.providerId) !== 'elevenlabs' ||
    (route?.enabledProviderIds && !route.enabledProviderIds.includes('elevenlabs')) ||
    !config?.url || !isElevenLabsModelEndpoint(config.url) || !model || !voiceModel.test(model) ||
    !(config.encryptedKey || process.env.ELEVENLABS_API_KEY)) return null;
  return {
    model,
    defaultVoice: config.defaultVoice,
    credential: () => config.encryptedKey ? decryptCreationKey(config.encryptedKey) : process.env.ELEVENLABS_API_KEY!
  };
}

async function elevenLabsRequest(path: string, key: string, payload?: object, full = false, accept = payload ? 'audio/mpeg' : 'application/json') {
  const proxy = await outboundProxy();
  const body = payload ? JSON.stringify(payload) : undefined;
  return new Promise<{ bytes: Buffer; requestId: string | null; contentType: string | undefined }>((resolve, reject) => {
    const req = request('https://api.elevenlabs.io' + path, {
      method: body ? 'POST' : 'GET',
      agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
      signal: AbortSignal.timeout(full ? 110_000 : body ? 45_000 : 30_000),
      headers: { 'xi-api-key': key, Accept: accept,
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}) }
    }, response => {
      const chunks: Buffer[] = [];
      let length = 0;
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > (full ? 16 : 4) * 1024 * 1024) response.destroy(new Error('response_too_large'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const status = response.statusCode ?? 502;
        if (status < 200 || status >= 300) return reject(new Error(elevenLabsErrorReason(bytes.toString(), status)));
        const requestId = response.headers['request-id'];
        resolve({ bytes, requestId: typeof requestId === 'string' ? requestId : null, contentType: response.headers['content-type'] });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

const language = z.object({ language: z.string() });
const voiceSchema = z.object({
  voice_id: elevenLabsVoiceId, name: z.string().min(1),
  category: z.string().nullish().catch(undefined), labels: z.record(z.string(), z.string().nullable()).nullish().catch(undefined),
  description: z.string().nullish().catch(undefined),
  verified_languages: z.array(language).nullish().catch(undefined)
});
const voicesSchema = z.object({ voices: z.array(z.unknown()), next_page_token: z.string().nullish(), has_more: z.boolean().optional() });
export function parseElevenLabsVoicePage(value: unknown) {
  const page=voicesSchema.parse(value);
  const voices=page.voices.flatMap(value=>{const voice=voiceSchema.safeParse(value);return voice.success?[{...voice.data,name:voice.data.name.slice(0,160)}]:[];});
  if(page.voices.length&&!voices.length)throw Error('invalid_response');
  return {...page,voices};
}

export async function listElevenLabsVoices(key: string, options: { cursor?: string; id?: string } = {}) {
  const query = new URLSearchParams({ page_size: '100', include_total_count: 'false' });
  if (options.cursor) query.set('next_page_token', options.cursor);
  if (options.id) query.set('voice_ids', options.id);
  let page;
  try {const response=await elevenLabsRequest('/v2/voices?'+query,key);page=parseElevenLabsVoicePage(JSON.parse(response.bytes.toString('utf8')));}
  catch(error){
    if(options.cursor||error instanceof Error&&/unauthorized|permissions|authentication|invalid_api_key|http_40[13]/i.test(error.message))throw error;
    const response=await elevenLabsRequest('/v1/voices?show_legacy=true',key);
    page=parseElevenLabsVoicePage(JSON.parse(response.bytes.toString('utf8')));
  }
  return {
    voices: page.voices.filter(voice=>!options.id||voice.voice_id===options.id).map(voice => ({ id: voice.voice_id, name: voice.name, labels: voice.labels ?? {},
      description: voice.description ?? '', languages: voice.verified_languages?.map(item=>item.language) ?? [] })),
    nextCursor: page.has_more ? page.next_page_token ?? null : null
  };
}

async function selectAutomaticVoice(key: string, languageCode: string) {
  const list = await elevenLabsRequest('/v1/voices?show_legacy=true', key);
  const { voices } = parseElevenLabsVoicePage(JSON.parse(list.bytes.toString('utf8')));
  const score = (voice: typeof voices[number]) => {
    const labels = `${voice.name} ${Object.values(voice.labels ?? {}).join(' ')}`;
    const isZh = languageCode === 'zh';
    const nativeZh = isZh && /mandarin|chinese|普通话|中文|beijing|standard/i.test(labels);
    return (voice.verified_languages?.some(entry => entry.language === languageCode) ? 4 : 0)
      + (nativeZh ? 8 : 0)
      + (voice.category === 'premade' ? 1 : 0)
      + (/narrat|educational|informative|calm|warm/i.test(labels) ? 2 : 0);
  };
  const pool = languageCode === 'zh' && voices.some(v => /mandarin|chinese|普通话|中文/i.test(`${v.name} ${Object.values(v.labels ?? {}).join(' ')}`))
    ? voices
    : voices.filter(voice => voice.category === 'premade');
  const voice = pool.sort((a, b) => score(b) - score(a))[0];
  if (!voice) throw new Error('no_premade_voice');
  return { id: voice.voice_id, name: voice.name };
}

export async function synthesizeNarration(config: NonNullable<Awaited<ReturnType<typeof resolveElevenLabsVoice>>>, text: string, languageCode: string, mode: 'preview' | 'full') {
  const key = config.credential();
  const voice = config.defaultVoice ?? await selectAutomaticVoice(key, languageCode);
  const path = `/v1/text-to-speech/${voice.id}`;
  const query = `?output_format=${outputFormat}`;
  const voiceSettings = buildElevenLabsVoiceSettings(config.model);
  const payload = { text, model_id: config.model, language_code: languageCode, voice_settings: voiceSettings };
  const result = mode === 'full'
    ? await elevenLabsRequest(path + '/with-timestamps' + query, key, payload, true, 'application/json')
    : await elevenLabsRequest(path + query, key, payload);
  let bytes = result.bytes;
  let alignmentSource: 'provider' | 'local_required' | undefined;
  let timing: Array<{ start: number; end: number }> | undefined;
  if (mode === 'full') {
    if (result.contentType?.split(';')[0] !== 'application/json') throw new Error('invalid_audio');
    const decoded = timedSpeechSchema.safeParse(JSON.parse(result.bytes.toString('utf8')));
    if (!decoded.success) throw new Error('invalid_audio');
    bytes = Buffer.from(decoded.data.audio_base64, 'base64');
    timing = validateNarrationTiming(text, decoded.data.alignment);
    alignmentSource = timing ? 'provider' : 'local_required';
  } else if (result.contentType?.split(';')[0] !== 'audio/mpeg') {
    throw new Error('invalid_audio');
  }
  const header = bytes.subarray(0, 3);
  if (header.toString() !== 'ID3' && !(header[0] === 255 && (header[1] & 224) === 224)) throw new Error('invalid_audio');
  return { bytes, timing, provenance: { provider: 'elevenlabs', model: config.model,
    voiceId: voice.id, voiceName: voice.name, languageCode, outputFormat, voiceSettings,
    providerRequestId: result.requestId, ...(alignmentSource ? { alignmentSource } : {}) } };
}

const timedSpeechSchema = z.object({
  audio_base64: z.string().min(1),
  alignment: z.unknown().optional()
});
const alignmentSchema = z.object({
  characters: z.array(z.string().min(1)),
  character_start_times_seconds: z.array(z.number().nonnegative()),
  character_end_times_seconds: z.array(z.number().nonnegative())
});

function validateNarrationTiming(text: string, value: unknown) {
  const parsed = alignmentSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { characters, character_start_times_seconds: starts, character_end_times_seconds: ends } = parsed.data;
  if (!characters.length || characters.length !== Array.from(text).length || characters.join('') !== text || starts.length !== characters.length || ends.length !== characters.length) return undefined;
  if (starts.some((start, index) => ends[index] < start || (index > 0 && (start < starts[index - 1] || ends[index] < ends[index - 1])))) return undefined;
  const firstSpoken = characters.findIndex(character => /[\p{L}\p{N}]/u.test(character));
  if (firstSpoken < 0 || starts[firstSpoken] > 1 || ends.at(-1)! <= starts[firstSpoken]) return undefined;
  return starts.map((start, index) => ({ start, end: ends[index] }));
}
