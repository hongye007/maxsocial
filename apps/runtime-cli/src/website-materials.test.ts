import assert from 'node:assert/strict';
import { canonicalJson } from './website-materials.js';

// Evidence read back from Postgres jsonb has reordered keys and assets; comparison must be order-insensitive.
const approved = { taskId: 't', workspaceId: 'w', assets: [{ path: 'b.jpg', url: 'u2' }, { path: 'a.jpg', url: 'u1' }],
  facts: [{ text: 'x', source: 's' }], gaps: ['g'], summary: { zh: 'S', en: 'S' }, skill: { id: 'website-research', version: '1.0.0' } };
const archived = { skill: { version: '1.0.0', id: 'website-research' }, summary: { en: 'S', zh: 'S' }, gaps: ['g'],
  facts: [{ source: 's', text: 'x' }], assets: [{ url: 'u1', path: 'a.jpg' }, { url: 'u2', path: 'b.jpg' }], workspaceId: 'w', taskId: 't' };
assert.equal(canonicalJson(archived), canonicalJson(approved));
assert.notEqual(canonicalJson({ ...archived, taskId: 'other' }), canonicalJson(approved));
assert.notEqual(canonicalJson({ ...archived, assets: [approved.assets[0]] }), canonicalJson(approved));
assert.notEqual(canonicalJson({ ...archived, gaps: ['different'] }), canonicalJson(approved));
// Long fractions lose trailing digits through jsonb; the comparison must accept that, but not real coordinate changes.
const recorded = { assets: [{ path: 'r.mp4', events: [{ target: { left: 0.041758241758241756, height: 0.035555555555555535 } }] }] };
const readBack = { assets: [{ path: 'r.mp4', events: [{ target: { left: 0.04175824175824176, height: 0.03555555555555553 } }] }] };
assert.equal(canonicalJson(recorded), canonicalJson(readBack));
assert.notEqual(canonicalJson(recorded), canonicalJson({ assets: [{ path: 'r.mp4', events: [{ target: { left: 0.05, height: 0.035555555555555535 } }] }] }));
console.log('website-materials tests passed');
