import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RuntimeClient, uploadChunkBytes, uploadTimeoutMs } from './runtime-client.js';

// Sizing helpers stay sane on slow uplinks and honour bounded overrides.
assert.equal(uploadChunkBytes({}), 512 * 1024);
assert.equal(uploadChunkBytes({ MAXSOCIAL_UPLOAD_CHUNK_BYTES: String(256 * 1024) }), 256 * 1024);
assert.equal(uploadChunkBytes({ MAXSOCIAL_UPLOAD_CHUNK_BYTES: '10' }), 512 * 1024);
assert.equal(uploadTimeoutMs(1024), 60000);
assert.ok(uploadTimeoutMs(2 * 1024 * 1024) >= 500000, '2 MB must get enough time at ~4 KB/s');

const dir = await mkdtemp(join(tmpdir(), 'maxsocial-upload-'));
const file = join(dir, 'film.bin');
const chunk = 512 * 1024;
await writeFile(file, Buffer.alloc(chunk * 3 + 100, 7)); // 4 chunks
const originalFetch = globalThis.fetch;

type Call = { method: string; url: string; index?: string };
function installFetch(handler: (call: Call) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call = { method: init?.method ?? 'GET', url: String(input), index: headers['x-maxsocial-chunk-index'] };
    calls.push(call);
    const { status, body } = handler(call);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

try {
  const client = new RuntimeClient('https://api.test');

  // 1. Resume: server already holds chunks 0 and 1 at full size, so only 2 and 3 are sent.
  let calls = installFetch(call => call.method === 'GET'
    ? { status: 200, body: { committed: false, parts: [{ index: 0, size: chunk }, { index: 1, size: chunk }, { index: 2, size: 10 }] } }
    : { status: 200, body: { id: 'a1', committed: call.index === '3' } });
  const progress: number[] = [];
  await client.uploadArtifactContent('tok', 't1', 'a1', file, undefined, p => progress.push(p.uploadedBytes));
  assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.index), ['2', '3']);
  assert.equal(progress.at(-1), chunk * 3 + 100);

  // 2. Already committed: nothing is re-sent.
  calls = installFetch(() => ({ status: 200, body: { committed: true, parts: [] } }));
  await client.uploadArtifactContent('tok', 't1', 'a1', file);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);

  // 3. Final chunk 409 (server lost a part) triggers a status re-read and resend of only the missing part.
  let pass = 0;
  calls = installFetch(call => {
    if (call.method === 'GET') {
      pass += 1;
      return pass === 1
        ? { status: 200, body: { committed: false, parts: [] } }
        : { status: 200, body: { committed: false, parts: [{ index: 0, size: chunk }, { index: 2, size: chunk }] } };
    }
    if (call.index === '3' && pass === 1) return { status: 409, body: { message: 'Missing artifact chunk 1 of 4' } };
    return { status: 200, body: { id: 'a1', committed: call.index === '3' } };
  });
  await client.uploadArtifactContent('tok', 't1', 'a1', file);
  assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.index), ['0', '1', '2', '3', '1', '3']);

  // 4. Older servers without the status endpoint (404) still upload every chunk.
  calls = installFetch(call => call.method === 'GET' ? { status: 404, body: { message: 'Not Found' } } : { status: 200, body: { id: 'a1' } });
  await client.uploadArtifactContent('tok', 't1', 'a1', file);
  assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.index), ['0', '1', '2', '3']);

  // 5. A genuine 400 fails fast with the server detail instead of retrying forever.
  installFetch(call => call.method === 'GET' ? { status: 200, body: { committed: false, parts: [] } } : { status: 400, body: { message: 'Artifact size or checksum mismatch.' } });
  await assert.rejects(client.uploadArtifactContent('tok', 't1', 'a1', file), /400.*checksum mismatch/);
} finally {
  globalThis.fetch = originalFetch;
  await rm(dir, { recursive: true, force: true });
}

console.log('runtime-client upload tests passed');
