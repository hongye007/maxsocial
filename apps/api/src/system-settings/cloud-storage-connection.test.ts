import assert from 'node:assert/strict';
import { driveAuthorizationUrl, driveRequest, testR2Bucket } from './cloud-storage-connection.js';

const originalFetch = globalThis.fetch;
const endpoint = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
let calls = 0;
try {
  globalThis.fetch = async (input, init) => {
    calls++;
    assert.equal(String(input), endpoint + '/my-bucket?list-type=2&max-keys=0');
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(init?.redirect, 'error');
    const authorization = new Headers(init.headers).get('Authorization');
    assert.match(authorization ?? '', /^AWS4-HMAC-SHA256 Credential=testId\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
    return new Response('denied', { status: 403 });
  };
  const config = { endpoint, bucket: 'my-bucket', accessKeyId: 'testId', secret: 'secret' };
  await assert.rejects(testR2Bucket({ ...config, endpoint: 'https://example.com' }), /r2_config_invalid/);
  assert.equal(calls, 0);
  await assert.rejects(testR2Bucket(config), /r2_http_403/);
  assert.equal(calls, 1);

  const auth = new URL(driveAuthorizationUrl({ client_id: 'client', client_secret: 'secret', redirect_uri: 'http://127.0.0.1:55576/storage-settings/drive/callback' }, 'state', 'verifier'));
  assert.equal(auth.origin, 'https://accounts.google.com');
  assert.equal(auth.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(auth.searchParams.get('state'), 'state');
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!auth.toString().includes('secret'));

  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://www.googleapis.com/drive/v3/files/folder');
    assert.equal(init?.redirect, 'error');
    return new Response('', { status: 404 });
  };
  await assert.rejects(driveRequest('token', 'files/folder'), /drive_http_404/);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Cloud storage read-only probes, endpoint restrictions and OAuth URL checks passed.');
