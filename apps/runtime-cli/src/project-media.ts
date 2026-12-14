import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { customBgmPinSchema, projectMediaPinsSchema, projectMediaPinSchema, type CustomBgmPin, type ProjectMediaPin } from '@maxsocial/shared';
import { runControlledProcess } from './controlled-process.js';
import type { AgentTask } from './runtime-client.js';

export type LocalProjectMedia = ProjectMediaPin & {relativePath: string; absolutePath: string};
export type LocalCustomBgm = CustomBgmPin & {relativePath: string; absolutePath: string};

const bgmExtension = (contentType: CustomBgmPin['contentType']) =>
  contentType === 'audio/wav' || contentType === 'audio/x-wav' ? '.wav'
    : contentType === 'audio/mp4' || contentType === 'audio/x-m4a' ? '.m4a'
      : contentType === 'audio/ogg' ? '.ogg'
        : contentType === 'audio/flac' ? '.flac' : '.mp3';

export async function materializeCustomBgm(
  task: AgentTask,
  cwd: string,
  download: (versionId: string) => Promise<Uint8Array>
): Promise<LocalCustomBgm | null> {
  const parsed = customBgmPinSchema.safeParse(task.input.customBgmPin);
  if (!parsed.success) return null;
  const pin = parsed.data;
  const directory = join(cwd, 'project-materials');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const bytes = await download(pin.versionId);
  if (bytes.byteLength !== pin.byteSize || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
    throw Error('Custom BGM bytes do not match the pinned version: ' + pin.versionId);
  }
  const relativePath = 'project-materials/bgm-' + pin.sha256 + bgmExtension(pin.contentType);
  const absolutePath = join(cwd, relativePath);
  await writeFile(absolutePath, bytes, { mode: 0o600 });
  return { ...pin, relativePath, absolutePath };
}

export async function localCustomBgm(value: unknown, cwd: string): Promise<LocalCustomBgm | null> {
  if (!value || typeof value !== 'object') return null;
  const { relativePath, absolutePath: _ignored, ...storedPin } = value as LocalCustomBgm;
  const pin = customBgmPinSchema.parse(storedPin);
  if (typeof relativePath !== 'string' || !/^project-materials\/bgm-[a-f0-9]{64}\.(mp3|m4a|wav|ogg|flac)$/.test(relativePath)) {
    throw Error('Invalid local custom BGM path.');
  }
  const root = await realpath(cwd);
  const absolutePath = await realpath(resolve(root, relativePath));
  if (relative(root, absolutePath).startsWith('..' + sep) || !absolutePath.startsWith(root + sep)) {
    throw Error('Custom BGM escapes task workspace.');
  }
  const bytes = await readFile(absolutePath);
  if (bytes.length !== pin.byteSize || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
    throw Error('Local custom BGM changed.');
  }
  return { ...pin, relativePath, absolutePath };
}

export async function materializeProjectMedia(task: AgentTask, cwd: string,
  download: (versionId: string) => Promise<Uint8Array>): Promise<LocalProjectMedia[]> {
  const pins = projectMediaPinsSchema.parse(task.input.projectMediaPins ?? []);
  const directory = join(cwd, 'project-materials');
  if (pins.length) await mkdir(directory, {recursive: true, mode: 0o700});
  const result: LocalProjectMedia[] = [];
  for (const pin of pins) {
    const bytes = await download(pin.versionId);
    if (bytes.byteLength !== pin.byteSize || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) {
      throw Error('Project material bytes do not match the pinned version: ' + pin.versionId);
    }
    const relativePath = 'project-materials/' + pin.sha256 + (pin.contentType === 'image/png' ? '.png' : '.jpg');
    const absolutePath = join(cwd, relativePath);
    await writeFile(absolutePath, bytes, {mode: 0o600});
    result.push({...pin, relativePath, absolutePath});
  }
  return result;
}

/** Resolve only materialized task files. Never accept an arbitrary absolute model-supplied path. */
export async function localProjectMedia(value: unknown, cwd: string): Promise<LocalProjectMedia[]> {
  if (!Array.isArray(value)) return [];
  const root = await realpath(cwd);
  return Promise.all(value.map(async item => {
    const {relativePath: _relativePath, absolutePath: _absolutePath, ...storedPin} = item as LocalProjectMedia;
    const pin = projectMediaPinSchema.parse(storedPin);
    const path = (item as {relativePath?: unknown}).relativePath;
    if (typeof path !== 'string' || !/^project-materials\/[a-f0-9]{64}\.(png|jpg)$/.test(path)) throw Error('Invalid local project material path.');
    const absolutePath = await realpath(resolve(root, path));
    if (relative(root, absolutePath).startsWith('..' + sep) || !absolutePath.startsWith(root + sep)) throw Error('Project material escapes task workspace.');
    const bytes = await readFile(absolutePath);
    if (bytes.length !== pin.byteSize || createHash('sha256').update(bytes).digest('hex') !== pin.sha256) throw Error('Local project material changed.');
    return {...pin, relativePath: path, absolutePath};
  }));
}

/** Readable, deterministic views for vision analysis; originals remain unchanged. */
export async function projectMediaViews(media: LocalProjectMedia[], cwd: string, signal?: AbortSignal) {
  const directory = join(cwd, 'material-views');
  await mkdir(directory, {recursive: true});
  const views: Array<{versionId: string; path: string; region: string}> = [];
  for (const item of media) {
    const run = (binary: string, args: string[]) => runControlledProcess(binary, args, {cwd, signal, timeout: 60000, maxBuffer: 1024 * 1024});
    const probe = JSON.parse((await run('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',item.absolutePath])).stdout);
    const {width, height} = probe.streams?.[0] ?? {};
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width * height > 60_000_000) throw Error('Invalid project image dimensions.');
    const viewWidth = height > width * 2 ? 1200 : 1800;
    const scaledHeight = Math.round(height * Math.min(1, viewWidth / width));
    const offsets = scaledHeight > 2200 ? [0, .33, .67, 1] : [0];
    for (const [index, fraction] of offsets.entries()) {
      const output = join(directory, item.sha256.slice(0,20) + '-' + index + '.jpg');
      await run('ffmpeg', ['-nostdin','-v','error','-y','-i',item.absolutePath,'-vf',
        `scale='min(${viewWidth},iw)':-1${offsets.length > 1 ? ',crop=iw:1600:0:(ih-1600)*' + fraction : ''}`, '-frames:v','1','-q:v','3',output]);
      views.push({versionId: item.versionId, path: output, region: offsets.length > 1 ? `vertical window ${index+1}/${offsets.length}` : 'full image'});
    }
  }
  return views;
}
