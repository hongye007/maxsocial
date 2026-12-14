import { createHash } from 'node:crypto';

import { loadLocalProviderConfig, toLocalProviderStatus } from './provider-config.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';

const defaultEndpoint = 'https://openspeech.bytedance.com/api/v3/tts/unidirectional';
const defaultResourceId = 'seed-tts-2.0';
const defaultSpeaker = 'zh_male_liufei_uranus_bigtts';
const defaultFormat = 'mp3';
const defaultSampleRate = 24000;

interface DoubaoVoiceResult {
  audioBase64?: string;
  audioBytes: number;
  chunks: number;
  format: string;
  sampleRate: number;
  speaker: string;
  textHash: string;
  usage: Record<string, unknown> | null;
  words: Array<Record<string, unknown>>;
  dryRun: boolean;
  realEnabled: boolean;
}

export async function executeDoubaoVoiceTask(task: AgentTask, options: RuntimeExecutionOptions = {}): Promise<RuntimeExecutionResult> {
  const config = await loadLocalProviderConfig();
  const status = toLocalProviderStatus('doubao_voice', config);
  const entry = config.providers.doubao_voice;
  const text = readText(task.input);
  const speaker = readString(task.input.speaker) ?? entry?.settings.speaker ?? entry?.settings.voice ?? defaultSpeaker;
  const format = readString(task.input.format) ?? entry?.settings.format ?? defaultFormat;
  const sampleRate = readNumber(task.input.sampleRate) ?? readNumber(task.input.sample_rate) ?? defaultSampleRate;
  const realEnabled = process.env.MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED === 'true';
  const credentialEnv = entry?.credentialEnv ?? 'DOUBAO_API_KEY';

  const voice = realEnabled
    ? await synthesizeDoubaoVoice({
        signal: options.signal,
        apiKey: requireCredential(credentialEnv),
        endpoint: entry?.settings.endpoint ?? defaultEndpoint,
        resourceId: entry?.settings.resourceId ?? defaultResourceId,
        text,
        speaker,
        format,
        sampleRate
      })
    : createDryRunVoice({ text, speaker, format, sampleRate });

  const report = {
    taskId: task.id,
    provider: 'doubao_voice',
    adapter: 'doubao-tts-unidirectional',
    dryRun: voice.dryRun,
    realEnabled: voice.realEnabled,
    plaintextCredentialIncluded: false,
    configured: status.configured,
    credentialMode: status.credentialMode ?? null,
    credentialEnv,
    credentialAvailable: Boolean(process.env[credentialEnv]),
    requestPreview: {
      resourceId: entry?.settings.resourceId ?? defaultResourceId,
      speaker,
      format,
      sampleRate,
      textHash: voice.textHash,
      textChars: text.length
    },
    responsePreview: {
      audioBytes: voice.audioBytes,
      chunks: voice.chunks,
      usage: voice.usage,
      wordCount: voice.words.length
    },
    words: voice.words,
    completedAt: new Date().toISOString()
  };

  return {
    eventMessage: voice.dryRun
      ? 'Doubao Voice adapter produced dry-run voiceover metadata.'
      : 'Doubao Voice adapter completed TTS request.',
    artifact: {
      kind: 'audio',
      filename: `doubao-voiceover.${format}`,
      contentType: contentTypeForFormat(format),
      byteSize: voice.audioBytes,
      ...(voice.audioBase64 ? { contentBase64: voice.audioBase64 } : {}),
      metadata: {
        provider: 'doubao_voice',
        adapter: 'doubao-tts-unidirectional',
        dryRun: voice.dryRun,
        realEnabled: voice.realEnabled,
        speaker,
        format,
        sampleRate,
        textHash: voice.textHash,
        wordCount: voice.words.length,
        plaintextCredentialIncluded: false
      }
    },
    result: {
      summary: voice.dryRun ? 'Doubao voiceover dry-run complete.' : 'Doubao voiceover complete.',
      report
    }
  };
}

async function synthesizeDoubaoVoice(input: {
  signal?: AbortSignal;
  apiKey: string;
  endpoint: string;
  resourceId: string;
  text: string;
  speaker: string;
  format: string;
  sampleRate: number;
}): Promise<DoubaoVoiceResult> {
  const response = await fetch(input.endpoint, {
    method: 'POST',
    signal: input.signal,
    headers: {
      'X-Api-Key': input.apiKey,
      'X-Api-Resource-Id': input.resourceId,
      'Content-Type': 'application/json',
      Connection: 'keep-alive'
    },
    body: JSON.stringify({
      req_params: {
        text: input.text,
        speaker: input.speaker,
        audio_params: {
          format: input.format,
          sample_rate: input.sampleRate
        }
      }
    })
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Doubao Voice request failed with status ${response.status}.`);
  }

  const chunks = parseDoubaoChunks(text);
  const failed = chunks.find((chunk) => typeof chunk.code === 'number' && !isSuccessCode(chunk.code));
  if (failed) {
    throw new Error(`Doubao Voice request failed: ${String(failed.message ?? 'unknown provider error')}`);
  }

  const audioBuffers = chunks
    .map((chunk) => (typeof chunk.data === 'string' ? chunk.data : ''))
    .filter(Boolean)
    .map((data) => Buffer.from(data, 'base64'));
  const audio = Buffer.concat(audioBuffers);
  const audioBytes = audio.byteLength;

  if (audioBytes === 0) {
    throw new Error('Doubao Voice response did not include audio data.');
  }
  const words = chunks.flatMap((chunk) => {
    const sentence = chunk.sentence;
    if (!sentence || typeof sentence !== 'object') {
      return [];
    }

    const sentenceWords = (sentence as { words?: unknown }).words;
    return Array.isArray(sentenceWords)
      ? sentenceWords.filter((word): word is Record<string, unknown> => Boolean(word) && typeof word === 'object')
      : [];
  });
  const usage = chunks.find((chunk) => chunk.usage && typeof chunk.usage === 'object')?.usage ?? null;

  return {
    audioBase64: audio.toString('base64'),
    audioBytes,
    chunks: chunks.length,
    format: input.format,
    sampleRate: input.sampleRate,
    speaker: input.speaker,
    textHash: hashText(input.text),
    usage: usage as Record<string, unknown> | null,
    words,
    dryRun: false,
    realEnabled: true
  };
}

function createDryRunVoice(input: {
  text: string;
  speaker: string;
  format: string;
  sampleRate: number;
}): DoubaoVoiceResult {
  const words = Array.from(input.text).slice(0, 24).map((word, index) => ({
    word,
    startTime: Number((index * 0.18).toFixed(3)),
    endTime: Number(((index + 1) * 0.18).toFixed(3)),
    confidence: 1
  }));

  return {
    audioBase64: undefined,
    audioBytes: Math.max(256, Buffer.byteLength(input.text) * 32),
    chunks: 1,
    format: input.format,
    sampleRate: input.sampleRate,
    speaker: input.speaker,
    textHash: hashText(input.text),
    usage: { text_words: input.text.length },
    words,
    dryRun: true,
    realEnabled: false
  };
}

function parseDoubaoChunks(text: string): Array<Record<string, unknown>> {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  try {
    return [JSON.parse(trimmed) as Record<string, unknown>];
  } catch {
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => (line.startsWith('data:') ? line.slice('data:'.length).trim() : line))
      .filter((line) => line !== '[DONE]')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

function readText(input: Record<string, unknown>): string {
  const value = readString(input.text) ?? readString(input.script) ?? readString(input.brief);
  if (!value?.trim()) {
    throw new Error('voiceover task input requires text, script, or brief.');
  }
  return value.trim();
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function requireCredential(envName: string): string {
  const value = process.env[envName];
  if (!value) {
    throw new Error(`Doubao Voice credential env ${envName} is not available.`);
  }
  return value;
}

function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function contentTypeForFormat(format: string): string {
  if (format === 'wav') {
    return 'audio/wav';
  }
  if (format === 'ogg') {
    return 'audio/ogg';
  }
  return 'audio/mpeg';
}

function isSuccessCode(code: number): boolean {
  return code === 0 || code === 20000000;
}
