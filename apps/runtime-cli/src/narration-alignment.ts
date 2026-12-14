import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runControlledProcess } from './controlled-process.js';
import type { AgentTask } from './runtime-client.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';

type Input = { voiceVersionId: string; sampleVersionId: string; subtitleVersionId: string;
  providerTiming?: Array<{ start: number; end: number }>;
  sources: Array<{ versionId: string; sha256: string; byteSize: number; filename: string; kind: 'video' | 'audio' | 'subtitles' }> };
const filenames = { video: 'sample.mp4', audio: 'narration.mp3', subtitles: 'source.srt' };
const python = () => process.env.MAXSOCIAL_ALIGNMENT_PYTHON ?? 'python3';
let available: boolean | undefined;
export function alignmentAvailable() {
  if (available !== undefined) return available;
  try {
    execFileSync(python(), ['-c', "import importlib.util,pathlib; assert importlib.util.find_spec('whisper'); assert (pathlib.Path.home()/'.cache/whisper/base.pt').is_file()"], { timeout: 3000, stdio: 'ignore' });
    return available = true;
  } catch { return available = false; }
}

export async function materializeAlignmentInputs(task: AgentTask, directory: string, download: (versionId: string) => Promise<Uint8Array>) {
  const input = task.input.conversationAlignment as Input;
  if (!input || input.sources?.length !== 3 || new Set(input.sources.map(s => s.kind)).size !== 3) throw new Error('Invalid pinned alignment inputs.');
  for (const source of input.sources) {
    if (!Object.hasOwn(filenames, source.kind) || source.byteSize > 200 * 1024 * 1024) throw new Error('Invalid alignment source.');
    const bytes = await download(source.versionId);
    if (bytes.length !== source.byteSize || createHash('sha256').update(bytes).digest('hex') !== source.sha256) throw new Error('Pinned alignment input checksum mismatch.');
    await writeFile(join(directory, filenames[source.kind]), bytes, { mode: 0o600 });
  }
}

export async function executeNarrationAlignment(task: AgentTask, options: RuntimeExecutionOptions): Promise<RuntimeExecutionResult> {
  if (!options.cwd) throw new Error('Alignment workspace is missing.');
  const directory = options.cwd;
  const input = task.input.conversationAlignment as Input;
  const run = (command: string, args: string[], timeout = 180000) => runControlledProcess(command, args, { cwd: directory, signal: options.signal, timeout });
  const ffmpeg = (args: string[]) => run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args]);
  const probe = async (filename: string) => JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', filename], 15000)).stdout);
  const source = await probe('sample.mp4');
  const stream = source.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
  if (!stream || stream.width > 3840 || stream.height > 3840 || Number(source.format.duration) > 600) throw new Error('Unsupported source video.');
  if (input.providerTiming) {
    await writeFile(join(directory, 'provider-timing.json'), JSON.stringify(input.providerTiming), { mode: 0o600 });
  }
  await options.onEvent?.({ level: 'info', message: input.providerTiming ? '正在校验配音供应商返回的时间戳。' : '正在按实际配音识别语音时间戳，保留原字幕文本。' });
  try {
    await run(python(), [fileURLToPath(new URL('./narration-alignment.py', import.meta.url)), directory], 900000);
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim();
    if (detail && /^(?:Caption \d+ |Audio\/script alignment coverage too low|Audio duration does not cover)/.test(detail)) {
      throw new Error(detail);
    }
    throw error;
  }
  const alignment = JSON.parse(await readFile(join(directory, 'alignment.json'), 'utf8')) as { duration: number; cues: Array<{ start: number; end: number; sourceStart: number; sourceEnd: number; text: string }>; report: object };
  if (input.providerTiming && !('method' in alignment.report && alignment.report.method === 'elevenlabs-character-timing')) {
    await options.onEvent?.({ level: 'warning', message: '供应商时间戳与字幕或音频不匹配，已使用本地语音对齐恢复。' });
  }
  if (!alignment.cues.length || alignment.cues.some(c => c.sourceEnd > Number(source.format.duration) + .1)) throw new Error('Source captions exceed video duration.');
  for (const [i, cue] of alignment.cues.entries()) {
    await options.onEvent?.({ level: 'info', message: `正在对齐画面 ${i + 1}/${alignment.cues.length}。` });
    // Quantize shared boundaries, so rounding does not accumulate across 21+ clips.
    const frames = Math.round(cue.end * 30) - Math.round(cue.start * 30);
    const length = frames / 30;
    const ratio = length / (cue.sourceEnd - cue.sourceStart);
    if (!(length > 0 && ratio >= .15 && ratio <= 6)) throw new Error('Ambiguous scene duration; review alignment before rendering.');
    await ffmpeg(['-ss', String(cue.sourceStart), '-i', 'sample.mp4',
      '-an', '-vf', `trim=duration=${cue.sourceEnd-cue.sourceStart},setpts=${ratio}*(PTS-STARTPTS),fps=30,tpad=stop_mode=clone:stop_duration=1`, '-frames:v', String(frames),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', `scene-${i}.mp4`]);
  }
  await writeFile(join(directory, 'scenes.txt'), alignment.cues.map((_, i) => `file 'scene-${i}.mp4'`).join('\n'));
  await options.onEvent?.({ level: 'info', message: '正在合成新版视频、原配音与对齐字幕，并检查时长。' });
  const stem = input.sources.find(s => s.kind === 'video')!.filename.replace(/\.mp4$/i, '').slice(0, 100) + '-aligned';
  const finalName = stem + '.mp4';
  await ffmpeg(['-f', 'concat', '-safe', '1', '-i', 'scenes.txt', '-i', 'narration.mp3', '-i', 'aligned.srt',
    '-map', '0:v:0', '-map', '1:a:0', '-map', '2:s:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text',
    '-metadata:s:s:0', 'language=zho', '-disposition:s:0', '0', '-t', String(alignment.duration), '-movflags', '+faststart', finalName]);
  await ffmpeg(['-i', finalName, '-map', '0:v:0', '-map', '0:a:0', '-vf', 'scale=960:-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', 'preview.mp4']);
  await copyFile(join(directory, 'aligned.srt'), join(directory, stem + '.srt'));
  await writeFile(join(directory, 'script.txt'), alignment.cues.map(c => c.text).join('\n'));
  await writeFile(join(directory, 'sources.json'), JSON.stringify({ ...input, audioReused: true, externalSend: false, paidCalls: false }, null, 2));
  const outputs: NonNullable<RuntimeExecutionResult['artifacts']> = [];
  const final = await probe(finalName);
  if (!final.streams.some((s: { codec_type: string }) => s.codec_type === 'audio') || Math.abs(Number(final.format.duration) - alignment.duration) > .15) throw new Error('Rendered audio/video duration verification failed.');
  await writeFile(join(directory, 'qa.json'), JSON.stringify({ ...alignment, width: stream.width, height: stream.height,
    sourceDuration: Number(source.format.duration), outputDuration: Number(final.format.duration), audioReused: true, exportedNotPublished: true }, null, 2));
  for (const [role, name, kind, contentType] of [['final_video', finalName, 'video', 'video/mp4'], ['preview', 'preview.mp4', 'video', 'video/mp4'],
    ['subtitles', stem + '.srt', 'report', 'application/x-subrip'], ['script', 'script.txt', 'report', 'text/plain'],
    ['sources', 'sources.json', 'report', 'application/json'], ['qa_report', 'qa.json', 'report', 'application/json']]) {
    const localFilePath = join(directory, name);
    const bytes = await readFile(localFilePath);
    const media = kind === 'video' ? await probe(name) : null;
    const video = media?.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    outputs.push({ filename: name, kind, contentType, byteSize: bytes.length, localFilePath, metadata: { production: {
      recipeId: 'narration-alignment', recipeVersion: '1.0.0', role, dryRun: false, sha256: createHash('sha256').update(bytes).digest('hex'),
      ...(video ? { width: video.width, height: video.height, duration: Number(media.format.duration) } : {}) } } });
  }
  return { eventMessage: '新版视频与字幕已完成，等待审阅。', artifact: outputs[0], artifacts: outputs,
    result: { dryRun: false, exportedNotPublished: true, voiceVersionId: input.voiceVersionId, cueCount: alignment.cues.length, duration: alignment.duration } };
}
