import assert from 'node:assert/strict';
import { buildCinemaSceneHtml, probeMetalCinemaCapability } from './metal-cinema-renderer.js';

async function main() {
  const cap = await probeMetalCinemaCapability();
  assert.equal(typeof cap.available, 'boolean');
  assert.ok(['metal-cpp', 'webgl-headless', 'none'].includes(cap.backend));

  for (const preset of ['glass-factory-observer', 'window-city-awakening', 'prism-devaluation'] as const) {
    const html = buildCinemaSceneHtml({
      preset,
      width: 1920,
      height: 1080,
      durationSec: 8
    });
    assert.ok(html.includes('window.renderFrame'), `${preset} should expose window.renderFrame`);
    assert.ok(html.includes('window.isBackdropReady'), `${preset} should expose window.isBackdropReady`);
    assert.ok(html.includes(preset), `${preset} should embed preset name`);
    assert.ok(!html.includes('https://'), `${preset} must stay self-contained without external CDNs`);
  }

  console.log('metal cinema renderer tests passed');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
