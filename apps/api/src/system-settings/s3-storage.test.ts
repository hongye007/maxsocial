import assert from 'node:assert/strict';

import { createPresignedS3Url } from './s3-storage.js';

const config = {
  endpoint: 'https://cn-nb2.rains3.com',
  bucket: 'common-public',
  accessKeyId: 'AKIAEXAMPLE',
  secretAccessKey: 'SECRETEXAMPLEKEY',
  region: 'cn-nb2'
};

const fixedDate = new Date('2026-12-02T12:00:00.000Z');
const putUrl = createPresignedS3Url(config, {
  method: 'PUT',
  key: 'character-swap/staging/ws-1/sample video.mp4',
  expiresInSeconds: 900,
  now: fixedDate
});

const parsed = new URL(putUrl);
assert.equal(parsed.origin, 'https://cn-nb2.rains3.com');
assert.equal(parsed.pathname, '/common-public/character-swap/staging/ws-1/sample%20video.mp4');
assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
assert.equal(parsed.searchParams.get('X-Amz-Credential'), 'AKIAEXAMPLE/20261202/cn-nb2/s3/aws4_request');
assert.equal(parsed.searchParams.get('X-Amz-Date'), '20261202T120000Z');
assert.equal(parsed.searchParams.get('X-Amz-Expires'), '900');
assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
assert.match(parsed.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);

// GET and PUT signatures must differ
const getUrl = createPresignedS3Url(config, {
  method: 'GET',
  key: 'character-swap/staging/ws-1/sample video.mp4',
  expiresInSeconds: 900,
  now: fixedDate
});
assert.notEqual(new URL(getUrl).searchParams.get('X-Amz-Signature'), parsed.searchParams.get('X-Amz-Signature'));

console.log('s3 presigner tests passed');
