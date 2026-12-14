// Local listening check for the sound-design mixer: lays macOS TTS lines at the template sample's
// caption times, muxes them under the sample video and runs the production mixer.
// Not part of CI (needs macOS `say`). Output: tmp/sound-demo/{voice-only,mixed}.mp4
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runControlledProcess } from '../src/controlled-process.js';
import { applySoundDesign } from '../src/remotion-sound-design.js';

const root = new URL('../../../', import.meta.url).pathname;
const out = join(root, 'tmp', 'sound-demo');
await mkdir(out, { recursive: true });
const run = (binary: string, args: string[], timeout: number) => runControlledProcess(binary, args, { cwd: out, timeout, maxBuffer: 16 * 1024 * 1024 });
const episode = JSON.parse(await readFile(join(root, 'templates/remotion/product-capture-promo/episode.json'), 'utf8')) as
  { captions: Array<{ text: string; startMs: number }>; chapters: Array<{ start: number; end: number; items?: Array<{ at?: number; path?: string }> }> };
const duration = episode.chapters.at(-1)!.end;
const lines: string[] = [];
for (const [index, cue] of episode.captions.entries()) {
  const file = join(out, `line-${index}.aiff`);
  await run('say', ['-v', 'Tingting', '-r', '210', '-o', file, cue.text], 30000);
  lines.push(file);
}
const inputs = lines.flatMap(file => ['-i', file]);
const graph = episode.captions.map((cue, index) => `[${index}:a]aresample=48000,adelay=${cue.startMs}|${cue.startMs}[v${index}]`).join(';')
  + ';' + episode.captions.map((_, index) => `[v${index}]`).join('') + `amix=inputs=${lines.length}:normalize=0,apad,atrim=0:${duration}[voice]`;
const voice = join(out, 'voice.wav');
await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[voice]', '-ac', '2', voice], 60000);
const sample = join(root, 'apps/web/public/template-samples/product-capture-promo-0.1.0.mp4');
const video = join(out, 'mixed.mp4');
await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', sample, '-i', voice, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', video], 60000);
const report = await applySoundDesign({ video, workdir: out, duration, chapters: episode.chapters, run });
console.log(JSON.stringify(report, null, 2));
