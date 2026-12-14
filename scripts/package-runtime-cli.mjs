import { execFileSync } from 'node:child_process';
import { verifyRuntimeBundle } from './verify-runtime-bundle.mjs';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.cwd());
const desktopPkg = JSON.parse(readFileSync(join(root, 'apps', 'desktop', 'package.json'), 'utf8'));
const releaseVersion = String(desktopPkg.version || '1.0.0-beta.2').trim();
const outDir = join(root, 'tmp', 'maxsocial-cli-bundle');
const tarballPath = join(root, 'tmp', `maxsocial-cli-${releaseVersion}.tar.gz`);
const latestTarballPath = join(root, 'tmp', 'maxsocial-cli.tar.gz');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

console.log('1. Building @maxsocial/runtime-cli...');
if (!existsSync(join(root, 'packages', 'shared', 'dist', 'index.js'))) {
  execFileSync('pnpm', ['--filter', '@maxsocial/shared', 'build'], { cwd: root, stdio: 'inherit' });
}
rmSync(join(root, 'apps', 'runtime-cli', 'dist'), { recursive: true, force: true });
try {
  execFileSync('pnpm', ['--filter', '@maxsocial/runtime-cli', 'exec', 'tsc', '-p', 'tsconfig.json', '--noEmitOnError', 'false'], { cwd: root, stdio: 'inherit' });
} catch {
  if (!existsSync(join(root, 'apps', 'runtime-cli', 'dist', 'apps', 'runtime-cli', 'src', 'main.js'))) {
    throw new Error('Failed to compile runtime-cli main.js');
  }
}

console.log('2. Assembling standalone CLI package...');
cpSync(join(root, 'apps', 'runtime-cli', 'dist', 'apps', 'runtime-cli', 'src'), join(outDir, 'dist'), {
  recursive: true,
  filter: (src) => !src.endsWith('.test.js') && !src.endsWith('.test.d.ts') && !src.endsWith('.test.js.map')
});

const sharedPkg = JSON.parse(readFileSync(join(root, 'packages', 'shared', 'package.json'), 'utf8'));
const runtimePkg = JSON.parse(readFileSync(join(root, 'apps', 'runtime-cli', 'package.json'), 'utf8'));
const mergedDeps = {
  ...(sharedPkg.dependencies ?? {}),
  ...(runtimePkg.dependencies ?? {})
};
delete mergedDeps['@maxsocial/shared'];

const pkg = {
  name: 'maxsocial-cli',
  version: releaseVersion,
  type: 'module',
  bin: { maxsocial: './dist/main.js' },
  dependencies: mergedDeps
};
writeFileSync(join(outDir, 'package.json'), JSON.stringify(pkg, null, 2));

console.log('3. Installing standalone production dependencies...');
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: outDir, stdio: 'inherit' });

console.log('4. Bundling @maxsocial/shared into node_modules/@maxsocial/shared...');
const sharedTarget = join(outDir, 'node_modules', '@maxsocial', 'shared');
mkdirSync(sharedTarget, { recursive: true });
cpSync(join(root, 'packages', 'shared', 'package.json'), join(sharedTarget, 'package.json'));
cpSync(join(root, 'packages', 'shared', 'dist'), join(sharedTarget, 'dist'), { recursive: true });

if (existsSync(join(root, 'skills'))) {
  console.log('4b. Bundling built-in skills into dist/skills...');
  cpSync(join(root, 'skills'), join(outDir, 'dist', 'skills'), {
    recursive: true,
    filter: (src) => !src.includes('node_modules') && !src.endsWith('.DS_Store')
  });
}
const soundPackDir = join(root, 'apps', 'runtime-cli', 'src', 'sound-pack');
if (existsSync(soundPackDir)) {
  console.log('4c. Bundling sound-pack into dist/sound-pack...');
  cpSync(soundPackDir, join(outDir, 'dist', 'sound-pack'), { recursive: true });
}
const alignmentScript = join(root, 'apps', 'runtime-cli', 'src', 'narration-alignment.py');
if (existsSync(alignmentScript)) {
  cpSync(alignmentScript, join(outDir, 'dist', 'narration-alignment.py'));
}

console.log('5. Verifying standalone CLI bundle & --help...');
verifyRuntimeBundle(join(outDir, 'dist'));
console.log('   Verified built-in MIT skills & media assets in dist/');
execFileSync('node', [join(outDir, 'dist', 'main.js'), '--help'], { stdio: 'inherit' });

console.log('6. Packing tarball:', tarballPath);
execFileSync('tar', ['-czf', tarballPath, '-C', outDir, '.'], { stdio: 'inherit' });
cpSync(tarballPath, latestTarballPath);
console.log('Done:', tarballPath);
