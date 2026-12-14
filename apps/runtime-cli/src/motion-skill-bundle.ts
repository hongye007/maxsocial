import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { motionSkillExcludedNames, motionSkillRelease } from '@maxsocial/shared';
import { bundledSkillPath } from './bundled-skills.js';

/** Same algorithm as scripts/pin-maxsocial-motion-skill.mjs. */
export async function motionSkillDigest(root: string) {
  const excluded = new Set<string>([...motionSkillExcludedNames, 'hot-manifest.json']);
  async function walk(dir: string): Promise<string[]> {
    const names = await readdir(dir);
    const nested = await Promise.all(names.filter(name => !excluded.has(name)).map(async name => {
      const path = join(dir, name);
      return (await stat(path)).isDirectory() ? walk(path) : [path];
    }));
    return nested.flat();
  }
  const files = (await walk(root)).map(path => relative(root, path).split(sep).join('/')).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const hash = createHash('sha256');
  for (const path of files) hash.update(path).update('\0').update(createHash('sha256').update(await readFile(join(root, path))).digest('hex')).update('\n');
  return hash.digest('hex');
}

function hotOverrideCandidates() {
  const list: string[] = [];
  if (process.env.MAXSOCIAL_MOTION_SKILL_OVERRIDE_DIR?.trim()) {
    list.push(process.env.MAXSOCIAL_MOTION_SKILL_OVERRIDE_DIR.trim());
  }
  if (process.env.MAXSOCIAL_DISABLE_HOT_SKILL !== '1') {
    if (process.platform === 'darwin') {
      list.push(join(homedir(), 'Library', 'Application Support', 'MaxSocial', 'skills', motionSkillRelease.id));
    }
    list.push(join(homedir(), '.maxsocial', 'skills', motionSkillRelease.id));
  }
  return list;
}

async function readVerifiedHotOverride() {
  for (const directory of hotOverrideCandidates()) {
    const entry = join(directory, 'SKILL.md');
    const manifestPath = join(directory, 'hot-manifest.json');
    const runtimeKit = join(directory, 'html-runtime', 'maxsocial-kit.js');
    if (!existsSync(entry) || !existsSync(manifestPath) || !existsSync(runtimeKit)) continue;
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { entrySha256?: string; bundleDigest?: string };
      if (!manifest.entrySha256 || !manifest.bundleDigest) continue;
      const entrySha = createHash('sha256').update(await readFile(entry)).digest('hex');
      if (entrySha !== manifest.entrySha256) continue;
      if (await motionSkillDigest(directory) !== manifest.bundleDigest) continue;
      return { directory, entry, htmlRuntime: join(directory, 'html-runtime'), hotDeployed: true as const };
    } catch {
      continue;
    }
  }
  return null;
}

/** Resolves a verified hot-deployed Skill override if present, otherwise the pinned bundled Skill. */
export async function readMotionSkillBundle() {
  const hot = await readVerifiedHotOverride();
  if (hot) return hot;
  const entry = fileURLToPath(bundledSkillPath(motionSkillRelease.id));
  const directory = dirname(entry);
  const entrySha = createHash('sha256').update(await readFile(entry)).digest('hex');
  if (entrySha !== motionSkillRelease.entrySha256 || await motionSkillDigest(directory) !== motionSkillRelease.bundleDigest) {
    throw Error('Bundled maxsocial-motion Skill differs from the pinned release.');
  }
  return { directory, entry, htmlRuntime: join(directory, 'html-runtime'), hotDeployed: false as const };
}

/** Cheap presence check for capability reporting; the full digest is verified when a task runs. */
export function motionSkillAvailable() {
  try { return existsSync(fileURLToPath(bundledSkillPath(motionSkillRelease.id, 'html-runtime/maxsocial-kit.js'))); } catch { return false; }
}
