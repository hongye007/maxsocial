import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const REQUIRED_RUNTIME_PATHS = [
  'skills/maxsocial-motion/SKILL.md',
  'sound-pack',
  'narration-alignment.py'
];

const REQUIRED_ELECTRON_EXTRA_RESOURCES = [
  'index.mjs',
  'narration-alignment.py',
  'mixed-media/**',
  'sound-pack/**',
  'skills/**'
];

const MOTION_SKILL_EXCLUDED_NAMES = new Set(['node_modules', 'out', '.DS_Store', '.cache']);

function walkFilesSync(dir) {
  const results = [];
  for (const name of readdirSync(dir)) {
    if (MOTION_SKILL_EXCLUDED_NAMES.has(name)) continue;
    const fullPath = join(dir, name);
    if (statSync(fullPath).isDirectory()) {
      results.push(...walkFilesSync(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

/** Computes the exact same SHA-256 digest as scripts/pin-maxsocial-motion-skill.mjs. */
export function computeMotionSkillDigestSync(skillDir) {
  const files = walkFilesSync(skillDir)
    .map((filePath) => relative(skillDir, filePath).split(sep).join('/'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = createHash('sha256');
  for (const relPath of files) {
    const fileSha = createHash('sha256').update(readFileSync(join(skillDir, relPath))).digest('hex');
    hash.update(relPath).update('\0').update(fileSha).update('\n');
  }
  const entrySha256 = createHash('sha256').update(readFileSync(join(skillDir, 'SKILL.md'))).digest('hex');
  return { bundleDigest: hash.digest('hex'), entrySha256, fileCount: files.length };
}

export function verifyPinnedMotionSkillDigest(runtimeDir, repoRoot) {
  const pinFile = join(repoRoot, 'packages/shared/src/motion-skill.ts');
  if (!existsSync(pinFile)) return;
  const source = readFileSync(pinFile, 'utf8');
  const expectedBundle = /bundleDigest:\s*'([a-f0-9]{64})'/u.exec(source)?.[1];
  const expectedEntry = /entrySha256:\s*'([a-f0-9]{64})'/u.exec(source)?.[1];
  if (!expectedBundle || !expectedEntry) {
    throw new Error(`Could not parse motionSkillRelease digests from ${pinFile}`);
  }
  const actual = computeMotionSkillDigestSync(join(runtimeDir, 'skills/maxsocial-motion'));
  if (actual.bundleDigest !== expectedBundle || actual.entrySha256 !== expectedEntry) {
    throw new Error(
      `Bundled skills/maxsocial-motion digest mismatch!\n` +
      `  expected bundleDigest: ${expectedBundle}\n` +
      `  actual   bundleDigest: ${actual.bundleDigest}\n` +
      `  expected entrySha256:  ${expectedEntry}\n` +
      `  actual   entrySha256:  ${actual.entrySha256}\n` +
      `Run \`node scripts/pin-maxsocial-motion-skill.mjs\` and rebuild @maxsocial/shared before packaging.`
    );
  }
  return actual;
}

export function verifyReleaseVersionParity(repoRoot) {
  const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const desktopPkg = JSON.parse(readFileSync(join(repoRoot, 'apps/desktop/package.json'), 'utf8'));
  const preloadSource = readFileSync(join(repoRoot, 'apps/desktop/src/preload/index.ts'), 'utf8');
  const preloadFallback = /npm_package_version\s*\|\|\s*'([^']+)'/u.exec(preloadSource)?.[1];

  if (rootPkg.version !== desktopPkg.version) {
    throw new Error(
      `Version drift detected: package.json (${rootPkg.version}) !== apps/desktop/package.json (${desktopPkg.version}).`
    );
  }
  if (preloadFallback && preloadFallback !== desktopPkg.version) {
    throw new Error(
      `Version drift detected: apps/desktop/src/preload/index.ts fallback (${preloadFallback}) !== apps/desktop/package.json (${desktopPkg.version}).`
    );
  }
  return rootPkg.version;
}

export function verifyThemeResourceParity(runtimeDir, repoRoot) {
  const themeFile = join(repoRoot, 'packages/shared/src/film-theme.ts');
  if (!existsSync(themeFile)) return [];
  const source = readFileSync(themeFile, 'utf8');
  const ids = [...source.matchAll(/\{\s*id:\s*'([a-z0-9-]+)',\s*version:/gu)].map((m) => m[1]);
  const missing = [];
  for (const id of ids) {
    const skillThemeJson = join(runtimeDir, `skills/maxsocial-motion/themes/${id}.json`);
    const webPreviewJpg = join(repoRoot, `apps/web/public/theme-previews/${id}.jpg`);
    if (!existsSync(skillThemeJson)) missing.push(`skills/maxsocial-motion/themes/${id}.json`);
    if (!existsSync(webPreviewJpg)) missing.push(`apps/web/public/theme-previews/${id}.jpg`);
  }
  if (missing.length) {
    throw new Error(
      `Theme resource mismatch detected for builtinFilmThemes:\n  missing: ${missing.join(', ')}`
    );
  }
  return ids;
}

export function verifyRuntimeBundle(runtimeDir, options = {}) {
  const missing = REQUIRED_RUNTIME_PATHS.filter((rel) => !existsSync(join(runtimeDir, rel)));
  if (missing.length) {
    throw new Error(
      `Runtime bundle at ${runtimeDir} is missing required assets: ${missing.join(', ')}. ` +
      'Video production (maxsocial-motion MIT HTML Player) will be disabled without them.'
    );
  }

  if (options.electronBuilderConfigPath) {
    verifyElectronBuilderConfig(options.electronBuilderConfigPath);
  }

  let skillDigest;
  let releaseVersion;
  let verifiedThemes;
  if (options.repoRoot) {
    skillDigest = verifyPinnedMotionSkillDigest(runtimeDir, options.repoRoot);
    releaseVersion = verifyReleaseVersionParity(options.repoRoot);
    verifiedThemes = verifyThemeResourceParity(runtimeDir, options.repoRoot);
  }

  return { checkedArchives: 0, skillDigest, releaseVersion, verifiedThemes };
}

export function verifyElectronBuilderConfig(configPath) {
  const content = readFileSync(configPath, 'utf8');
  const missingEntries = REQUIRED_ELECTRON_EXTRA_RESOURCES.filter((entry) => !content.includes(`- ${entry}`));
  if (missingEntries.length) {
    throw new Error(
      `${configPath} extraResources filter is missing required runtime entries: ${missingEntries.join(', ')}`
    );
  }
}
