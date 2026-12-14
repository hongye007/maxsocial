import { cp, mkdir, rm, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { verifyRuntimeBundle } from '../../../scripts/verify-runtime-bundle.mjs';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = resolve(desktopDir, 'resources/runtime/index.mjs');

await mkdir(dirname(outfile), { recursive: true });
await build({
  bundle: true,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  entryPoints: [resolve(desktopDir, '../runtime-cli/src/main.ts')],
  format: 'esm',
  outfile,
  platform: 'node',
  // Shipped once in mixed-media/node_modules; the bundle imports it by relative path.
  alias: { 'playwright-core': './mixed-media/node_modules/playwright-core/index.mjs' },
  external: ['./mixed-media/*'],
  sourcemap: false,
  target: 'node22'
});

await rm(resolve(dirname(outfile), 'sound-pack'), { recursive: true, force: true });
await cp(resolve(desktopDir, '../runtime-cli/src/sound-pack'), resolve(dirname(outfile), 'sound-pack'), { recursive: true });
await cp(resolve(desktopDir, '../runtime-cli/src/narration-alignment.py'), resolve(dirname(outfile), 'narration-alignment.py'));
await rm(resolve(dirname(outfile), 'skills'), { recursive: true, force: true });
await cp(resolve(desktopDir, '../../skills'), resolve(dirname(outfile), 'skills'), {
  recursive: true,
  filter: (source) => !/\/(node_modules|\.git|dist|out|\.DS_Store)(\/|$)/u.test(source)
});
await rm(resolve(dirname(outfile), 'template-samples'), { recursive: true, force: true });

const mixedMedia = resolve(desktopDir, 'mixed-media');
const packagedMedia = resolve(dirname(outfile), 'mixed-media');
await access(resolve(mixedMedia, 'node_modules/playwright-core/index.mjs')).catch(() => {
  throw new Error('Install desktop media dependencies with npm ci --prefix apps/desktop/mixed-media.');
});
await rm(packagedMedia, { recursive: true, force: true });
await cp(mixedMedia, packagedMedia, { recursive: true, verbatimSymlinks: true,
  filter: source => !source.endsWith('/node_modules/.bin') });

await rm(resolve(dirname(outfile), 'node_modules'), { recursive: true, force: true });
await access(resolve(packagedMedia, 'node_modules/playwright-core/index.mjs'));

verifyRuntimeBundle(dirname(outfile), {
  electronBuilderConfigPath: resolve(desktopDir, 'electron-builder.yml'),
  repoRoot: resolve(desktopDir, '../..')
});

console.log(`Bundled MaxSocial runtime: ${outfile} (verified built-in MIT skills & media assets)`);
