import { randomBytes } from 'node:crypto';
import { request } from 'node:https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import type { PrismaService } from '../prisma.service.js';
import { decryptCreationKey, elevenLabsErrorReason, isElevenLabsModelEndpoint, outboundProxy } from './creation-channel-connection.js';
import type { ChannelConfig, RouteConfig } from './creation-channel-status.js';

export const elevenLabsTranscriptionModels = ['scribe_v2', 'scribe_v1'] as const;
export const defaultElevenLabsTranscriptionModel = 'scribe_v2';
const elevenLabsOrigin = 'https://api.elevenlabs.io';

type SettingsReader = Pick<PrismaService, 'systemSetting'>;

export type ResolvedElevenLabsTranscription =
  | { ok: true; apiKey: string; model: string; url: string }
  | { ok: false; reason: 'missing_key' | 'invalid_url' | 'unsupported_provider' };

export async function resolveElevenLabsTranscription(
  db: SettingsReader,
  workspaceId: string
): Promise<ResolvedElevenLabsTranscription> {
  const keys = [
    'creation_channel.transcription.default',
    'creation_channel.transcription.elevenlabs',
    'creation_channel.voice.elevenlabs'
  ];
  const rows = await db.systemSetting.findMany({ where: { workspaceId, key: { in: keys } } });
  const values = new Map(rows.map(row => [row.key, row.value]));
  const route = values.get('creation_channel.transcription.default') as RouteConfig | undefined;
  const primaryProviderId = route?.primaryProviderId ?? route?.providerId ?? 'elevenlabs';
  if (primaryProviderId !== 'elevenlabs') return { ok: false, reason: 'unsupported_provider' };

  const config = values.get('creation_channel.transcription.elevenlabs') as ChannelConfig | undefined;
  const voiceConfig = values.get('creation_channel.voice.elevenlabs') as ChannelConfig | undefined;
  const url = config?.url?.trim() || `${elevenLabsOrigin}/v1`;
  if (!isElevenLabsModelEndpoint(url)) return { ok: false, reason: 'invalid_url' };

  const encryptedKey = config?.encryptedKey || voiceConfig?.encryptedKey;
  let apiKey: string | undefined;
  try {
    apiKey = encryptedKey ? decryptCreationKey(encryptedKey) : process.env.ELEVENLABS_API_KEY;
  } catch {
    apiKey = process.env.ELEVENLABS_API_KEY;
  }
  if (!apiKey) return { ok: false, reason: 'missing_key' };

  const model = config?.model?.trim() || defaultElevenLabsTranscriptionModel;
  return { ok: true, apiKey, model, url };
}

function buildMultipartBody(params: {
  boundary: string;
  model: string;
  audioBuffer: Buffer;
  filename: string;
  contentType: string;
  languageCode?: string;
}): Buffer {
  const { boundary, model, audioBuffer, filename, contentType, languageCode } = params;
  const safeFilename = filename.replace(/["\r\n\\]/g, '_') || 'recording.webm';
  const safeContentType = contentType.split(';', 1)[0]?.trim() || 'audio/webm';
  const parts: Buffer[] = [];
  const pushField = (name: string, value: string) => {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      'utf8'
    ));
  };
  pushField('model_id', model);
  pushField('tag_audio_events', 'false');
  if (languageCode) pushField('language_code', languageCode);
  parts.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeFilename}"\r\nContent-Type: ${safeContentType}\r\n\r\n`,
    'utf8'
  ));
  parts.push(audioBuffer);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

export function cleanTranscribedText(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Remove bracketed audio-event annotations such as [吸鼻子声], (laughter), （咳嗽）
  text = text.replace(
    /[[【（(]\s*[^\]】）)\n]{0,24}?(?:声|笑|叹气|咳嗽|停顿|沉默|噪音|噪声|音乐|掌声|吸气|呼气|打喷嚏|清嗓|咽口水|呼吸|laughter|laughs?|sighs?|coughs?|sniffs?|applause|music|silence|noise|groans?|gasps?|chuckles?|clears? throat)\s*[\]】）)]/giu,
    ''
  );
  text = text.replace(/\[(?:[^\]]{1,16})\]/gu, (match) =>
    /声|笑|咳|喘|呼|吸|顿|噪|音|pause|breath|sigh|cough|sniff|laugh|music|noise/iu.test(match) ? '' : match
  );

  // Clean English disfluencies (um, uh, er, hmm)
  text = text.replace(/(^|[\s,.;!?])(?:u+m+|u+h+|e+r+|h+m+)(?=[,\s.!?]|$)[,\s]*/giu, '$1');

  // Clean Chinese spoken fillers at start of text or right after sentence-ending punctuation
  let previous = '';
  while (previous !== text) {
    previous = text;
    text = text.replace(/(^|[。！？!?\n]\s*)(?:[嗯呃啊哦诶唔哎唉]+|那个|就是说|然后呢)[，,、\s]+/gu, '$1');
    text = text.replace(/(^|[，,；;]\s*)(?:[嗯呃唔诶]+)[，,、\s]+/gu, '$1');
  }
  // Remove inline hesitation crutch immediately after a Chinese character (e.g. "片子呃，有点问题")
  text = text.replace(/(?<=[\p{Script=Han}])(?:呃+|嗯+|唔+)[，,、]+/gu, '');

  // Normalize spacing and punctuation artifacts
  text = text.replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, '');
  text = text.replace(/[，,]{2,}/gu, '，');
  text = text.replace(/[。]{2,}/gu, '。');
  text = text.replace(/[，,]([。！？!?])/gu, '$1');
  text = text.replace(/([。！？!?])[，,、]+/gu, '$1');
  text = text.replace(/^[，,、；;：:\s]+/u, '');
  text = text.replace(/\s{2,}/g, ' ').trim();
  return text;
}

export async function transcribeAudioWithElevenLabs(params: {
  apiKey: string;
  model: string;
  audioBuffer: Buffer;
  contentType: string;
  filename: string;
  languageCode?: string;
}): Promise<{ text: string; languageCode?: string; provider: 'elevenlabs'; model: string }> {
  const boundary = `----MaxSocialSTT${randomBytes(12).toString('hex')}`;
  const body = buildMultipartBody({
    boundary,
    model: params.model,
    audioBuffer: params.audioBuffer,
    filename: params.filename,
    contentType: params.contentType,
    languageCode: params.languageCode
  });
  const proxy = await outboundProxy();
  const target = new URL(`${elevenLabsOrigin}/v1/speech-to-text`);
  const timeout = 45000;

  function sendRequest() {
    const agent = proxy ? new HttpsProxyAgent(proxy) : undefined;
    return new Promise<{ text: string; languageCode?: string; provider: 'elevenlabs'; model: string }>((accept, reject) => {
      const req = request(target, {
        method: 'POST',
        agent,
        headers: {
          'xi-api-key': params.apiKey,
          Accept: 'application/json',
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(body.length)
        },
        timeout
      }, response => {
        const status = response.statusCode ?? 502;
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 4 * 1024 * 1024) req.destroy(new Error('invalid_response'));
          else chunks.push(chunk);
        });
        response.on('error', () => reject(new Error('connection_failed')));
        response.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (status !== 200) {
            reject(new Error(elevenLabsErrorReason(raw, status)));
            return;
          }
          try {
            const parsed = JSON.parse(raw) as { text?: unknown; language_code?: unknown };
            if (typeof parsed.text !== 'string') {
              reject(new Error('invalid_response'));
              return;
            }
            accept({
              text: cleanTranscribedText(parsed.text),
              languageCode: typeof parsed.language_code === 'string' ? parsed.language_code : undefined,
              provider: 'elevenlabs',
              model: params.model
            });
          } catch {
            reject(new Error('invalid_response'));
          }
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', error => reject(new Error(error.message === 'invalid_response' ? 'invalid_response' : 'connection_failed')));
      const deadline = setTimeout(() => req.destroy(new Error('timeout')), timeout);
      req.on('close', () => { clearTimeout(deadline); agent?.destroy(); });
      req.end(body);
    });
  }

  return sendRequest();
}
