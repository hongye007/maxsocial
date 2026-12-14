import { strict as assert } from 'node:assert';
import { findMaterial, parseMaterialPlan } from './material-preparation';

const plan = JSON.stringify({ items: [
  { id: 'shot-1-public', shot: '镜头 1', type: 'photo', description: '公开街景作背景', method: 'search',
    queries: ['city street daytime', 'urban road'] },
  { id: 'shot-2-product', shot: '镜头 2', type: 'screen_recording', description: '真实产品操作录屏', method: 'user', queries: [] },
  { id: 'shot-3-art', shot: '镜头 3', type: 'illustration', description: '解释流程的插图', method: 'create',
    queries: [], draft: '三步流程，竖屏构图，清晰标签' }
] });
assert.equal(parseMaterialPlan(plan)?.length, 3);
assert.equal(parseMaterialPlan('```json\n' + plan + '\n```')?.[1]?.method, 'user');
assert.equal(parseMaterialPlan(plan.replace('city street daytime', 'https://internal.example.com/private')), null);
assert.equal(parseMaterialPlan(plan.replace('"id":"shot-3-art"', '"id":"shot-1-public"')), null);
assert.equal(parseMaterialPlan(plan.replace('"type":"screen_recording"', '"type":"music"').replace('"method":"user"', '"method":"search"')), null);
const calls: string[] = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  calls.push(url.href);
  if (url.hostname === 'api.openverse.org') throw Error('Source unavailable');
  const query = url.searchParams.get('gsrsearch');
  return new Response(JSON.stringify({ query: { pages: query === 'urban road' ? [{ title: 'File:Street.jpg',
    imageinfo: [{ mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Street.jpg',
      extmetadata: { LicenseShortName: { value: 'CC BY-SA' } } }] }] : [] } }), { status: 200 });
};
try {
  const found = await findMaterial(parseMaterialPlan(plan)![0], new AbortController().signal);
  assert.equal(found.candidates.length, 1);
  assert.equal(found.candidates[0].license, 'CC BY-SA');
  assert.equal(calls.filter((url) => url.includes('commons.wikimedia.org')).length, 2);
  assert.equal((await findMaterial(parseMaterialPlan(plan)![1], new AbortController().signal)).candidates.length, 0);
} finally { globalThis.fetch = originalFetch; }
console.log('material plan parsing and search scope tests passed');
