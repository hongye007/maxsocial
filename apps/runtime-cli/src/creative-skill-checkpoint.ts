import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export type CachedVoiceData = {
  timing: Array<{ start: number; end: number }>;
  provenance: { provider: string; providerRequestId: string | null };
  duration: number;
};

export type CachedIllustrationItem = {
  path: string;
  title: string;
  description: string;
  url: string;
  document?: string;
  sha256: string;
};

const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

export function isCheckpointEnabled(): boolean {
  return process.env.MAXSOCIAL_CREATIVE_CHECKPOINT !== 'off';
}

export function checkpointRootDir(projectId: string, customRoot?: string): string {
  const base = customRoot
    ?? process.env.MAXSOCIAL_CREATIVE_CACHE_DIR
    ?? join(homedir(), '.maxsocial', 'cache', 'creative-checkpoints');
  const safeProject = projectId.replace(/[^a-zA-Z0-9._-]/g, '_') || 'default';
  return join(base, safeProject);
}

export function voiceCheckpointKey(params: {
  workspaceId: string;
  projectId: string;
  script: string;
  voice?: string;
  language: string;
}): string {
  return sha(JSON.stringify(params)).slice(0, 24);
}

export async function loadVoiceCheckpoint(
  projectId: string,
  key: string,
  expectedCharLength: number,
  targetVoicePath: string,
  customRoot?: string
): Promise<CachedVoiceData | null> {
  if (!isCheckpointEnabled()) return null;
  const dir = join(checkpointRootDir(projectId, customRoot), 'voice', key);
  const audioFile = join(dir, 'narration.mp3');
  const metaFile = join(dir, 'voice.json');
  if (!existsSync(audioFile) || !existsSync(metaFile)) return null;
  try {
    const meta = JSON.parse(await readFile(metaFile, 'utf8')) as CachedVoiceData;
    if (
      !Array.isArray(meta.timing)
      || meta.timing.length !== expectedCharLength
      || !Number.isFinite(meta.duration)
      || meta.duration <= 0
      || !meta.provenance?.provider
    ) {
      return null;
    }
    const bytes = await readFile(audioFile);
    if (bytes.length < 1024) return null;
    await writeFile(targetVoicePath, bytes);
    return meta;
  } catch {
    return null;
  }
}

export async function saveVoiceCheckpoint(
  projectId: string,
  key: string,
  sourceVoicePath: string,
  data: CachedVoiceData,
  customRoot?: string
): Promise<void> {
  if (!isCheckpointEnabled()) return;
  try {
    const dir = join(checkpointRootDir(projectId, customRoot), 'voice', key);
    await mkdir(dir, { recursive: true });
    await cp(sourceVoicePath, join(dir, 'narration.mp3'));
    await writeFile(join(dir, 'voice.json'), JSON.stringify(data, null, 2));
  } catch {
    // Non-fatal cache write error
  }
}

export function artCheckpointKey(params: {
  workspaceId: string;
  projectId: string;
  themeName: string;
  prompts: Array<{ idx: number; visual: string; narration: string }>;
}): string {
  return sha(JSON.stringify(params)).slice(0, 24);
}

export async function loadArtCheckpoint(
  projectId: string,
  key: string,
  targetMediaDir: string,
  customRoot?: string
): Promise<CachedIllustrationItem[] | null> {
  if (!isCheckpointEnabled()) return null;
  const dir = join(checkpointRootDir(projectId, customRoot), 'art', key);
  const manifestFile = join(dir, 'manifest.json');
  if (!existsSync(manifestFile)) return null;
  try {
    const items = JSON.parse(await readFile(manifestFile, 'utf8')) as CachedIllustrationItem[];
    if (!Array.isArray(items) || items.length === 0) return null;
    for (const item of items) {
      const filename = basename(item.path);
      const cachedPath = join(dir, filename);
      if (!existsSync(cachedPath)) return null;
      const bytes = await readFile(cachedPath);
      if (sha(bytes) !== item.sha256) return null;
      await writeFile(join(targetMediaDir, filename), bytes);
    }
    return items;
  } catch {
    return null;
  }
}

export async function saveArtCheckpoint(
  projectId: string,
  key: string,
  sourceMediaDir: string,
  items: CachedIllustrationItem[],
  customRoot?: string
): Promise<void> {
  if (!isCheckpointEnabled() || !items.length) return;
  try {
    const dir = join(checkpointRootDir(projectId, customRoot), 'art', key);
    await mkdir(dir, { recursive: true });
    for (const item of items) {
      const filename = basename(item.path);
      await cp(join(sourceMediaDir, filename), join(dir, filename));
    }
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(items, null, 2));
  } catch {
    // Non-fatal cache write error
  }
}

export function projectCheckpointKey(params: {
  workspaceId: string;
  projectId: string;
  adapter: string;
  skillCommit: string;
  motionMode: string;
  themeId: string;
  aspect: string;
  duration: number;
  script: string;
  materials: Array<{ path: string; sha256: string }>;
  reusableAssetIds: string[];
}): string {
  return sha(JSON.stringify({
    ...params,
    duration: Number(params.duration.toFixed(2))
  })).slice(0, 24);
}

export async function saveProjectCheckpoint(
  projectId: string,
  key: string,
  adapter: string,
  projectDir: string,
  customRoot?: string
): Promise<void> {
  if (!isCheckpointEnabled()) return;
  try {
    const dir = join(checkpointRootDir(projectId, customRoot), 'project', key);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    if (existsSync(join(projectDir, 'shots.json'))) {
      await cp(join(projectDir, 'shots.json'), join(dir, 'shots.json'));
    }
    if (existsSync(join(projectDir, 'design.md'))) {
      await cp(join(projectDir, 'design.md'), join(dir, 'design.md'));
    }
    if (adapter === 'lemo' || adapter === 'maxsocial-html') {
      if (existsSync(join(projectDir, 'index.html'))) {
        await cp(join(projectDir, 'index.html'), join(dir, 'index.html'));
      }
    } else {
      await mkdir(join(dir, 'src'), { recursive: true });
      if (existsSync(join(projectDir, 'src', 'index.tsx'))) {
        await cp(join(projectDir, 'src', 'index.tsx'), join(dir, 'src', 'index.tsx'));
      }
      if (existsSync(join(projectDir, 'src', 'scenes'))) {
        await cp(join(projectDir, 'src', 'scenes'), join(dir, 'src', 'scenes'), { recursive: true });
      }
    }
    await writeFile(join(dir, 'checkpoint.json'), JSON.stringify({ adapter, savedAt: new Date().toISOString() }, null, 2));
  } catch {
    // Non-fatal cache write error
  }
}

export async function restoreProjectCheckpoint(
  projectId: string,
  key: string,
  adapter: string,
  projectDir: string,
  customRoot?: string
): Promise<boolean> {
  if (!isCheckpointEnabled()) return false;
  const dir = join(checkpointRootDir(projectId, customRoot), 'project', key);
  const marker = join(dir, 'checkpoint.json');
  const shotsFile = join(dir, 'shots.json');
  const isHtml = adapter === 'lemo' || adapter === 'maxsocial-html';
  const entryFile = isHtml ? join(dir, 'index.html') : join(dir, 'src', 'index.tsx');
  if (!existsSync(marker) || !existsSync(shotsFile) || !existsSync(entryFile)) return false;
  try {
    const meta = JSON.parse(await readFile(marker, 'utf8')) as { adapter?: string };
    if (meta.adapter !== adapter) return false;
    await cp(shotsFile, join(projectDir, 'shots.json'));
    if (existsSync(join(dir, 'design.md'))) {
      await cp(join(dir, 'design.md'), join(projectDir, 'design.md'));
    }
    if (isHtml) {
      await cp(entryFile, join(projectDir, 'index.html'));
    } else {
      await mkdir(join(projectDir, 'src'), { recursive: true });
      await cp(entryFile, join(projectDir, 'src', 'index.tsx'));
      if (existsSync(join(dir, 'src', 'scenes'))) {
        await cp(join(dir, 'src', 'scenes'), join(projectDir, 'src', 'scenes'), { recursive: true });
      }
    }
    return true;
  } catch {
    return false;
  }
}
