#!/usr/bin/env node
/**
 * Exports a clean, fresh-history open-source snapshot of MaxSocial into a target directory,
 * excluding private operations files, prototypes, local caches, and secrets.
 *
 * Usage:
 *   node scripts/prepare-opensource-repo.mjs /tmp/maxsocial-opensource
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const targetArg = process.argv[2];
if (!targetArg) {
  console.error('Usage: node scripts/prepare-opensource-repo.mjs <target-dir>');
  process.exit(1);
}

const repoRoot = process.cwd();
const targetDir = resolve(targetArg);

if (targetDir === repoRoot || targetDir.startsWith(repoRoot + '/')) {
  console.error('Target directory must be outside the current repository.');
  process.exit(1);
}

const excludes = [
  '.git',
  'node_modules',
  '.next',
  'dist',
  'out',
  '.cache',
  '.pnpm-store',
  '.env',
  '.env.*',
  '!.env.example',
  'tmp',
  'prototypes',
  'apps/site-admin',
  'apps/desktop/release',
  'apps/desktop/resources/runtime',
  'docker-compose.prod.yml',
  '.DS_Store'
];

if (existsSync(targetDir)) {
  rmSync(targetDir, { recursive: true, force: true });
}
mkdirSync(targetDir, { recursive: true });

const rsyncArgs = ['-a'];
for (const pattern of excludes) {
  if (pattern.startsWith('!')) {
    rsyncArgs.push('--include', pattern.slice(1));
  } else {
    rsyncArgs.push('--exclude', pattern);
  }
}
rsyncArgs.push(`${repoRoot}/`, `${targetDir}/`);

console.log(`==> Exporting clean open-source tree to ${targetDir}...`);
execFileSync('rsync', rsyncArgs, { stdio: 'inherit' });

console.log('==> Running private host / secret sanity check...');
const forbiddenPattern = '198\\.44\\.178\\.213|sk-[A-Za-z0-9]{24,}|ghp_[A-Za-z0-9]{24,}';
try {
  const hits = execFileSync('grep', ['-rnIE', '--exclude=prepare-opensource-repo.mjs', forbiddenPattern, targetDir], { encoding: 'utf8' });
  if (hits.trim()) {
    console.error('ERROR: Sensitive pattern found in exported tree:\n' + hits);
    process.exit(1);
  }
} catch (err) {
  // grep exits 1 when 0 matches are found (desired!)
  if (err && typeof err === 'object' && 'status' in err && err.status !== 1) {
    throw err;
  }
}

console.log('==> Initializing clean single-commit Git repository...');
execFileSync('git', ['init', '-b', 'main'], { cwd: targetDir, stdio: 'inherit' });
execFileSync('git', ['add', '.'], { cwd: targetDir, stdio: 'inherit' });
execFileSync('git', ['commit', '-m', 'chore: initial open-source release (Apache-2.0)'], {
  cwd: targetDir,
  stdio: 'inherit'
});

console.log('\nDone! Your clean open-source repository is ready at:', targetDir);
console.log('Next steps to publish:');
console.log(`  cd ${targetDir}`);
console.log('  git remote add origin git@github.com:<your-org>/maxsocial.git');
console.log('  git push -u origin main');
