import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type VisualSkillId = 'character-sheet' | 'character-swap' | 'motion-replicate' | 'video-upscale';

export interface VisualSkillConfig {
  id: VisualSkillId;
  version: string;
  title: string;
  engine?: string;
  defaults?: Record<string, unknown>;
  models?: string[];
  prompts?: Record<string, string>;
}

const cache = new Map<VisualSkillId, { mtimeMs: number; config: VisualSkillConfig }>();

function resolveSkillsDir(): string {
  const envDir = process.env.MAXSOCIAL_SKILLS_DIR?.trim();
  if (envDir && existsSync(envDir)) return envDir;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'skills'),
    resolve(process.cwd(), '../../skills'),
    resolve(here, '../../../../skills'),
    '/app/skills'
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return candidates[0];
}

export function loadVisualSkillConfig(skillId: VisualSkillId): VisualSkillConfig | null {
  try {
    const filePath = resolve(resolveSkillsDir(), skillId, 'config.json');
    if (!existsSync(filePath)) return null;
    const mtimeMs = statSync(filePath).mtimeMs;
    const hit = cache.get(skillId);
    if (hit && hit.mtimeMs === mtimeMs) return hit.config;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as VisualSkillConfig;
    cache.set(skillId, { mtimeMs, config: parsed });
    return parsed;
  } catch {
    return null;
  }
}
