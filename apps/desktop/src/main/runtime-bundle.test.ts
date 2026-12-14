import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const builderConfig = readFileSync(resolve(desktopDir, 'electron-builder.yml'), 'utf8');

for (const required of ['index.mjs', 'narration-alignment.py', 'mixed-media/**', 'sound-pack/**', 'skills/**']) {
  assert.ok(
    builderConfig.includes(`- ${required}`),
    `apps/desktop/electron-builder.yml must include "${required}" in extraResources`
  );
}

const buildScript = readFileSync(resolve(desktopDir, 'scripts/build-runtime.mjs'), 'utf8');
assert.ok(
  buildScript.includes('verifyRuntimeBundle'),
  'apps/desktop/scripts/build-runtime.mjs must verify the bundled runtime assets'
);

console.log('desktop runtime bundle config tests passed');
