import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { YouTubeApi } from './youtube-api.js';

const oauth = {
  client_id: 'fixture.apps.googleusercontent.com',
  client_secret: 'fixture-secret',
  redirect_uri: 'http://localhost:4000/publishing/youtube/oauth/callback'
};
const exchanges: Array<Record<string, string>> = [];
const oauthApi = new YouTubeApi(async (url, init) => {
  assert.equal(url, 'https://oauth2.googleapis.com/token');
  assert(init?.body instanceof URLSearchParams);
  exchanges.push(Object.fromEntries(init.body));
  return Response.json({ access_token: 'test-token' });
});
await oauthApi.token({ code: 'fixture-code', grant_type: 'authorization_code' }, oauth);
await oauthApi.token({ refresh_token: 'fixture-refresh', grant_type: 'refresh_token' }, oauth);
assert.deepEqual(exchanges, [
  { ...oauth, code: 'fixture-code', grant_type: 'authorization_code' },
  { client_id: oauth.client_id, client_secret: oauth.client_secret, refresh_token: 'fixture-refresh', grant_type: 'refresh_token' }
]);

const requests: Array<{ range: string | undefined; length: string | undefined; bytes: number }> = [];
const server = createServer(async (request, response) => {
  let bytes = 0;
  for await (const chunk of request) bytes += chunk.length;
  requests.push({ range: request.headers['content-range'], length: request.headers['content-length'], bytes });
  if (bytes === 0) {
    response.writeHead(308, { range: 'bytes=0-1' }).end();
  } else {
    response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'testVideo01' }));
  }
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
try {
  const address = server.address();
  assert(address && typeof address !== 'string');
  const url = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fixture';
  const api = new YouTubeApi(async (_url, init) => {
    assert(!new Headers(init?.headers).has('content-length'), 'Fetch must derive Content-Length from the upload body.');
    return fetch(`http://127.0.0.1:${address.port}`, init);
  });
  assert.deepEqual(await api.putUpload('test-token', url, 5), { kind: 'incomplete', offset: 2 });
  assert.deepEqual(await api.putUpload('test-token', url, 5, { bytes: new Uint8Array([3, 4, 5]), start: 2 }), {
    kind: 'uploaded', id: 'testVideo01'
  });
  assert.deepEqual(requests, [
    { range: 'bytes */5', length: '0', bytes: 0 },
    { range: 'bytes 2-4/5', length: '3', bytes: 3 }
  ]);
  console.log('YouTube resumable upload Content-Length regression passed.');
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
