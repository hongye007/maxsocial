// Computes the maxsocial-motion bundle digest and SKILL.md hash and writes them into packages/shared/src/motion-skill.ts.
// Usage: node scripts/pin-maxsocial-motion-skill.mjs [--check]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import console from 'node:console';

const root = fileURLToPath(new URL('../skills/maxsocial-motion/', import.meta.url));
const excluded = new Set(['node_modules', 'out', '.DS_Store', '.cache']);
function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    if (excluded.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const files = walk(root).map(path => ({ path: relative(root, path).split(sep).join('/'), bytes: readFileSync(path) }))
  .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const hash = createHash('sha256');
for (const file of files) hash.update(file.path).update('\0').update(createHash('sha256').update(file.bytes).digest('hex')).update('\n');
const bundleDigest = hash.digest('hex');
const entrySha256 = createHash('sha256').update(readFileSync(join(root, 'SKILL.md'))).digest('hex');
const target = fileURLToPath(new URL('../packages/shared/src/motion-skill.ts', import.meta.url));
const source = readFileSync(target, 'utf8');
const next = source.replace(/bundleDigest: '[a-f0-9]{64}'/u, `bundleDigest: '${bundleDigest}'`).replace(/entrySha256: '[a-f0-9]{64}'/u, `entrySha256: '${entrySha256}'`);
if (process.argv.includes('--check')) {
  if (next !== source) { console.error('maxsocial-motion pin is stale. Run node scripts/pin-maxsocial-motion-skill.mjs'); process.exit(1); }
  console.log('maxsocial-motion pin is current', bundleDigest);
} else {
  writeFileSync(target, next);
  console.log(`${files.length} files\nbundleDigest ${bundleDigest}\nentrySha256 ${entrySha256}`);
}
