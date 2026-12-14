#!/usr/bin/env node
/**
 * One-command hot-deploy for skills/maxsocial-motion into local MaxSocial Desktop Runtime
 * (zero DMG rebuild, zero UI edit, tamper-verified via hot-manifest.json).
 *
 * Usage: node scripts/deploy-motion-skill.mjs
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';

const repoRoot = process.cwd();
const sourceDir = join(repoRoot, 'skills', 'maxsocial-motion');
const excluded = new Set(['node_modules', 'out', '.git', '.DS_Store', 'hot-manifest.json']);

function computeDigest(root) {
  function walk(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
      if (excluded.has(name)) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) out.push(...walk(p));
      else out.push(p);
    }
    return out;
  }
  const files = walk(root).map(p => relative(root, p).split(sep).join('/')).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const hash = createHash('sha256');
  for (const f of files) {
    hash.update(f).update('\0').update(createHash('sha256').update(readFileSync(join(root, f))).digest('hex')).update('\n');
  }
  return { digest: hash.digest('hex'), fileCount: files.length };
}

console.log('1. Re-pinning maxsocial-motion skill...');
execFileSync('node', ['scripts/pin-maxsocial-motion-skill.mjs'], { cwd: repoRoot, stdio: 'inherit' });

console.log('2. Running bundle & prompt unit tests...');
execFileSync('pnpm', ['--filter', '@maxsocial/runtime-cli', 'exec', 'tsx', '--test', 'src/motion-skill-bundle.test.ts', 'src/creative-skill-prompt.test.ts'], {
  cwd: repoRoot,
  env: { ...process.env, MAXSOCIAL_DISABLE_HOT_SKILL: '1' },
  stdio: 'inherit'
});

const targetDir = process.platform === 'darwin'
  ? join(homedir(), 'Library', 'Application Support', 'MaxSocial', 'skills', 'maxsocial-motion')
  : join(homedir(), '.maxsocial', 'skills', 'maxsocial-motion');

console.log(`3. Hot-deploying skill bundle -> ${targetDir}`);
rmSync(targetDir, { recursive: true, force: true });
mkdirSync(targetDir, { recursive: true });
cpSync(sourceDir, targetDir, {
  recursive: true,
  filter: src => !/[\\/](?:node_modules|out|\.git|\.DS_Store)(?:[\\/]|$)/u.test(src)
});

const entrySha256 = createHash('sha256').update(readFileSync(join(targetDir, 'SKILL.md'))).digest('hex');
const { digest: bundleDigest, fileCount } = computeDigest(targetDir);
const manifest = {
  id: 'maxsocial-motion',
  deployedAt: new Date().toISOString(),
  fileCount,
  entrySha256,
  bundleDigest
};
writeFileSync(join(targetDir, 'hot-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Hot-deploy complete:', JSON.stringify(manifest));
