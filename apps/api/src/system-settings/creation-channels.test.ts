import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { CreationChannelsController } from './creation-channels.controller.js';
import { atomflowImageApiBase, isAtomflowImageEndpoint, isElevenLabsModelEndpoint, listCreationModels, stockResponseError } from './creation-channel-connection.js';
import { readCreationToolsForCopilot } from './creation-channel-status.js';
import { cleanTranscribedText, resolveElevenLabsTranscription } from './elevenlabs-transcription.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PrismaService } from '../prisma.service.js';
import type { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import type { Request } from 'express';

type SettingRow = { workspaceId: string; scope: string; key: string; value: unknown };
const rows: SettingRow[] = [];
let deny = false;
const db = {
  systemSetting: {
    findMany: async ({ where }: { where: { workspaceId: string } }) => rows.filter(row => row.workspaceId === where.workspaceId),
    upsert: async ({ create, update }: { create: SettingRow; update: { value: unknown } }) => {
      const existing = rows.find(row => row.scope === create.scope && row.key === create.key);
      if (existing) existing.value = update.value;
      else rows.push(create);
    }
  },
  auditEvent: { create: async () => ({}) },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db)
};
const controller = new CreationChannelsController(
  { requireSession: async () => ({ userId: 'owner' }) } as unknown as AuthService,
  db as unknown as PrismaService,
  { requireMembership: async () => {}, requireRole: async () => { if (deny) throw new Error('Forbidden'); } } as unknown as WorkspaceAccessService
);
const req = {} as Request;
const pexels = { providerId: 'pexels', credentialEnv: 'PEXELS_API_KEY', model: '', makeDefault: true };

await controller.save(req, 'workspace-a', 'gallery', pexels);
assert.equal((await controller.list(req, 'workspace-a')).channels.find(channel => channel.id === 'pexels')?.isDefault, true);
assert.equal((await controller.list(req, 'workspace-b')).channels.find(channel => channel.id === 'pexels')?.isDefault, false);
await assert.rejects(controller.save(req, 'workspace-a', 'gallery', { ...pexels, credentialEnv: 'DATABASE_URL' }));
await controller.save(req, 'workspace-a', 'gallery', { ...pexels, apiKey: 'saved-pexels-key' });
assert.equal(JSON.stringify(rows).includes('saved-pexels-key'), false);
await assert.rejects(controller.save(req, 'workspace-a', 'gallery', { ...pexels, providerId: 'unknown' }));

assert.equal(isAtomflowImageEndpoint(atomflowImageApiBase), true);
assert.equal(isAtomflowImageEndpoint(atomflowImageApiBase + '/'), true);
for (const url of ['http://api.atomflow.vip/v1', 'https://api.atomflow.vip.example.com/v1',
  'https://api.atomflow.vip@127.0.0.1/v1', atomflowImageApiBase + '?x=1']) {
  assert.equal(isAtomflowImageEndpoint(url), false);
}

const voiceInput = { providerId: 'elevenlabs', url: 'https://api.elevenlabs.io/v1', credentialEnv: 'ELEVENLABS_API_KEY' };
for (const url of ['https://api.elevenlabs.io', 'https://api.elevenlabs.io/', voiceInput.url, voiceInput.url + '/']) {
  assert.equal(isElevenLabsModelEndpoint(url), true);
}
for (const url of ['http://api.elevenlabs.io/v1', 'https://api.elevenlabs.io.example.com/v1',
  'https://api.elevenlabs.io@127.0.0.1/v1', 'https://api.elevenlabs.io/v1/models', 'https://api.elevenlabs.io/v1?x=1']) {
  assert.equal(isElevenLabsModelEndpoint(url), false);
}
const voiceSaved = await controller.save(req, 'workspace-a', 'voice', { ...voiceInput, apiKey: 'voice-test-secret', makeDefault: true });
assert.equal(voiceSaved.channels.find(channel => channel.capability === 'voice' && channel.id === 'elevenlabs')?.hasSavedKey, true);
assert.equal(JSON.stringify(voiceSaved).includes('voice-test-secret'), false);
assert.equal(JSON.stringify(rows).includes('voice-test-secret'), false);
const voiceUpdated = await controller.save(req, 'workspace-a', 'voice', { ...voiceInput, name: 'Voice studio', model: 'eleven_v4' });
assert.equal(voiceUpdated.channels.find(channel => channel.capability === 'voice' && channel.id === 'elevenlabs')?.hasSavedKey, true);
assert.equal((await controller.list(req, 'workspace-b')).channels.find(channel => channel.capability === 'voice' && channel.id === 'elevenlabs')?.hasSavedKey, false);
assert.equal((await controller.list(req, 'workspace-a')).channels.find(channel => channel.capability === 'transcription' && channel.id === 'elevenlabs')?.credentialAvailable, true, 'transcription falls back to saved ElevenLabs voice key');
const resolvedFallback = await resolveElevenLabsTranscription(db as unknown as PrismaService, 'workspace-a');
assert.equal(resolvedFallback.ok, true);
if (resolvedFallback.ok) {
  assert.equal(resolvedFallback.model, 'scribe_v2');
  assert.equal(resolvedFallback.apiKey, 'voice-test-secret');
}
const previousElevenLabsKey = process.env.ELEVENLABS_API_KEY;
delete process.env.ELEVENLABS_API_KEY;
try {
  const resolvedMissing = await resolveElevenLabsTranscription(db as unknown as PrismaService, 'workspace-b');
  assert.equal(resolvedMissing.ok, false);
} finally {
  if (previousElevenLabsKey === undefined) delete process.env.ELEVENLABS_API_KEY;
  else process.env.ELEVENLABS_API_KEY = previousElevenLabsKey;
}
const transcriptionSaved = await controller.save(req, 'workspace-a', 'transcription', { ...voiceInput, model: 'scribe_v1', apiKey: 'stt-dedicated-secret', makeDefault: true });
assert.equal(transcriptionSaved.channels.find(channel => channel.capability === 'transcription' && channel.id === 'elevenlabs')?.isDefault, true);
assert.equal(JSON.stringify(transcriptionSaved).includes('stt-dedicated-secret'), false);
assert.equal(JSON.stringify(rows).includes('stt-dedicated-secret'), false);
const resolvedDedicated = await resolveElevenLabsTranscription(db as unknown as PrismaService, 'workspace-a');
assert.equal(resolvedDedicated.ok, true);
if (resolvedDedicated.ok) {
  assert.equal(resolvedDedicated.model, 'scribe_v1');
  assert.equal(resolvedDedicated.apiKey, 'stt-dedicated-secret');
}
assert.equal(cleanTranscribedText('嗯，这个现在的片子[吸鼻子声]呃，有点问题。'), '这个现在的片子有点问题。');
assert.equal(cleanTranscribedText('呃，那个，(laughter) 我们把节奏加快一点，嗯，效果更好。'), '我们把节奏加快一点，效果更好。');
assert.equal(cleanTranscribedText('Um, let us keep [pause] this clean.'), 'let us keep this clean.');

assert.equal((await controller.list(req, 'workspace-a')).channels.some(channel => String(channel.id) === 'atomflow'), false);
await controller.save(req, 'workspace-a', 'image', { providerId: 'openai', name: 'Studio', url: 'https://api.example.com/v1', credentialEnv: 'OPENAI_API_KEY', model: 'image-model', apiKey: 'private-test-key' });
let image = (await controller.list(req, 'workspace-a')).channels.find(channel => channel.capability === 'image' && channel.id === 'openai');
assert.equal(image?.name, 'Studio');
assert.equal(image?.url, 'https://api.example.com/v1');
assert.equal(image?.credentialAvailable, true);
assert.equal(JSON.stringify(image).includes('private-test-key'), false);
assert.equal(JSON.stringify(rows).includes('private-test-key'), false);
await controller.save(req, 'workspace-a', 'image', { providerId: 'openai', name: 'Updated', url: 'https://api.example.com/v1', credentialEnv: 'OPENAI_API_KEY', model: 'image-model' });
image = (await controller.list(req, 'workspace-a')).channels.find(channel => channel.capability === 'image' && channel.id === 'openai');
assert.equal(image?.credentialAvailable, true, 'blank key preserves stored credential');
await assert.rejects(controller.save(req, 'workspace-a', 'image', { providerId: 'openai', url: 'http://localhost', credentialEnv: 'OPENAI_API_KEY' }));
await controller.save(req, 'workspace-a', 'image', { providerId: 'openai', name: 'Updated', url: 'https://127.0.0.1', credentialEnv: 'OPENAI_API_KEY', model: 'image-model' });
const failedTest = await controller.test(req, 'workspace-a', 'image', 'openai');
assert.equal(failedTest.status, 'failed');
assert.equal(failedTest.reason, 'invalid_url');
assert.equal(failedTest.channels?.find(channel => channel.capability === 'image' && channel.id === 'openai')?.testStatus, 'failed');
const tools = await readCreationToolsForCopilot(db as unknown as PrismaService, 'workspace-a');
assert.deepEqual(tools.find(tool => tool.capability === 'voice'), {
  capability: 'voice', providerId: 'elevenlabs', providerName: 'ElevenLabs', name: 'Voice studio',
  model: 'eleven_v4', configured: true, credentialAvailable: true, connectionStatus: 'untested',
  isDefault: true, isEnabled: true, routeStrategy: 'single', fallbackOrder: null
});
assert.equal(tools.find(tool => tool.capability === 'image')?.connectionStatus, 'failed');
assert.doesNotMatch(JSON.stringify(tools), /https?:|encryptedKey|credentialEnv|digest|voice-test-secret|private-test-key/);
assert.deepEqual(await readCreationToolsForCopilot(db as unknown as PrismaService, 'workspace-b'), []);
await controller.save(req, 'workspace-a', 'image', { providerId: 'openai', name: 'Updated', url: 'https://api.example.com/v1', credentialEnv: 'OPENAI_API_KEY', model: 'changed-model' });
assert.equal((await controller.list(req, 'workspace-a')).channels.find(channel => channel.capability === 'image' && channel.id === 'openai')?.testStatus, 'untested');
const beforeDraft = JSON.stringify(rows);
const draftTest = await controller.test(req, 'workspace-b', 'image', 'openai', { url: 'https://127.0.0.1', apiKey: 'draft-only-secret' });
assert.equal(draftTest.status, 'failed');
assert.equal(draftTest.reason, 'invalid_url');
assert.equal(JSON.stringify(rows), beforeDraft, 'draft connection test must not persist configuration or test state');
await assert.rejects(controller.models(req, 'workspace-b', 'image', 'openai', { url: 'https://127.0.0.1', apiKey: 'draft-only-secret' }));
assert.equal(JSON.stringify(rows), beforeDraft, 'draft model sync must not persist configuration');
const { testCreationConnection, decryptCreationKey, encryptCreationKey } = await import('./creation-channel-connection.js');
assert.equal(decryptCreationKey(encryptCreationKey('round-trip-secret')), 'round-trip-secret');
await assert.rejects(testCreationConnection('https://127.0.0.1', 'secret', 'model'));
await assert.rejects(testCreationConnection('https://[::1]', 'secret', 'model'));
await assert.rejects(testCreationConnection('https://198.18.0.21', 'secret', 'model'), /invalid_url/);

const previousFetch = globalThis.fetch;
const previousPexelsKey = process.env.PEXELS_API_KEY;
const previousPixabayKey = process.env.PIXABAY_API_KEY;
process.env.PEXELS_API_KEY = 'test-only-pexels-secret';
delete process.env.PIXABAY_API_KEY;
await controller.save(req, 'workspace-a', 'imageGallery', { providerId: 'pixabay', credentialEnv: 'PIXABAY_API_KEY', model: '', apiKey: 'test-only-pixabay-secret', makeDefault: false });
assert.equal((await controller.list(req, 'workspace-a')).channels.find(channel => channel.capability === 'videoGallery' && channel.id === 'pixabay')?.credentialAvailable, true);
assert.equal((await controller.list(req, 'workspace-b')).channels.find(channel => channel.capability === 'videoGallery' && channel.id === 'pixabay')?.credentialAvailable, false);
const route = await controller.saveRoute(req, 'workspace-a', 'gallery', {
  strategy: 'parallel', enabledProviderIds: ['pexels', 'pixabay']
});
assert.deepEqual(route.channels.filter(channel => channel.capability === 'gallery' && channel.isEnabled).map(channel => channel.id), ['pexels', 'pixabay']);
await assert.rejects(controller.saveRoute(req, 'workspace-a', 'gallery', {
  strategy: 'parallel', enabledProviderIds: ['pexels', 'unknown']
}));

const requestedUrls: string[] = [];
let dropPixabayConnection = false;
const previousOutboundProxy = process.env.MAXSOCIAL_OUTBOUND_PROXY;
process.env.MAXSOCIAL_OUTBOUND_PROXY = '';
globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
  const target = String(url);
  requestedUrls.push(target);
  if (target.startsWith('https://api.pexels.com/v1/search?')) {
    assert.equal((init?.headers as Record<string, string>).Authorization, 'saved-pexels-key');
    return new Response(JSON.stringify({ photos: [
      { id: 1, alt: 'Shared result', src: { medium: 'https://images.pexels.com/shared.jpg' }, url: 'https://example.com/photo/shared/#pexels' },
      { id: 2, alt: 'Pexels only', src: { medium: 'https://images.pexels.com/unique.jpg' }, url: 'https://example.com/photo/pexels-only' }
    ] }), { status: 200 });
  }
  if (target.startsWith('https://pixabay.com/api/?') || target.startsWith('https://pixabay.com/api/videos/?')) {
    assert.equal(target.includes('key=test-only-pixabay-secret'), true);
    if (dropPixabayConnection) { dropPixabayConnection = false; throw new TypeError('fetch failed'); }
    return new Response(JSON.stringify({ hits: [
      { id: 3, name: 'Shared duplicate', tags: 'Shared duplicate', previewURL: 'https://pixabay.com/shared.jpg', pageURL: 'https://example.com/photo/shared/' },
      { id: 4, name: 'Pixabay only', tags: 'Pixabay only', previewURL: 'https://pixabay.com/unique.jpg', pageURL: 'https://example.com/photo/pixabay-only' }
    ] }), { status: 200 });
  }
  throw new Error(`Unexpected provider URL: ${target}`);
}) as typeof fetch;
try {
  const found = await controller.search(req, 'workspace-a', 'ocean');
  assert.deepEqual(found.providerIds, ['pexels', 'pixabay']);
  assert.equal(requestedUrls.length, 2, 'all selected sources should be queried in parallel');
  assert.equal(found.results.length, 3, 'duplicate source URLs should collapse into one result');
  assert.equal(found.results.some(result => result.title === 'Pexels only'), true);
  assert.equal(found.results.some(result => result.title === 'Pixabay only'), true);
  assert.equal(JSON.stringify(found).includes('test-only-pexels-secret'), false);
  assert.equal(JSON.stringify(found).includes('test-only-pixabay-secret'), false);
  dropPixabayConnection = true;
  const before = requestedUrls.length;
  assert.equal((await controller.test(req, 'workspace-a', 'gallery', 'pixabay', { url: '', apiKey: 'test-only-pixabay-secret' })).status, 'healthy');
  assert.equal(requestedUrls.length - before, 2, 'Pixabay retries a network error once');
  assert.equal((await controller.test(req, 'workspace-a', 'videoGallery', 'pixabay')).status, 'healthy');
  assert.equal(requestedUrls.at(-1)?.startsWith('https://pixabay.com/api/videos/?'), true);
  assert.equal(await stockResponseError('pixabay', new Response('[ERROR 400] Invalid or missing API key.', { status: 400 })), 'pixabay_invalid_api_key');
  assert.equal(await stockResponseError('pixabay', new Response('API rate limit exceeded', { status: 429 })), 'http_429');
  await assert.rejects(controller.search(req, 'workspace-b', 'ocean'));
} finally {
  globalThis.fetch = previousFetch;
  if (previousPexelsKey === undefined) delete process.env.PEXELS_API_KEY; else process.env.PEXELS_API_KEY = previousPexelsKey;
  if (previousPixabayKey === undefined) delete process.env.PIXABAY_API_KEY; else process.env.PIXABAY_API_KEY = previousPixabayKey;
}

const modelRoutes = [
  { base: 'https://api.openai.com', url: 'https://api.openai.com/v1/models', header: 'Authorization', auth: 'Bearer ', data: { data: [{ id: 'gpt-image-2' }] }, model: 'gpt-image-2' },
  { base: 'https://generativelanguage.googleapis.com/v1beta', url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', header: 'x-goog-api-key', auth: '', data: { models: [{ name: 'models/gemini-image' }] }, model: 'gemini-image' },
  { base: 'https://generativelanguage.googleapis.com/v1beta/openai/', url: 'https://generativelanguage.googleapis.com/v1beta/openai/models', header: 'Authorization', auth: 'Bearer ', data: { data: [{ id: 'gemini-image' }] }, model: 'gemini-image' },
  ...['api.minimax.io', 'api.minimax.cn', 'api.minimaxi.com'].map(host => ({
    base: `https://${host}/v1`, url: `https://${host}/v1/models`, header: 'Authorization', auth: 'Bearer ', data: { data: [{ id: 'MiniMax-M3' }] }, model: 'MiniMax-M3'
  })),
  { base: atomflowImageApiBase, url: atomflowImageApiBase + '/models', header: 'Authorization', auth: 'Bearer ', data: { data: [{ id: 'gpt-image-2' }] }, model: 'gpt-image-2' },
  { base: voiceInput.url, url: voiceInput.url + '/models', header: 'xi-api-key', auth: '', data: [{ model_id: 'voice-model', can_do_text_to_speech: true }, { model_id: 'hidden-model' }], model: 'voice-model' }
];
const originalRequest = https.request;
https.request = ((url: URL, options: https.RequestOptions, handler: (response: unknown) => void) => {
  const route = modelRoutes.find(item => item.url === url.href);
  assert.ok(route, `Unexpected model endpoint: ${url.href}`);
  assert.equal((options.headers as Record<string, string>)[route.header], route.auth + 'fixture-key');
  assert.equal(options.lookup, undefined, 'fixed official hosts use normal TLS/DNS');
  const request = Object.assign(new EventEmitter(), { end() {
    queueMicrotask(() => {
      const response = Object.assign(new EventEmitter(), { statusCode: 200 });
      handler(response);
      response.emit('data', JSON.stringify(route.data));
      response.emit('end');
      request.emit('close');
    });
  } });
  return request;
}) as typeof https.request;
syncBuiltinESMExports();
try {
  for (const route of modelRoutes) assert.deepEqual(await listCreationModels(route.base, 'fixture-key'), [route.model]);
} finally {
  https.request = originalRequest;
  syncBuiltinESMExports();
  if (previousOutboundProxy === undefined) delete process.env.MAXSOCIAL_OUTBOUND_PROXY;
  else process.env.MAXSOCIAL_OUTBOUND_PROXY = previousOutboundProxy;
}

deny = true;
await assert.rejects(controller.save(req, 'workspace-a', 'gallery', pexels));
await assert.rejects(controller.save(req, 'workspace-a', 'gallery', { ...pexels, apiKey: 'must-not-store' }));
assert.equal(JSON.stringify(rows).includes('must-not-store'), false);
console.log('Creation channel persistence, routing, multi-source search, deduplication, workspace isolation and access checks passed.');
